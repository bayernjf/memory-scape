# ADR-0006 — M0.3 编辑与本地存储基线

- 状态：accepted
- 日期：2026-12-02
- 关联：`ADR-0001`（`.mscene` / `.mproject` 分层）、`ADR-0002`（本地优先）、`ADR-0005`（双模式）

## 背景

M0.3 要求验证“20 个物件 / 10 条记忆草稿，刷新不丢”。技术设计已给出 `.mproject` 目录与 IndexedDB/OPFS 分工，但没有规定 M0 原型在浏览器里的具体记录结构、写入节奏和媒体寻址方式。M0.3 需要一套能直接跑、能验收、又不提前锁死 M1 的运行时形态。

## 决策

1. **编辑器只做代理体与热点草稿。** 物件用 `box` / `cylinder` / `plane` / `sphere` 低模代理，配名称标签；不做 splat 精确深度融合、不做物理与碰撞。这与“物件在 M1 是可被遮挡的代理体 + 热点”一致。
2. **运行时项目状态是单一 `ProjectState`。** 字段：`schemaVersion`（0.1.0）、`projectId`、`sceneId`、`sceneTitle`、`name`、`createdAt`、`updatedAt`、`objects[]`、`memories[]`。对象内嵌 `transform`（position / rotation(deg) / scale）；记忆内嵌 `objectId`、`provenance`、`status`、`media[]`。
3. **IndexedDB 以 `sceneId` 为主键。** 数据库 `memory-scape`、对象仓 `projects`；M0 单场景一项目，`projectId` 仍生成并保留，供 M1 多项目迁移。索引库不可用时退化为内存仓（仅当次会话）。
4. **自动保存 500 ms debounce。** 变换拖拽、数值输入、条目编辑都写入 `Autosave` 队列；`flush()` 用于刷新/验收前强制落盘；保存失败保留 `error` 状态，不静默丢弃。
5. **媒体走 OPFS 内容寻址。** 路径 `memory-scape/media/<sha256>`，元数据写 `<sha256>.json`（mime / name / bytes）；同一文件重复上传只占一份。IndexedDB 只管结构化 JSON，不塞二进制。
6. **ID 与时间规范。** ID 用 `crypto.randomUUID()`；时间为 ISO 8601 UTC；记忆默认 `status: "draft"`、`provenance: "user_oral"`，确认状态与撤销/重做留给 M1.1。
7. **坐标系按 manifest 处理。** 当 `coordinateSystem.up === "-Y"` 时，物件落地高度与标签偏移按 -Y 朝上换算，不旋转场景与相机；沙盘/第一人称仍共用同一 SceneGraph。
8. **`.mproject` 导入导出留到 M0.4。** M0.3 的 IndexedDB 记录是运行时形态，不做 zip 往返；`schemaVersion` 已预留迁移入口。

## 影响

- 刷新、关标签页、崩溃后恢复同一场景的物件与草稿；完全离线，无账号与云同步。
- 单场景一项目的约束只适用于 M0；M1 若引入多项目，需要加 `projectId` 复合键与迁移。
- OPFS 依赖浏览器支持；不支持时媒体按钮禁用，结构化编辑仍可用。
- 自动保存不处理并发标签页冲突（后写覆盖），M0 接受；M1 需要版本号或锁。

## 替代方案

- **localStorage**：容量小、同步阻塞主线程，放不下 20 物件 + 媒体引用，弃用。
- **IndexedDB 按 objects / memories 分表**：M0 的查询需求只有“按场景取全量”，分表只增加事务复杂度，弃用。
- **媒体直接存 IndexedDB Blob**：大文件与版本升级成本高，且无法内容寻址去重，弃用。
- **直接实现 `.mproject` zip 读写**：M0.3 出口不要求导入导出，提前做会绑定尚未稳定的目录规范，推迟到 M0.4。
