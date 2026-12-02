# memory-scape M0.1 — Spark vs GaussianSplats3D

独立 Vite + TypeScript 对比工程，不进入主产品包。目标是用同一公开 3DGS 样本，在 macOS Chrome / 1920×1080 下对比 Spark 2.4.0 与 GaussianSplats3D 0.4.7 的加载、首帧、帧率、内存与剖屋能力。

## 运行

```bash
npm ci
npm run fetch:sample
npm run dev
# http://127.0.0.1:5174/
```

## 基准

```bash
node scripts/measure.mjs        # 30 s 自动环绕，两库 × 两视角
node scripts/measure-fixed.mjs  # 15 s 固定相机，两库 × 两视角
```

报告与截图输出到 `artifacts/`。完整结论见 `docs/design/M0.1-渲染库对比报告.md`，ADR 见 `docs/decisions/ADR-0003-renderer-baseline.md`。

## 样本

`playroom-7k.splat` 来自 `dylanebert/3dgs` 的 Mip-NeRF 360 派生数据，55,507,424 字节，1,734,607 splats，SHA-256 前缀 `a1a3431a585cce9d`。源数据集未声明 license，样本仅用于本地研究/验证，不提交 Git。

## 工程结构

- `src/backends.ts`：Spark / GS3D 后端；Spark `SplatEdit` 双盒 SDF 剖屋，GS3D `DropInViewer` + CPU/WASM 排序。
- `src/camera.ts`：俯视沙盘 OrbitControls 与第一人称 WASD/拖拽。
- `src/stage.ts`：渲染循环、加载/首帧、基准与报告。
- `src/sample.ts`：样本元数据、相机/剖屋参数。
- `src/main.ts`：UI、HUD、基准导出。
- `scripts/measure.mjs` / `scripts/measure-fixed.mjs`：Playwright 基准。
- `scripts/fetch-sample.mjs`：从 hf-mirror 下载样本。
