/**
 * ImageHub — petites fonctions partagées.
 */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const icon = (name, cls = "ic") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function formatBytes(n) {
  if (n == null || isNaN(n)) return "—";
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} Ko`;
  return `${(n / 1024 / 1024).toFixed(2)} Mo`;
}

export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
export const yieldToUI = () => new Promise((r) => setTimeout(r, 0));

export function debounce(fn, ms = 120) {
  let t;
  const d = (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
  d.cancel = () => clearTimeout(t);
  return d;
}

/** Appelle fn au plus une fois par image affichée. */
export function rafThrottle(fn) {
  let queued = false;
  let args;
  return (...a) => {
    args = a;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn(...args);
    });
  };
}

export function newCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function cloneCanvas(src) {
  const c = newCanvas(src.width, src.height);
  c.getContext("2d").drawImage(src, 0, 0);
  return c;
}

export function ctx2d(canvas, opts) {
  return canvas.getContext("2d", opts);
}

/** Décode un fichier image en canvas (l'orientation EXIF est appliquée par le navigateur). */
export async function blobToCanvas(blob) {
  if (blob.type !== "image/svg+xml" && "createImageBitmap" in window) {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
      const c = newCanvas(bmp.width, bmp.height);
      c.getContext("2d").drawImage(bmp, 0, 0);
      bmp.close?.();
      return c;
    } catch {
      /* on retente avec <img> */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImg(url);
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (!w || !h) {
      w = 1024;
      h = 1024;
    }
    // Les SVG sans taille sont rendus à 1024 px de large
    if (blob.type === "image/svg+xml" && Math.max(w, h) < 1024) {
      const k = 1024 / Math.max(w, h);
      w *= k;
      h *= k;
    }
    const c = newCanvas(w, h);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image illisible par ce navigateur."));
    img.src = src;
  });
}

export function canvasToBlob(canvas, type = "image/png", quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Export impossible dans ce format."))), type, quality);
  });
}

export function readAsDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function dataURLToBlob(dataURL) {
  const [head, data] = dataURL.split(",");
  const mime = head.match(/:(.*?);/)[1];
  const bin = atob(data);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const baseName = (name = "image") => name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[^\p{L}\p{N} ._-]+/gu, "_").trim() || "image";

export const FORMATS = [
  { mime: "image/jpeg", ext: "jpg", label: "JPEG", lossy: true, alpha: false },
  { mime: "image/png", ext: "png", label: "PNG", lossy: false, alpha: true },
  { mime: "image/webp", ext: "webp", label: "WebP", lossy: true, alpha: true },
  { mime: "image/avif", ext: "avif", label: "AVIF", lossy: true, alpha: true },
];
export const formatOf = (mime) => FORMATS.find((f) => f.mime === mime) || FORMATS[1];

const typeSupport = new Map();
/** Le navigateur sait-il encoder ce format ? */
export function canEncode(mime) {
  if (typeSupport.has(mime)) return typeSupport.get(mime);
  const c = newCanvas(2, 2);
  const ok = c.toDataURL(mime).startsWith(`data:${mime}`);
  typeSupport.set(mime, ok);
  return ok;
}
export const encodableFormats = () => FORMATS.filter((f) => canEncode(f.mime));

const scripts = new Map();
export function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.onload = resolve;
        s.onerror = () => {
          scripts.delete(src);
          reject(new Error(`Chargement impossible : ${src}`));
        };
        document.head.appendChild(s);
      })
    );
  }
  return scripts.get(src);
}

export async function getJSZip() {
  await loadScript("js/vendor/jszip.min.js");
  return window.JSZip;
}
export async function getPiexif() {
  await loadScript("js/vendor/piexif.js");
  return window.piexif;
}

/** Réduit un canvas pour l'affichage (garde les proportions). */
export function fitCanvas(src, maxSide, smoothing = true) {
  const k = Math.min(1, maxSide / Math.max(src.width, src.height));
  if (k === 1) return src;
  return scaleCanvas(src, Math.round(src.width * k), Math.round(src.height * k), smoothing);
}

/** Redimensionne proprement, par paliers de 50 % quand on réduit beaucoup. */
export function scaleCanvas(src, w, h, smoothing = true) {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  let cur = src;
  if (smoothing) {
    while (cur.width / 2 >= w && cur.height / 2 >= h) {
      const half = newCanvas(cur.width / 2, cur.height / 2);
      const hc = half.getContext("2d");
      hc.imageSmoothingQuality = "high";
      hc.drawImage(cur, 0, 0, half.width, half.height);
      cur = half;
    }
  }
  const out = newCanvas(w, h);
  const oc = out.getContext("2d");
  oc.imageSmoothingEnabled = smoothing;
  oc.imageSmoothingQuality = "high";
  oc.drawImage(cur, 0, 0, w, h);
  return out;
}

export function hexToRgb(hex) {
  const m = hex.replace("#", "");
  const n = parseInt(m.length === 3 ? m.replace(/./g, "$&$&") : m, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

export const isImageFile = (f) => f && (f.type.startsWith("image/") || /\.(heic|heif|avif|webp|jpe?g|png|gif|bmp|svg|ico)$/i.test(f.name));

/** Dessine un rectangle à coins arrondis (chemin seulement). */
export function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ---------- Petits bouts d'interface pour les panneaux ---------- */

export function rangeField(id, label, { min, max, step = 1, value, unit = "" }) {
  return `<div class="field">
    <label class="label" for="${id}">${label} <output id="${id}Out">${value}${unit}</output></label>
    <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" data-unit="${unit}">
  </div>`;
}

/** Relie un curseur à son affichage et appelle fn(valeur) à chaque mouvement. */
export function bindRange(root, id, fn, fmt) {
  const input = root.querySelector("#" + id);
  const out = root.querySelector("#" + id + "Out");
  const unit = input.dataset.unit || "";
  const show = () => {
    if (out) out.textContent = (fmt ? fmt(+input.value) : input.value) + unit;
  };
  input.addEventListener("input", () => {
    show();
    fn?.(+input.value);
  });
  show();
  return {
    el: input,
    get: () => +input.value,
    set: (v) => {
      input.value = v;
      show();
    },
  };
}

/** Boutons à choix unique (classe .seg ou .tiles). */
export function bindChoice(container, fn) {
  const btns = [...container.querySelectorAll("button[data-v]")];
  const set = (v) => {
    btns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === String(v))));
  };
  btns.forEach((b) =>
    b.addEventListener("click", () => {
      set(b.dataset.v);
      fn?.(b.dataset.v);
    })
  );
  return {
    set,
    get: () => btns.find((b) => b.getAttribute("aria-pressed") === "true")?.dataset.v,
  };
}
