/** Compresser et convertir : format, qualité ou poids cible, dimensions max, EXIF. */
import {
  canvasToBlob, blobToCanvas, scaleCanvas, newCanvas, formatBytes, formatOf, baseName, debounce,
  rangeField, bindRange, bindChoice, fitCanvas, icon,
} from "../util.js";
import { jpegWithExif, exifCount } from "./exif.js";
import { quantize, applyPalette } from "../vendor/gifenc.esm.js";

const SIZES = [["0", "Originale"], ["3840", "3840"], ["2560", "2560"], ["1920", "1920"], ["1280", "1280"], ["800", "800"]];

/** Encode l'image avec les réglages donnés. */
async function encode(src, s, exif) {
  let c = src;
  if (s.maxSide && Math.max(c.width, c.height) > s.maxSide) {
    const k = s.maxSide / Math.max(c.width, c.height);
    c = scaleCanvas(c, c.width * k, c.height * k);
  }
  const fmt = formatOf(s.mime);
  if (!fmt.alpha) {
    const flat = newCanvas(c.width, c.height);
    const x = flat.getContext("2d");
    x.fillStyle = s.bg;
    x.fillRect(0, 0, flat.width, flat.height);
    x.drawImage(c, 0, 0);
    c = flat;
  }
  if (s.mime === "image/png" && s.png256) {
    const q = newCanvas(c.width, c.height);
    const x = q.getContext("2d", { willReadFrequently: true });
    x.drawImage(c, 0, 0);
    const img = x.getImageData(0, 0, q.width, q.height);
    const palette = quantize(img.data, 256, { format: "rgba4444", oneBitAlpha: false });
    const idx = applyPalette(img.data, palette, "rgba4444");
    const d = img.data;
    for (let i = 0; i < idx.length; i++) {
      const p = palette[idx[i]];
      d[i * 4] = p[0]; d[i * 4 + 1] = p[1]; d[i * 4 + 2] = p[2]; d[i * 4 + 3] = p[3] ?? 255;
    }
    x.putImageData(img, 0, 0);
    c = q;
  }
  let blob = await canvasToBlob(c, s.mime, fmt.lossy ? s.quality / 100 : undefined);
  if (s.mime === "image/jpeg" && s.keepExif && exifCount(exif)) {
    blob = await jpegWithExif(blob, exif, { width: c.width, height: c.height });
  }
  return { blob, width: c.width, height: c.height };
}

