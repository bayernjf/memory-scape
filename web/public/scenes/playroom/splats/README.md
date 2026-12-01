# M0.2 本地样本

`npm run scene:fetch` 会把 `spikes/m0-1/public/samples/playroom-7k.splat` 复制到本目录，或从 `hf-mirror.com` 下载。

- 文件：`playroom-7k.splat`
- 大小：55,507,424 字节
- Splats：1,734,607
- SHA-256 前缀：`a1a3431a585cce9d`
- 源数据集未声明 license；仅用于本地研究/验证，`.gitignore` 已排除 `*.splat` 与 `*.mscene`。
- 截图同样不入库，只在 `web/artifacts/` 本地保留。

运行：

```bash
npm run scene:fetch
npm run web:dev
```

默认场景地址是 `web/public/scenes/playroom/scene.json`。
