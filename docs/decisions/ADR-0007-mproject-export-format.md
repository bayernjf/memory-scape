# ADR-0007 — `.mproject` M0 导出/导入格式

- 状态：accepted
- 日期：2026-12-02
- 关联：`ADR-0001`（`.mscene` / `.mproject` 分层）、`ADR-0006`（M0.3 本地存储）

## 背景

技术设计 §3.3 给出 `.mproject` 的长期目录结构（project / objects / memories / stories / media / provenance），但 M0.4 只需要“把当前单场景项目带媒体导出、再导入回来”。M1 还会加入故事、旁白与音频，格式必须能向后扩展，又不能现在就把未定字段写死。

## 决策

1. **容器用 zip，扩展名 `.mproject`**，浏览器内用 `fflate` 同步打包/解包；不引入服务端。
2. **M0 固定五个条目**：
   - `project.json`：`format`、`schemaVersion`（0.1.0）、`projectId`、`name`、`sceneRef {sceneId, sceneTitle}`、`createdAt`、`updatedAt`、`exportedAt`；M1.3 起可选 `story`（旧归档无字段仍兼容）；
   - `objects.json`：`{schemaVersion, objects[]}`；
   - `memories.json`：`{schemaVersion, memories[]}`；
   - `provenance.json`：来源计数摘要（仅记忆，M0 物件没有 provenance 字段）；
   - `media/<sha256>` 与 `media/<sha256>.json`：原始字节 + `{sha256, mime, name, bytes}`。
3. **不内嵌场景包**。`sceneRef.sceneId` 指向 `.mscene`；导入时必须是当前已加载场景，跨场景导入在 M0 直接拒绝，避免坐标错配。携带场景包留到 M1 的“可选打包”。
4. **媒体完整性在导入时校验**：文件名必须是 64 位小写 sha256，字节长度与元数据一致，重算 sha256 必须匹配；任何一项失败整包拒绝，不做部分导入。
5. **导入覆盖本地项目**：先 flush 旧自动保存，写入媒体（内容寻址，天然去重），再替换 `ProjectState` 并立即落盘；不做 merge，M0 无多项目冲突需求。
6. **schema 只接受 `0.1.x`**：与运行时 `PROJECT_SCHEMA_VERSION` 同源；未来字段（stories、stories 音频、scene bundle）作为可选条目追加，不改变已有条目语义。

## 影响

- 20 物件 / 10 条目 / 1 媒体的项目导出约 3.6 KB（测试夹具中的 70 字节 PNG）；真实照片/录音按原字节计入。
- 备份与跨设备迁移只需一个文件；导入端不需要 OPFS 目录结构先存在。
- 不含场景包意味着换机器仍需先准备同一 `.mscene`；这是 M0 的明确边界。
- 媒体孤儿不会因导入而删除；OPFS 可能保留旧项目的未引用资产，M1 需要清理策略。

## 替代方案

- **单个 JSON + base64 媒体**：体积膨胀 33%，大文件解析占内存，弃用。
- **把 `.mscene` 一起打包**：单文件自包含更友好，但 36.6 MB 场景会让每次导出变慢，且 M0 场景未变，弃用（M1 可选）。
- **直接复制 IndexedDB 记录**：不可跨浏览器、不可读、无法校验媒体完整性，弃用。
