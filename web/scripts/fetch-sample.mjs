import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const destination = resolve(webRoot, "public/scenes/playroom/splats/playroom-7k.splat");
const source = resolve(repoRoot, "spikes/m0-1/public/samples/playroom-7k.splat");
const url =
  process.env.M02_SAMPLE_URL ??
  "https://hf-mirror.com/datasets/dylanebert/3dgs/resolve/main/playroom/playroom-7k.splat";
const expectedBytes = 55_507_424;

mkdirSync(dirname(destination), { recursive: true });

if (existsSync(source) && statSync(source).size === expectedBytes) {
  copyFileSync(source, destination);
  console.log(`copied ${source} -> ${destination}`);
} else {
  console.log(`downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.byteLength !== expectedBytes) {
    throw new Error(`unexpected sample size: ${data.byteLength}, expected ${expectedBytes}`);
  }
  writeFileSync(destination, data);
  console.log(`downloaded ${destination}`);
}

const size = statSync(destination).size;
if (size !== expectedBytes) throw new Error(`sample size mismatch: ${size}`);
console.log(`sample ready: ${destination} (${size} bytes)`);
