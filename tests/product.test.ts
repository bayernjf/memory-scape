import { describe, expect, it } from 'vitest';
import { PRODUCT, productSummary } from '../src/index.js';

describe('product manifest', () => {
  it('identifies the memory-scape product', () => {
    expect(PRODUCT.id).toBe('memory-scape');
    expect(PRODUCT.codeName).toBe('memory-scape');
    expect(PRODUCT.name).toBe('忆间');
    expect(PRODUCT.tier).toBe('Tier 3');
  });

  it('keeps the M1 boundary explicit', () => {
    expect(PRODUCT.m1Scope).toContain('单场景记忆闭环');
    expect(PRODUCT.m1Scope).toContain('60 秒回忆短片');
  });

  it('summarizes the current scaffold state', () => {
    const summary = productSummary();
    expect(summary).toContain('M1 未开工');
    expect(summary).toContain('docs/prd/PRD.md');
  });
});
