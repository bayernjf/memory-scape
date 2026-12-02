import type { FilmSource } from "./types";

const PROVENANCE_LABELS: Record<FilmSource["provenance"], string> = {
  user_oral: "用户口述",
  ai_reconstructed: "AI 重构",
  system_generated: "系统生成",
  real_material: "真实素材",
};

function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let value = text;
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) {
    value = value.slice(0, -1);
  }
  return `${value}…`;
}

export function createSourceCard(
  sources: FilmSource[],
  title: string,
  width = 1920,
  height = 1080,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#071018");
  background.addColorStop(0.55, "#0b1822");
  background.addColorStop(1, "#05090d");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "rgba(143,211,255,0.16)";
  ctx.fillRect(96, 96, 6, height - 192);

  ctx.fillStyle = "#8fd3ff";
  ctx.font = "500 24px 'PingFang SC', 'Hiragino Sans GB', sans-serif";
  ctx.fillText("MEMORY-SCAPE · M1.4", 140, 156);

  ctx.fillStyle = "#f0f6fb";
  ctx.font = "600 52px 'PingFang SC', 'Hiragino Sans GB', sans-serif";
  ctx.fillText(truncate(ctx, title, width - 280), 140, 228);

  ctx.fillStyle = "rgba(226,239,247,0.66)";
  ctx.font = "400 24px 'PingFang SC', 'Hiragino Sans GB', sans-serif";
  ctx.fillText("来源与说明 · 每条事实都能回到原记忆", 140, 272);

  const hasAi = sources.some((source) => source.provenance === "ai_reconstructed");
  if (hasAi) {
    ctx.fillStyle = "rgba(255,190,120,0.14)";
    ctx.strokeStyle = "rgba(255,190,120,0.48)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(140, 302, 230, 44, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffd28f";
    ctx.font = "500 20px 'PingFang SC', 'Hiragino Sans GB', sans-serif";
    ctx.fillText("含 AI 重构内容", 166, 332);
  }

  const columns = 2;
  const columnWidth = (width - 280) / columns;
  const startY = 404;
  const rowHeight = 116;
  const maxPerColumn = 4;
  sources.slice(0, columns * maxPerColumn).forEach((source, index) => {
    const column = Math.floor(index / maxPerColumn);
    const row = index % maxPerColumn;
    const x = 140 + column * columnWidth;
    const y = startY + row * rowHeight;
    ctx.fillStyle = "rgba(143,211,255,0.08)";
    ctx.fillRect(x, y - 30, columnWidth - 42, 92);
    ctx.fillStyle = "#f0f6fb";
    ctx.font = "500 25px 'PingFang SC', 'Hiragino Sans GB', sans-serif";
    ctx.fillText(truncate(ctx, source.title, columnWidth - 80), x + 20, y);
    ctx.fillStyle = "rgba(226,239,247,0.62)";
    ctx.font = "400 18px 'PingFang SC', 'Hiragino Sans GB', sans-serif";
    ctx.fillText(
      `${PROVENANCE_LABELS[source.provenance]} · ${truncate(ctx, source.quote, columnWidth - 80)}`,
      x + 20,
      y + 32,
    );
  });

  if (sources.length > columns * maxPerColumn) {
    ctx.fillStyle = "rgba(226,239,247,0.52)";
    ctx.font = "400 18px 'PingFang SC', 'Hiragino Sans GB', sans-serif";
    ctx.fillText(`另有 ${sources.length - columns * maxPerColumn} 条来源，见 film.json`, 140, 896);
  }

  ctx.fillStyle = "rgba(143,211,255,0.72)";
  ctx.font = "400 18px 'PingFang SC', 'Hiragino Sans GB', sans-serif";
  ctx.fillText("忆间 · memory-scape · 本地生成 · 旁白由本机 TTS 合成", 140, height - 94);
  return canvas;
}

export function provenanceSummary(sources: FilmSource[]): Record<string, number> {
  const summary: Record<string, number> = {
    user_oral: 0,
    ai_reconstructed: 0,
    system_generated: 0,
    real_material: 0,
  };
  for (const source of sources) summary[source.provenance] = (summary[source.provenance] ?? 0) + 1;
  return summary;
}
