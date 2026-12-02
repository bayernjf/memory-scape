# ADR-0011 — M1.4 短片导出：本机 TTS + WebCodecs MP4 与来源片尾

- 状态：accepted
- 日期：2026-12-02
- 关联：`ADR-0002`（本地优先与云端边界）、`ADR-0010`（M1.3 故事规划）

## 背景

M1.3 已把 3–8 条已确认记忆整理成 5–7 个镜头、55–65 秒、可确认的故事线，但故事线只是数据与工作台预览，还没有真正可播放的短片。M1.4 的出口是：

- MP4 时长 55–65 秒、可播放、旁白音轨存在；
- 至少一个沙盘镜头 + 一个第一人称镜头；
- 导出 `film.mp4`、`film.json`、`provenance.json` 与封面图；
- 片尾固定来源清单，`AI 重构` 必须在画面可见；
- 30fps、1920×1080，M1 不做 4K；
- 本地优先，TTS 只发文本、不引入云端账号。

## 决策

1. **TTS 用本机 macOS `say`，不接云端语音服务**。新增 `web/scripts/tts-server.mjs`：POST `/api/tts`，用 `say -v Tingting` 生成 AIFF，再由本机 `ffmpeg` 转 48kHz 单声道 WAV；按目标镜头时长做 `atempo` 加速/放慢、`apad` 补静音、`atrim` 截断，使每个镜头音频恰好填满镜头。
2. **TTS 缓存键覆盖文本、音色、语速与目标时长**。服务端缓存到 `web/.cache/tts/<sha256>.wav`（Git 忽略）；浏览器侧 `LocalTtsProvider` 再做一层内存缓存。文本最多 600 字，服务只监听 `127.0.0.1`。
3. **浏览器侧用 WebCodecs + `mp4-muxer` 出 MP4**。`Canvas → VideoFrame → VideoEncoder`，音频 `AudioEncoder → AAC/Opus`；容器用 `mp4-muxer` 的 in-memory `ArrayBufferTarget`，`fastStart: "in-memory"`。码率 4 Mbps 视频、128 kbps 音频。
4. **编码器协商而不是硬编码 H.264**。优先 H.264（`avc1.42001f` → `avc1.42E01E` → `avc1.640028`），再回退 VP9；音频优先 AAC（`mp4a.40.2`），再回退 Opus。2026-12-02 本机实测：headless Chrome 只支持 VP9；headed Chrome 支持 `avc1.640028` + AAC。M1.4 验收在本机 headed Chrome 上跑 H.264/AAC。
5. **逐帧渲染是确定性的，不在导出时跑实时动画循环**。`SceneRuntime.beginFilmRender()` 停掉 animation loop、固定 1920×1080、关闭动态分辨率；`prepareFilmShot()` 按镜头模式切换沙盘/第一人称与剖屋；`renderFilmFrame()` 按故事关键帧做 smoothstep 插值并直接设置相机位置/朝向/fov；结束后恢复原模式、剖屋、画质与尺寸。
6. **导出时隐藏编辑器辅助层**。`SceneEditor.setFilmMode(true)` 隐藏代理物体、标签、选中轮廓和 `TransformControls` helper，避免坐标轴、彩色代理网格进入成片；导出结束再恢复，不影响后续编辑。
7. **片尾来源清单覆盖最后 2 秒，不追加时长**。故事线本身已经卡在 55–65 秒；再追加片尾会超过 65 秒。`createSourceCard()` 在 1920×1080 画布上绘制标题、来源条数、每条来源的 `title / provenance / quote`，有 `ai_reconstructed` 时显示「含 AI 重构内容」徽标；最后 2 秒的帧直接用这张画布，不再渲染 3D 场景。
8. **导出物固定四件**：`film.mp4`、`film.json`（manifest：故事、镜头、TTS 分段、编码器、分辨率、时长、来源）、`provenance.json`（来源计数与明细）、封面 PNG（首帧）。UI 用 Blob URL 预览与下载；文件名固定为 `film.mp4`、`film.json`、`provenance.json`、`cover.png`。
9. **M1.4 不接真实 LLM、不加版权音乐、不做 4K**。旁白只使用 M1.3 已确认的故事旁白；音乐留到后续，避免版权与混音复杂度。

## 影响

- 60 秒短片在本机约 33 秒导出（含 6 段 TTS 与 1800 帧 1080p 编码），文件约 23 MB；适合本地自用，不适合直接当低带宽分享物。
- H.264 依赖 headed Chrome 的硬件/系统编码器；headless 会落到 VP9。`mp4-muxer` 支持 VP9-in-MP4，但部分播放器兼容性不如 H.264；后续可在无 H.264 时回退 MediaRecorder/WebM 或本机 FFmpeg 转码。
- 片尾只有 2 秒，来源多时阅读时间偏紧；M1.4 选择不破坏 65 秒上限，后续可把片尾做成可配置的 2–4 秒并相应缩短故事镜头。
- TTS 是 `say` 的机械音色，不是情感配音；M1.4 的目标是音轨存在与时长对齐，不是配音质量。
- 导出期间会占用主线程渲染与编码，UI 需要显示进度；当前导出按钮和进度条已覆盖。

## 替代方案

- **MediaRecorder 直接录 canvas + audio**：实现快，但码率/关键帧/时长不可控，且通常输出 WebM；留作后续无 WebCodecs 的预览回退。
- **服务端 FFmpeg 合成**：音画同步更稳，但需要上传场景帧或在本机跑长任务；M1.4 先走浏览器本地，服务端兜底留到后续。
- **片尾追加 2 秒**：会突破 65 秒出口；改为覆盖最后 2 秒。
- **把来源清单放在视频外的 JSON**：不满足“片尾固定来源清单”和 AI 标注必须在画面可见；JSON 仍然保留，作为可机读副本。
- **固定 H.264**：headless 直接失败；改为编码器探测与 VP9 回退。

## 证据

- 代码：`web/src/film/types.ts`、`tts.ts`、`codecs.ts`、`card.ts`、`render.ts`、`panel.ts`；`web/scripts/tts-server.mjs`、`dev.mjs`
- 运行时：`web/src/runtime/runtime.ts` 的 `beginFilmRender/prepareFilmShot/renderFilmFrame/endFilmRender`
- 编辑器：`web/src/editor/editor.ts` 的 `setFilmMode`
- 验证：`npm run verify:m1-4`，报告 `web/artifacts/report-m14-film.json`
- 导出样例：`web/artifacts/m14-film.mp4`、`m14-film.json`、`m14-provenance.json`、`m14-cover.png`（本地，MP4/PNG Git 忽略）
