# memory-scape web prototype

M0.2～M1.5 原型。基于 Spark 2.4.0 + Three.js，验证一个 `.mscene` 房间在沙盘与第一人称之间稳定切换、60 秒性能基准、沙盘内物件编辑、本地持久化与 `.mproject` 导入导出、撤销/重做与记忆确认，“提问 → 回答 → 结构化条目”的访谈闭环，“已确认记忆 → 5–7 镜头故事线 → 逐句改旁白 → 草稿/确认”的故事工作台，以及“故事线 → 60 秒 MP4（本机旁白 + 来源片尾）”的短片导出。

## 快速开始

```bash
npm ci
npm run scene:fetch   # 首次：复制本机样本到 public/scenes/playroom/splats/
npm run web:dev       # 默认 http://127.0.0.1:5175/，同时启动 TTS 5197
```

若 5175 被占用，Vite 会自动递增端口，以终端输出为准。

默认加载 `public/scenes/playroom/scene.json`（文件夹模式）。也可在地址栏指定 `.mscene`：

```text
http://127.0.0.1:5175/?scene=/scenes/playroom.mscene
```

页面左上角 **场景包** 支持选择 `.mscene` / `.zip` 文件，或把文件拖到视口。

## 场景包

文件夹结构：

```text
playroom/
  scene.json
  splats/playroom-7k.splat   # 本地样本，Git 忽略
```

`.mscene` 是 zip 容器，根目录包含 `scene.json` 与 `splats/`；打包：

```bash
npm run scene:pack
```

从大样本做确定性等距降采样（M1 预算对照用）：

```bash
npm run scene:downsample -- \
  --input public/scenes/playroom/splats/playroom-7k.splat \
  --output public/scenes/playroom-1p2m/splats/playroom-1p2m.splat \
  --count 1200000
```

`playroom-1p2m/scene.json` 是 1.2M splats 对照场景；二进制样本由上述命令本地生成。

`scene.json` 关键字段：

| 字段 | 说明 |
|---|---|
| `sceneId` / `title` | 场景标识与展示名 |
| `coordinateSystem.up` | 样本坐标约定，当前为 `-Y` |
| `bounds` | 场景 AABB，用于沙盘构图与第一人称活动限制 |
| `diorama` | 沙盘相机 `position` / `target` / `up` / `fov`，以及底座开关 |
| `spawns` | 第一人称落点，含 `yawDeg` / `rollDeg` / `eyeHeight` |
| `splats.asset` | 默认 splat 资产，相对 `scene.json` |
| `splats.lod` | 预留的多级资产声明；当前样本只带单层 |
| `cutaway.boxes` | SDF 剖屋盒，坐标为世界坐标；`halfExtents` 为半尺寸 |

加载器会校验必填字段、asset 路径穿越、bounds 与 spawns 关系、cutaway 盒数量，并把 zip 内资产转成 Blob URL。

## 运行时能力

- **双模式**：沙盘 OrbitControls；第一人称 spawn、WASD/拖拽、bounds 限制；切换时保存/恢复沙盘相机，空间一致性检查输出 position/target 漂移。
- **SDF 剖屋**：`SplatEdit` + `SplatEditSdf` 按 `cutaway.boxes` 生成；沙盘默认开启，第一人称自动关闭。
- **动态画质**：`QualityController` 用滚动 P95 调分辨率；`Auto` 会在 P95 连续超过 35 ms 时降档，连续 4 s 低于 24 ms 时升档；也可手动选 1.0/0.85/0.7/0.5。
- **性能 HUD**：FPS、滚动 P95、模式、分辨率、画质、剖屋状态、Heap、load/first-frame/splats。
- **基准**：60 s 沙盘固定、60 s 沙盘环绕、60 s 第一人称固定；生成 JSON 与 `summary-m02.json`。

## 编辑与本地存储（M0.3）

