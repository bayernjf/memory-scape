#!/usr/bin/env node
import { CliUsageError, formatCliOutput } from './cli-args.js';

try {
  process.stdout.write(`${formatCliOutput(process.argv.slice(2))}\n`);
} catch (error) {
  if (error instanceof CliUsageError) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  } else {
    throw error;
  }
}
