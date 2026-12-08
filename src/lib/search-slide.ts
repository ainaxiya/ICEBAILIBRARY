import path from "node:path";
import fs from "node:fs";
import { createCanvas, loadImage, type Canvas as NapiCanvas } from "@napi-rs/canvas";
import { setCanvasAdapter } from "next-captcha/base/canvas-adapter";
import {
  SlideBuilder,
  withBackgrounds,
  withGenGraphNumber,
  withGraphImages,
  withImageSize,
  withRangeGraphSize,
} from "next-captcha/slide";
import { pack, unpack } from "./search-gate";

// ─── 搜索安全验证：滑块拼图（服务端生成 / 服务端判定）───
// 使用 next-captcha 的 slide 模式在服务端生成母图（带缺口阴影）与拼图块。
// 唯一答案（缺口左边缘 x）只写进服务端 HMAC 签名令牌，下发内容里没有答案；
// 前端只拿到图片与非敏感排版参数，提交最终位置后由服务端比对。

const CAPTCHA_TTL_MS = 2 * 60 * 1000;
/** 允许的像素误差（母图坐标系内，300px 宽） */
const SLIDE_TOLERANCE_PX = 6;
const IMAGE_WIDTH = 300;
const IMAGE_HEIGHT = 220;

// 显式注入 canvas 适配器：不依赖 next-captcha 内部的 require 解析
// （在 Next 打包后的运行环境里，包内 require('@napi-rs/canvas') 可能解析失败）。
setCanvasAdapter({
  createCanvas,
  loadImage,
  getContext: (canvas: ReturnType<typeof createCanvas>, type: "2d") => canvas.getContext(type),
});

// 素材来自 yanzhengtu 原图（无损拷贝为英文名，代码/配置/下发内容里不出现中文文件名）
const BACKGROUND_FILES = ["bg-01.webp", "bg-02.webp", "bg-03.webp", "bg-04.webp", "bg-05.webp", "bg-06.webp"];

type GraphAssets = { overlayImage: unknown; shadowImage: unknown; maskImage: unknown };

function roundedRect(
  ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 拼图块的三张图形资源（遮罩 / 描边 / 缺口阴影），只生成一次
function buildGraphAssets(): GraphAssets {
  const size = 128;
  const pad = 10;
  const inner = size - pad * 2;
  const radius = 22;

  const mask = createCanvas(size, size);
  const mc = mask.getContext("2d");
  mc.fillStyle = "#ffffff";
  roundedRect(mc, pad, pad, inner, inner, radius);
  mc.fill();

  const shadow = createCanvas(size, size);
  const sc = shadow.getContext("2d");
  sc.fillStyle = "rgba(0,0,0,0.55)";
  roundedRect(sc, pad, pad, inner, inner, radius);
  sc.fill();

  const overlay = createCanvas(size, size);
  const oc = overlay.getContext("2d");
  oc.strokeStyle = "rgba(255,255,255,0.92)";
  oc.lineWidth = 10;
  roundedRect(oc, pad + 5, pad + 5, inner - 10, inner - 10, radius - 4);
  oc.stroke();

  return { overlayImage: overlay, shadowImage: shadow, maskImage: mask };
}

// 原图先按 cover 语义裁成固定 300×220（只做一次高质量缩放），
// 之后母图 1:1 使用它，拼图块也从同一张裁好的图取，保证块与缺口逐像素对齐。
function coverCanvas(image: { width: number; height: number }, width: number, height: number) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const sa = image.width / image.height;
  const ta = width / height;
  let sx = 0;
  let sy = 0;
  let sw = image.width;
  let sh = image.height;
  if (sa > ta) {
    sw = image.height * ta;
    sx = (image.width - sw) / 2;
  } else if (sa < ta) {
    sh = image.width / ta;
    sy = (image.height - sh) / 2;
  }
  ctx.drawImage(image as never, sx, sy, sw, sh, 0, 0, width, height);
  return canvas;
}

let resourcesPromise: Promise<{
  backgrounds: { file: string; canvas: NapiCanvas }[];
  graph: GraphAssets;
}> | null = null;

