/** Montage : plusieurs images assemblées en grille ou selon une mise en page. */
import { ImageList } from "../imagelist.js";
import {
  newCanvas, roundRectPath, icon, rangeField, bindRange, bindChoice, debounce, canvasToBlob, formatOf, encodableFormats,
} from "../util.js";

// Cellules en coordonnées 0..1 : [x, y, largeur, hauteur]
const LAYOUTS = {
  grid: { label: "Grille", cells: null },
  row: { label: "Bande ↔", cells: null },
  col: { label: "Bande ↕", cells: null },
  "1+2": { label: "1 + 2", cells: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 0.5], [0.6, 0.5, 0.4, 0.5]] },
  "1+3": { label: "1 + 3", cells: [[0, 0, 1, 0.62], [0, 0.62, 1 / 3, 0.38], [1 / 3, 0.62, 1 / 3, 0.38], [2 / 3, 0.62, 1 / 3, 0.38]] },
  "2+3": { label: "2 + 3", cells: [[0, 0, 0.5, 0.55], [0.5, 0, 0.5, 0.55], [0, 0.55, 1 / 3, 0.45], [1 / 3, 0.55, 1 / 3, 0.45], [2 / 3, 0.55, 1 / 3, 0.45]] },
  mosaic: { label: "Mosaïque", cells: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.25], [0.5, 0.25, 0.5, 0.25], [0, 0.5, 0.25, 0.5], [0.25, 0.5, 0.25, 0.5], [0.5, 0.5, 0.5, 0.5]] },
};

const RATIOS = [["auto", "Auto"], ["1", "1:1"], ["0.8", "4:5"], ["1.5", "3:2"], ["1.7778", "16:9"], ["0.5625", "9:16"], ["0.7071", "A4"]];

let list = null;
let addFilesImpl = null;

function cellsFor(layout, n, cols) {
  if (layout === "row") return Array.from({ length: n }, (_, i) => [i / n, 0, 1 / n, 1]);
  if (layout === "col") return Array.from({ length: n }, (_, i) => [0, i / n, 1, 1 / n]);
  if (layout === "grid") {
    const c = cols || Math.ceil(Math.sqrt(n));
    const r = Math.ceil(n / c);
    const out = [];
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / c);
      // La dernière ligne incomplète est centrée
      const inRow = row === r - 1 ? n - row * c : c;
      const off = (c - inRow) / 2;
      out.push([(off + (i % c)) / c, row / r, 1 / c, 1 / r]);
    }
    return out;
  }
  return LAYOUTS[layout].cells;
}