- **物件代理**：盒子 / 圆柱 / 平面 / 球体四种低模，带名称标签；沙盘点选或面板添加，支持移动、旋转 Y、统一缩放，`Esc` 取消选择。
- **热点草稿**：每个物件可挂多条记忆草稿（标题、正文、年份、来源标签）；新建默认 `draft` + `user_oral`，支持编辑与删除。
- **自动保存**：所有编辑进入 500 ms 防抖队列，写入 IndexedDB 数据库 `memory-scape` 的对象仓 `projects`，主键 `sceneId`；面板显示 `idle/pending/saving/saved/error`。
- **媒体**：图片等文件写入 OPFS `memory-scape/media/<sha256>`，元数据存同名 `.json`；同一内容只占一份，条目只保存 `sha256/mime/bytes/name` 引用。
- **刷新恢复**：重载同一 `?scene=` 后自动读回项目；IndexedDB 不可用时退化为内存仓，媒体入口禁用，结构化编辑仍可用。
- **坐标系**：`playroom` 系列 manifest 为 `up: "-Y"`，代理落地与标签偏移按 -Y 朝上换算，避免悬空/埋地。

端到端验证（自起 5191 端口 Vite + 本机 Chrome，非 headless）：

```bash
npm run verify:m0-3
```

产物：`web/artifacts/report-m03-persistence.json`、`m03-editor.png`、`m03-first-person.png`。判据为 20 物件 / 10 条目刷新后计数一致、探针物件变换误差为 0、1 个媒体资产按 sha256 落盘。

## 导入导出（M0.4）

- **导出**：面板「导出 .mproject」把当前项目打成 zip，含 `project.json`、`objects.json`、`memories.json`、`provenance.json` 与 `media/<sha256>`（外加 `.json` 元数据）；不内嵌 `.mscene`，归档仅几 KB 起。
- **导入**：选 `.mproject` 后校验 schema 0.1.x、sceneId 必须与当前场景一致、媒体逐字节重算 sha256；通过后写入 OPFS 并覆盖本地项目，立即落盘。
- **边界**：不做 merge、不做多项目、不携带场景包；媒体孤儿不自动清理。

端到端验证（自起 5193 端口 Vite + 本机 Chrome）：

```bash
npm run verify:m0-4
```

判据：清空后导入 20 物件 / 10 条目、20 个变换全部一致、媒体 sha256 匹配、刷新后仍一致。报告 `web/artifacts/report-m04-import-export.json`，截图 `m04-export-panel.png`、`m04-restored.png`。

## 编辑完整（M1.1）

- **撤销/重做**：`History<ProjectState>` 快照栈，容量 100 步（≥50）；添加/删除/修改物件、添加/编辑/删除记忆、确认状态、附加媒体、gizmo 拖拽、清空项目均入栈。按钮与 `Cmd/Ctrl+Z`、`Shift+Cmd/Ctrl+Z`、`Ctrl+Y` 均可触发；输入框内不拦截系统撤销。
- **记忆确认**：每条记忆有 `draft / confirmed` 状态；热点面板可「确认这条记忆」/「退回草稿」，列表用绿色「已确认」标记，面板显示「N 条记忆 · 已确认 M」。确认只改状态与更新时间，不改内容与来源。
- **第一人称热点**：第一人称可点选物件查看记忆、追加草稿并确认；物件表单、添加物件与变换按钮全部禁用，编辑器 API 同时抛错，避免脚本绕过。
- **持久化**：历史不落盘，刷新后从当前项目状态重新开始；`status` 随项目进入 IndexedDB 与 `.mproject`。

端到端验证（自起 5194 端口 Vite + 本机 Chrome）：

```bash
npm run verify:m1-1
```

判据：20 物件 / 10 条记忆全部确认 → 撤销变 9、重做回 10 → 第一人称新增第 11 条并确认 → 物件编辑被拦截 → 两次撤销/重做 → 刷新后 11 条且全部 confirmed、历史清空。报告 `web/artifacts/report-m11-editor.json`，截图 `m11-history.png`、`m11-first-person.png`、`m11-diorama.png`。

## AI 访谈（M1.2）

