# memory-scape — handoff

## 待办登记（标准）

> 本段是本产品唯一活跃待办入口；完成一项改 `done`，并在「最近变更」留证据。
> 最近同步：2026-12-01

<!-- tier:todos v1 -->
| id | title | status | priority | owner | next | evidence | updated |
|---|---|---|---|---|---|---|---|
| MS-01 | 建仓 + Tier 0 工程惯例骨架 | done | p1 | self | 本地骨架完成：package/tsconfig/src/tests/CI + AGENTS/README/handoff + docs 目录 | 仓内文件 | 2026-12-01 |
| MS-02 | GitHub public 建仓与 main/dev 推送 | done | p1 | self | `bayernjf/memory-scape` 已创建（public），首次推送 `main` 与 `dev` 完成 | [github.com/bayernjf/memory-scape](https://github.com/bayernjf/memory-scape) | 2026-12-01 |
| MS-03 | 立项/PRD 文档迁入本仓 | done | p1 | self | 原 BayJF `docs/tier3/Tier3-记忆可视化-立项-2026-11-30.md` 已迁为 `docs/prd/PRD.md`；BayJF 不再维护本产品文档 | `docs/prd/PRD.md` | 2026-12-01 |
| MS-04 | M0 概念验证：单房间静态漫游 | planned | p1 | self | 一个房间 3DGS 扫描 + 手工摆放 + 静态漫游；实测帧率与单场景成本 | `docs/iteration/` | 2026-12-01 |
| MS-05 | 采集优先级拍板 | open | p1 | owner | 手机视频 → 3DGS 重建，还是纯手工 + AI 生成先行 | `docs/prd/PRD.md` §8.1 | 2026-12-01 |
| MS-06 | 隐私模式拍板 | open | p1 | owner | 是否首发纯本地（浏览器内存储 + 端侧渲染），放弃云端同步 | `docs/prd/PRD.md` §8.2 | 2026-12-01 |
| MS-07 | M1 后公开策略拍板 | open | p2 | owner | M1 完成后是否进入 BayJF 产品目录对外展示 | `docs/prd/PRD.md` §8.3 | 2026-12-01 |
| MS-08 | 正式名确认 | open | p2 | owner | 当前暂用「忆间」，确认或替换后同步 README/PRD/目录 | `docs/prd/PRD.md` §8.4 | 2026-12-01 |
<!-- /tier:todos -->

## 当前状态（2026-12-01）

- 产品名：对外暂用 **「忆间」**，仓库/工程代号 **`memory-scape`**。
- 阶段：**已建仓，骨架完成，M1 未开工**。
- 分类：Tier 3；工程与文档惯例沿用 Tier 0 产品仓。
- 产品定位：3DGS 场景重建 + 游戏式场景编辑 + AI 记忆访谈 + 地图锚点 + 可编辑故事线。
- M1 边界：单场景（一个房间或院子）→ 物件热点 → AI 访谈 → 可导出 60 秒回忆短片；不做多场景、多人协作、通用编辑器。
- 文档：立项/PRD 已迁入 `docs/prd/PRD.md`；BayJF 只保留 Tier 与产品目录登记。
- 边界：与 BayJF BJ-07 的 3DGS 视觉入口是两个独立产品，不合并、不共用渲染/资产管线。

## 下一步

1. 完成 GitHub public 建仓与 `main`/`dev` 首次推送（MS-02）。
2. Owner 拍板采集优先级、隐私模式、M1 后公开策略与正式名（MS-05～MS-08）。
3. 进入 M0：单房间 3DGS 扫描 + 手工摆放 + 静态漫游，记录帧率与成本。

## 最近变更

- 2026-12-01：GitHub public 建仓与推送（MS-02）。`bayernjf/memory-scape` 创建为 public，`main` 与 `dev` 首次推送完成。
- 2026-12-01：建仓与骨架完成（MS-01）。按 Tier 0 产品惯例建立 TypeScript/ESM/Node 22 工程、CI、验证门、AGENTS 与 handoff；产品名称暂用「忆间」，仓库代号 `memory-scape`。
- 2026-12-01：立项文档迁入（MS-03）。原 BayJF `docs/tier3/Tier3-记忆可视化-立项-2026-11-30.md` 迁为 `docs/prd/PRD.md`，后续产品文档在本仓维护。
