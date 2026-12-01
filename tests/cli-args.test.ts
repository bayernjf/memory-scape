import { describe, expect, it } from 'vitest';
import {
  CliUsageError,
  PRODUCT,
  formatCliOutput,
} from '../src/index.js';

describe('cli arguments', () => {
  it('prints the product summary by default', () => {
    expect(formatCliOutput([])).toContain(PRODUCT.codeName);
  });

  it('supports version and help flags', () => {
    expect(formatCliOutput(['--version'])).toBe(PRODUCT.version);
    expect(formatCliOutput(['-v'])).toBe(PRODUCT.version);
    expect(formatCliOutput(['--help'])).toContain('Usage: memory-scape');
  });

  it('rejects unknown arguments', () => {
    expect(() => formatCliOutput(['--unknown'])).toThrow(CliUsageError);
    expect(() => formatCliOutput(['dev'])).toThrow(CliUsageError);
  });
});
