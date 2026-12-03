# Handoff — memory-scape

## 待办登记（标准）

> 本段是本产品唯一活跃待办入口；完成一项改 `done`，并在「最近变更」留证据。
> 最近同步：2026-12-03（blocker 分层归档）

<!-- tier:todos v1 -->
| id | title | status | priority | owner | next | evidence | updated |
|---|---|---|---|---|---|---|---|
| MS-01 | 建仓 + Tier 0 工程惯例骨架 | done | p1 | self | 本地骨架完成：package/tsconfig/src/tests/CI + AGENTS/README/handoff + docs 目录 | 仓内文件 | 2026-12-01 |
| MS-02 | GitHub public 建仓与 main/dev 推送 | done | p1 | self | `bayernjf/memory-scape` 已创建（public），首次推送 `main` 与 `dev` 完成 | [github.com/bayernjf/memory-scape](https://github.com/bayernjf/memory-scape) | 2026-12-01 |
| MS-03 | 立项/PRD 文档迁入本仓 | done | p1 | self | 原 BayJF `docs/tier3/Tier3-记忆可视化-立项-2026-11-30.md` 已迁为 `docs/prd/PRD.md`；BayJF 不再维护本产品文档 | `docs/prd/PRD.md` | 2026-12-01 |
| MS-04 | M0 概念验证：单房间双模式 | done | p1 | self | M0.1～M0.4 全部完成；M0 验收报告已落，进入 M1 | `docs/design/M0-验收报告.md` | 2026-12-02 |
| MS-05 | 采集优先级拍板 | done | p1 | owner | 已定：M0/M1 只消费预生成 `.mscene`，手机视频→3DGS 管线放 P1 | `docs/prd/PRD.md` §8.1 | 2026-12-01 |
| MS-06 | 隐私模式拍板 | done | p1 | owner | 已定：M1 本地优先（IndexedDB + OPFS），不做账号/云同步；AI/TTS 只发文本、按次授权 | `docs/prd/PRD.md` §8.2、`ADR-0002` | 2026-12-01 |
| MS-07 | M1 后公开策略拍板 | done | p2 | owner | 2026-12-02 owner 已在 BayJF `src/data/projectCatalog.ts` 的 Tier 3 追加 `memory-scape`；公开策略已定，进入对外展示 | BayJF `src/data/projectCatalog.ts`、`docs/prd/PRD.md` §8.3 | 2026-12-02 |
| MS-08 | 正式名确认 | planned | p3 | owner | 2026-12-02 owner 明确先不管中文名；继续使用「忆间」，不作为 M3 阻塞；发布前再拍 | `docs/prd/PRD.md` §8.4 | 2026-12-03 |
| MS-09 | M0/M1 技术设计与 ADR | done | p1 | self | 技术设计已落；`ADR-0003` 在 M0.1 后选定 Spark 2.4.0；`ADR-0006`～`0011` 固定编辑存储、导出格式、M1.1～M1.4 基线 | `docs/design/M0-M1-技术设计.md`、`docs/decisions/ADR-0001`～`0011` | 2026-12-02 |
| MS-10 | 双模式方案定稿（沙盘 + 第一人称） | done | p1 | owner | 已定：沙盘为入口/编辑器/分享物，第一人称为进入/体验/轻量录入；共用 SceneGraph；见 `ADR-0005` | `docs/prd/PRD.md` §8.6、`ADR-0005` | 2026-12-01 |
| MS-11 | M0.1 渲染库对比与 ADR-0003 回写 | done | p1 | self | Spark 2.4.0 vs GaussianSplats3D 0.4.7，同一 playroom-7k 样本；选定 Spark 为 M1 主库，附 M0.2 性能 gate | `docs/design/M0.1-渲染库对比报告.md`、`ADR-0003`、`spikes/m0-1/artifacts/` | 2026-12-02 |
| MS-12 | M0.2 双模式运行时 | done | p1 | self | `.mscene`/文件夹加载、沙盘/第一人称相机 rig、SDF 剖屋、动态分辨率、HUD、60 s 基准；沙盘 gate 通过，空间漂移 0.0000 m | `docs/design/M0.2-双模式运行时报告.md`、`web/`、`web/artifacts/summary-m02.json` | 2026-12-02 |
| MS-13 | 第一人称 1.0x 30fps 风险 | done | p1 | self | 1.2M splats 对照：第一人称 59.9 FPS / P95 19.3 ms、沙盘 59.6 / 19.7 ms，双模式约 2× 余量过 30 fps；M1 资产预算锁定约 1.2M | `docs/design/M0.2-双模式运行时报告.md` §3.3、`web/artifacts/report-m02-*-1p2m.json` | 2026-12-02 |
| MS-14 | M0.3 编辑与存储 | done | p1 | self | 物件代理（4 种）、TransformControls 变换、热点草稿；IndexedDB 500ms 自动保存 + OPFS 内容寻址媒体；20 物件/10 条目刷新后计数与变换一致，OPFS 媒体按 sha256 命名 | `web/src/editor/`、`web/src/storage/`、`web/artifacts/report-m03-persistence.json` | 2026-12-02 |
| MS-15 | M0.4 导入导出与 M0 验收 | done | p1 | self | `.mproject` zip 导出/导入；清空后导入 20/10、20 个变换全一致、媒体 sha256 校验通过，刷新仍一致；M0 验收报告落盘 | `web/src/storage/mproject.ts`、`web/artifacts/report-m04-import-export.json`、`docs/design/M0-验收报告.md` | 2026-12-02 |
| MS-16 | M1.1 编辑完整：历史、确认、第一人称热点 | done | p1 | self | 100 步撤销/重做；记忆 `draft/confirmed`；第一人称可查看/录入、物件编辑 API/UI 双层拦截；10 条确认→撤销 9→重做 10→第一人称新增第 11 条→刷新 11 条 confirmed | `web/src/editor/history.ts`、`web/artifacts/report-m11-editor.json`、`ADR-0008` | 2026-12-02 |
| MS-17 | M1.2 AI 访谈：提问、抽取、来源引用、确认入库 | done | p1 | self | `InterviewProvider` + 固定脚本；上下文只含 confirmed；`sourceQuote` 精确子串硬校验；草稿确认后以 `user_oral` 入库；沙盘/第一人称可发起；`verify:m1-2 pass=true`（11→12 条、刷新保持） | `web/src/interview/`、`web/artifacts/report-m12-interview.json`、`ADR-0009` | 2026-12-02 |
| MS-18 | M1.3 故事规划：5–7 镜头、旁白改写、草稿/确认 | done | p1 | self | 确定性规划器从 3–8 条 confirmed 记忆生成 5–7 镜头 / 55–65 秒；沙盘 + 第一人称；旁白逐句可改、改写回 draft、确认置 ready；story 随 IndexedDB 与 `.mproject` 持久化；`verify:m1-3 pass=true`（6 镜头 / 60 秒 / 刷新保持） | `web/src/story/`、`web/artifacts/report-m13-story.json`、`ADR-0010` | 2026-12-02 |
| MS-19 | M1.4 短片导出：本机 TTS + MP4 + 来源片尾 | done | p1 | self | 故事线渲染为 60 秒 MP4（H.264/AAC、1920×1080/30fps、旁白音轨）；同时导出 film.json / provenance.json / 封面；片尾最后 2 秒来源清单并标 AI 重构；`verify:m1-4 pass=true`（23.28 MB / 60.07s / readyState 4） | `web/src/film/`、`web/scripts/tts-server.mjs`、`web/artifacts/report-m14-film.json`、`ADR-0011` | 2026-12-02 |
| MS-20 | M1.5 验收：六条标准与相机恢复 | done | p1 | self | `verify:m1-5 pass=true`：双模式 60.00 FPS / P95 18.3～18.5 ms、场景 36.62 MB、20/10 刷新保持、访谈原话、6 镜头/60 秒 MP4、5 条来源含 1 条 AI 重构、双模式与导出后相机姿态误差 0；M1 完成 | `docs/design/M1-验收报告.md`、`web/artifacts/report-m15-acceptance.json`、`web/scripts/verify-m1-5.mjs` | 2026-12-02 |
| MS-21 | M2.0 多场景与地图方案 | done | p1 | self | `WorldManifest` 置于 `.mscene` 之上；`place.anchor` + `projectKey`/`sceneId` 分离；M2 先本地示意地图，不接真实底图；M2.1～M2.5 里程碑与验收已定 | `docs/design/M2-多场景与地图.md` | 2026-12-02 |
| MS-22 | M2.1 世界模型与样例 manifest | done | p1 | self | `web/src/world/` 类型、解析、校验、查询、`loadWorldFromUrl()`；10 个单元测试；样例 `shiketang.json` 2 地点 / 1 地点 2 年代 | `web/src/world/`、`web/public/worlds/shiketang.json` | 2026-12-02 |
| MS-23 | M2.2 地图面板与场景切换 | done | p1 | self | SVG 示意地图、地点/年代切换、按 `projectKey` 恢复各自项目、切换前 flush、刷新恢复；1998/2026 各 20/10 不串，`verify:m2-2 pass=true` | `web/src/world/panel.ts`、`web/scripts/verify-m2-2.mjs`、`web/artifacts/report-m22-map.json` | 2026-12-02 |
| MS-24 | M2.3 年代对照与相机连续 | done | p1 | self | 同地点 A/B 切换保留沙盘 position/target/up/fov；坐标/transform/bounds 不兼容时回退默认视角并提示；`verify:m2-3 pass=true`，相机 position Δ 4.26e-14 | `web/src/world/camera-compat.ts`、`web/scripts/verify-m2-3.mjs`、`web/artifacts/report-m23-era.json` | 2026-12-02 |
| MS-26 | M2.6 记忆脑图预览 | done | p1 | self | 世界内全部 `projectKey` 聚合为 place/era/object/memory/story 节点与语义边；粒子脑壳 + Bloom；单击记忆卡、双击下潜并选中物件、重开保留选中；`verify:m2-6 pass=true`（34 节点 / 38 边） | `web/src/brain/`、`web/scripts/verify-m2-6.mjs`、`web/artifacts/report-m26-brain.json`、`docs/design/M2.6-记忆脑图.md` | 2026-12-02 |
| MS-25 | M2.4/M2.5 世界归档与验收 | done | p1 | self | `.mworld` 导出/导入、媒体去重、连续切换资源/性能、M2 E2E 报告；M2 八条验收全通过 | `docs/design/M2-验收报告.md`、`web/artifacts/report-m24-world.json`、`web/artifacts/report-m25-acceptance.json` | 2026-12-02 |
| MS-27 | M2.7a 记忆脑图搜索与年代筛选 | done | p1 | self | 新增 `filter.ts` 纯函数与 13 个单测；多词连续短语优先、四位年份精确、年代胶囊、结果计数、空结果、Esc/清除/回到全图、选中隐藏与恢复；内置浏览器 65 节点实测搜索 4/11、2026 32/65、叠加 2/6，下潜回归通过；未额外启动 Chrome | `web/src/brain/filter.ts`、`web/src/brain/panel.ts`、`docs/design/M2.7-脑图搜索与筛选.md`、`docs/design/M2.7-内置浏览器验证.md` | 2026-12-02 |
| MS-28 | M2.7b 标签 LOD 与 2D 降级 | done | p1 | self | `lod.ts` 8 单测、`flat.ts` 4 单测；`panel.ts` 记忆/物件标签 LOD（4.35/3.55，12/20 配额，屏幕碰撞）、SVG 2D（65/63 节点边，保留筛选/选中/卡片/键盘/双击）、`setMode`/`setCameraDistance`、WebGL 失败与 contextlost 回退；内置浏览器 `bib` 1016×811 全量/筛选/空结果/模式保持/合成降级通过；`npm test` 19 文件 / 119 测试、`typecheck`、`web:build` 通过 | `web/src/brain/lod.ts`、`flat.ts`、`panel.ts`、`docs/design/M2.7b-标签LOD与2D降级.md`、`docs/design/M2.7b-内置浏览器验证.md` | 2026-12-02 |
| MS-29 | M3.0 只读分享快照 | done | p1 | self | `.mshare` 自包含包（`share.json` / `world.mworld` / `world.json` / `scenes.json` / `scenes/<sha>.mscene`）；导出当前世界/项目/媒体/场景，独立 IndexedDB 存储与 `?share=` 只读查看；`readOnly` 写守卫、世界面板按钮隐藏、虚拟 origin 场景加载；内置浏览器 `bib` 1280×960 验证 38,404,926 字节 / 1 项目 1 场景 / 2 物件 2 记忆 / 9 节点 7 关联 / 2026 空项目 / 写拦截 / 退出恢复，文件导入通过；`npm test` 21 文件 / 128 测试、`typecheck`、`web:build` 通过 | `web/src/share/`、`web/src/main.ts`、`web/src/editor/editor.ts`、`web/src/world/panel.ts`、`docs/design/M3.0-只读分享快照.md`、`docs/design/M3.0-内置浏览器验证.md` | 2026-12-02 |
<!-- /tier:todos -->

## 文档地图

- 文档入口：`docs/README.md`。
- 待办入口：本文件 `## 待办登记（标准）`。

## 归档惯例

- 最近 5 条变更保留在本文件；更早记录滚入 `docs/handoff-archive-YYYY-MM-DD.md`。
- 归档文件冻结只读，不再追加新决策。

## 当前状态（2026-12-02）

- 产品名：对外暂用 **「忆间」**，仓库/工程代号 **`memory-scape`**。
- 阶段：**M0.1～M0.4 已完成（M0 验收通过），M1.1～M1.5 全部完成（M1 验收通过），M2 全部完成（M2.0～M2.5 通过 M2 验收），M2.6 记忆脑图预览、M2.7a 脑图搜索/年代筛选、M2.7b 标签 LOD/2D 降级与 M3.0 只读分享快照已完成**。
- 分类：Tier 3；工程与文档惯例沿用 Tier 0 产品仓。
- 产品定位：微缩沙盘 + 第一人称记忆空间；3DGS 场景 + 沙盘布景 + 物件热点 + AI 记忆访谈 + 可编辑故事线。
- M1 边界：单场景（一个房间或院子）→ 沙盘布景 → 物件热点 → 进入第一人称做 AI 访谈 → 导出 60 秒混合镜头短片；不做多场景、多人协作、通用编辑器。
- 文档：立项/PRD 已迁入 `docs/prd/PRD.md`；M0/M1 技术设计 v0.8 已落 `docs/design/M0-M1-技术设计.md`，11 条 ADR 均已确认；M1 验收见 `docs/design/M1-验收报告.md`；M2 方案见 `docs/design/M2-多场景与地图.md`；BayJF 只保留 Tier 与产品目录登记。
- M0.1 渲染选型：Spark 2.4.0 为 M1 主库；GaussianSplats3D 0.4.7 保留为对照。证据 `docs/design/M0.1-渲染库对比报告.md` 与 `spikes/m0-1/artifacts/`。
- M0.2 双模式运行：`web/` 原型可加载 `.mscene`（文件夹/zip）、切换沙盘/第一人称、SDF 剖屋、动态分辨率；60 s 沙盘 gate 通过（45.6 FPS / P95 27.5 ms），第一人称 1.0x（1.73M）28.8 FPS / 40.5 ms。
- M1 资产预算：1.2M splats 对照（`playroom-1p2m`）第一人称 59.9 FPS / P95 19.3 ms、沙盘 59.6 / 19.7 ms；M1 锁定约 1.2M splats，`.spz` 只省传输。
- M0.3 编辑与存储：`web/` 支持 4 种物件代理、TransformControls 移动/旋转/缩放、热点草稿（标题/正文/年份/来源）；IndexedDB `memory-scape/projects`（key=`sceneId`）500ms 防抖自动保存，OPFS `memory-scape/media/<sha256>` 内容寻址；20 物件 + 10 条目刷新后计数与变换一致（见 `web/artifacts/report-m03-persistence.json`）。`ADR-0006` 记录基线。
- M0.4 导入导出：`.mproject` zip（project/objects/memories/provenance + 媒体），导入校验 sha256、限当前场景、覆盖本地项目；清空后导入 20/10、20 个变换全一致，刷新仍一致（见 `web/artifacts/report-m04-import-export.json`）。`ADR-0007` 记录格式；M0 验收见 `docs/design/M0-验收报告.md`。
- M1.1 编辑完整：`History<ProjectState>` 100 步撤销/重做；记忆 `draft/confirmed`，确认不改内容；第一人称可点选热点、轻量录入并确认，物件编辑在 API 与 UI 两层拦截。验证 20 物件/10 条全部确认→撤销 9→重做 10→第一人称新增第 11 条并确认→刷新 11 条 confirmed、历史清空（见 `web/artifacts/report-m11-editor.json`；`ADR-0008`）。
- M1.2 AI 访谈：`web/src/interview/` 的 `InterviewProvider` + 固定脚本 Provider；提问上下文只含 `confirmed` 记忆，抽取条目校验 `sourceQuote` 为用户回答的精确子串，确认后以 `user_oral` 入库并保留原话；沙盘与第一人称均可发起。验证 20 物件/10 条已确认→第 11 条确认并保留原话→下一问引用最新确认条目→刷新 11 条→第一人称第 12 条（见 `web/artifacts/report-m12-interview.json`；`ADR-0009`）。
- M1.3 故事规划：`web/src/story/` 从 3–8 条已确认记忆生成 5–7 个镜头、55–65 秒故事线，含沙盘开场/关系桥/收束与第一人称物件镜头；旁白逐句可改，改写回 `draft`，确认后 `ready`。`ProjectState.story?` 随 IndexedDB 与 `.mproject` 持久化；删除被引用记忆/物件会清空故事线。验证 20 物件/10 条已确认→默认选 5 条→6 镜头/60 秒→改第 2 镜头旁白→确认→刷新后状态与文本保持（见 `web/artifacts/report-m13-story.json`；`ADR-0010`）。
- M1.4 短片导出：`web/src/film/` 把已确认故事线渲染为 60 秒 MP4；本机 `say` TTS 逐镜头生成 48kHz 旁白，WebCodecs 编码 H.264/AAC（不支持时 VP9/Opus 回退），`mp4-muxer` 封装 1920×1080/30fps；导出期间隐藏代理/标签/gizmo，最后 2 秒覆盖来源清单并标注 AI 重构。验证 20 物件/10 条已确认→6 镜头/60 秒→UI 导出→真实下载四件套→ffprobe 校验 60.07s、视频+音频流、1920×1080/30fps→视频元素 `readyState=4`（见 `web/artifacts/report-m14-film.json`；`ADR-0011`）。
- M2.0 方案：`WorldManifest` 独立于 `.mscene`，`place.anchor` 做地图锚点，`projectKey` 与 `sceneId` 分离；同一地点可挂 1998/2026 场景变体。M2 先做本地 SVG 示意地图与 A/B 年代切换，不接真实底图；M2.3 已完成相机连续与不兼容回退；真实两年代 3DGS 资产仍待接入，不改数据结构。方案 `docs/design/M2-多场景与地图.md`。
- M2.1 世界模型：`web/src/world/` 提供 `parseWorldManifest()`、范围/重复键/重复年代校验、默认地点、按 projectKey 查找、`worldSceneUrl()` 与 `loadWorldFromUrl()`；样例 `web/public/worlds/shiketang.json` 2 地点 / 1 地点 2 年代。10 个单元测试通过；当前两个年代复用 `playroom-1p2m` 样例资产，仅验证键与切换底座。
- M2.2 地图与切换：`web/src/world/panel.ts` SVG 地图 + 地点/年代 chips + 当前高亮 + 每个 projectKey 的 20/10 计数；`storage/idb.ts` v2 按 `projectKey` 存 `projectRecords` 并迁移 M1 sceneId 记录；`main.ts` 启动读 `/worlds/shiketang.json`，切换前 `editor.flush()`，加载后校验 `sceneId`，`localStorage` 记住地点/年代。`verify:m2-2 pass=true`，截图 `m22-map.png` / `m22-restored.png` / `m22-map-current.png`。
- M2.3 年代对照与相机连续：`web/src/world/camera-compat.ts` 纯函数检查同地点、`coordinateSystem`、`transform`、`bounds` 体积重叠率（≥0.5）与目标点范围；`SceneRuntime.captureCamera()` / `restoreCamera()` 复用 M1.5 `CameraSnapshot`；`loadScene()` 销毁旧场景前捕获、新场景加载后恢复或回退，`WorldPanel` 显示“已保留切换前机位”或具体原因。`verify:m2-3 pass=true`：1998→2026 相机 position Δ 4.26e-14、target/up/fov Δ 0；`transform.scale=2` 时回退默认视角并提示，position Δ 7.11e-15。
- M2.6 记忆脑图预览：`web/src/brain/` 从世界清单全部 `projectKey` 聚合 `ProjectState`，生成 place/era/object/memory/story 五类节点与 place-era / era-object / memory-object / era-memory / era-story / story-memory 六类边；`graph.ts` 用确定性聚类布局，`panel.ts` 用 Three.js 粒子脑壳 + Bloom 呈现，支持悬停邻接、单击记忆卡、双击/按钮下潜并选中物件，重开保留上次选中。`verify:m2-6 pass=true`：2 地点 / 3 年代 / 16 物件 / 12 记忆 / 1 故事线，34 节点 / 38 边，下潜到 `shipai-heleli:heleli-1:1998`。图内编辑与人物节点仍未做；搜索/年代筛选、标签 LOD 与 2D 降级已由 M2.7a/M2.7b 完成；设计见 `docs/design/M2.6-记忆脑图.md`。
- M2.7a 脑图搜索与年代筛选：`web/src/brain/filter.ts` 纯函数 + 13 个单测；多词连续短语优先、四位年份精确、年代筛选（年代节点 + 地点父节点 + 该年代内容）、结果计数、空结果、`Esc`/清除/回到全图、选中隐藏与恢复；`panel.ts` 新增工具栏与 `setFilter`/`clearFilter`，`state()` 暴露 `visibleNodes`/`visibleEdges`/`matches`。内置浏览器 65 节点实测：搜索「记忆 1」命中 4 / 显示 11，2026 显示 32 / 65，叠加命中 2 / 显示 6，空结果 0，重置 65 / 65，下潜回归通过；全程未启动额外 Chrome。
- M1.5 验收：`verify:m1-5` 覆盖 PRD §5 六条，双模式 60.00 FPS / P95 18.3～18.5 ms、场景 36.62 MB、20/10 刷新保持、访谈 `sourceQuote` 精确校验、6 镜头/60 秒 MP4、5 条来源含 1 条 AI 重构；双模式切换 pos/target Δ 0.0000 m，导出后相机 position/target/fov Δ 均为 0。新增 `CameraRig.captureState/restoreState`，修复导出后视角回退与进度条残留；M1 验收报告 `docs/design/M1-验收报告.md`，报告 `web/artifacts/report-m15-acceptance.json`。
- 设计基线：双模式共用 SceneGraph；`.mscene`（不可变场景包）+ `.mproject`（可编辑记忆/故事）；M0 不内置 3DGS 重建；本地优先、AI 只发文本；M1 光照只做外观预设。
- 边界：与 BayJF BJ-07 的 3DGS 视觉入口是两个独立产品，不合并、不共用渲染/资产管线。

## 下一步

1. M3 共享发布：M3.0 只读分享快照已完成；账号/家族空间/协作编辑、云端托管与公开分享 URL 待定，需先定托管与隐私架构。
2. 真实两年代 3DGS 场景包接入：替换 `manifestUrl`/`sceneId`，不改世界数据结构。
3. 记忆脑图人物/标签节点（需先扩数据模型）；短片增强（可选）与真实 LLM 接入仍排后。

## 最近变更

- 2026-12-02：M3.0 只读分享快照完成（MS-29）。新增 `web/src/share/mshare.ts`、`scene-bundle.ts`、`share-store.ts` 与 9 个单测：`.mshare` 内嵌标准 `.mworld`、改写 `world.json` 为 `scenes/<sha>.mscene`、按 SHA-256 去重场景；导出当前世界全部可读项目/媒体/场景，写入独立 IndexedDB `memory-scape-shares` 并用 `?share=<id>` 打开。查看端以虚拟 origin `https://mshare.local/world.json` 加载包内场景，项目由分享包注入；`SceneEditor.readOnly` 拦截物件/记忆/故事/访谈/短片/导入导出写操作并禁用变换手柄，世界面板隐藏 `.mworld` 按钮且选择不写 localStorage，`body.readonly` 隐藏全部编辑区；缺少项目的年代按空项目展示，不回落本地项目。内置浏览器 `bib`（1280×960）实测：38,404,926 字节、1 项目/1 场景/0 媒体，1998 为 2 物件/2 记忆，2026 为 0/0，脑图 9 节点/7 关联，`addObject` 返回 `BLOCKED:只读分享快照不可添加物件`，退出只读恢复本地 2/2；文件导入 0 项目测试包通过。门禁：`npm test` 21 文件 / 128 测试、`npm run typecheck:web`、`npm run web:build` 通过。截图 `web/artifacts/m30-readonly*.png`；设计与验证见 `docs/design/M3.0-只读分享快照.md`、`docs/design/M3.0-内置浏览器验证.md`。下一步 M3.1 账号/云端/协作另行拍板。
- 2026-12-02：owner 决策更新（MS-07/MS-08）。BayJF `src/data/projectCatalog.ts` 的 Tier 3 组已追加 `memory-scape`，公开策略按“对外展示”收口；中文名按“先不管”暂缓，继续使用「忆间」，不再作为 M3 阻塞。M3 第一切片定为只读分享快照，M3.0 已完成。
- 2026-12-02：M2.7b 标签 LOD 与 2D 降级完成（MS-28）。新增 `web/src/brain/lod.ts`（`labelTierForDistance`、`selectLabelNodes`、12/20 标签配额，物件层保留 8 个槽位）与 8 个单测、`flat.ts`（3D x/y 确定性投影）与 4 个单测；`panel.ts` 接入独立标签层（约 100 ms 节流、屏幕边界/矩形碰撞、选中优先）、2D SVG（边/节点、悬停 tooltip、单击出卡、键盘 Enter、双击下潜、邻接边高亮）、`setMode`/`setCameraDistance`、`state()` 的 `mode/labels/labelTier`、WebGL 创建失败与 `webglcontextlost` 自动切 2D；`main.ts` 暴露 `__brain.setMode/setCameraDistance`。按 owner 要求只用豆包工作内置浏览器（`browserId=bib`，本次 1016×811），未启动额外 Chrome：默认 3D 65/65、覆盖标签 0；4.1 记忆层 7–8 个；3.3 物件层 13 个且含物件标签；拉远归零；2D 65 节点/63 边，2026 32/65、叠加「记忆 1」6/65、空结果 0/65，单击/Enter/真实双击与模式/筛选/选中保持均通过；合成 `webglcontextlost` 自动降级。门禁：`npm test` 19 文件 / 119 测试、`npm run typecheck`、`npm run web:build` 通过。截图 `web/artifacts/m27b-bib-*.png`；设计与验证见 `docs/design/M2.7b-标签LOD与2D降级.md`、`docs/design/M2.7b-内置浏览器验证.md`。下一步 M3；M3.0 已完成，见最近变更。
- 2026-12-02：M2.7a 脑图搜索与年代筛选完成（MS-27）。新增 `web/src/brain/filter.ts` 与 13 个单测：多词连续短语优先、四位数字 token 精确匹配 year/era、纯数字 token 只搜节点自身文本并剔除四位年份、不继承地点名数字；`panel.ts` 新增搜索框、年代胶囊、结果计数、空结果、`Esc`/清除/回到全图与选中隐藏/恢复；`state()` 增加 `visibleNodes`/`visibleEdges`/`matches`/`query`/`era`。按 owner 要求只用豆包工作内置浏览器（`browserId=bib`，792×811）验证，未启动额外 Chrome：65 节点默认全图，搜索「记忆 1」命中 4 / 显示 11，2026 显示 32 / 65，叠加命中 2 / 显示 6，空结果 0，重置恢复 65 / 65，下潜选中「盒子 1」并提示「已进入 1998 记忆 1」。截图 `web/artifacts/m27-bib-full.png` / `m27-bib-search.png` / `m27-bib-era.png` / `m27-bib-combined.png`；设计与验证见 `docs/design/M2.7-脑图搜索与筛选.md`、`docs/design/M2.7-内置浏览器验证.md`。门禁：`npm test` 17 文件 / 107 测试通过，`npm run typecheck`、`npm run web:build` 通过。下一步 M2.7b（标签 LOD/2D 降级）或 M3 共享发布。
- 2026-12-02：M2.4/M2.5 完成（MS-25），M2 验收通过。`.mworld` v1 落地 `meta.json` / `world.json` / `projects/<projectKey>/project.json` / `media/<sha256>`，不内嵌 `.mscene`；导出遍历当前世界全部 projectKey，媒体按 sha256 去重；导入只接受同 worldId、同名覆盖、其他保留；世界面板新增导出/导入按钮。`verify:m2-4 pass=true`：归档 6 文件 / 2 项目 / 1 媒体，清空后导入 2 项目 / 40 物件 / 20 记忆 / 1 媒体，1998 与 2026 均恢复 20/10，媒体 sha256 一致。`verify:m2-5 pass=true`：2 地点 / 3 年代、pin 误差 0、两年代 20/10 不串、刷新恢复 1998、相机 position Δ 7.816e-14、连续 10 次切换 heap -1.5 MB / textures 30→30、`.mworld` 回归、断网地图、M2.2/M2.3 回归全部通过；同会话性能基线 26.72 FPS，切换后 26.00 FPS / P95 52.0 ms（10% FPS / 15% P95 容差，相对差异约 2.7%）。修复 Spark `rgbaDisplaceEdits.sdfTexture` 未释放导致的纹理泄漏，以及导入覆盖当前项目后旧 autosave 回写；M2 验收报告 `docs/design/M2-验收报告.md`。
- 2026-12-02：M2.6 记忆脑图预览完成（MS-26）。新增 `web/src/brain/types.ts`、`graph.ts`、`graph.test.ts`、`panel.ts`；从世界清单全部 `projectKey` 聚合 `ProjectState` 生成五类节点与六类语义边，确定性聚类布局 + Three.js 粒子脑壳 + Bloom；单击出记忆卡，双击/按钮复用 `WorldPanel.select()` 下潜并选中物件，重开保留上次选中。`verify:m2-6 pass=true`：2 地点 / 3 年代 / 16 物件 / 12 记忆 / 1 故事线，34 节点 / 38 边，canvas 1029×744，下潜 `projectKey=shipai-heleli:heleli-1:1998` 且选中物件一致；`report-m26-brain.json` 与四张截图落盘。只读，不做图内编辑或人物节点；后续 M2.4/M2.5/M2.7a/M2.7b/M3.0 均已完成。
- 2026-12-02：M2.3 完成（MS-24）。新增 `web/src/world/camera-compat.ts` 同地点相机兼容判断与 7 个单元测试；`SceneRuntime.captureCamera()` / `restoreCamera()` 复用 M1.5 `CameraSnapshot`，`loadScene()` 在销毁旧场景前捕获并在新场景加载后恢复或回退；`WorldPanel` 传 `preserveCamera` 并显示机位保留/回退提示。`verify:m2-3 pass=true`：1998→2026 相机 position Δ 4.26e-14、target/up/fov Δ 0；把 1998 `transform.scale` 改为 2 后回退默认视角，position Δ 7.11e-15，toast 含“两个年代场景变换不一致，已回到该年代默认视角”；`report-m23-era.json` 与三张截图落盘。后续 M2.4 已完成。
- 2026-12-02：M2.2 完成（MS-23）。新增 `web/src/world/panel.ts` SVG 街区图、地点卡/年代 chips、当前高亮与每个 `projectKey` 计数；IndexedDB v2 `projectRecords` 按 `projectKey` 存储并迁移 M1 `sceneId` 记录；`editor.attach()` / `loadScene()` 支持 `projectKey`/`expectedSceneId`，切换前 flush，加载后校验资产 ID；`localStorage` 恢复上次地点/年代。`verify:m2-2 pass=true`：2 地点/3 年代，1998 与 2026 各 20/10 不串，未 flush 直接切换不丢，刷新回 1998；`report-m22-map.json` 与三张截图落盘。下一步 M2.3。
- 2026-12-02：M2.0/M2.1 完成（MS-21/MS-22）。M2 方案定 `WorldManifest` + `place.anchor` + `projectKey`/`sceneId` 分离；M2.1 落 `web/src/world/` 解析器与 10 个测试，样例 `shiketang.json` 含 2 地点 / 1 地点 2 年代。当前两个年代复用 `playroom-1p2m` 样例资产；M2.2 接地图面板与按 projectKey 的场景切换。
- 2026-12-02：M1.5 完成（MS-20）。`verify:m1-5` 覆盖 PRD §5 六条并通过：双模式 60.00 FPS / P95 18.3～18.5 ms、场景 36.62 MB、20/10 刷新保持、访谈 `sourceQuote` 精确校验、6 镜头/60 秒 MP4、5 条来源含 1 条 AI 重构；双模式切换 pos/target Δ 0.0000 m，导出后相机 position/target/fov Δ 均为 0。新增 `CameraRig.captureState/restoreState` 精确恢复导出前视角，修复导出完成后的进度条残留与页面 M1.3 标题；M1 验收报告落盘，M1 完成。
- 2026-12-02：M1.4 完成（MS-19）。新增本机 TTS 服务（`say` + `ffmpeg`，逐镜头对齐时长与缓存）、`web/src/film/` 旁白音轨/编码器协商/逐帧 MP4/来源片尾/短片工作台；`SceneRuntime` 增加电影渲染接口，`SceneEditor.setFilmMode` 隐藏代理、标签与 gizmo。`verify:m1-4` `pass=true`：20/10 已确认→6 镜头/60 秒→UI 导出→真实下载 MP4 + film.json + provenance.json + 封面→ffprobe 60.07s / H.264+AAC / 1920×1080/30fps / 音频流存在→视频元素 `readyState=4`；`ADR-0011` 落盘。M1.4 不接真实 LLM、不加版权音乐、不做 4K。
- 2026-12-02：M1.3 完成（MS-18）。新增 `web/src/story/` 确定性规划器、校验、上下文与故事工作台；从 3–8 条已确认记忆生成 5–7 镜头 / 55–65 秒故事线，含沙盘与第一人称；旁白逐句可改，改写回 `draft`，确认后 `ready`；`ProjectState.story?` 随 IndexedDB 与 `.mproject` 持久化，删除被引用记忆/物件会清空故事线。`verify:m1-3` `pass=true`：20/10 已确认→选 5 条→6 镜头/60 秒→改第 2 镜头旁白→确认→刷新保持；`ADR-0010` 落盘。M1.3 不含 TTS、视频渲染与 MP4 导出。
- 2026-12-02：M1.2 完成（MS-17）。新增 `InterviewProvider` 与固定脚本 Provider，访谈上下文只取已确认记忆；抽取条目强制 `sourceQuote` 为回答精确子串，草稿预览可编辑，确认后以 `user_oral` 入库；`sourceQuote` 进入记忆模型、IndexedDB 与 `.mproject`，热点面板展示「来源原话」。`verify:m1-2` `pass=true`：20/10 已确认→第 11 条确认并保留原话→下一问引用最新条目→刷新 11 条→第一人称第 12 条；`ADR-0009` 落盘。真实 LLM Provider 仅预留接口，M1.2 未接外部模型。
- 2026-12-02：M1.1 完成（MS-16）。新增 `History<ProjectState>` 100 步快照栈，物件/记忆/确认/媒体/清空均入栈；记忆状态 `draft/confirmed` 与面板「确认/退回草稿」；第一人称热点查看与轻量录入，物件编辑在 API/UI 双层拦截。`verify:m1-1` `pass=true`：20/10 全部确认→撤销 9→重做 10→第一人称新增第 11 条并确认→物件编辑抛错→刷新 11 条 confirmed、历史清空；`ADR-0008` 落盘。
- 2026-12-02：M0.4 完成（MS-15）。`.mproject` zip 导出/导入落地：project/objects/memories/provenance + `media/<sha256>`；导入重算哈希、限当前 sceneId、覆盖本地项目；清空后导入 20 物件/10 条目，20 个变换全一致，刷新仍一致；M0 验收报告与 `ADR-0007` 落盘。
- 2026-12-02：M0.3 完成（MS-14）。`web/` 新增 4 种物件代理、TransformControls 变换、热点草稿；IndexedDB（key=`sceneId`）500 ms 防抖自动保存 + OPFS `media/<sha256>` 内容寻址；`verify:m0-3` 验证 20 物件 / 10 条目刷新后计数与变换一致、1 个媒体资产内容寻址通过；`ADR-0006` 记录基线。
- 2026-12-02：MS-13 完成。1.2M splats 确定性降采样对照通过：第一人称 59.9 FPS / P95 19.3 ms、沙盘 59.6 / 19.7 ms；M1 资产预算锁定约 1.2M。
- 2026-12-02：M0.2 完成（MS-12）。`web/` Vite 原型实现 `.mscene`/文件夹加载、沙盘/第一人称相机 rig、SDF 剖屋、动态分辨率与 HUD；60 s 沙盘 gate 通过（45.6 FPS / P95 27.5 ms，空间漂移 0.0000 m）；第一人称 1.0x 28.8 FPS / 40.5 ms 未达标，登记 MS-13。
- 2026-12-02：M0.1 完成（MS-11）。同一 `playroom-7k` 样本对比 Spark 2.4.0 与 GaussianSplats3D 0.4.7；Spark 因实时 SDF 剖屋、低内存与低加载成本选为 M1 主库；`ADR-0003` 更新为 accepted（附 M0.2 性能 gate）；新增 `docs/design/M0.1-渲染库对比报告.md` 与 `spikes/m0-1/`。
- 2026-12-02：M0.1 工程细节修正。GS3D GPU 排序路径黑屏（`instanceCount=0`），改用 CPU/WASM 排序；统一第一人称相机世界姿态，消除 90° 侧倾；`measure.mjs` 修正剖屋拍摄顺序并新增固定相机基准。
- 2026-12-01：双模式定稿（MS-10）。owner 确认沙盘 + 第一人称共用 SceneGraph；新增 `ADR-0005`；PRD 产品形态、核心闭环与验收（六条）同步更新。
- 2026-12-01：M0/M1 技术设计 v0.1 与 ADR 草案（MS-09）。新增 `docs/design/M0-M1-技术设计.md`，登记 ADR-0001～0004；设计明确 M0 不内置重建、`.mscene`/`.mproject` 分层、本地优先、WebGL2 基线与 60 秒导出路径。
- 2026-12-01：建仓与骨架完成（MS-01）。按 Tier 0 产品惯例建立 TypeScript/ESM/Node 22 工程、CI、验证门、AGENTS 与 handoff；产品名称暂用「忆间」，仓库代号 `memory-scape`。
- 2026-12-01：立项文档迁入（MS-03）。原 BayJF `docs/tier3/Tier3-记忆可视化-立项-2026-11-30.md` 迁为 `docs/prd/PRD.md`，后续产品文档在本仓维护。
