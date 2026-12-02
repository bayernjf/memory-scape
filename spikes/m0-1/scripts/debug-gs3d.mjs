import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: false,
  args: ["--no-first-run", "--no-default-browser-check", "--window-size=1600,1200"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
page.on("console", (m) => console.log(`[${m.type()}]`, m.text()));
page.on("pageerror", (e) => console.log("[pageerror]", e));
await page.goto("http://127.0.0.1:5174/", { waitUntil: "domcontentloaded" });
await page.bringToFront();
await page.waitForTimeout(4000);
console.log("initial", await page.evaluate(() => ({ backend: window.__m01Stage?.backendId, splats: window.__m01Stage?.getMetrics().splats })));
await page.click('[data-backend="gs3d"]');
await page.waitForTimeout(12000);
console.log("after click", await page.evaluate(() => ({ backend: window.__m01Stage?.backendId, load: window.__m01Stage?.getMetrics().loadMs, gs3d: !!window.__m01Gs3d })));

const info = await page.evaluate(() => {
  const g = window.__m01Gs3d;
  const sm = g?.viewer?.splatMesh;
  const cam = window.__m01Stage.camera;
  return {
    stageBackend: window.__m01Stage.backendId,
    viewer: Boolean(g),
    initialized: g?.viewer?.initialized,
    splatRenderReady: g?.viewer?.splatRenderReady,
    splatMesh: sm
      ? {
          visible: sm.visible,
          position: sm.position.toArray(),
          scale: sm.scale.toArray(),
          quaternion: sm.quaternion.toArray(),
          matrixWorld: sm.matrixWorld.elements,
          parentType: sm.parent?.type,
          count: sm.getSplatCount?.(),
          instanceCount: sm.geometry?.instanceCount,
          drawRange: sm.geometry?.drawRange,
          materialVisible: sm.material?.visible,
          materialTransparent: sm.material?.transparent,
          renderOrder: sm.renderOrder,
          uniforms: sm.material?.uniforms
            ? Object.fromEntries(
                Object.entries(sm.material.uniforms).map(([key, value]) => [
                  key,
                  value && typeof value === "object" && "value" in value
                    ? Array.isArray(value.value)
                      ? value.value.slice(0, 4)
                      : typeof value.value === "number" || typeof value.value === "boolean"
                        ? value.value
                        : value.value?.constructor?.name ?? "object"
                    : String(value),
                ]),
              )
            : null,
        }
      : null,
    camera: {
      position: cam.position.toArray(),
      quaternion: cam.quaternion.toArray(),
      up: cam.up.toArray(),
      near: cam.near,
      far: cam.far,
    },
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: "artifacts/debug-gs3d.png" });

await browser.close();
