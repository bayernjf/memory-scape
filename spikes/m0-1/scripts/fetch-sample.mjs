import { createWriteStream, existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const repoRoot = resolve(import.meta.dirname, "..");
const target = resolve(repoRoot, "public/samples/playroom-7k.splat");
const url = "https://hf-mirror.com/datasets/dylanebert/3dgs/resolve/main/playroom/playroom-7k.splat";
const expectedBytes = 55_507_424;

if (existsSync(target) && statSync(target).size === expectedBytes) {
  console.log(`already exists: ${target}`);
  process.exit(0);
}

console.log(`download ${url}`);
const response = await fetch(url);
if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
const size = statSync(target).size;
if (size !== expectedBytes) throw new Error(`unexpected size ${size}, expected ${expectedBytes}`);
console.log(`saved ${target} (${size} bytes)`);
