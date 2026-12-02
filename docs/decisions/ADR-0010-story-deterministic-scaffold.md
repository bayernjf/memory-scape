# ADR-0010 — M1.3 故事规划：确定性分镜脚手架与草稿/确认

- 状态：accepted
- 日期：2026-12-02
- 关联：`ADR-0001`（场景/记忆/故事分层）、`ADR-0008`（记忆确认基线）、`ADR-0009`（访谈来源原话）

## 背景

M1.3 的出口是：从已确认记忆生成 55–65 秒、5–7 个镜头的可预览故事线，至少包含一个沙盘镜头与一个第一人称镜头；旁白可逐句改写，支持草稿/确认。当前仓没有接入真实 LLM、TTS 或视频渲染，M1.3 也不能把外部模型可用性当成验收前提。

如果让模型自由编镜头坐标，验收不可复现，也容易产生不存在的空间关系。故事线需要先成为一份可校验、可持久化的数据，再谈模型润色。

## 决策

1. **先做确定性规划器，不做自由生成**。`planStory(context, input)` 只接受 `status === "confirmed"` 的记忆，至少 3 条、最多 8 条；目标时长默认 60 秒，允许 55–65 秒。
2. **镜头槽位固定**：沙盘开场 → 第一人称物件组 1 → 第一人称物件组 2 →（可选组 3）→ 沙盘关系桥 → 沙盘收束。按物件分组，最多 3 组；只有 1 个物件时拆成两组，保证至少两个第一人称镜头。2 组生成 5 镜头，3 组生成 6 镜头。
3. **时长权重固定、总数精确**：5 镜头权重 `[8,14,14,10,14]`，6 镜头 `[8,12,12,10,8,10]`，`allocateDurations()` 把目标总秒数精确分配到每个镜头；校验门为 55–65 秒。
4. **镜头路径由模板生成，不让模型编坐标**：沙盘镜头用 manifest 的 `diorama.camera`；第一人称镜头从最近的 `firstPerson.spawns` 出发，朝目标物件移动 18%，并对场景 bounds 做 clamp。
5. **旁白是独立可编辑字段**：第一人称旁白从记忆的 `sourceQuote`（没有则 body/title）拼句；组内出现 `ai_reconstructed` 时标 `ai_reconstructed`，否则标 `user_oral`；开场、关系桥、收束标 `system_generated`。改写只改 `narration.text`，不改原记忆；改写后故事状态回到 `draft`。
6. **故事只引用、不复制记忆正文**：`memoryRefs` 保存记忆 id，`narration.sourceRefs` 保存 `memoryId/objectId/quote`；校验要求 sourceRefs 落在 memoryRefs 内、quote 属于对应记忆文本，避免旁白引用一个不存在的来源。
7. **持久化与失效清理**：`ProjectState.story?` 为可选字段，随 IndexedDB 与 `.mproject` 的 `project.json` 保存；旧项目无 story 仍可解析。删除被故事引用的记忆/物件，或把被引用记忆退回 `draft`，会清空故事线，避免悬空引用。`confirmStory()` 通过上下文校验后置 `ready`。
8. **M1.3 不包含 TTS、视频渲染与 MP4 导出**；这些属于 M1.4。M1.3 也不接真实 LLM，模型编排留到后续。

## 影响

- M1.3 可以用脚本稳定复现：同样输入得到同样镜头数、总时长、模式分布和来源引用；不依赖网络、模型版本或密钥。
- 代价是旁白模板化、镜头语言有限；M1.3 的定位是数据契约与可预览分镜，语义质量与镜头润色留给模型/人工编辑。
- `story` 进入项目 schema 但仍为可选，`.mproject` 往返不需要升版本；后续加真实模型时，规划器输出仍需过同一套 `validateStoryPlan`。
- “删除引用即清空故事线”是当前的安全选择，牺牲了部分可恢复性，换来不会导出悬空引用。

## 替代方案

- **M1.3 直接让 LLM 写完整分镜**：需要服务端、密钥与网络，坐标和时长不可复现；且当前没有 Provider 服务，弃用。
- **让模型自由决定镜头数与坐标**：无法保证 5–7 镜头、55–65 秒和至少一个第一人称镜头；改为模板槽位 + 模型只改旁白。
- **把故事正文复制进 `StoryPlan`**：记忆更新后故事会变成旧副本，来源也无法回链；改为只存 `memoryRefs` 与 quote。
- **改写旁白后保持 `ready`**：用户还没重新确认就进入导出，风险太高；改为回 `draft`，确认后再生效。

## 证据

- 代码：`web/src/story/types.ts`、`planner.ts`、`model.ts`、`context.ts`、`panel.ts`
- 单测：`web/src/story/story.test.ts`（10 项）+ `web/src/storage/mproject.test.ts` 故事往返（1 项）
- 验证：`npm run verify:m1-3`，报告 `web/artifacts/report-m13-story.json`
- 截图：`web/artifacts/m13-story.png`、`m13-confirmed.png`、`m13-restored.png`
