/** Recadrer : rectangle libre ou avec un ratio, déplaçable et redimensionnable. */
import { clamp, bindChoice, newCanvas } from "../util.js";

const RATIOS = [
  ["libre", "Libre"], ["orig", "Original"], ["1:1", "1:1"], ["4:3", "4:3"], ["3:2", "3:2"],
  ["16:9", "16:9"], ["3:4", "3:4"], ["4:5", "4:5"], ["9:16", "9:16"],
];

let state = null;

export default {
  id: "recadrer",
  title: "Recadrer",
  desc: "Glisse le cadre ou ses coins sur l'image, ou saisis les valeurs exactes.",
  icon: "crop",
  group: "edit",
  kind: "single",

  mount(body, { ws, toast }) {
    const W = ws.width, H = ws.height;
    state = { x: Math.round(W * 0.1), y: Math.round(H * 0.1), w: Math.round(W * 0.8), h: Math.round(H * 0.8), ratio: null, drag: null };

    body.innerHTML = `
      <div class="field">
        <span class="label">Format</span>
        <div class="tiles" id="cRatios">${RATIOS.map(([v, l]) => `<button type="button" class="tile" data-v="${v}">${l}</button>`).join("")}</div>
      </div>
      <div class="grid2">
        <div class="field"><label class="label" for="cX">X</label><input type="number" id="cX" min="0"></div>
        <div class="field"><label class="label" for="cY">Y</label><input type="number" id="cY" min="0"></div>
        <div class="field"><label class="label" for="cW">Largeur</label><input type="number" id="cW" min="1"></div>
        <div class="field"><label class="label" for="cH">Hauteur</label><input type="number" id="cH" min="1"></div>
      </div>
      <label class="check"><input type="checkbox" id="cGrid" checked> Afficher la grille des tiers</label>
      <div class="btn-row">
        <button class="btn" type="button" id="cAll">Tout sélectionner</button>
        <button class="btn btn-primary" type="button" id="cApply">Recadrer</button>
      </div>`;

    const inputs = { x: body.querySelector("#cX"), y: body.querySelector("#cY"), w: body.querySelector("#cW"), h: body.querySelector("#cH") };
    const grid = body.querySelector("#cGrid");

    const sync = () => {
      for (const k in inputs) inputs[k].value = Math.round(state[k]);
      ws.requestRender();
    };

    const fitRatio = (anchorCenter = true) => {
      const r = state.ratio;
      if (!r) return;
      let w = state.w, h = state.h;
      if (w / h > r) w = h * r;
      else h = w / r;
      if (w > W) { w = W; h = w / r; }
      if (h > H) { h = H; w = h * r; }
      const cx = state.x + state.w / 2, cy = state.y + state.h / 2;
      state.w = w; state.h = h;
      if (anchorCenter) {
        state.x = clamp(cx - w / 2, 0, W - w);
        state.y = clamp(cy - h / 2, 0, H - h);
      }
    };

    const choice = bindChoice(body.querySelector("#cRatios"), (v) => {
      if (v === "libre") state.ratio = null;
      else if (v === "orig") state.ratio = W / H;
      else {
        const [a, b] = v.split(":").map(Number);
        state.ratio = a / b;
      }
      if (state.ratio) {
        // On repart d'un cadre le plus grand possible au centre
        state.w = W; state.h = H; state.x = 0; state.y = 0;
        fitRatio();
        state.x = (W - state.w) / 2; state.y = (H - state.h) / 2;
      }
      sync();
    });
    choice.set("libre");

    for (const k in inputs) {
      inputs[k].addEventListener("change", () => {
        let v = Math.round(+inputs[k].value || 0);
        if (k === "x") state.x = clamp(v, 0, W - 1);
        if (k === "y") state.y = clamp(v, 0, H - 1);
        if (k === "w") { state.w = clamp(v, 1, W - state.x); if (state.ratio) state.h = state.w / state.ratio; }
        if (k === "h") { state.h = clamp(v, 1, H - state.y); if (state.ratio) state.w = state.h * state.ratio; }
        if (state.ratio) fitRatio(false);
        state.w = Math.min(state.w, W - state.x);
        state.h = Math.min(state.h, H - state.y);
        sync();
      });
    }
    grid.addEventListener("change", () => ws.requestRender());

    body.querySelector("#cAll").addEventListener("click", () => {
      choice.set("libre");
      state.ratio = null;
      Object.assign(state, { x: 0, y: 0, w: W, h: H });
      sync();
    });

    body.querySelector("#cApply").addEventListener("click", () => {
      const x = Math.round(state.x), y = Math.round(state.y);
      const w = Math.max(1, Math.round(state.w)), h = Math.max(1, Math.round(state.h));
      if (x === 0 && y === 0 && w === W && h === H) return toast("Le cadre couvre déjà toute l'image.");
      const out = newCanvas(w, h);
      out.getContext("2d").drawImage(ws.image, x, y, w, h, 0, 0, w, h);
      ws.commit(out, `recadrage ${w}×${h}`);
      toast(`Recadrée en ${w} × ${h} px`);
    });

    /* Dessin du cadre */
    ws.overlay = (ctx) => {
      const { x, y, w, h } = state;
      const p = ws.px(1);
      ctx.fillStyle = "rgba(10,12,20,.55)";
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.rect(x, y, w, h);
      ctx.fill("evenodd");
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2 * p;
      ctx.strokeRect(x, y, w, h);
      if (grid.checked) {
        ctx.strokeStyle = "rgba(255,255,255,.55)";
        ctx.lineWidth = p;
        ctx.beginPath();
        for (let i = 1; i < 3; i++) {
          ctx.moveTo(x + (w * i) / 3, y); ctx.lineTo(x + (w * i) / 3, y + h);
          ctx.moveTo(x, y + (h * i) / 3); ctx.lineTo(x + w, y + (h * i) / 3);
        }
        ctx.stroke();
      }
      // Poignées d'angle
      const L = 18 * p, t = 5 * p;
      ctx.fillStyle = "#fff";
      for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
        ctx.fillRect(cx, cy, L * sx, t * sy);
        ctx.fillRect(cx, cy, t * sx, L * sy);
      }
      // Taille
      const label = `${Math.round(w)} × ${Math.round(h)}`;
      ctx.font = `600 ${13 * p}px system-ui, sans-serif`;
      const tw = ctx.measureText(label).width + 14 * p;
      const ly = y + h + 26 * p < H ? y + h + 6 * p : y + h - 26 * p;
      ctx.fillStyle = "rgba(10,12,20,.8)";
      ctx.fillRect(x + w / 2 - tw / 2, ly, tw, 20 * p);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + w / 2, ly + 10 * p);
    };

    /* Interaction : déplacer, redimensionner par les coins ou les bords, ou tracer un nouveau cadre */
    const hit = (pt) => {
      const tol = ws.px(16);
      const { x, y, w, h } = state;
      const nearL = Math.abs(pt.x - x) < tol, nearR = Math.abs(pt.x - (x + w)) < tol;
      const nearT = Math.abs(pt.y - y) < tol, nearB = Math.abs(pt.y - (y + h)) < tol;
      const inX = pt.x > x - tol && pt.x < x + w + tol, inY = pt.y > y - tol && pt.y < y + h + tol;
      let edge = "";
      if (inX && inY) {
        if (nearT) edge += "n"; else if (nearB) edge += "s";
        if (nearL) edge += "w"; else if (nearR) edge += "e";
      }
      if (edge) return edge;
      if (pt.x > x && pt.x < x + w && pt.y > y && pt.y < y + h) return "move";
      return "new";
    };
    const cursors = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize", move: "move", new: "crosshair" };

    ws.setInteraction({
      cursor: "crosshair",
      hover(pt) {
        ws.view.style.cursor = cursors[hit(pt)];
      },
      down(pt) {
        const mode = hit(pt);
        state.drag = { mode, start: pt, orig: { ...state } };
        if (mode === "new") {
          Object.assign(state, { x: pt.x, y: pt.y, w: 1, h: 1 });
          state.drag.mode = "se";
          state.drag.orig = { ...state };
        }
      },
      move(pt) {
        const d = state.drag;
        if (!d) return;
        const dx = pt.x - d.start.x, dy = pt.y - d.start.y;
        const o = d.orig;
        if (d.mode === "move") {
          state.x = clamp(o.x + dx, 0, W - o.w);
          state.y = clamp(o.y + dy, 0, H - o.h);
        } else {
          let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
          if (d.mode.includes("w")) x1 = clamp(o.x + dx, 0, x2 - 1);
          if (d.mode.includes("e")) x2 = clamp(o.x + o.w + dx, x1 + 1, W);
          if (d.mode.includes("n")) y1 = clamp(o.y + dy, 0, y2 - 1);
          if (d.mode.includes("s")) y2 = clamp(o.y + o.h + dy, y1 + 1, H);
          if (state.ratio) {
            const r = state.ratio;
            let w = x2 - x1, h = y2 - y1;
            if (d.mode === "n" || d.mode === "s") w = h * r;
            else if (d.mode === "e" || d.mode === "w") h = w / r;
            else if (w / h > r) h = w / r;
            else w = h * r;
            // Garder dans l'image en ancrant le coin opposé
            const maxW = d.mode.includes("w") ? x2 : W - x1;
            const maxH = d.mode.includes("n") ? y2 : H - y1;
            if (w > maxW) { w = maxW; h = w / r; }
            if (h > maxH) { h = maxH; w = h * r; }
            if (d.mode.includes("w")) x1 = x2 - w; else x2 = x1 + w;
            if (d.mode.includes("n")) y1 = y2 - h; else y2 = y1 + h;
            if (d.mode === "n" || d.mode === "s") { const cx = o.x + o.w / 2; x1 = clamp(cx - w / 2, 0, W - w); x2 = x1 + w; }
            if (d.mode === "e" || d.mode === "w") { const cy = o.y + o.h / 2; y1 = clamp(cy - h / 2, 0, H - h); y2 = y1 + h; }
          }
          Object.assign(state, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
        }
        sync();
      },
      up() {
        state.drag = null;
        if (state.w < 4 || state.h < 4) Object.assign(state, { x: 0, y: 0, w: W, h: H });
        sync();
      },
    });

    sync();
  },

  unmount() {
    state = null;
  },
};
