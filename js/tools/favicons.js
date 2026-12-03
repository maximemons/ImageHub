/** Favicons : toutes les icônes d'un site ou d'une appli, en un ZIP. */
import { newCanvas, canvasToBlob, getJSZip, roundRectPath, rangeField, bindRange, bindChoice, scaleCanvas, icon, esc } from "../util.js";

const PREVIEW = [16, 32, 48, 64, 180, 192];

/** Fichier .ico contenant des PNG (format accepté par tous les navigateurs récents). */
async function makeIco(canvases) {
  const pngs = await Promise.all(canvases.map(async (c) => new Uint8Array(await (await canvasToBlob(c, "image/png")).arrayBuffer())));
  const head = 6 + 16 * pngs.length;
  const total = head + pngs.reduce((n, p) => n + p.length, 0);
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 0, true);
  dv.setUint16(2, 1, true);
  dv.setUint16(4, pngs.length, true);
  let off = head;
  pngs.forEach((p, i) => {
    const c = canvases[i], e = 6 + 16 * i;
    buf[e] = c.width >= 256 ? 0 : c.width;
    buf[e + 1] = c.height >= 256 ? 0 : c.height;
    dv.setUint16(e + 4, 1, true);
    dv.setUint16(e + 6, 32, true);
    dv.setUint32(e + 8, p.length, true);
    dv.setUint32(e + 12, off, true);
    buf.set(p, off);
    off += p.length;
  });
  return new Blob([buf], { type: "image/x-icon" });
}

