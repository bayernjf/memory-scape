# memory-scape 文档索引

本目录是记忆可视化产品「忆间」（`memory-scape`）的产品文档唯一事实源。

> BayJF 的 `docs/PROJECT-TIER-CONVENTION.md` 与 `docs/000MYCODES_REPO_REGISTRY.md`
> 只保留 Tier 与仓库登记；产品的立项、PRD、设计、决策、迭代不再写回 BayJF。

## 文档地图

| 目录 | 内容 | 维护规则 |
|---|---|---|
| `prd/PRD.md` | 产品立项、定位、核心闭环、P0–P2、M1 验收、风险与路线 | 产品范围变化先改这里 |
| `design/` | 架构、技术分层、M0/M1 实现方案与验收；当前为 `M0-M1-技术设计.md` v0.8、`M0.1-渲染库对比报告.md`、`M0.2-双模式运行时报告.md`、`M0-验收报告.md`、`M1-验收报告.md` 与 `M2-多场景与地图.md`（含 M2.2/M2.3 回写） | 实现前先落设计；重大取舍写 ADR |
| `decisions/` | 架构决策记录（ADR） | 编号递增，索引见 `decisions/README.md` |
| `iteration/` | 按日期的开发过程、里程碑、验证证据 | 每个里程碑一份，不覆盖历史 |
| `references/` | 外部研究、借鉴点、license 归属 | 只记录可复用结论，不复制未授权素材 |
| `../materials/zh`、`../materials/en` | 个人素材与工作底稿 | Git 不追踪，按语言分目录 |

## 写作纪律

- `handoff.md` 是唯一活跃待办入口，不在 `docs/` 复制第二份任务清单。
- 文档中的“已跑通”必须附验证命令或证据路径；未验证写“未验证”。
- 产品文档不得包含密钥、token、cookie、真实家庭影像或住址。
- 生成内容必须标明 `真实素材` / `AI 重构` / `用户口述` 来源。
- 对外发布或目录登记变化时，先更新本仓文档，再同步 BayJF 的 Tier/目录登记。