- **发起**：沙盘或第一人称选中一个物件，点「记忆访谈 · M1.2」的「开始访谈」；第一人称仍只读布景，访谈只写记忆。
- **Provider**：`InterviewProvider` 接口 + `fixedScriptProvider`（`fixed-script`）固定脚本实现；M1.2 验收不调用外部模型，真实 LLM Provider 只需实现同一接口。上下文 `buildInterviewContext()` 只收集 `status === "confirmed"` 的记忆，草稿不会进入提问上下文。
- **提问**：开场先问物件；后续围绕已确认记忆的细节、人物、时间、变化与一句话总结；确认新条目后，下一问优先引用该物件最新一条已确认记忆。
- **抽取与来源**：草稿含 `title/body/year/timeLabel/sourceQuote/confidence`；`sourceQuote` 必须是用户本轮回答的精确子串，否则整批拒绝，自定义 Provider 失败时回退固定脚本。访谈条目的 `provenance` 固定 `user_oral`。
- **确认入库**：抽取结果先作为可编辑草稿预览，用户确认后才写入项目并置为 `confirmed`；`confidence < 0.6` 标记「需核对」，不阻止用户确认。
- **持久化与展示**：`MemoryEntry.sourceQuote` 为可选字段，随 IndexedDB 与 `.mproject` 保存；旧项目兼容。热点面板选中带原话的条目时显示「来源原话」，列表标记「有原话」。

端到端验证（自起 5195 端口 Vite + 本机 Chrome）：

```bash
npm run verify:m1-2
```

判据：播种 20 物件 / 10 条已确认记忆 → 固定脚本提问 → 回答后草稿 `sourceQuote` 与回答完全一致、年份 1998、确认前不写入 → 确认后第 11 条为 `confirmed` / `user_oral` / 原话保留 → 下一问引用最新确认条目 → 面板「来源原话」一致 → 刷新后 11 条仍确认 → 第一人称再发起并确认第 12 条。报告 `web/artifacts/report-m12-interview.json`，截图 `m12-interview.png`、`m12-confirmed.png`、`m12-source-quote.png`、`m12-first-person.png`。

当前边界：M1.5 已完成，M1 验收通过；短片导出依赖本机 macOS `say` 与 `ffmpeg`，只在本机 Chrome（headed）验收 H.264/AAC；无 H.264 时回退 VP9/Opus，尚未做 MediaRecorder/WebM 与 FFmpeg 服务端兜底。M1.2 的固定脚本是验收路径，真实模型接入、多轮追问策略与跨物件访谈留到后续；第一人称下仍可撤销此前沙盘物件变更（撤销是恢复历史，不是新增编辑）。

## 故事规划（M1.3）

- **入口**：左侧「故事线 · M1.3」→「打开故事工作台」。只列出 `status === "confirmed"` 的记忆，默认选中前 5 条，单次 3–8 条。
- **生成**：目标时长默认 60 秒（55–65）；确定性规划器按物件分组，生成 5–7 个镜头：沙盘开场 → 第一人称物件组 → 沙盘关系桥 → 沙盘收束。至少包含一个沙盘镜头和一个第一人称镜头。
- **镜头**：沙盘镜头使用 manifest 的 `diorama.camera`；第一人称镜头从最近 `firstPerson.spawns` 出发，朝物件移动 18%，并对场景 bounds 做 clamp。镜头路径由模板生成，不由模型自由编坐标。
- **旁白**：第一人称旁白优先引用记忆 `sourceQuote`，没有则用 body/title；组内出现 `ai_reconstructed` 时标 `ai_reconstructed`，否则标 `user_oral`；开场/关系桥/收束标 `system_generated`。每条旁白可逐句改写，改写只改故事，不改原记忆。
- **草稿/确认**：生成后为 `draft`；改写旁白会回到 `draft`；点「确认故事线」通过 `validateStoryPlan` 后置 `ready`。校验包含 5–7 镜头、55–65 秒、双模式、镜头 index、时长、相机时间单调、fov、引用非空且不重复、旁白字数预算、sourceRefs 必须落在 memoryRefs 内。
- **持久化与失效清理**：`ProjectState.story?` 随 IndexedDB 与 `.mproject` 的 `project.json` 保存；旧项目无 story 仍可解析。删除被故事引用的记忆/物件，或把被引用记忆退回 `draft`，会清空故事线，避免悬空引用。

