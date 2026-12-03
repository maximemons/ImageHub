/**
 * ImageHub — traitements de pixels faits à la main.
 * Même rendu sur tous les navigateurs (Safari ne gère pas toujours ctx.filter).
 */
import { newCanvas } from "./util.js";

/* ---------- Matrice de couleur (4 lignes × 5 colonnes : r, g, b, a, décalage) ---------- */

const ID = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

function mul(a, b) {
  // a ∘ b : on applique b puis a
  const out = new Array(20);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      let v = c === 4 ? a[r * 5 + 4] : 0;
      for (let k = 0; k < 4; k++) v += a[r * 5 + k] * b[k * 5 + c];
      out[r * 5 + c] = v;
    }
  }
  return out;
}

const mix = (m, t) => ID.map((v, i) => v + (m[i] - v) * t);

function saturateM(s) {
  return [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0, 0,
    0, 0, 0, 1, 0,
  ];
}
function hueM(deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0, 0,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0, 0,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0, 0,
    0, 0, 0, 1, 0,
  ];
}
const SEPIA = [0.393, 0.769, 0.189, 0, 0, 0.349, 0.686, 0.168, 0, 0, 0.272, 0.534, 0.131, 0, 0, 0, 0, 0, 1, 0];

export const DEFAULT_ADJUST = {
  brightness: 0, contrast: 0, saturation: 0, hue: 0, temperature: 0,
  grayscale: 0, sepia: 0, invert: 0, blur: 0, sharpen: 0, vignette: 0,
};

export function isNeutral(p) {
  return Object.keys(DEFAULT_ADJUST).every((k) => !p[k]);
}

function buildMatrix(p) {
  let m = ID.slice();
  const then = (n) => (m = mul(n, m));
  if (p.brightness) {
    const b = (p.brightness / 100) * 255 * 0.6;
    then([1, 0, 0, 0, b, 0, 1, 0, 0, b, 0, 0, 1, 0, b, 0, 0, 0, 1, 0]);
  }
  if (p.contrast) {
    const c = p.contrast > 0 ? 1 + (p.contrast / 100) * 1.5 : 1 + p.contrast / 100;
    const o = 128 * (1 - c);
    then([c, 0, 0, 0, o, 0, c, 0, 0, o, 0, 0, c, 0, o, 0, 0, 0, 1, 0]);
  }
  if (p.saturation) then(saturateM(1 + p.saturation / 100));
  if (p.hue) then(hueM(p.hue));
  if (p.temperature) {
    const t = (p.temperature / 100) * 40;
    then([1, 0, 0, 0, t, 0, 1, 0, 0, t * 0.15, 0, 0, 1, 0, -t, 0, 0, 0, 1, 0]);
  }
  if (p.grayscale) then(mix(saturateM(0), p.grayscale / 100));
  if (p.sepia) then(mix(SEPIA, p.sepia / 100));
  if (p.invert) {
    const t = p.invert / 100, k = 1 - 2 * t, o = 255 * t;
    then([k, 0, 0, 0, o, 0, k, 0, 0, o, 0, 0, k, 0, o, 0, 0, 0, 1, 0]);
  }
  return m;
}

function applyMatrix(d, m) {
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
    d[i] = m[0] * r + m[1] * g + m[2] * b + m[3] * a + m[4];
    d[i + 1] = m[5] * r + m[6] * g + m[7] * b + m[8] * a + m[9];
    d[i + 2] = m[10] * r + m[11] * g + m[12] * b + m[13] * a + m[14];
  }
}

/* ---------- Flou (3 passes de flou en boîte ≈ flou gaussien) ---------- */

function boxPass(src, dst, w, h, r, horizontal) {
  const len = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const step = horizontal ? 4 : w * 4;
  const lineStep = horizontal ? w * 4 : 4;
  const div = 2 * r + 1;
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    for (let c = 0; c < 4; c++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += src[base + Math.min(len - 1, Math.max(0, k)) * step + c];
      for (let i = 0; i < len; i++) {
        dst[base + i * step + c] = acc / div;
        const out = Math.max(0, i - r);
        const inn = Math.min(len - 1, i + r + 1);
        acc += src[base + inn * step + c] - src[base + out * step + c];
      }
    }
  }
}

