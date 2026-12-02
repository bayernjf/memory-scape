# ADR 索引

架构决策记录（Architecture Decision Record）。编号从 `ADR-0001` 开始，递增，不覆盖历史。

格式：

```text
# ADR-000N — 标题
- 状态：proposed / accepted / superseded
- 日期：
- 背景：
- 决策：
- 影响：
- 替代方案：
```

## 当前 ADR

| ADR | 主题 | 状态 | 日期 |
|---|---|---|---|
| [ADR-0001](ADR-0001-scene-project-separation.md) | 场景资产与记忆/故事分层（`.mscene` + `.mproject`） | accepted | 2026-12-01 |
| [ADR-0002](ADR-0002-local-first.md) | 本地优先与云端 AI 边界 | accepted | 2026-12-01 |
| [ADR-0003](ADR-0003-renderer-baseline.md) | M0/M1 渲染基线：WebGL2 + 适配器 + Spark 2.4.0 | accepted（M0.2 沙盘 gate 通过；第一人称 1.0x 风险） | 2026-12-01 / 更新 2026-12-02 |
| [ADR-0004](ADR-0004-lighting-presets.md) | M1 时间/光照采用外观预设 | accepted | 2026-12-01 |
| [ADR-0005](ADR-0005-dual-mode.md) | 双模式：沙盘为主，第一人称进入 | accepted | 2026-12-01 |
| [ADR-0006](ADR-0006-local-editor-storage.md) | M0.3 编辑与本地存储基线（IndexedDB + OPFS） | accepted | 2026-12-02 |
| [ADR-0007](ADR-0007-mproject-export-format.md) | `.mproject` M0 导出/导入格式（zip + sha256 媒体） | accepted | 2026-12-02 |
| [ADR-0008](ADR-0008-editor-history-and-confirmation.md) | M1.1 编辑历史与记忆确认基线（100 步快照 + draft/confirmed） | accepted | 2026-12-02 |
| [ADR-0009](ADR-0009-interview-fixed-script-and-source-quote.md) | M1.2 访谈闭环：固定脚本 Provider 与来源原话校验 | accepted | 2026-12-02 |
| [ADR-0010](ADR-0010-story-deterministic-scaffold.md) | M1.3 故事规划：确定性分镜脚手架与草稿/确认 | accepted | 2026-12-02 |
| [ADR-0011](ADR-0011-film-export.md) | M1.4 短片导出：本机 TTS + WebCodecs MP4 与来源片尾 | accepted | 2026-12-02 |

> `ADR-0001`～`0011` 均已确认；`ADR-0003` 在 M0.1 对比后选定 Spark 2.4.0，GaussianSplats3D 0.4.7 保留为对照实现，不作为 M1 基线；M0.2 沙盘 gate 已通过，第一人称 1.0x 未达标（MS-13 以 1.2M 预算解决）。`ADR-0006` 固定 M0.3 的项目记录、自动保存与内容寻址媒体；`ADR-0007` 固定 M0.4 的 zip 归档与媒体完整性校验；`ADR-0008` 固定 M1.1 的 100 步快照历史、记忆 `draft/confirmed` 状态与第一人称编辑拦截；`ADR-0009` 固定 M1.2 的固定脚本 Provider、仅已确认记忆上下文与 `sourceQuote` 硬校验；`ADR-0010` 固定 M1.3 的确定性分镜槽位、55–65 秒时长门与故事草稿/确认；`ADR-0011` 固定 M1.4 的本机 `say` TTS、WebCodecs 编码器协商、逐帧渲染与片尾来源清单。
