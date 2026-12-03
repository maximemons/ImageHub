/** Créer un GIF animé à partir de plusieurs images. */
import { ImageList } from "../imagelist.js";
import { fitInto, encodeGif } from "../gif.js";
import { icon, formatBytes, rangeField, bindRange, bindChoice, debounce, blobToCanvas } from "../util.js";

let list = null; // gardée entre deux visites de l'outil
let timer = 0;
let resultURL = null;
let addFilesImpl = null;

export default {
  id: "creer-gif",
  title: "Créer un GIF",
  desc: "Ajoute plusieurs images, règle l'ordre et la vitesse, puis génère ton GIF animé.",
  icon: "film",
  group: "create",
  kind: "multi",
  addFiles: (files) => addFilesImpl?.(files),

  mount(body, ctx) {
    const { ws, stageAlt, toast, busy, idle, save, pickFiles } = ctx;
    const o = { width: 480, ratio: "first", fit: "contain", bg: "#ffffff", transparent: false, delay: 500, loop: 0, colors: 256, pingpong: false };

    stageAlt.classList.add("center");
    stageAlt.innerHTML = `<div class="result" id="gStage"></div>`;
    const stage = stageAlt.querySelector("#gStage");

    body.innerHTML = `
      <div class="thumbs" id="gList"></div>
      <button class="add-tile" type="button" id="gAdd">${icon("image-plus")} Ajouter des images</button>
      ${ws.has() ? `<button class="btn btn-sm" type="button" id="gAddWs">Ajouter l'image ouverte dans l'éditeur</button>` : ""}
      <hr class="sep">
      ${rangeField("gDelay", "Durée par image", { min: 20, max: 3000, step: 10, value: o.delay, unit: " ms" })}
      <p class="hint">Tu peux aussi régler chaque image dans la liste (ms).</p>
      <div class="field">
        <span class="label">Format</span>
        <div class="tiles c4" id="gRatio">
          <button type="button" class="tile" data-v="first">1re image</button>
          <button type="button" class="tile" data-v="1">1:1</button>
          <button type="button" class="tile" data-v="1.7778">16:9</button>
          <button type="button" class="tile" data-v="0.5625">9:16</button>
        </div>
      </div>
      ${rangeField("gWidth", "Largeur", { min: 64, max: 1200, step: 8, value: o.width, unit: " px" })}
      <div class="field">
        <span class="label">Images de tailles différentes</span>
        <div class="seg" id="gFit"><button type="button" data-v="contain">Contenir</button><button type="button" data-v="cover">Remplir</button></div>
      </div>
      <div class="row">
        <div class="field"><label class="label" for="gBg">Fond</label><input type="color" id="gBg" value="${o.bg}"></div>
        <label class="check" style="padding-bottom:8px"><input type="checkbox" id="gTransp"> Fond transparent</label>
      </div>
      <div class="field">
        <span class="label">Répétition</span>
        <div class="seg" id="gLoop"><button type="button" data-v="0">En boucle</button><button type="button" data-v="1">1 fois</button><button type="button" data-v="3">3 fois</button></div>
      </div>
      <div class="field">
        <span class="label">Couleurs (moins = plus léger)</span>
        <div class="seg" id="gColors"><button type="button" data-v="256">256</button><button type="button" data-v="128">128</button><button type="button" data-v="64">64</button><button type="button" data-v="32">32</button></div>
      </div>
      <label class="check"><input type="checkbox" id="gPing"> Aller-retour (rejoue à l'envers)</label>
      <button class="btn btn-primary btn-block" type="button" id="gMake">Générer le GIF</button>
      <div id="gOut" hidden style="display:flex;flex-direction:column;gap:8px">
        <div class="stats"><div class="stat"><span>Poids</span><strong id="gSize"></strong></div><div class="stat"><span>Images</span><strong id="gCount"></strong></div></div>
        <button class="btn btn-primary btn-block" type="button" id="gSave">${icon("download")}Télécharger le GIF</button>
      </div>
      <button class="btn btn-sm btn-danger" type="button" id="gClear">Vider la liste</button>`;

    const $ = (s) => body.querySelector(s);
    let result = null;

    const size = () => {
      const first = list.items[0]?.canvas;
      const r = o.ratio === "first" ? (first ? first.width / first.height : 1) : +o.ratio;
      const w = Math.round(o.width / 2) * 2;
      return { w, h: Math.max(2, Math.round(w / r)) };
    };

    const sequence = () => {
      const seq = list.items.map((it) => ({ src: it.canvas, delay: it.delay || o.delay }));
      if (o.pingpong && seq.length > 2) return seq.concat(seq.slice(1, -1).reverse());
      return seq;
    };

    const stopPreview = () => {
      clearTimeout(timer);
      timer = 0;
    };

    const preview = debounce(() => {
      stopPreview();
      result = null;
      $("#gOut").hidden = true;
      if (!list.items.length) {
        stage.innerHTML = `<div class="empty-state">${icon("film")}<p>Ajoute au moins deux images<br>(ou glisse-les ici).</p></div>`;
        return;
      }
      const { w, h } = size();
      const k = Math.min(1, 520 / Math.max(w, h));
      const pw = Math.round(w * k), ph = Math.round(h * k);
      const frames = sequence().map((f) => ({ c: fitInto(f.src, pw, ph, o.fit, o.transparent ? null : o.bg), delay: f.delay }));
      stage.innerHTML = `<canvas id="gCanvas" width="${pw}" height="${ph}" style="${o.transparent ? "background:transparent" : ""}"></canvas><span class="badge">Aperçu · ${w} × ${h} px · ${frames.length} image(s)</span>`;
      const cv = stage.querySelector("#gCanvas").getContext("2d");
      let i = 0, plays = 0;
      const tick = () => {
        cv.clearRect(0, 0, pw, ph);
        cv.drawImage(frames[i].c, 0, 0);
        const d = frames[i].delay;
        i = (i + 1) % frames.length;
        if (i === 0) plays++;
        if (o.loop && plays >= o.loop) return;
        timer = setTimeout(tick, Math.max(20, d));
      };
      tick();
    }, 150);

    list ||= new ImageList(null, {});
    list.el = $("#gList");
    list.opts = {
      max: 300,
      onChange: preview,
      extra: (it) => `<input type="number" min="20" step="10" value="${it.delay || ""}" placeholder="${o.delay}" title="Durée de cette image (ms)" aria-label="Durée en ms">`,
      bindExtra: (row, it) => {
        row.querySelector('input[type="number"]').addEventListener("change", (e) => {
          it.delay = +e.target.value || 0;
          preview();
        });
      },
    };
    list.render();

    const addFiles = async (files) => {
      busy("Ajout des images…");
      try {
        await list.addFiles(files, (i, n) => busy(`Ajout des images… ${i + 1}/${n}`, (i + 1) / n));
      } finally {
        idle();
      }
    };
    addFilesImpl = addFiles;

    $("#gAdd").addEventListener("click", async () => {
      const files = await pickFiles({ multiple: true });
      if (files.length) addFiles(files);
    });
    $("#gAddWs")?.addEventListener("click", () => {
      list.addCanvas(ws.copy(), ws.name);
      list.render();
      preview();
    });
    $("#gClear").addEventListener("click", () => list.clear());

    bindRange(body, "gDelay", (v) => { o.delay = v; list.render(); preview(); });
    bindRange(body, "gWidth", (v) => { o.width = v; preview(); });
    bindChoice($("#gRatio"), (v) => { o.ratio = v; preview(); }).set(o.ratio);
    bindChoice($("#gFit"), (v) => { o.fit = v; preview(); }).set(o.fit);
    bindChoice($("#gLoop"), (v) => { o.loop = +v; preview(); }).set("0");
    bindChoice($("#gColors"), (v) => { o.colors = +v; }).set("256");
    $("#gBg").addEventListener("input", (e) => { o.bg = e.target.value; preview(); });
    $("#gTransp").addEventListener("change", (e) => { o.transparent = e.target.checked; preview(); });
    $("#gPing").addEventListener("change", (e) => { o.pingpong = e.target.checked; preview(); });

    $("#gMake").addEventListener("click", async () => {
      if (list.items.length < 2) return toast("Ajoute au moins deux images.");
      preview.cancel();
      stopPreview();
      const { w, h } = size();
      busy("Préparation des images…", 0);
      try {
        const frames = sequence().map((f) => ({ canvas: fitInto(f.src, w, h, o.fit, o.transparent ? null : o.bg), delay: f.delay }));
        const blob = await encodeGif(frames, {
          loop: o.loop,
          colors: o.colors,
          transparent: o.transparent,
          onProgress: (i, n) => busy(`Encodage du GIF… ${i}/${n}`, i / n),
        });
        result = { blob, w, h, first: frames[0].canvas, n: frames.length };
        if (resultURL) URL.revokeObjectURL(resultURL);
        resultURL = URL.createObjectURL(blob);
        stage.innerHTML = `<img src="${resultURL}" alt="GIF généré"><span class="badge">Résultat · ${w} × ${h} px · ${formatBytes(blob.size)}</span>`;
        $("#gSize").textContent = formatBytes(blob.size);
        $("#gCount").textContent = frames.length;
        $("#gOut").hidden = false;
        toast("GIF prêt");
      } catch (err) {
        console.error(err);
        toast("Échec de l'encodage : " + err.message, "error");
      } finally {
        idle();
      }
    });
    $("#gSave").addEventListener("click", () => {
      if (result) save(result.blob, "animation.gif", { tool: "GIF", thumbSource: result.first, w: result.w, h: result.h });
    });

    preview();
  },

  unmount() {
    clearTimeout(timer);
    timer = 0;
  },
};