/** Flou en place sur un ImageData. */
export function blurImageData(img, radius) {
  const r = Math.round(radius);
  if (r < 1) return img;
  const { width: w, height: h, data } = img;
  // Pré-multiplication par l'alpha pour éviter les halos sombres sur la transparence
  const buf = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    buf[i] = data[i] * a; buf[i + 1] = data[i + 1] * a; buf[i + 2] = data[i + 2] * a; buf[i + 3] = data[i + 3];
  }
  const tmp = new Float32Array(data.length);
  const rr = Math.max(1, Math.round(r / 1.7));
  for (let pass = 0; pass < 3; pass++) {
    boxPass(buf, tmp, w, h, rr, true);
    boxPass(tmp, buf, w, h, rr, false);
  }
  for (let i = 0; i < data.length; i += 4) {
    const a = buf[i + 3];
    const k = a > 0 ? 255 / a : 0;
    data[i] = buf[i] * k; data[i + 1] = buf[i + 1] * k; data[i + 2] = buf[i + 2] * k; data[i + 3] = a;
  }
  return img;
}

/** Renvoie un nouveau canvas flouté. */
export function blurCanvas(src, radius) {
  const out = newCanvas(src.width, src.height);
  const c = out.getContext("2d", { willReadFrequently: true });
  c.drawImage(src, 0, 0);
  if (radius >= 1) {
    const img = c.getImageData(0, 0, out.width, out.height);
    blurImageData(img, radius);
    c.putImageData(img, 0, 0);
  }
  return out;
}

/** Pixellise tout un canvas (taille de bloc en pixels). */
export function pixelateCanvas(src, block) {
  block = Math.max(2, Math.round(block));
  const small = newCanvas(Math.ceil(src.width / block), Math.ceil(src.height / block));
  const sc = small.getContext("2d");
  sc.imageSmoothingEnabled = true;
  sc.imageSmoothingQuality = "medium";
  sc.drawImage(src, 0, 0, small.width, small.height);
  const out = newCanvas(src.width, src.height);
  const oc = out.getContext("2d");
  oc.imageSmoothingEnabled = false;
  oc.drawImage(small, 0, 0, small.width * block, small.height * block);
  return out;
}

/**
 * Applique tous les réglages à un canvas.
 * scale : rapport taille traitée / taille réelle (pour que flou et netteté
 * aient le même rendu en aperçu réduit et à l'export).
 */
export function applyAdjustments(src, p, scale = 1) {
  const out = newCanvas(src.width, src.height);
  const c = out.getContext("2d", { willReadFrequently: true });
  c.drawImage(src, 0, 0);
  if (isNeutral(p)) return out;

  const img = c.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  const m = buildMatrix(p);
  if (m.some((v, i) => Math.abs(v - ID[i]) > 1e-6)) applyMatrix(d, m);

  // Flou relatif à la taille de l'image : même rendu en aperçu et à l'export
  if (p.blur > 0) blurImageData(img, (p.blur * Math.max(src.width, src.height)) / 1000);

  if (p.sharpen > 0) {
    const copy = new ImageData(new Uint8ClampedArray(d), img.width, img.height);
    blurImageData(copy, Math.max(1, 2 * scale));
    const amt = (p.sharpen / 100) * 1.6;
    const b = copy.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = d[i] + (d[i] - b[i]) * amt;
      d[i + 1] = d[i + 1] + (d[i + 1] - b[i + 1]) * amt;
      d[i + 2] = d[i + 2] + (d[i + 2] - b[i + 2]) * amt;
    }
  }
  c.putImageData(img, 0, 0);

  if (p.vignette > 0) {
    const w = out.width, h = out.height;
    const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.hypot(w, h) / 2);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${(p.vignette / 100) * 0.85})`);
    c.globalCompositeOperation = "source-atop";
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = "source-over";
  }
  return out;
}
