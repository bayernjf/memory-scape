export interface ProductManifest {
  readonly id: string;
  readonly codeName: string;
  readonly name: string;
  readonly tier: string;
  readonly version: string;
  readonly stage: string;
  readonly tagline: string;
  readonly m1Scope: string;
}

/**
 * Single source of truth for the product identity and scaffold status.
 * Product facts that change per milestone belong in handoff.md, not here.
 */
export const PRODUCT = {
  id: 'memory-scape',
  codeName: 'memory-scape',
  name: '忆间',
  tier: 'Tier 3',
  version: '0.1.0',
  stage: 'skeleton',
  tagline: '把回忆搭成可以走进去、可以点开、可以改写故事的空间',
  m1Scope: '单场景记忆闭环：3DGS 场景 → 物件热点 → AI 访谈 → 可导出的 60 秒回忆短片',
} as const satisfies ProductManifest;

export function productSummary(): string {
  return [
    `${PRODUCT.name}（${PRODUCT.codeName}）`,
    PRODUCT.tagline,
    `状态：${PRODUCT.stage}；${PRODUCT.tier}；M1 未开工`,
    `M1：${PRODUCT.m1Scope}`,
    '文档：docs/prd/PRD.md；待办：handoff.md',
  ].join('\n');
}
