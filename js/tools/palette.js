/** Palette : couleurs dominantes + pipette pour prélever une couleur précise. */
import { fitCanvas, rgbToHex, rgbToHsl, copyText, esc, icon, rangeField, bindRange, newCanvas, canvasToBlob, baseName } from "../util.js";

/** K-moyennes sur un échantillon de pixels. */
function dominantColors(src, k) {
  const small = fitCanvas(src, 160);
  const d = small.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, small.width, small.height).data;
  const pts = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) pts.push([d[i], d[i + 1], d[i + 2]]);
  if (!pts.length) return [];
  // Départ : k-means++ simplifié (centres éloignés les uns des autres)
  const centers = [pts[Math.floor(pts.length / 2)].slice()];
  while (centers.length < k) {
    let best = null, bestD = -1;
    for (let i = 0; i < pts.length; i += 7) {
      const p = pts[i];
      const dm = Math.min(...centers.map((c) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2));
      if (dm > bestD) { bestD = dm; best = p; }
    }
    if (!best || bestD === 0) break;
    centers.push(best.slice());
  }
  const assign = new Uint16Array(pts.length);
  for (let it = 0; it < 12; it++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      let bi = 0, bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const C = centers[c];
        const dd = (p[0] - C[0]) ** 2 + (p[1] - C[1]) ** 2 + (p[2] - C[2]) ** 2;
        if (dd < bd) { bd = dd; bi = c; }
      }
      assign[i] = bi;
      const s = sums[bi];
      s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    centers.forEach((c, i) => {
      const s = sums[i];
      if (s[3]) { c[0] = s[0] / s[3]; c[1] = s[1] / s[3]; c[2] = s[2] / s[3]; c[3] = s[3]; }
      else c[3] = 0;
    });
  }
  return centers
    .filter((c) => c[3] > 0)
    .map((c) => ({ rgb: c.slice(0, 3).map(Math.round), share: c[3] / pts.length }))
    .sort((a, b) => b.share - a.share);
}

const swatchHTML = (c, i) => {
  const hex = rgbToHex(...c.rgb);
  const [h, s, l] = rgbToHsl(...c.rgb);
  return `<button type="button" class="swatch" data-hex="${hex}" title="Copier ${hex}">
    <i style="background:${hex}"></i>
    <div><b>${hex}</b><span>rgb(${c.rgb.join(", ")}) · hsl(${h}, ${s}%, ${l}%)</span></div>
    ${c.share != null ? `<span class="pct">${Math.round(c.share * 100)} %</span>` : ""}
  </button>`;
};

let picked = [];

