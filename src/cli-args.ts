import { PRODUCT, productSummary } from './product.js';

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

export function formatCliOutput(args: readonly string[]): string {
  if (args.length === 0) return productSummary();

  const [command, ...rest] = args;
  if (rest.length > 0) {
    throw new CliUsageError(`Unknown arguments: ${args.join(' ')}`);
  }

  if (command === '--version' || command === '-v') return PRODUCT.version;
  if (command === '--help' || command === '-h') {
    return [
      `Usage: ${PRODUCT.codeName} [--version] [--help]`,
      '',
      productSummary(),
    ].join('\n');
  }

  throw new CliUsageError(`Unknown option: ${command}`);
}