// 原图只在首次请求时读入并常驻内存，后续每次生成复用
function loadResources() {
  if (!resourcesPromise) {
    resourcesPromise = (async () => {
      const dir = path.join(process.cwd(), "public", "verify-captcha", "bg");
      const backgrounds = await Promise.all(
        BACKGROUND_FILES.map(async (file) => {
          const image = await loadImage(path.join(dir, file));
          return { file, canvas: coverCanvas(image, IMAGE_WIDTH, IMAGE_HEIGHT) };
        })
      );
      return { backgrounds, graph: buildGraphAssets() };
    })().catch((err) => {
      resourcesPromise = null;
      throw err;
    });
  }
  return resourcesPromise;
}

export type SlideChallenge = {
  token: string;
  master: string;
  tile: string;
  width: number;
  height: number;
  tileW: number;
  tileH: number;
  /** 拼图块起始位置（母图坐标），非答案 */
  startX: number;
  startY: number;
  bg: string;
};

/**
 * 生成一次滑块拼图挑战。
 * 答案（缺口左边缘 x / y）只存在于签名令牌中，响应体不含答案。
 * excludeBg：换图时尽量避开当前背景。
 */
export async function createSlideChallenge(excludeBg?: string): Promise<SlideChallenge> {
  const { backgrounds, graph } = await loadResources();
  const fresh = excludeBg ? backgrounds.filter((b) => b.file !== excludeBg) : backgrounds;
  const pool = fresh.length ? fresh : backgrounds;
  const picked = pool[Math.floor(Math.random() * pool.length)];

  const builder = new SlideBuilder();
  builder.setOptions(
    withImageSize({ width: IMAGE_WIDTH, height: IMAGE_HEIGHT }),
    withRangeGraphSize({ min: 62, max: 70 }),
    withGenGraphNumber(1)
  );
  builder.setResources(withBackgrounds([picked.canvas]), withGraphImages([graph]));

  const data = await builder.make().generate();
  const block = data.getData();
  const master = await data.getMasterImage().toDataURL();

  // 拼图块从「未加阴影的原图裁片」重建：亮度正常、只编码一次（PNG 无损），
  // 与母图缺口逐像素对齐（同一张 300×220 裁片、同一坐标系）。
  const tileCanvas = createCanvas(block.width, block.height);
  const tctx = tileCanvas.getContext("2d");
  tctx.imageSmoothingEnabled = true;
  tctx.imageSmoothingQuality = "high";
  tctx.drawImage(picked.canvas, -block.x, -block.y, IMAGE_WIDTH, IMAGE_HEIGHT);
  tctx.globalCompositeOperation = "destination-in";
  tctx.drawImage(graph.maskImage as never, 0, 0, block.width, block.height);
  tctx.globalCompositeOperation = "source-over";
  tctx.drawImage(graph.overlayImage as never, 0, 0, block.width, block.height);
  const tile = `data:image/png;base64,${tileCanvas.toBuffer("image/png").toString("base64")}`;

  const token = await pack({
    t: "c",
    x: block.x,
    y: block.y,
    exp: Date.now() + CAPTCHA_TTL_MS,
  });

  // 仅本地端到端测试用：把答案写入服务端本地文件，生产环境（NODE_ENV=production）永不生效。
  if (process.env.NODE_ENV !== "production" && process.env.CAPTCHA_ANSWER_LOG) {
    try {
      fs.appendFileSync(process.env.CAPTCHA_ANSWER_LOG, `${token}\t${block.x}\t${block.y}\n`);
    } catch {
      // 测试钩子失败不影响正常验证
    }
  }

  return {
    token,
    master,
    tile,
    width: IMAGE_WIDTH,
    height: IMAGE_HEIGHT,
    tileW: block.width,
    tileH: block.height,
    startX: block.tileX,
    startY: block.tileY,
    bg: picked.file,
  };
}

/** 服务端判定：提交的拼图块左边缘与答案相差不超过容差 */
export async function verifySlideAnswer(token: string, x: number, y: number): Promise<boolean> {
  const p = await unpack(token);
  if (!p || p.t !== "c") return false;
  if (!Number.isFinite(Number(p.exp)) || Date.now() > Number(p.exp)) return false;
  const targetX = Number(p.x);
  const targetY = Number(p.y);
  if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - targetX) <= SLIDE_TOLERANCE_PX && Math.abs(y - targetY) <= SLIDE_TOLERANCE_PX;
}
