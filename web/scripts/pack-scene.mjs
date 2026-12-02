import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sceneDir = resolve(webRoot, "public/scenes/playroom");
const output = resolve(webRoot, "public/scenes/playroom.mscene");

function collect(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collect(full));
      continue;
    }
    if (entry.name === "README.md" || entry.name.endsWith(".mscene")) continue;
    files.push(full);
  }
  return files;
}

const entries = {};
for (const file of collect(sceneDir)) {
  const relativePath = relative(sceneDir, file).split(sep).join("/");
  entries[relativePath] = new Uint8Array(readFileSync(file));
}

if (!entries["scene.json"]) throw new Error("scene.json missing");
if (!entries["splats/playroom-7k.splat"]) throw new Error("sample splat missing; run npm run scene:fetch");

const data = zipSync(entries, { level: 0 });
writeFileSync(output, data);
console.log(`packed ${output} (${(statSync(output).size / 1024 / 1024).toFixed(1)} MB)`);
