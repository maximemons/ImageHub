/** Flouter une zone : flou, pixellisation ou cache plein, sur des zones tracées à la main. */
import { cloneCanvas, rangeField, bindRange, bindChoice, icon } from "../util.js";
import { blurCanvas, pixelateCanvas } from "../imageops.js";

let zones = [];

export default {
  id: "flouter",
  title: "Flouter une zone",
  desc: "Trace des rectangles ou des ovales sur les visages, plaques ou infos à cacher.",
  icon: "scan-face",
  group: "edit",
  kind: "single",

  mount(body, { ws, toast, busy, idle }) {
    ws.lightPreview = true; // aperçu recalculé à chaque image : affichage gardé à 2048 px
    zones = [];
    let mode = "pixel";
    let shape = "rect";
    let strength = 50;
    let color = "#000000";
    let cache = null; // { key, canvas } : version traitée de l'image d'affichage

    body.innerHTML = `
      <div class="field">
        <span class="label">Effet</span>
        <div class="seg" id="zMode">
          <button type="button" data-v="pixel">Pixels</button>
          <button type="button" data-v="blur">Flou</button>
          <button type="button" data-v="fill">Cache plein</button>
        </div>
      </div>
      <div class="field">
        <span class="label">Forme</span>
        <div class="seg" id="zShape">
          <button type="button" data-v="rect">${icon("square")} Rectangle</button>
          <button type="button" data-v="ellipse">${icon("circle")} Ovale</button>
        </div>
      </div>
      <div id="zStrengthBox">${rangeField("zStrength", "Intensité", { min: 5, max: 100, value: strength })}</div>
      <div class="field" id="zColorBox" hidden><label class="label" for="zColor">Couleur du cache</label><input type="color" id="zColor" value="#000000"></div>
      <p class="note">Trace une zone en glissant sur l'image. Glisse une zone existante pour la déplacer. Pour des données vraiment sensibles, préfère « Pixels » fort ou « Cache plein » : un flou léger peut parfois être inversé.</p>
      <div class="btn-row">
        <button class="btn" type="button" id="zUndo">Retirer la dernière</button>
        <button class="btn" type="button" id="zClear">Tout retirer</button>
      </div>
      <p class="hint" id="zCount">Aucune zone.</p>
      <button class="btn btn-primary btn-block" type="button" id="zApply">Appliquer</button>`;

    const $ = (s) => body.querySelector(s);
    const render = () => ws.requestRender();
    const count = () => ($("#zCount").textContent = zones.length ? `${zones.length} zone(s)` : "Aucune zone.");

    bindChoice($("#zMode"), (v) => {
      mode = v;
      $("#zStrengthBox").hidden = v === "fill";
      $("#zColorBox").hidden = v !== "fill";
      render();
    }).set(mode);
    bindChoice($("#zShape"), (v) => (shape = v)).set(shape);
    bindRange(body, "zStrength", (v) => { strength = v; render(); });
    $("#zColor").addEventListener("input", (e) => { color = e.target.value; render(); });
    $("#zUndo").addEventListener("click", () => { zones.pop(); count(); render(); });
    $("#zClear").addEventListener("click", () => { zones = []; count(); render(); });

    /** Version entièrement floutée / pixellisée d'un canvas, à découper ensuite par zone. */
    const processed = (src, scale) => {
      const side = Math.max(src.width, src.height);
      if (mode === "pixel") return pixelateCanvas(src, Math.max(3, (side / 1000) * strength * 0.6));
      return blurCanvas(src, Math.max(2, (side / 1000) * strength * 0.35));
    };

    const paint = (ctx, src, eff, k) => {
      for (const z of zones) {
        ctx.save();
        ctx.beginPath();
        const x = z.x * k, y = z.y * k, w = z.w * k, h = z.h * k;
        if (z.shape === "ellipse") ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
        else ctx.rect(x, y, w, h);
        ctx.clip();
        if (mode === "fill") {
          ctx.fillStyle = color;
          ctx.fill();
        } else ctx.drawImage(eff, 0, 0);
        ctx.restore();
      }
    };

    ws.drawBase = (ctx) => {
      const src = ws.viewImage();
      ctx.drawImage(src, 0, 0);
      if (!zones.length) return;
      let eff = null;
      if (mode !== "fill") {
        const key = mode + strength;
        if (!cache || cache.key !== key) cache = { key, canvas: processed(src) };
        eff = cache.canvas;
      }
      paint(ctx, src, eff, ws.scale);
    };

    ws.overlay = (ctx) => {
      const p = ws.px(1);
      ctx.lineWidth = 1.5 * p;
      ctx.setLineDash([6 * p, 4 * p]);
      for (const z of zones) {
        ctx.strokeStyle = "rgba(255,255,255,.9)";
        ctx.beginPath();
        if (z.shape === "ellipse") ctx.ellipse(z.x + z.w / 2, z.y + z.h / 2, Math.abs(z.w / 2), Math.abs(z.h / 2), 0, 0, Math.PI * 2);
        else ctx.rect(z.x, z.y, z.w, z.h);
        ctx.stroke();
      }
    };

    let drag = null;
    const norm = (z) => {
      if (z.w < 0) { z.x += z.w; z.w = -z.w; }
      if (z.h < 0) { z.y += z.h; z.h = -z.h; }
    };
    const hit = (pt) => [...zones].reverse().find((z) => pt.x >= z.x && pt.x <= z.x + z.w && pt.y >= z.y && pt.y <= z.y + z.h);

    ws.setInteraction({
      cursor: "crosshair",
      hover(pt) {
        ws.view.style.cursor = hit(pt) ? "move" : "crosshair";
      },
      down(pt) {
        const z = hit(pt);
        if (z) drag = { z, mode: "move", start: pt, ox: z.x, oy: z.y };
        else {
          const nz = { x: pt.x, y: pt.y, w: 0, h: 0, shape };
          zones.push(nz);
          drag = { z: nz, mode: "draw", start: pt };
        }
      },
      move(pt) {
        if (!drag) return;
        if (drag.mode === "move") {
          drag.z.x = drag.ox + pt.x - drag.start.x;
          drag.z.y = drag.oy + pt.y - drag.start.y;
        } else {
          drag.z.w = pt.x - drag.start.x;
          drag.z.h = pt.y - drag.start.y;
        }
        render();
      },
      up() {
        if (drag?.mode === "draw") {
          norm(drag.z);
          if (drag.z.w < ws.px(6) || drag.z.h < ws.px(6)) zones.pop();
        }
        drag = null;
        count();
        render();
      },
    });

    $("#zApply").addEventListener("click", async () => {
      if (!zones.length) return toast("Trace d'abord une zone sur l'image.");
      busy("Application…");
      await new Promise((r) => setTimeout(r, 30));
      try {
        const out = cloneCanvas(ws.image);
        const eff = mode === "fill" ? null : processed(ws.image);
        paint(out.getContext("2d"), ws.image, eff, 1);
        ws.commit(out, `${zones.length} zone(s) masquée(s)`);
        toast("Zones masquées");
      } finally {
        idle();
      }
    });
  },

  unmount() {
    zones = [];
  },
};
