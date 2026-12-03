/**
 * ImageHub — encodage et décodage de GIF animés (gifenc + gifuct-js, licences MIT).
 */
import { GIFEncoder, quantize, applyPalette } from "./vendor/gifenc.esm.js";
import { parseGIF, decompressFrames } from "./vendor/gifuct.esm.js";
import { newCanvas, yieldToUI } from "./util.js";

/** Place une image dans un cadre W×H (contenir ou remplir). */
export function fitInto(src, W, H, mode = "contain", bg = null) {
  const out = newCanvas(W, H);
  const c = out.getContext("2d", { willReadFrequently: true });
  if (bg) {
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
  }
  const k = mode === "cover" ? Math.max(W / src.width, H / src.height) : Math.min(W / src.width, H / src.height);
  const w = src.width * k, h = src.height * k;
  c.imageSmoothingQuality = "high";
  c.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
  return out;
}

/**
 * frames : [{ canvas (déjà à la bonne taille), delay (ms) }]
 * opts : { loop: 0 = infini | n, colors: 2..256, transparent: bool, onProgress(i, n) }
 */
export async function encodeGif(frames, { loop = 0, colors = 256, transparent = false, onProgress } = {}) {
  const gif = GIFEncoder();
  const W = frames[0].canvas.width, H = frames[0].canvas.height;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const data = f.canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const format = transparent ? "rgba4444" : "rgb565";
    const palette = quantize(data, colors, { format, oneBitAlpha: transparent });
    const index = applyPalette(data, palette, format);
    const opts = { palette, delay: Math.max(20, Math.round(f.delay)) };
    if (i === 0) opts.repeat = loop === 0 ? 0 : loop === 1 ? -1 : loop - 1;
    if (transparent) {
      const ti = palette.findIndex((p) => p[3] === 0);
      if (ti >= 0) {
        opts.transparent = true;
        opts.transparentIndex = ti;
      }
      opts.dispose = 2;
    }
    gif.writeFrame(index, W, H, opts);
    onProgress?.(i + 1, frames.length);
    if (i % 2 === 1) await yieldToUI();
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: "image/gif" });
}

/** Décode un GIF en images complètes (gestion des modes de remplacement). */
export async function decodeGif(arrayBuffer) {
  const gif = parseGIF(arrayBuffer);
  const raw = decompressFrames(gif, true);
  const W = gif.lsd.width, H = gif.lsd.height;
  const full = newCanvas(W, H);
  const fc = full.getContext("2d", { willReadFrequently: true });
  const patch = newCanvas(1, 1);
  const pc = patch.getContext("2d");
  const frames = [];
  let prev = null;
  for (let i = 0; i < raw.length; i++) {
    const f = raw[i];
    const { width, height, left, top } = f.dims;
    if (f.disposalType === 3) prev = fc.getImageData(0, 0, W, H);
    if (patch.width !== width || patch.height !== height) {
      patch.width = width;
      patch.height = height;
    }
    const img = pc.createImageData(width, height);
    img.data.set(f.patch);
    pc.putImageData(img, 0, 0);
    fc.drawImage(patch, left, top);

    const snap = newCanvas(W, H);
    snap.getContext("2d").drawImage(full, 0, 0);
    frames.push({ canvas: snap, delay: f.delay || 100 });

    if (f.disposalType === 2) fc.clearRect(left, top, width, height);
    else if (f.disposalType === 3 && prev) fc.putImageData(prev, 0, 0);
    if (i % 8 === 7) await yieldToUI();
  }
  return { width: W, height: H, frames };
}
