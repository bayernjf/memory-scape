# AGENTS.md — memory-scape 工程规则

本仓是记忆可视化产品「忆间」（工程代号 `memory-scape`）。

## 定位

- 产品形态：微缩沙盘 + 第一人称的双模式记忆空间——3DGS 场景重建 + 游戏式场景编辑 + AI 记忆访谈 + 地图锚点 + 可编辑故事线。
- 沙盘是默认入口、编辑器与分享物；第一人称是进入/体验/轻量记忆录入，不做物件摆放/变换。
- 分类 **Tier 3（低频维护）**，但工程与文档惯例按 Tier 0 产品仓执行。
- 产品文档唯一事实源在本仓；BayJF 只保留 Tier/产品目录登记，不在 BayJF 维护本产品文档。
- 与 BayJF 的 3DGS 产品矩阵视觉入口（BJ-07）是两个独立产品：同技术、不合并、不共用渲染/资产管线。

## 硬边界

- 3DGS 只负责实时视觉，不承担物理、碰撞与因果；叙事、地图定位各自独立分层。
- 场景资产与故事线解耦：场景是可缓存、可替换的静态产物，故事是独立可编辑数据，不因改一句旁白重跑重建。
- AI 生成的物件、纹理、旁白必须显式标记为 `AI 重构`；不得与 `真实素材`、`用户口述` 混淆。
- 默认私有：家庭影像、住址、亲人声音不上传为训练语料；云端只存加密产物。
- 禁止把密钥、token、cookie、真实家庭影像写进仓库或提交历史。
- 不把本产品的立项、PRD、设计、迭代文档写回 BayJF；只在 BayJF 更新 Tier 与目录登记。

## 工程纪律

- Node ≥ 22，ESM，import 路径带 `.js` 后缀。
- TypeScript 严格全开：`strict` / `noUncheckedIndexedAccess` / `exactOptionalPropertyTypes` / `noUnusedLocals` / `noUnusedParameters`。
- 依赖变更必须同步 `package-lock.json`；不引入与当前任务无关的框架或运行时依赖。
- 命令、产品边界、里程碑变化必须同步 `README.md`、`docs/prd/PRD.md` 与 `handoff.md`。
- `web/` 是 Vite 原型：模块导入省略 `.js` 后缀（由 Vite 解析）；根 `src/`、`server/` 与脚本仍按 Node ESM 带 `.js`。

## 文档与素材

- 工程文档（Git 追踪）：`docs/{prd,design,decisions,iteration,references}/`。
  - `prd/` 产品立项与 PRD；`design/` 架构与实现方案；`decisions/` ADR；`iteration/` 开发过程与迭代记录；`references/` 借鉴点与 license 归属。
- 个人素材（**不追踪**，`.gitignore` 已忽略 `materials/`）：`materials/zh/`、`materials/en/`。
- 每次设计方案落地，同步两件事：① 在 `docs/iteration/` 记录开发过程与迭代路线；② 整理成素材落 `materials/{zh,en}/`。
- `handoff.md` 的 `## 待办登记（标准）` 是唯一活跃待办入口，不另建第二份清单。

## 验证门

```bash
npm run typecheck && npm test && npm run build
```

Web 相关改动追加：

```bash
npm run typecheck:web && npm run web:build
```

M0.2 60 s 基准：`npm run measure:m0-2`；产物在 `web/artifacts/`（Git 忽略）。

## 提交

- 英文原子提交：`<type>(<scope>): <subject>`。
- 提交作者必须是用户本人，禁止 AI co-author trailer。
- 未授权不得 commit / push；本轮建仓与首次推送已获 owner 明确授权。

## 全局文档与 Git 规范

- Git 分支、提交、PR：优先读本地 `../bayjf/docs/GIT-CONVENTION.md`；远程/CI 兜底读 [GitHub](https://github.com/bayernjf/bayjf/blob/dev/docs/GIT-CONVENTION.md)。
- 文档目录、命名、handoff 与归档：遵循 [`bayjf/docs/DOC-CONVENTION.md`](../bayjf/docs/DOC-CONVENTION.md)。
- 本仓文档入口：[`docs/README.md`](docs/README.md)。
