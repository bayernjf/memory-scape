# memory-scape

记忆可视化产品，对外名暂用 **「忆间」**，仓库与工程代号为 `memory-scape`。

## 定位

把回忆搭成可以摆在桌上、也可以走进去的空间：

- 用 3DGS 重建老房子、老教室、老街等场景；
- 沙盘模式下像微缩模型一样摆放物件、切换年代与光照预设；
- 从沙盘点选位置进入第一人称，走进这段记忆；
- 物件作为记忆热点，挂文字、照片、录音、气味/声音描述；
- AI 以“共同回忆者”身份访谈，整理结构化记忆条目；
- 生成可逐句修改的故事线、旁白与 60 秒回忆短片。

分类：**Tier 3（低频维护）**，工程与文档惯例沿用 Tier 0 产品仓。

## 状态

- 已建仓：本地骨架 + AGENTS/README/handoff + TypeScript/CI + 文档目录。
- **M0.1～M0.4 已完成（M0 验收通过）**；**M1.1～M1.5 已完成（M1 验收通过）**；**M2.0～M2.7b 已完成（M2 验收通过）**；**M3.0 只读分享快照已完成**。当前完成产品立项、工程骨架、M0/M1 技术设计、渲染库选型、双模式运行时原型、沙盘编辑与本地持久化、`.mproject` 导出/导入、撤销/重做与记忆确认闭环、“提问 → 回答 → 结构化条目确认入库”的访谈链路、“已确认记忆 → 5–7 镜头故事线 → 逐句改旁白 → 草稿/确认”的故事工作台、“故事线 → 60 秒 MP4（旁白 + 来源片尾）”的短片导出、本地 SVG 街区图 + `projectKey` 多场景切换 + 同地点年代 A/B 机位连续、只读 3D 记忆脑图（搜索/年代筛选/标签 LOD/2D 降级），以及 `.mshare` 自包含只读分享。
- 技术设计：`docs/design/M0-M1-技术设计.md`（v0.8 基线；11 条 ADR，`ADR-0003` 已选 Spark 2.4.0，`ADR-0006` 固定 M0.3 编辑与本地存储，`ADR-0007` 固定 `.mproject` 格式，`ADR-0008` 固定 M1.1 历史/确认基线，`ADR-0009` 固定 M1.2 固定脚本 Provider 与来源原话校验，`ADR-0010` 固定 M1.3 确定性分镜与草稿/确认，`ADR-0011` 固定 M1.4 本机 TTS + WebCodecs MP4 与来源片尾）。
- M0.1 对比：`docs/design/M0.1-渲染库对比报告.md`；工程与证据在 `spikes/m0-1/`。
- M0.2 运行：`docs/design/M0.2-双模式运行时报告.md`；原型在 `web/`，第一人称 1.0x 风险已由 1.2M splats 对照关闭。
- M0.3 编辑与存储：`web/src/editor/`、`web/src/storage/`；出口验证 `npm run verify:m0-3`（20 物件 / 10 条目刷新不丢）。
- M0.4 导入导出与验收：`web/src/storage/mproject.ts`；出口验证 `npm run verify:m0-4`（归档往返 20/10、全量变换与媒体一致）。验收结论见 `docs/design/M0-验收报告.md`。
- M1.1 编辑完整：`web/src/editor/history.ts` 提供 100 步撤销/重做，记忆支持 `draft/confirmed` 确认状态；第一人称可查看热点与轻量录入，物件编辑在 API 与 UI 两层拦截。出口验证 `npm run verify:m1-1`（10 条确认、撤销/重做、11 条刷新保持）。
- M1.2 AI 访谈：`web/src/interview/` 提供 `InterviewProvider` 接口与固定脚本实现；上下文只取已确认记忆，抽取条目必须带用户回答的精确 `sourceQuote`，确认后才以 `user_oral` 入库。沙盘与第一人称均可发起。出口验证 `npm run verify:m1-2`（11 条确认、原话精确保留、刷新与第一人称复验）。真实 LLM Provider 接口已预留，M1.2 验收不依赖外部模型。
- M1.3 故事规划：`web/src/story/` 从 3–8 条已确认记忆生成 5–7 个镜头、55–65 秒的故事线，至少一个沙盘 + 一个第一人称；旁白逐句可改，改写回 `draft`，确认后 `ready`。故事只存 `memoryRefs`，不复制记忆正文；删除被引用记忆/物件会清空故事线。出口验证 `npm run verify:m1-3`（6 镜头 / 60 秒 / 改写旁白 / 刷新保持）。
- M1.4 短片导出：`web/src/film/` 把已确认故事线渲染为 60 秒 MP4；本机 `say` TTS 逐镜头生成 48kHz 旁白，WebCodecs + `mp4-muxer` 输出 H.264/AAC（不支持时 VP9/Opus 回退），1920×1080/30fps；导出期间隐藏编辑器代理/标签/gizmo，最后 2 秒覆盖来源清单并标注 AI 重构。导出 `film.mp4`、`film.json`、`provenance.json`、封面。出口验证 `npm run verify:m1-4`（60.07 秒 / 视频+音频流 / 1920×1080/30fps / 四个下载入口 / `readyState=4`）。
- M1.5 验收：`npm run verify:m1-5` 覆盖 PRD §5 六条；双模式 60.00 FPS / P95 18.3～18.5 ms，20/10 刷新保持，访谈原话精确校验，6 镜头 / 60 秒 MP4，5 条来源含 1 条 AI 重构，双模式切换与导出后相机姿态误差均为 0。验收结论见 `docs/design/M1-验收报告.md`。
- M2 多场景与地图：`docs/design/M2-多场景与地图.md` 定下 `WorldManifest` + `place.anchor` + `projectKey`/`sceneId` 分离；M2.1 已落 `web/src/world/` 解析器、10 个测试和 `web/public/worlds/shiketang.json` 样例（2 地点 / 1 地点 2 年代）；M2.2 已落 SVG 地图面板、地点/年代切换、按 `projectKey` 独立存储与刷新恢复；M2.3 已落同地点相机兼容判断、机位恢复与失败回退，`verify:m2-2` / `verify:m2-3 pass=true`。
- M2.4/M2.5 世界归档与 M2 验收：`web/src/storage/mworld.ts` 定义 `.mworld` v1（`meta.json` / `world.json` / `projects/<projectKey>/project.json` / `media/<sha256>`），支持同 worldId 导入、按 `projectKey` 覆盖与媒体去重；`verify:m2-4` 与 `verify:m2-5` 通过，M2 八条验收见 `docs/design/M2-验收报告.md`。
- M2.6 记忆脑图预览：`docs/design/M2.6-记忆脑图.md`；`web/src/brain/` 把世界内全部 `projectKey` 聚合为 place/era/object/memory/story 五类节点与六类语义边，确定性聚类布局 + 粒子脑壳 + Bloom + 悬停邻接 + 单击记忆卡 + 双击下潜；`verify:m2-6 pass=true`（34 节点 / 38 边 / 重开保留选中）。
- M2.7a/M2.7b 脑图增强：`docs/design/M2.7-脑图搜索与筛选.md`、`M2.7b-标签LOD与2D降级.md`；新增搜索与年代筛选、结果计数、空结果、标签 LOD（记忆/物件分层、12/20 配额、屏幕碰撞）与 SVG 2D 降级（模式/筛选/选中保持、WebGL 失败回退）；内置浏览器 `bib` 实测 65 节点/63 边、搜索 4/11、2026 32/65、叠加 6/65、2D 0/65 空结果均通过。
- M3.0 只读分享快照：`docs/design/M3.0-只读分享快照.md`；新增 `.mshare` 自包含包（内嵌 `.mworld` + 内容寻址 `.mscene` 场景）、独立 IndexedDB `memory-scape-shares`、`?share=` 只读查看、`readOnly` 写守卫、只读世界面板与脑图；内置浏览器 `bib` 1280×960 验证导出/打开/年代切换/写拦截/退出与文件导入，门禁 21 文件 / 128 测试通过。
- 产品文档唯一事实源：`docs/prd/PRD.md`；活跃待办：`handoff.md`。
- BayJF 仓库只保留 Tier/产品目录登记，不再承载本产品文档。

