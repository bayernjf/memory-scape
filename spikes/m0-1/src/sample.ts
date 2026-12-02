export const SAMPLE = {
  url: "/samples/playroom-7k.splat",
  id: "playroom-7k",
  label: "Mip-NeRF 360 · playroom",
  bytes: 55_507_424,
  splats: 1_734_607,
  sourceUrl:
    "https://hf-mirror.com/datasets/dylanebert/3dgs/resolve/main/playroom/playroom-7k.splat",
  sourcePage: "https://huggingface.co/datasets/dylanebert/3dgs",
  sourceNote:
    "公开派生样本，来自 dylanebert/3dgs 的 playroom-7k.splat；源数据集卡片未声明许可证，按研究/验证用途使用，不再分发样本文件。",
  sha256Prefix: "a1a3431a585cce9d",
} as const;

export const RENDER_SIZE = {
  width: 1920,
  height: 1080,
} as const;

/**
 * playroom-7k.splat 的原始坐标已经是 Y 向上，不需要翻转；
 * 下列数值来自对样本的离线分位统计（p01–p99）。
 */
export const ROOM = {
  center: [-0.6, -1.8, 0.15] as const,
  size: [11.5, 8.2, 10.5] as const,
  diorama: {
    position: [-0.6, 18.0, 0.15] as const,
    target: [-0.6, -1.8, 0.15] as const,
  },
  firstPerson: {
    position: [-0.6, -3.3, -4.0] as const,
    target: [-0.6, -3.3, 1.0] as const,
    eyeHeight: -3.3,
  },
  cutaway: {
    ceiling: {
      position: [-0.6, 2.5, 0.15] as const,
      halfExtents: [6.5, 1.2, 6.5] as const,
    },
    frontWall: {
      position: [10.0, -1.8, 0.15] as const,
      halfExtents: [0.01, 0.01, 0.01] as const,
    },
  },
} as const;
