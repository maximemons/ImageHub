/** Outils GIF : extraire les images, inverser, changer la vitesse, retirer des images. */
import { decodeGif, encodeGif } from "../gif.js";
import { icon, formatBytes, rangeField, bindRange, bindChoice, getJSZip, canvasToBlob, baseName, scaleCanvas, isImageFile } from "../util.js";

let gif = null; // { name, size, width, height, frames: [{ canvas, delay, keep }] }
let timer = 0;
let addFilesImpl = null;

export default {
  id: "outils-gif",
  title: "Outils GIF",
  desc: "Ouvre un GIF animé pour en extraire les images, l'inverser, changer sa vitesse ou l'alléger.",
  icon: "clapperboard",
  group: "create",
  kind: "multi",
  accept: "image/gif",
  addFiles: (files) => addFilesImpl?.(files),

  mount(body, ctx) {
    const { stageAlt, toast, busy, idle, save, pickFiles, openInEditor } = ctx;
    const o = { speed: 1, reverse: false, pingpong: false, scale: 100, colors: 256, view: "grid" };

    const load = async (file) => {
      if (!file || !(file.type === "image/gif" || /\.gif$/i.test(file.name))) return toast("Choisis un fichier GIF.", "error");
      busy("Lecture du GIF…");
      try {
        const d = await decodeGif(await file.arrayBuffer());
        if (!d.frames.length) throw new Error("Aucune image dans ce GIF.");
        gif = { name: file.name, size: file.size, width: d.width, height: d.height, frames: d.frames.map((f) => ({ ...f, keep: true })) };
        draw();
      } catch (err) {
        console.error(err);
        toast("GIF illisible : " + err.message, "error");
      } finally {
        idle();
      }
    };
    addFilesImpl = (files) => load(files.find((f) => f.type === "image/gif" || /\.gif$/i.test(f.name)) || files.find(isImageFile));

    const sequence = () => {
      let seq = gif.frames.filter((f) => f.keep).map((f) => ({ canvas: f.canvas, delay: f.delay / o.speed }));
      if (o.reverse) seq = seq.reverse();
      if (o.pingpong && seq.length > 2) seq = seq.concat(seq.slice(1, -1).reverse());
      return seq;
    };

    const stopAnim = () => { clearTimeout(timer); timer = 0; };

    const drawStage = () => {
      stopAnim();
      stageAlt.className = "stage-alt";
      if (!gif) {
        stageAlt.classList.add("center");
        stageAlt.innerHTML = `<div class="empty-state">${icon("clapperboard")}<p>Glisse un GIF animé ici<br>ou clique sur « Ouvrir un GIF ».</p></div>`;
        return;
      }
      if (o.view === "anim") {
        const seq = sequence();
        stageAlt.classList.add("center");
        if (!seq.length) { stageAlt.innerHTML = `<div class="empty-state"><p>Toutes les images sont retirées.</p></div>`; return; }
        stageAlt.innerHTML = `<div class="result"><canvas id="tCanvas" width="${gif.width}" height="${gif.height}" style="background:transparent"></canvas><span class="badge">Aperçu · ${seq.length} images</span></div>`;
        const cv = stageAlt.querySelector("#tCanvas").getContext("2d");
        let i = 0;
        const tick = () => {
          cv.clearRect(0, 0, gif.width, gif.height);
          cv.drawImage(seq[i].canvas, 0, 0);
          const d = seq[i].delay;
          i = (i + 1) % seq.length;
          timer = setTimeout(tick, Math.max(20, d));
        };
        tick();
        return;
      }
      stageAlt.innerHTML = `<div class="frames" id="tFrames"></div>`;
      const wrap = stageAlt.querySelector("#tFrames");
      gif.frames.forEach((f, i) => {
        const el = document.createElement("div");
        el.className = "frame" + (f.keep ? "" : " off");
        el.tabIndex = 0;
        el.title = "Cliquer pour garder / retirer cette image";
        const thumb = scaleCanvas(f.canvas, Math.min(240, f.canvas.width), Math.round((Math.min(240, f.canvas.width) * f.canvas.height) / f.canvas.width));
        el.append(thumb);
        el.insertAdjacentHTML("beforeend", `<div class="f-meta"><span>#${i + 1}</span><span>${f.delay} ms</span></div>
          <button class="icon-btn sm f-open" type="button" title="Ouvrir cette image dans l'éditeur" aria-label="Ouvrir dans l'éditeur">${icon("image")}</button>`);
        const toggle = () => { f.keep = !f.keep; el.classList.toggle("off", !f.keep); info(); };
        el.addEventListener("click", (e) => {
          if (e.target.closest(".f-open")) return openInEditor(f.canvas, `${baseName(gif.name)}-image-${String(i + 1).padStart(3, "0")}.png`);
          toggle();
        });
        el.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); } });
        wrap.append(el);
      });
    };

    const info = () => {
      const box = body.querySelector("#tInfo");
      if (!box || !gif) return;
      const seq = sequence();
      const total = seq.reduce((n, f) => n + f.delay, 0);
      box.innerHTML = `
        <div class="stat"><span>Dimensions</span><strong>${gif.width} × ${gif.height}</strong></div>
        <div class="stat"><span>Poids</span><strong>${formatBytes(gif.size)}</strong></div>
        <div class="stat"><span>Images gardées</span><strong>${seq.length} / ${gif.frames.length}</strong></div>
        <div class="stat"><span>Durée</span><strong>${(total / 1000).toFixed(2)} s</strong></div>`;
    };

    const draw = () => {
      if (!gif) {
        body.innerHTML = `<button class="btn btn-primary btn-block" type="button" id="tOpen">${icon("folder-open")}Ouvrir un GIF</button>
          <p class="hint">Le GIF reste sur ton appareil.</p>`;
        body.querySelector("#tOpen").addEventListener("click", async () => {
          const [f] = await pickFiles({ accept: "image/gif" });
          if (f) load(f);
        });
        drawStage();
        return;
      }
      body.innerHTML = `
        <div class="stats" id="tInfo"></div>
        <div class="seg" id="tView"><button type="button" data-v="grid">Images</button><button type="button" data-v="anim">Aperçu animé</button></div>
        <p class="hint">Dans la vue « Images », clique une image pour la retirer ou la remettre.</p>
        <div class="btn-row">
          <button class="btn btn-sm" type="button" id="tAll">Tout garder</button>
          <button class="btn btn-sm" type="button" id="tHalf">Une sur deux</button>
        </div>
        <hr class="sep">
        ${rangeField("tSpeed", "Vitesse", { min: 0.25, max: 4, step: 0.25, value: o.speed, unit: "×" })}
        <label class="check"><input type="checkbox" id="tRev" ${o.reverse ? "checked" : ""}> Inverser (lecture à l'envers)</label>
        <label class="check"><input type="checkbox" id="tPing" ${o.pingpong ? "checked" : ""}> Aller-retour</label>
        ${rangeField("tScale", "Taille", { min: 10, max: 100, step: 5, value: o.scale, unit: " %" })}
        <div class="field">
          <span class="label">Couleurs</span>
          <div class="seg" id="tColors"><button type="button" data-v="256">256</button><button type="button" data-v="128">128</button><button type="button" data-v="64">64</button></div>
        </div>
        <button class="btn btn-primary btn-block" type="button" id="tExport">${icon("download")}Enregistrer le nouveau GIF</button>
        <button class="btn btn-block" type="button" id="tZip">${icon("download")}Extraire les images (ZIP de PNG)</button>
        <hr class="sep">
        <button class="btn btn-sm" type="button" id="tOther">${icon("folder-open")}Ouvrir un autre GIF</button>`;

      const $ = (s) => body.querySelector(s);
      bindChoice($("#tView"), (v) => { o.view = v; drawStage(); }).set(o.view);
      $("#tAll").addEventListener("click", () => { gif.frames.forEach((f) => (f.keep = true)); drawStage(); info(); });
      $("#tHalf").addEventListener("click", () => {
        gif.frames.forEach((f, i) => (f.keep = i % 2 === 0));
        drawStage();
        info();
        toast("Une image sur deux retirée. Baisse la vitesse pour garder le même rythme.");
      });
      bindRange(body, "tSpeed", (v) => { o.speed = v; info(); if (o.view === "anim") drawStage(); }, (v) => v.toFixed(2).replace(/\.?0+$/, ""));
      $("#tRev").addEventListener("change", (e) => { o.reverse = e.target.checked; info(); if (o.view === "anim") drawStage(); });
      $("#tPing").addEventListener("change", (e) => { o.pingpong = e.target.checked; info(); if (o.view === "anim") drawStage(); });
      bindRange(body, "tScale", (v) => (o.scale = v));
      bindChoice($("#tColors"), (v) => (o.colors = +v)).set(String(o.colors));
      $("#tOther").addEventListener("click", async () => {
        const [f] = await pickFiles({ accept: "image/gif" });
        if (f) load(f);
      });

      $("#tExport").addEventListener("click", async () => {
        const seq = sequence();
        if (!seq.length) return toast("Garde au moins une image.");
        busy("Encodage…", 0);
        try {
          const w = Math.max(2, Math.round((gif.width * o.scale) / 100));
          const h = Math.max(2, Math.round((gif.height * o.scale) / 100));
          const frames = seq.map((f) => ({ canvas: o.scale === 100 ? f.canvas : scaleCanvas(f.canvas, w, h), delay: f.delay }));
          // Transparence gardée si la première image en contient
          const d = frames[0].canvas.getContext("2d").getImageData(0, 0, w, h).data;
          let transparent = false;
          for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 128) { transparent = true; break; }
          const blob = await encodeGif(frames, { colors: o.colors, transparent, onProgress: (i, n) => busy(`Encodage… ${i}/${n}`, i / n) });
          await save(blob, `${baseName(gif.name)}-modifie.gif`, { tool: "Outils GIF", thumbSource: frames[0].canvas, w, h });
        } catch (err) {
          console.error(err);
          toast("Échec : " + err.message, "error");
        } finally {
          idle();
        }
      });

      $("#tZip").addEventListener("click", async () => {
        const kept = gif.frames.filter((f) => f.keep);
        if (!kept.length) return toast("Garde au moins une image.");
        busy("Création du ZIP…", 0);
        try {
          const JSZip = await getJSZip();
          const zip = new JSZip();
          for (let i = 0; i < kept.length; i++) {
            zip.file(`image-${String(i + 1).padStart(3, "0")}.png`, await canvasToBlob(kept[i].canvas, "image/png"));
            busy(`Création du ZIP… ${i + 1}/${kept.length}`, (i + 1) / kept.length);
          }
          const blob = await zip.generateAsync({ type: "blob" });
          await save(blob, `${baseName(gif.name)}-images.zip`, { tool: "Outils GIF", thumbSource: kept[0].canvas });
        } catch (err) {
          toast("Échec : " + err.message, "error");
        } finally {
          idle();
        }
      });

      info();
      drawStage();
    };

    draw();
  },

  unmount() {
    clearTimeout(timer);
    timer = 0;
  },
};