## M1 边界

单场景双模式记忆闭环：

1. 一个真实房间的 3DGS 场景，Web 端沙盘 + 第一人称双模式；
2. 沙盘摆放 ≥20 个物件、挂 ≥10 条记忆条目，两模式共享坐标与锚点；
3. AI 基于已有条目完成一轮“提问 → 回答 → 结构化条目”；
4. 一键生成 60 秒短片（旁白 + 镜头路径 + 老照片），含沙盘/第一人称混合镜头，可编辑后重生成；
5. 所有生成内容标记来源：`真实素材` / `AI 重构` / `用户口述` / `系统生成`；
6. 沙盘 ↔ 第一人称切换空间一致，退出回原沙盘视角。

不做多场景、多人协作与通用编辑器，这些留到 M2/M3。

## 边界

- 与 BayJF 网站的 3DGS 产品矩阵视觉入口（BJ-07）是**两个独立产品**：同技术、不合并、不共用渲染/资产管线。
- 3DGS 只负责“场景长什么样”的实时视觉，不承担物理与因果；叙事交给 LLM，地图锚点交给地图服务。
- AI 补全的细节必须显式标注，不能伪装成真实记忆。
- 家庭影像、住址、亲人声音默认私有；云端只存加密产物，不做训练语料。

## 文档

- `docs/prd/PRD.md`：产品立项 / PRD，当前唯一产品定义源。
- `docs/design/`：架构、M0/M1 设计与实现方案；当前为 `M0-M1-技术设计.md`、`M0.1-渲染库对比报告.md`、`M0.2-双模式运行时报告.md`。
- `docs/decisions/`：ADR，索引见 `docs/decisions/README.md`。
- `docs/iteration/`：按日期的开发过程与里程碑记录。
- `docs/references/`：外部研究与借鉴点。
- `materials/zh`、`materials/en`：个人素材，Git 不追踪。
- `handoff.md`：唯一活跃待办入口。

## 开发

```bash
npm ci
npm run typecheck
npm test
npm run build
```

Web 原型：

```bash
npm run scene:fetch   # 首次拉取本地样本
npm run web:dev       # http://127.0.0.1:5175/
npm run web:build
npm run typecheck:web
npm run measure:m0-2  # 60 s 基准
npm run verify:m0-3   # 编辑器 + IndexedDB/OPFS 持久化端到端验证
npm run verify:m0-4   # .mproject 导出/导入端到端验证
npm run verify:m1-1   # 撤销/重做、记忆确认、第一人称录入端到端验证
npm run verify:m1-2   # 访谈提问/回答/来源引用/确认入库端到端验证
```

验证门：`npm run typecheck && npm test && npm run build`；Web 相关改动追加
`npm run typecheck:web && npm run web:build`。

M0.1 对比工程独立在 `spikes/m0-1`，不进入主产品包；复现命令见 `spikes/m0-1/README.md`。M0.2～M0.4 原型在 `web/`，说明见 `web/README.md`。

## 仓库

- 本地：`/Users/jiangfeng/000mycodes/memory-scape`
- GitHub：`bayernjf/memory-scape`（public）
- 默认分支 `main`，工作分支 `dev`。