端到端验证（自起 5196 端口 Vite + 本机 Chrome）：

```bash
npm run verify:m1-3
```

判据：播种 20 物件 / 10 条已确认记忆 → 默认选中 5 条 → 生成 6 镜头 / 60 秒 / 含沙盘与第一人称 → 改写第 2 镜头旁白后回 `draft` 且原记忆正文不变 → 确认后 `ready` → 刷新后镜头数、总时长、状态与改写文本保持。报告 `web/artifacts/report-m13-story.json`，截图 `m13-story.png`、`m13-confirmed.png`、`m13-restored.png`。

## 短片导出（M1.4）

- **入口**：确认故事线后，左侧「短片导出 · M1.4」→「打开短片工作台」。检查故事线 `ready`、55–65 秒、至少一个沙盘 + 一个第一人称、来源可追溯。
- **旁白**：`web/scripts/tts-server.mjs` 用 macOS `say -v Tingting` 逐镜头合成，`ffmpeg` 转 48kHz 单声道 WAV，按镜头时长做 `atempo/apad/atrim`；缓存键含文本、音色、语速、目标时长。
- **渲染**：`SceneRuntime` 停实时循环并固定 1920×1080；按故事相机关键帧逐帧渲染；`SceneEditor.setFilmMode` 隐藏代理、标签、选中轮廓与 gizmo。
- **编码**：WebCodecs `VideoEncoder`/`AudioEncoder` + `mp4-muxer`；优先 H.264/AAC，失败回退 VP9/Opus；30fps，M1 不做 4K。
- **导出物**：`film.mp4`、`film.json`、`provenance.json`、封面 PNG；片尾最后 2 秒覆盖来源清单，`AI 重构` 可见。
- **验证**：`npm run verify:m1-4` 自起 Vite 5198 + TTS 5197，播种 20 物件 / 10 条已确认记忆，生成 6 镜头 / 60 秒故事线，点击 UI 导出并真实下载四个文件；ffprobe 校验时长 55–65 秒、视频流、音频流、1920×1080/30fps，视频元素 `readyState=4`。报告 `web/artifacts/report-m14-film.json`。

## M1 验收（M1.5）

`npm run verify:m1-5` 自起 Vite 5193 + TTS 5197，按 PRD §5 六条跑一轮完整闭环：

- 双模式 30 秒基准：沙盘 60.00 FPS / P95 18.5 ms，第一人称 60.00 FPS / P95 18.3 ms；场景 36.62 MB。
- 20 物件 / 10 条已确认记忆刷新后仍为 20/10/10。
- 访谈一轮 `sourceQuote` 精确校验、确认入库；故事 6 镜头 / 60 秒 / `ready`。
- 短片 60 秒、6 镜头、5 条来源（含 1 条 AI 重构）、`readyState=4`；四个下载文件名固定。
- 双模式切换 pos/target Δ 0.0000 m；导出前后相机 position/target/fov Δ 均为 0。

验收报告 `docs/design/M1-验收报告.md`，机器报告 `web/artifacts/report-m15-acceptance.json`。

## M2 多场景底座与脑图（M2.2/M2.3/M2.6）