export default {
  id: "favicons",
  title: "Favicons et icônes",
  desc: "Génère toutes les icônes d'un site web ou d'une appli (favicon.ico, Apple, Android, manifest) à partir de l'image.",
  icon: "app-window",
  group: "export",
  kind: "single",

  mount(body, { ws, toast, save }) {
    const o = { fit: "cover", padding: 0, bg: "transparent", color: "#ffffff", radius: 0, name: "Mon site" };

    body.innerHTML = `
      <div class="field">
        <span class="label">Cadrage carré</span>
        <div class="seg" id="iFit">
          <button type="button" data-v="cover">Remplir</button>
          <button type="button" data-v="contain">Contenir</button>
        </div>
      </div>
      ${rangeField("iPad", "Marge intérieure", { min: 0, max: 30, value: 0, unit: " %" })}
      ${rangeField("iRadius", "Coins arrondis", { min: 0, max: 50, value: 0, unit: " %" })}
      <div class="field">
        <span class="label">Fond</span>
        <div class="row">
          <div class="seg" id="iBg">
            <button type="button" data-v="transparent">Transparent</button>
            <button type="button" data-v="color">Couleur</button>
          </div>
          <input type="color" id="iColor" value="#ffffff" class="none">
        </div>
      </div>
      <div class="icon-preview" id="iPreview"></div>
      <div class="field"><label class="label" for="iName">Nom du site (pour le manifest)</label><input type="text" id="iName" value="${esc(o.name)}"></div>
      <p class="hint">Le ZIP contient favicon.ico (16, 32, 48), les PNG 16 à 512, apple-touch-icon, une icône « maskable », site.webmanifest et le code HTML à coller.</p>
      <button class="btn btn-primary btn-block" type="button" id="iZip">${icon("download")}Télécharger le pack (ZIP)</button>
      <button class="btn btn-block" type="button" id="iIco">favicon.ico seul</button>`;

    const $ = (s) => body.querySelector(s);

    /** Base carrée haute définition (1024 px) d'où sont tirées toutes les tailles. */
    const square = (size, { forceBg = false, safe = 0 } = {}) => {
      const S = 1024;
      const c = newCanvas(S, S);
      const x = c.getContext("2d");
      const r = (S * o.radius) / 100;
      const bg = o.bg === "color" ? o.color : forceBg ? "#ffffff" : null;
      x.save();
      if (r && !forceBg) {
        roundRectPath(x, 0, 0, S, S, r);
        x.clip();
      }
      if (bg) { x.fillStyle = bg; x.fillRect(0, 0, S, S); }
      const pad = S * (o.padding / 100 + safe);
      const box = S - pad * 2;
      const img = ws.image;
      const k = o.fit === "cover" ? Math.max(box / img.width, box / img.height) : Math.min(box / img.width, box / img.height);
      const w = img.width * k, h = img.height * k;
      x.beginPath();
      x.rect(pad, pad, box, box);
      x.clip();
      x.imageSmoothingQuality = "high";
      x.drawImage(img, pad + (box - w) / 2, pad + (box - h) / 2, w, h);
      x.restore();
      return size === S ? c : scaleCanvas(c, size, size);
    };

    const preview = () => {
      const base = square(1024);
      $("#iPreview").innerHTML = "";
      for (const s of PREVIEW) {
        const fig = document.createElement("figure");
        const c = scaleCanvas(base, s, s);
        const shown = Math.min(s, 72);
        c.style.width = c.style.height = shown + "px";
        fig.append(c, `${s}`);
        $("#iPreview").append(fig);
      }
    };
    const refresh = () => requestAnimationFrame(preview);

    bindChoice($("#iFit"), (v) => { o.fit = v; refresh(); }).set(o.fit);
    bindChoice($("#iBg"), (v) => { o.bg = v; refresh(); }).set(o.bg);
    $("#iColor").addEventListener("input", (e) => { o.color = e.target.value; o.bg = "color"; $("#iBg").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === "color"))); refresh(); });
    bindRange(body, "iPad", (v) => { o.padding = v; refresh(); });
    bindRange(body, "iRadius", (v) => { o.radius = v; refresh(); });
    $("#iName").addEventListener("input", (e) => (o.name = e.target.value));

    $("#iIco").addEventListener("click", async () => {
      const base = square(1024);
      const ico = await makeIco([16, 32, 48].map((s) => scaleCanvas(base, s, s)));
      await save(ico, "favicon.ico", { tool: "Favicons", thumbSource: scaleCanvas(base, 256, 256) });
    });

    $("#iZip").addEventListener("click", async () => {
      try {
        const JSZip = await getJSZip();
        const zip = new JSZip();
        const base = square(1024);
        const png = async (name, c) => zip.file(name, await canvasToBlob(c, "image/png"));
        for (const s of [16, 32, 48, 64, 96, 128, 256]) await png(`favicon-${s}x${s}.png`, scaleCanvas(base, s, s));
        await png("apple-touch-icon.png", square(180, { forceBg: true }));
        await png("android-chrome-192x192.png", scaleCanvas(base, 192, 192));
        await png("android-chrome-512x512.png", scaleCanvas(base, 512, 512));
        await png("maskable-512x512.png", square(512, { forceBg: true, safe: 0.1 }));
        zip.file("favicon.ico", await makeIco([16, 32, 48].map((s) => scaleCanvas(base, s, s))));
        const theme = o.bg === "color" ? o.color : "#ffffff";
        zip.file(
          "site.webmanifest",
          JSON.stringify(
            {
              name: o.name,
              short_name: o.name.slice(0, 12),
              icons: [
                { src: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
                { src: "/android-chrome-512x512.png", sizes: "512x512", type: "image/png" },
                { src: "/maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
              ],
              theme_color: theme,
              background_color: theme,
              display: "standalone",
            },
            null,
            2
          )
        );
        zip.file(
          "a-coller-dans-head.html",
          `<!-- Favicons générés par ImageHub -->
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="${theme}">
`
        );
        const blob = await zip.generateAsync({ type: "blob" });
        await save(blob, "favicons.zip", { tool: "Favicons", thumbSource: scaleCanvas(base, 256, 256) });
      } catch (err) {
        console.error(err);
        toast("Création du ZIP impossible : " + err.message, "error");
      }
    });

    preview();
  },
};
