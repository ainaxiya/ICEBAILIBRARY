// 部署前烟雾测试：确认服务器上原生 canvas 与 next-captcha 可用（不依赖线上流量）。
// 在独立构建目录执行：node scripts/captcha-smoke.mjs
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { setCanvasAdapter } from "next-captcha/base/canvas-adapter";
import { SlideBuilder, withBackgrounds, withGraphImages, withImageSize } from "next-captcha/slide";

setCanvasAdapter({
  createCanvas,
  loadImage,
  getContext: (canvas, type) => canvas.getContext(type),
});

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function graphAssets() {
  const size = 128;
  const mask = createCanvas(size, size);
  const mc = mask.getContext("2d");
  mc.fillStyle = "#fff";
  roundedRect(mc, 10, 10, size - 20, size - 20, 22);
  mc.fill();

  const shadow = createCanvas(size, size);
  const sc = shadow.getContext("2d");
  sc.fillStyle = "rgba(0,0,0,0.55)";
  roundedRect(sc, 10, 10, size - 20, size - 20, 22);
  sc.fill();

  const overlay = createCanvas(size, size);
  const oc = overlay.getContext("2d");
  oc.strokeStyle = "rgba(255,255,255,0.92)";
  oc.lineWidth = 10;
  roundedRect(oc, 15, 15, size - 30, size - 30, 18);
  oc.stroke();

  return { overlayImage: overlay, shadowImage: shadow, maskImage: mask };
}

const bg = createCanvas(640, 480);
const bc = bg.getContext("2d");
bc.fillStyle = "#24506e";
bc.fillRect(0, 0, 640, 480);
bc.fillStyle = "#7fb2d6";
bc.fillRect(80, 60, 220, 160);
const bgImage = await loadImage(bg.toBuffer("image/png"));

const builder = new SlideBuilder();
builder.setOptions(withImageSize({ width: 300, height: 220 }));
builder.setResources(withBackgrounds([bgImage]), withGraphImages([graphAssets()]));
const data = await builder.make().generate();
const block = data.getData();
const master = await data.getMasterImage().toBuffer();
const tile = await data.getTileImage().toBuffer();

if (!block || !(block.width > 0) || !(block.height > 0) || master.length < 1000 || tile.length < 500) {
  console.error("CAPTCHA_SMOKE_FAIL", JSON.stringify({ block, master: master.length, tile: tile.length }));
  process.exit(1);
}
console.log(
  `CAPTCHA_SMOKE_OK block=${block.width}x${block.height} x=${block.x} master=${master.length}B tile=${tile.length}B`
);