- `web/src/world/`：`WorldManifest` 解析/校验/查询；`place.anchor` 地图锚点，`projectKey` 与 `sceneId` 分离。
- 样例 `public/worlds/shiketang.json`：2 地点、`heleli-1` 1998/2026 两个年代；当前复用 `playroom-1p2m` 资产，只验证世界模型与切换。
- `web/src/world/panel.ts`：SVG 街区图、地点/年代 chips、当前高亮、每个 `projectKey` 的物件/记忆计数。
- `web/src/storage/idb.ts`：IndexedDB v2 `projectRecords` 按 `projectKey` 存储；升级时迁移 M1 `sceneId` 记录。
- `web/src/world/camera-compat.ts`：同地点相机兼容判断；`coordinateSystem`/`transform` 严格一致、`bounds` 体积重叠率 ≥0.5、沙盘 target/第一人称 position 在目标场景内才恢复。
- `web/src/runtime/runtime.ts`：`captureCamera()` / `restoreCamera()` 复用 M1.5 `CameraSnapshot`；`main.ts` 在销毁旧场景前捕获，新场景加载后恢复或回退。
- 单元测试：`npx vitest run web/src/world/world.test.ts web/src/world/panel.test.ts web/src/world/camera-compat.test.ts`（21 个）。
- `web/src/brain/`：只读记忆脑图；从世界清单里的全部 `projectKey` 聚合 `ProjectState`，生成 place/era/object/memory/story 节点与语义边；`graph.ts` 确定性聚类布局，`panel.ts` 负责 Three.js 粒子脑壳、Bloom、悬停邻接、记忆卡与下潜。
- 脑图入口在左侧「世界 · M2.6」区域；地图仍是空间入口，脑图是第二入口。下潜复用 `WorldPanel.select(placeId, era)` + `editor.select(objectId)`，不新增另一套场景加载链。
- 端到端：`npm run verify:m2-2`（Vite 5194，20/10 两年代隔离、切换 flush、刷新恢复）；`npm run verify:m2-3`（Vite 5195，同地点机位连续与 transform 不兼容回退）；`npm run verify:m2-6`（Vite 5196，34 节点/38 边、单击出卡、双击下潜、重开保留选中）。
- 下一步 M2.4：`.mworld` 世界归档导出/导入与媒体去重；M2.5 做 M2 验收。

## 性能预算对照

`playroom-1p2m` 用 1.2M splats 验证第一人称预算，60 s 固定相机（1080p、1.0x、自适应关）：

| 场景 | 平均 FPS | P95 |
|---|---:|---:|
| 沙盘固定 | 59.6 | 19.7 ms |
| 第一人称固定 | 59.9 | 19.3 ms |

详见 `docs/design/M0.2-双模式运行时报告.md` §3.3。

## M0.2 基准

```bash
npm run measure:m0-2
```

脚本自行启动 Vite `5190`，用 1920×1080 加载 `.mscene`，先跑 60 s 沙盘固定、再跑 60 s 沙盘环绕、最后跑 60 s 第一人称固定，保存：

- `artifacts/report-m02-diorama-fixed.json`
- `artifacts/report-m02-diorama-orbit.json`
- `artifacts/report-m02-first-person-fixed.json`
- `artifacts/summary-m02.json`
- 截图 `artifacts/m02-*.png`

设置 `M02_URL` 可复用已运行的 Vite，不再自启动。

正式结果与 gate 说明见 `docs/design/M0.2-双模式运行时报告.md`。

## 目录

```text
web/
  index.html
  src/main.ts              # UI 绑定、场景导入、模式/画质/基准入口
  src/interview/           # 访谈 Provider、固定脚本、来源校验与弹窗
  src/story/               # 故事类型、确定性规划器、校验、上下文与工作台
  src/film/                # TTS 音轨、编码器协商、逐帧 MP4、来源片尾与短片工作台
  src/world/               # WorldManifest、地点/年代/地图锚点与场景引用
  src/runtime/scene.ts     # manifest 校验、文件夹/zip 加载
  src/runtime/camera.ts    # 沙盘 OrbitControls + 第一人称 rig
  src/runtime/runtime.ts   # SparkRenderer/SplatMesh、剖屋、benchmark
  src/runtime/quality.ts   # P95 驱动的动态分辨率
  src/runtime/metrics.ts   # 帧统计、滚动 P95、长帧、Heap
  scripts/                 # 样本、打包、基准
  public/scenes/           # scene.json；splat/.mscene 本地忽略
  artifacts/               # 本地报告与截图，Git 忽略
```

## 样本与许可

`playroom-7k.splat` 来自 `dylanebert/3dgs` 的 Mip-NeRF 360 `playroom` 派生样本，1,734,607 splats，55,507,424 字节。源数据集未声明 license，仅用于本地技术验证；样本、`.mscene` 与截图不入 Git。详见 `public/scenes/playroom/splats/README.md`。