export default {
  id: "montage",
  title: "Montage photo",
  desc: "Assemble plusieurs images en une seule : grille, bandes ou mises en page toutes prêtes.",
  icon: "layout-grid",
  group: "create",
  kind: "multi",
  addFiles: (files) => addFilesImpl?.(files),

  mount(body, ctx) {
    const { ws, stageAlt, toast, busy, idle, save, pickFiles, openInEditor, prefs } = ctx;
    const fmts = encodableFormats().filter((f) => f.mime !== "image/avif");
    const p = prefs();
    const o = { layout: "grid", cols: 0, ratio: "auto", width: 2000, gap: 1.5, margin: 1.5, radius: 0, bg: "#ffffff", fit: "cover", mime: fmts.some((f) => f.mime === p.format) ? p.format : "image/jpeg" };

    stageAlt.classList.add("center");
    stageAlt.innerHTML = `<div class="result" id="mStage"></div>`;
    const stage = stageAlt.querySelector("#mStage");

    body.innerHTML = `
      <div class="thumbs" id="mList"></div>
      <button class="add-tile" type="button" id="mAdd">${icon("image-plus")} Ajouter des images</button>
      ${ws.has() ? `<button class="btn btn-sm" type="button" id="mAddWs">Ajouter l'image ouverte dans l'éditeur</button>` : ""}
      <hr class="sep">
      <div class="field">
        <span class="label">Mise en page</span>
        <div class="tiles" id="mLayout">${Object.entries(LAYOUTS).map(([k, v]) => `<button type="button" class="tile" data-v="${k}">${v.label}</button>`).join("")}</div>
        <p class="hint" id="mLayoutHint"></p>
      </div>
      <div id="mColsBox">${rangeField("mCols", "Colonnes", { min: 0, max: 8, value: 0 })}</div>
      <div class="field">
        <span class="label">Format</span>
        <div class="tiles c4" id="mRatio">${RATIOS.map(([v, l]) => `<button type="button" class="tile" data-v="${v}">${l}</button>`).join("")}</div>
      </div>
      <div class="field">
        <span class="label">Remplissage des cases</span>
        <div class="seg" id="mFit"><button type="button" data-v="cover">Remplir (recadre)</button><button type="button" data-v="contain">Contenir (entière)</button></div>
      </div>
      ${rangeField("mGap", "Espacement", { min: 0, max: 8, step: 0.25, value: o.gap, unit: " %" })}
      ${rangeField("mMargin", "Bordure", { min: 0, max: 10, step: 0.25, value: o.margin, unit: " %" })}
      ${rangeField("mRadius", "Coins arrondis", { min: 0, max: 30, value: o.radius, unit: " %" })}
      <div class="row">
        <div class="field none"><label class="label" for="mBg">Fond</label><input type="color" id="mBg" value="${o.bg}"></div>
        <div class="field"><label class="label" for="mWidth">Largeur finale</label><div class="unit-input"><input type="number" id="mWidth" min="200" max="8000" step="100" value="${o.width}"><span>px</span></div></div>
      </div>
      <div class="field">
        <span class="label">Format du fichier</span>
        <div class="seg" id="mFmt">${fmts.map((f) => `<button type="button" data-v="${f.mime}">${f.label}</button>`).join("")}</div>
      </div>
      <button class="btn btn-primary btn-block" type="button" id="mSave">${icon("download")}Télécharger le montage</button>
      <button class="btn btn-block" type="button" id="mEdit">Continuer dans l'éditeur</button>
      <button class="btn btn-sm btn-danger" type="button" id="mClear">Vider la liste</button>`;

    const $ = (s) => body.querySelector(s);

    const compose = (W) => {
      const items = list.items;
      const n = items.length;
      let cells = cellsFor(o.layout, n, o.cols);
      cells = cells.slice(0, n);
      const imgs = items.slice(0, cells.length).map((it) => it.canvas);

      // Hauteur : ratio choisi, ou « auto » selon la mise en page
      let H;
      if (o.ratio !== "auto") H = W / +o.ratio;
      else if (o.layout === "row") H = W / imgs.reduce((s, c) => s + c.width / c.height, 0);
      else if (o.layout === "col") H = W * imgs.reduce((s, c) => s + c.height / c.width, 0);
      else if (o.layout === "grid") {
        const c = o.cols || Math.ceil(Math.sqrt(n));
        const avg = imgs.reduce((s, x) => s + x.width / x.height, 0) / imgs.length;
        H = (W / c / avg) * Math.ceil(n / c);
      } else H = W;
      H = Math.min(Math.round(H), 16000);

      // Bandes « auto » : chaque case prend la largeur (ou hauteur) qui garde les proportions
      if (o.ratio === "auto" && (o.layout === "row" || o.layout === "col")) {
        const sizes = imgs.map((c) => (o.layout === "row" ? c.width / c.height : c.height / c.width));
        const total = sizes.reduce((a, b) => a + b, 0);
        let acc = 0;
        cells = sizes.map((s) => {
          const cell = o.layout === "row" ? [acc / total, 0, s / total, 1] : [0, acc / total, 1, s / total];
          acc += s;
          return cell;
        });
      }

      const out = newCanvas(W, H);
      const c = out.getContext("2d");
      c.fillStyle = o.bg;
      c.fillRect(0, 0, W, H);
      const side = Math.min(W, H);
      const m = (side * o.margin) / 100, g = (side * o.gap) / 100;
      const bw = W - 2 * m + g, bh = H - 2 * m + g;
      cells.forEach(([x, y, w, h], i) => {
        const cx = m + x * bw, cy = m + y * bh, cw = w * bw - g, ch = h * bh - g;
        if (cw < 1 || ch < 1) return;
        const img = imgs[i];
        c.save();
        roundRectPath(c, cx, cy, cw, ch, (Math.min(cw, ch) * o.radius) / 100);
        c.clip();
        const k = o.fit === "cover" ? Math.max(cw / img.width, ch / img.height) : Math.min(cw / img.width, ch / img.height);
        const iw = img.width * k, ih = img.height * k;
        c.imageSmoothingQuality = "high";
        c.drawImage(img, cx + (cw - iw) / 2, cy + (ch - ih) / 2, iw, ih);
        c.restore();
      });
      return { canvas: out, used: cells.length };
    };

    const preview = debounce(() => {
      const n = list.items.length;
      const fixed = LAYOUTS[o.layout].cells;
      $("#mLayoutHint").textContent = fixed ? `Cette mise en page utilise ${fixed.length} images${n > fixed.length ? ` (les ${n - fixed.length} dernières sont ignorées)` : n < fixed.length ? ` (il en manque ${fixed.length - n})` : ""}.` : "";
      $("#mColsBox").hidden = o.layout !== "grid";
      if (!n) {
        stage.innerHTML = `<div class="empty-state">${icon("layout-grid")}<p>Ajoute des images pour composer ton montage<br>(ou glisse-les ici).</p></div>`;
        return;
      }
      const { canvas } = compose(900);
      stage.innerHTML = "";
      stage.append(canvas);
      stage.insertAdjacentHTML("beforeend", `<span class="badge">Aperçu · ${o.width} × ${Math.round((canvas.height * o.width) / 900)} px</span>`);
    }, 80);

    list ||= new ImageList(null, {});
    list.el = $("#mList");
    list.opts = { max: 40, onChange: preview };
    list.render();

    addFilesImpl = async (files) => {
      busy("Ajout des images…");
      try {
        await list.addFiles(files, (i, n) => busy(`Ajout des images… ${i + 1}/${n}`, (i + 1) / n));
      } finally {
        idle();
      }
    };

    $("#mAdd").addEventListener("click", async () => {
      const files = await pickFiles({ multiple: true });
      if (files.length) addFilesImpl(files);
    });
    $("#mAddWs")?.addEventListener("click", () => {
      list.addCanvas(ws.copy(), ws.name);
      list.render();
      preview();
    });
    $("#mClear").addEventListener("click", () => list.clear());

    bindChoice($("#mLayout"), (v) => { o.layout = v; preview(); }).set(o.layout);
    bindRange(body, "mCols", (v) => { o.cols = v; preview(); }, (v) => (v ? v : "auto"));
    bindChoice($("#mRatio"), (v) => { o.ratio = v; preview(); }).set(o.ratio);
    bindChoice($("#mFit"), (v) => { o.fit = v; preview(); }).set(o.fit);
    bindChoice($("#mFmt"), (v) => (o.mime = v)).set(o.mime);
    bindRange(body, "mGap", (v) => { o.gap = v; preview(); });
    bindRange(body, "mMargin", (v) => { o.margin = v; preview(); });
    bindRange(body, "mRadius", (v) => { o.radius = v; preview(); });
    $("#mBg").addEventListener("input", (e) => { o.bg = e.target.value; preview(); });
    $("#mWidth").addEventListener("change", (e) => { o.width = Math.min(8000, Math.max(200, +e.target.value || 2000)); e.target.value = o.width; preview(); });

    const final = () => {
      if (!list.items.length) {
        toast("Ajoute d'abord des images.");
        return null;
      }
      return compose(o.width).canvas;
    };
    $("#mSave").addEventListener("click", async () => {
      busy("Création du montage…");
      try {
        const c = final();
        if (!c) return;
        const blob = await canvasToBlob(c, o.mime, formatOf(o.mime).lossy ? p.quality / 100 : undefined);
        await save(blob, `montage.${formatOf(o.mime).ext}`, { tool: "Montage", thumbSource: c });
      } catch (err) {
        toast("Échec : " + err.message, "error");
      } finally {
        idle();
      }
    });
    $("#mEdit").addEventListener("click", () => {
      const c = final();
      if (c) openInEditor(c, "montage.png");
    });

    preview();
  },
};
