import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { input: null, output: null, count: 1_200_000 };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    const next = argv[i + 1];
    if (value === "--input") args.input = next;
    else if (value === "--output") args.output = next;
    else if (value === "--count") args.count = Number(next);
    else if (value.startsWith("--")) throw new Error(`unknown flag: ${value}`);
  }
  if (!args.input) throw new Error("--input is required");
  if (!args.output) throw new Error("--output is required");
  return args;
}

const BYTES_PER_SPLAT = 32;

function main() {
  const { input, output, count } = parseArgs(process.argv.slice(2));
  const source = readFileSync(resolve(webRoot, input));
  const sourceCount = Math.floor(source.length / BYTES_PER_SPLAT);
  if (source.length % BYTES_PER_SPLAT !== 0) {
    throw new Error(`source size ${source.length} is not splat-aligned (${BYTES_PER_SPLAT})`);
  }
  if (count <= 0 || count > sourceCount) {
    throw new Error(`count must be in (0, ${sourceCount}], got ${count}`);
  }

  // Deterministic, evenly spaced subsampling; keeps spatial coverage without replacement.
  const outputBytes = Buffer.allocUnsafe(count * BYTES_PER_SPLAT);
  const step = sourceCount / count;
  for (let i = 0; i < count; i += 1) {
    const sourceIndex = Math.floor(i * step);
    source.copy(outputBytes, i * BYTES_PER_SPLAT, sourceIndex * BYTES_PER_SPLAT, (sourceIndex + 1) * BYTES_PER_SPLAT);
  }
  writeFileSync(resolve(webRoot, output), outputBytes);
  console.log(
    `downsampled ${input} -> ${output}: ${sourceCount.toLocaleString()} -> ${count.toLocaleString()} splats (${(statSync(resolve(webRoot, output)).size / 1024 / 1024).toFixed(1)} MB)`,
  );
}

main();
