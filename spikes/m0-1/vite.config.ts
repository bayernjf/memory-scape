import { defineConfig } from "vite";

const crossOriginIsolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 5174,
    headers: crossOriginIsolationHeaders,
  },
  preview: {
    host: "127.0.0.1",
    port: 5174,
    headers: crossOriginIsolationHeaders,
  },
});