export default {
  id: "compresser",
  title: "Compresser et convertir",
  desc: "Choisis le format et la qualité, ou un poids à ne pas dépasser. Le résultat s'affiche tel qu'il sera enregistré.",
  icon: "file-down",
  group: "export",
  kind: "single",

  mount(body, ctx) {
    const { ws, toast, save, prefs, formats } = ctx;
    const avail = formats();
    const p = prefs();
    const s = {
      mime: avail.some((f) => f.mime === p.format) ? p.format : avail.find((f) => f.mime === "image/webp")?.mime || "image/jpeg",
      quality: p.quality,
      mode: "quality",
      target: 200,
      maxSide: 0,
      bg: "#ffffff",
      png256: false,
      keepExif: false,
    };
    let result = null;
    let resultView = null;
    let decodedFull = null; // résultat décodé, pour suivre la résolution d'affichage (zoom)
    let compare = false;
    let job = 0;
    const nExif = exifCount(ws.exif);

    body.innerHTML = `
      <div class="field">
        <span class="label">Format</span>
        <div class="seg" id="kFmt">${avail.map((f) => `<button type="button" data-v="${f.mime}">${f.label}</button>`).join("")}</div>
        <p class="hint" id="kFmtHint"></p>
      </div>
      <div id="kLossy" style="display:flex;flex-direction:column;gap:12px">
        <div class="seg" id="kMode">
          <button type="button" data-v="quality">Par qualité</button>
          <button type="button" data-v="target">Par poids cible</button>
        </div>
        <div id="kQBox">${rangeField("kQ", "Qualité", { min: 5, max: 100, value: s.quality, unit: " %" })}</div>
        <div class="field" id="kTBox" hidden>
          <label class="label" for="kT">Poids maximum</label>
          <div class="unit-input"><input type="number" id="kT" min="5" step="10" value="${s.target}"><span>Ko</span></div>
        </div>
      </div>
      <label class="check" id="kPngBox" hidden><input type="checkbox" id="kPng256"> Réduire à 256 couleurs (beaucoup plus léger)</label>
      <div class="field">
        <span class="label">Côté le plus long (px)</span>
        <div class="tiles" id="kSize">${SIZES.map(([v, l]) => `<button type="button" class="tile" data-v="${v}">${l}</button>`).join("")}</div>
      </div>
      <div class="field" id="kBgBox" hidden>
        <label class="label" for="kBg">Fond à la place de la transparence</label>
        <input type="color" id="kBg" value="#ffffff">
      </div>
      <label class="check" id="kExifBox" ${nExif ? "" : "hidden"}><input type="checkbox" id="kExif"> Garder les EXIF (${nExif} champ${nExif > 1 ? "s" : ""}, JPEG)</label>

      <div class="stats">
        <div class="stat"><span>Avant</span><strong id="kBefore">${ws.origBlob ? formatBytes(ws.origBlob.size) : "—"}</strong></div>
        <div class="stat" id="kAfterBox"><span>Après</span><strong id="kAfter">…</strong></div>
        <div class="stat" id="kGainBox"><span>Gain</span><strong id="kGain">…</strong></div>
        <div class="stat"><span>Dimensions</span><strong id="kDims">…</strong></div>
      </div>
      <p class="hint" id="kWarn"></p>
      <button class="btn" type="button" id="kCompare">${icon("eye")}Maintenir pour voir l'original</button>
      <button class="btn btn-primary btn-block" type="button" id="kSave">${icon("download")}Télécharger</button>`;

    const $ = (q) => body.querySelector(q);
    const hasAlpha = (() => {
      const t = fitCanvas(ws.viewImage(), 200);
      const d = t.getContext("2d").getImageData(0, 0, t.width, t.height).data;
      for (let i = 3; i < d.length; i += 16) if (d[i] < 250) return true;
      return false;
    })();

    const refreshUI = () => {
      const f = formatOf(s.mime);
      $("#kLossy").hidden = !f.lossy;
      $("#kPngBox").hidden = s.mime !== "image/png";
      $("#kBgBox").hidden = f.alpha || !hasAlpha;
      $("#kExifBox").hidden = !nExif || s.mime !== "image/jpeg";
      $("#kQBox").hidden = s.mode !== "quality";
      $("#kTBox").hidden = s.mode !== "target";
      const hints = {
        "image/jpeg": "Idéal pour les photos. Pas de transparence.",
        "image/png": "Sans perte, garde la transparence. Lourd pour les photos.",
        "image/webp": "Léger et compatible partout aujourd'hui. Garde la transparence.",
        "image/avif": "Le plus léger, mais encodage plus lent et support plus récent.",
      };
      $("#kFmtHint").textContent = hints[s.mime] || "";
    };

    const run = debounce(async () => {
      const my = ++job;
      $("#kAfter").textContent = "…";
      $("#kGain").textContent = "…";
      $("#kWarn").textContent = "";
      try {
        let out;
        if (s.mode === "target" && formatOf(s.mime).lossy) {
          // Recherche de la meilleure qualité sous le poids demandé
          const limit = s.target * 1024;
          let lo = 2, hi = 98, best = null, smallest = null;
          for (let i = 0; i < 7 && my === job; i++) {
            const q = Math.round((lo + hi) / 2);
            const r = await encode(ws.image, { ...s, quality: q }, ws.exif);
            if (!smallest || r.blob.size < smallest.blob.size) smallest = { ...r, q };
            if (r.blob.size <= limit) { best = { ...r, q }; lo = q + 1; }
            else hi = q - 1;
            if (lo > hi) break;
          }
          out = best || smallest;
          if (my !== job) return;
          $("#kWarn").textContent = best
            ? `Qualité retenue : ${out.q} %`
            : `Impossible de descendre sous ${s.target} Ko à cette taille : réduis les dimensions.`;
        } else {
          out = await encode(ws.image, s, ws.exif);
        }
        if (my !== job) return;
        result = out;
        const before = ws.origBlob?.size;
        $("#kAfter").textContent = formatBytes(out.blob.size);
        $("#kDims").textContent = `${out.width} × ${out.height}`;
        if (before) {
          const gain = 1 - out.blob.size / before;
          $("#kGain").textContent = (gain >= 0 ? "−" : "+") + Math.abs(Math.round(gain * 100)) + " %";
          $("#kGainBox").className = "stat " + (gain >= 0 ? "good" : "bad");
          $("#kAfterBox").className = "stat " + (gain >= 0 ? "good" : "bad");
          if (gain < 0 && !$("#kWarn").textContent) $("#kWarn").textContent = "Le fichier grossit : essaie un autre format ou une qualité plus basse.";
        } else {
          $("#kGain").textContent = "—";
        }
        const decoded = await blobToCanvas(out.blob);
        if (my !== job) return;
        decodedFull = decoded;
        resultView = fitCanvas(decoded, Math.max(ws.view.width, ws.view.height));
        ws.requestRender();
      } catch (err) {
        if (my !== job) return;
        $("#kAfter").textContent = "Erreur";
        $("#kWarn").textContent = err.message;
      }
    }, 250);

    ws.drawBase = (c) => {
      const side = Math.max(ws.view.width, ws.view.height);
      if (decodedFull && resultView && Math.max(resultView.width, resultView.height) !== side) resultView = fitCanvas(decodedFull, side);
      const src = !compare && resultView ? resultView : ws.viewImage();
      c.drawImage(src, 0, 0, ws.view.width, ws.view.height);
    };

    bindChoice($("#kFmt"), (v) => { s.mime = v; refreshUI(); run(); }).set(s.mime);
    bindChoice($("#kMode"), (v) => { s.mode = v; refreshUI(); run(); }).set(s.mode);
    bindChoice($("#kSize"), (v) => { s.maxSide = +v; run(); }).set("0");
    bindRange(body, "kQ", (v) => { s.quality = v; run(); });
    $("#kT").addEventListener("input", (e) => { s.target = Math.max(5, +e.target.value || 5); run(); });
    $("#kBg").addEventListener("input", (e) => { s.bg = e.target.value; run(); });
    $("#kPng256").addEventListener("change", (e) => { s.png256 = e.target.checked; run(); });
    $("#kExif")?.addEventListener("change", (e) => { s.keepExif = e.target.checked; run(); });

    const cmp = $("#kCompare");
    const on = () => { compare = true; ws.render(); };
    const off = () => { compare = false; ws.render(); };
    cmp.addEventListener("pointerdown", on);
    cmp.addEventListener("pointerup", off);
    cmp.addEventListener("pointerleave", off);

    $("#kSave").addEventListener("click", async () => {
      if (!result) return toast("Calcul en cours, réessaie dans un instant.");
      const ext = formatOf(s.mime).ext;
      await save(result.blob, `${baseName(ws.name)}.${ext}`, { tool: "Compression", w: result.width, h: result.height });
    });

    refreshUI();
    run();
  },
};
