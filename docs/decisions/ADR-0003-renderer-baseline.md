# ADR-0003 — M0/M1 渲染基线：WebGL2 + Spark 2.4.0

- 状态：accepted（M1 渲染库基线；M0.2 沙盘 gate 通过；M1 资产预算锁定约 1.2M splats）
- 日期：2026-12-01
- 更新：2026-12-02（完成 M0.1 对比与 M0.2 运行时 gate 及 1.2M 预算对照）
- 关联：`docs/design/M0-M1-技术设计.md` §5、§12；`docs/design/M0.1-渲染库对比报告.md`

## 背景

目标是在 macOS Chrome、MacBook Air M4、1920×1080 下实现单房间 3DGS 双模式（沙盘 / 第一人称）≥30fps。WebGPU 性能潜力更高，但浏览器/驱动覆盖与库成熟度仍不一致；直接绑定某个 splat 库会把渲染选型风险带进产品。

M0.1 使用同一公开样本 `playroom-7k.splat`（55,507,424 字节，1,734,607 splats，SHA-256 前缀 `a1a3431a585cce9d`）对比两个候选：

- Spark 2.4.0：WebGL2，Three.js 路线，支持 `.splat`/`.spz`/`.ply`/`.ksplat`，提供 `SplatEdit` + SDF 实时编辑/剖屋。
- GaussianSplats3D 0.4.7：WebGL2，Three.js 路线，支持 `.splat`/`.ply`/`.ksplat`，CPU/WASM 排序，0.4.7 未暴露实时裁剪/剖屋接口。

## 决策

1. 以 **WebGL2** 为 M1 基线，WebGPU 作为 feature flag 增强；不支持时自动降级。
2. 定义 `SceneRenderer` 适配器接口（load/render/pick/setObjectTransform/captureFrame/dispose），产品层不直接依赖某个库。
3. **M1 主渲染库定为 Spark 2.4.0。**
4. GaussianSplats3D 0.4.7 不作为 M1 基线；保留为对照/回退实验，不进入首屏 bundle。
5. M0.2 必须先通过性能 gate，才可把 Spark 作为 M1 验收依据：
   - 在 1.73M splats、1080p 下复测 60 s 沙盘与第一人称；
   - 沙盘固定相机 P95 ≤33.3 ms，自动环绕不得出现持续 >100 ms 的卡顿簇；
   - 若未通过，优先将 M1 场景预算压到约 1.2M splats，或启用 `.spz`/LOD/动态分辨率；不得直接宣称 M1 验收通过。

## M0.1 关键证据

30 s 自动环绕基准（1600×1200 视口，内部 1920×1080）：

| 指标 | Spark 2.4.0 | GaussianSplats3D 0.4.7 |
|---|---:|---:|
| 加载 | 381 ms | 3,246 ms |
| 首帧 | 417 ms | 3,325 ms |
| 沙盘平均 FPS / P95 | 34.3 / 90.9 ms | 37.8 / 34.3 ms |
| 第一人称平均 FPS / P95 | 47.8 / 61.2 ms | 58.2 / 21.4 ms |
| 稳定 JS Heap | 53.5–67.1 MB | 371–389 MB |
| 实时剖屋 | 支持 | 不支持 |

15 s 固定相机基准：

| 指标 | Spark 2.4.0 | GaussianSplats3D 0.4.7 |
|---|---:|---:|
| 沙盘平均 FPS / P95 | 36.0 / 33.5 ms | 47.6 / 27.2 ms |
| 第一人称平均 FPS / P95 | 43.8 / 24.8 ms | 57.7 / 19.3 ms |

结论：

- 两库平均帧率均 ≥30fps；Spark 沙盘的 P95 帧时间仍有风险（自动环绕 90.9 ms，固定相机 33.5 ms）。
- Spark 的实时 SDF 剖屋、约 1/6 的 JS Heap、约 1/8 的加载/首帧是选为基线的主要原因。
- GaussianSplats3D 固定相机帧率更高，但无实时剖屋，且加载与内存成本明显更高；若后续改为离线 `diorama.spz` 剖屋，可重新评估。

## M0.2 gate 结果（2026-12-02）

工程：`web/`；样本与 M0.1 相同（1,734,607 splats，1080p，WebGL2/Spark 2.4.0）。60 s 结果：

| 场景 | 平均 FPS | P95 | >100 ms 长帧 | 最长连续簇 |
|---|---:|---:|---:|---:|
| 沙盘固定（cutaway 开） | 45.6 | 27.5 ms | 4 | 1 |
| 沙盘自动环绕（cutaway 开） | 39.6 | 31.5 ms | 0 | 0 |
| 第一人称固定（cutaway 关） | 28.8 | 40.5 ms | 0 | 0 |

- 沙盘固定 P95 27.5 ms ≤33.3 ms；环绕无 >100 ms 长帧簇；空间一致性 position/target 漂移 0.0000 m。**M0.2 沙盘 gate 通过。**
- 第一人称 1.0x（1.73M）28.8 FPS / P95 40.5 ms，单独复测 28.4 / 42.0 ms，**未达 30 fps**。0.55x 手动约 41.2 FPS / P95 31 ms，但 0.85x 反而低于 1.0x；不能把中间档当作稳定达标。
- 1.2M 预算对照（`playroom-1p2m`，确定性等距降采样）：第一人称 59.9 FPS / P95 19.3 ms、沙盘 59.6 FPS / P95 19.7 ms，双模式均以约 2× 余量过 30 fps。
- 结论：Spark 可继续作为 M1 基线；**M1 资产预算锁定约 1.2M splats**。`.spz` 主要省传输，不直接减渲染点，仍需按等效 splat 预算约束。
- 证据：`docs/design/M0.2-双模式运行时报告.md`、`web/artifacts/summary-m02.json`、`report-m02-*-1p2m.json`。

## 影响

- 需要维护一层薄适配器，增加少量抽象成本。
- Spark 的 `SplatEdit`/SDF 能力可支撑 M1 沙盘开顶、剖屋与后续物件遮挡实验；但 SDF 编辑会影响帧时间，M0.2 必须量化。
- 当前 M0.1 主 bundle 3,444.53 kB（gzip 1,137.01 kB），同时包含 Spark、GS3D 与 Three；M1 必须按后端拆分，禁止把两库都放入首屏。
- 性能上限受 WebGL2 限制；如果 M4 上无法达标，需要更激进的 LOD/动态分辨率或降级模式。

## 替代方案

- **GaussianSplats3D 作为基线**：固定相机帧率更高，但 0.4.7 无实时剖屋，沙盘主视图不可用；内存与加载成本约 6–8 倍。仅适合放弃实时剖屋、改用离线剖屋资产的方案。
- **WebGPU + 单一库**：性能潜力高，但兼容性与选型风险大。
- **Three.js 点云/自定义 shader**：可控，但 3DGS 排序与压缩格式支持要自己维护。

## 风险与未决

- Spark 沙盘在自动环绕下 P95 90.9 ms，存在明显卡顿；M0.2 必须复测并优化。
- Spark LOD 试验（15 s 沙盘平均 31.8 FPS、P95 102.1 ms）未改善，已回退；LOD 需在 M0.2 重新评估。
- `playroom-7k.splat` 源数据集未声明 license；仅按研究/验证用途使用，样本不入 Git、不再分发。
- 60 s 沙盘验收已在 M0.2 执行并通过；第一人称固定 1.0x（1.73M）未达 30 fps，已用 1.2M splats 预算对照闭环，M1 按 1.2M 预算执行。