export default {
  id: "palette",
  title: "Palette de couleurs",
  desc: "Les couleurs dominantes de l'image, et une pipette pour prélever n'importe quel pixel. Clique une couleur pour copier son code.",
  icon: "palette",
  group: "info",
  kind: "single",

  mount(body, { ws, toast, save }) {
    let k = 6;
    let colors = [];
    let hover = null;

    body.innerHTML = `
      ${rangeField("pK", "Nombre de couleurs", { min: 2, max: 12, value: k })}
      <div class="palette-bar" id="pBar"></div>
      <div class="swatches" id="pList"></div>
      <div class="btn-row">
        <button class="btn btn-sm" type="button" id="pCopyHex">${icon("copy")}Codes HEX</button>
        <button class="btn btn-sm" type="button" id="pCopyCss">${icon("copy")}Variables CSS</button>
        <button class="btn btn-sm" type="button" id="pPng">${icon("download")}Image PNG</button>
      </div>
      <hr class="sep">
      <p class="section-title">${icon("pipette")} Pipette</p>
      <p class="hint">Survole l'image puis clique pour garder une couleur.</p>
      <div id="pHover"></div>
      <div class="swatches" id="pPicked"></div>
      <button class="btn btn-sm" type="button" id="pClearPicked" hidden>Vider les couleurs prélevées</button>`;

    const $ = (s) => body.querySelector(s);

    const compute = () => {
      colors = dominantColors(ws.image, k);
      $("#pBar").innerHTML = colors.map((c) => `<div style="background:${rgbToHex(...c.rgb)};flex:${c.share}" title="${rgbToHex(...c.rgb)}"></div>`).join("");
      $("#pList").innerHTML = colors.map(swatchHTML).join("");
    };
    const drawPicked = () => {
      $("#pPicked").innerHTML = picked.map((c) => swatchHTML({ rgb: c })).join("");
      $("#pClearPicked").hidden = !picked.length;
    };

    bindRange(body, "pK", (v) => { k = v; compute(); });

    const onSwatch = async (e) => {
      const sw = e.target.closest(".swatch");
      if (sw && (await copyText(sw.dataset.hex))) toast(`${sw.dataset.hex} copié`);
    };
    ["#pList", "#pPicked", "#pHover"].forEach((s) => $(s).addEventListener("click", onSwatch));
    const allHex = () => [...colors.map((c) => c.rgb), ...picked].map((c) => rgbToHex(...c));
    $("#pCopyHex").addEventListener("click", async () => {
      if (await copyText(allHex().join("\n"))) toast("Codes copiés");
    });
    $("#pCopyCss").addEventListener("click", async () => {
      const css = ":root {\n" + allHex().map((h, i) => `  --couleur-${i + 1}: ${h};`).join("\n") + "\n}";
      if (await copyText(css)) toast("Variables CSS copiées");
    });
    $("#pPng").addEventListener("click", async () => {
      const list = [...colors.map((c) => c.rgb), ...picked];
      const sw = 200, c = newCanvas(sw * list.length, 260);
      const x = c.getContext("2d");
      x.fillStyle = "#fff";
      x.fillRect(0, 0, c.width, c.height);
      list.forEach((rgb, i) => {
        x.fillStyle = rgbToHex(...rgb);
        x.fillRect(i * sw, 0, sw, 200);
        x.fillStyle = "#222";
        x.font = "600 22px ui-monospace, Menlo, monospace";
        x.textAlign = "center";
        x.fillText(rgbToHex(...rgb), i * sw + sw / 2, 238);
      });
      await save(await canvasToBlob(c, "image/png"), `${baseName(ws.name)}-palette.png`, { tool: "Palette" });
    });
    $("#pClearPicked").addEventListener("click", () => { picked = []; drawPicked(); });

    const sample = (pt) => {
      const x = Math.floor(pt.x), y = Math.floor(pt.y);
      if (x < 0 || y < 0 || x >= ws.width || y >= ws.height) return null;
      const d = ws.image.getContext("2d").getImageData(x, y, 1, 1).data;
      return { rgb: [d[0], d[1], d[2]], x: pt.x, y: pt.y };
    };

    // Loupe sous le pointeur
    ws.overlay = (ctx) => {
      if (!hover) return;
      const p = ws.px(1);
      const r = 26 * p;
      ctx.beginPath();
      ctx.arc(hover.x, hover.y - r * 1.8, r, 0, Math.PI * 2);
      ctx.fillStyle = rgbToHex(...hover.rgb);
      ctx.fill();
      ctx.lineWidth = 4 * p;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.lineWidth = 1 * p;
      ctx.strokeStyle = "rgba(0,0,0,.4)";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hover.x, hover.y, 5 * p, 0, Math.PI * 2);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2 * p;
      ctx.stroke();
    };

    ws.setInteraction({
      cursor: "crosshair",
      hover(pt) {
        hover = sample(pt);
        $("#pHover").innerHTML = hover ? swatchHTML({ rgb: hover.rgb }) : "";
        ws.requestRender();
      },
      down(pt) {
        const s = sample(pt);
        if (!s) return;
        hover = s;
        if (!picked.some((c) => c.join() === s.rgb.join())) picked.unshift(s.rgb);
        drawPicked();
        ws.requestRender();
        copyText(rgbToHex(...s.rgb)).then((ok) => ok && toast(`${rgbToHex(...s.rgb)} prélevé et copié`));
      },
      move(pt) {
        hover = sample(pt);
        ws.requestRender();
      },
    });

    compute();
    drawPicked();
  },
};
