/** Annoter : texte, emojis et formes, déplaçables et modifiables avant d'appliquer. */
import { icon, esc, cloneCanvas, roundRectPath, rangeField, bindRange } from "../util.js";

const EMOJIS = "😀 😂 🥹 😍 😎 🤩 😜 🤔 😴 😭 😡 🤯 🥳 😇 🤡 👻 💀 👽 🤖 💩 👍 👎 👏 🙌 🙏 💪 👀 👉 👈 ✌️ 🤞 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 💯 🔥 ⭐ ✨ ⚡ 💥 💬 💡 ✅ ❌ ⚠️ ❓ ❗ ➡️ ⬅️ ⬆️ ⬇️ 🎉 🎁 🎂 🏆 📍 📌 🔴 🟢 🔵 🟡 ☀️ 🌈 🌸 🍀 🐶 🐱 🦄 🍕 ☕ 🚀 📷 🎵".split(" ");

const FONTS = [
  ["system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", "Sans"],
  ["Georgia, 'Times New Roman', serif", "Serif"],
  ["Impact, 'Arial Black', sans-serif", "Impact"],
  ["'Courier New', ui-monospace, monospace", "Machine"],
  ["'Comic Sans MS', 'Comic Neue', cursive", "Comic"],
  ["'Brush Script MT', 'Segoe Script', cursive", "Manuscrite"],
];

const measureCtx = document.createElement("canvas").getContext("2d");

function textBox(o) {
  measureCtx.font = fontOf(o);
  const lines = o.text.split("\n");
  const lh = o.size * 1.2;
  const w = Math.max(...lines.map((l) => measureCtx.measureText(l || " ").width));
  const pad = o.bg ? o.size * 0.3 : 0;
  return { x: o.x - w / 2 - pad, y: o.y - (lines.length * lh) / 2 - pad, w: w + pad * 2, h: lines.length * lh + pad * 2 };
}
const fontOf = (o) => `${o.bold ? 800 : 500} ${o.italic ? "italic " : ""}${o.size}px ${o.font}`;

function bbox(o) {
  if (o.type === "text") return textBox(o);
  if (o.type === "emoji") return { x: o.x - o.size / 2, y: o.y - o.size / 2, w: o.size, h: o.size };
  if (o.type === "arrow" || o.type === "line") {
    const x = Math.min(o.x1, o.x2), y = Math.min(o.y1, o.y2);
    return { x, y, w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
  }
  return { x: Math.min(o.x, o.x + o.w), y: Math.min(o.y, o.y + o.h), w: Math.abs(o.w), h: Math.abs(o.h) };
}

function drawObj(ctx, o) {
  ctx.save();
  ctx.globalAlpha = o.opacity ?? 1;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (o.type === "text") {
    const lines = o.text.split("\n");
    const lh = o.size * 1.2;
    if (o.bg) {
      const b = textBox(o);
      ctx.fillStyle = o.bgColor;
      roundRectPath(ctx, b.x, b.y, b.w, b.h, o.size * 0.25);
      ctx.fill();
    }
    ctx.font = fontOf(o);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => {
      const y = o.y - ((lines.length - 1) * lh) / 2 + i * lh;
      if (o.strokeW > 0) {
        ctx.strokeStyle = o.stroke;
        ctx.lineWidth = (o.size * o.strokeW) / 50;
        ctx.strokeText(line, o.x, y);
      }
      ctx.fillStyle = o.color;
      ctx.fillText(line, o.x, y);
    });
  } else if (o.type === "emoji") {
    ctx.font = `${o.size * 0.86}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(o.char, o.x, o.y + o.size * 0.04);
  } else if (o.type === "rect" || o.type === "ellipse") {
    const b = bbox(o);
    if (o.type === "rect") roundRectPath(ctx, b.x, b.y, b.w, b.h, (Math.min(b.w, b.h) * (o.radius || 0)) / 100);
    else {
      ctx.beginPath();
      ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
    }
    if (o.filled) {
      ctx.fillStyle = o.fill;
      ctx.fill();
    }
    if (o.lineW > 0) {
      ctx.strokeStyle = o.stroke;
      ctx.lineWidth = o.lineW;
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = o.stroke;
    ctx.fillStyle = o.stroke;
    ctx.lineWidth = o.lineW;
    const ang = Math.atan2(o.y2 - o.y1, o.x2 - o.x1);
    const head = o.type === "arrow" ? Math.max(10, o.lineW * 4) : 0;
    const ex = o.x2 - Math.cos(ang) * head * 0.6, ey = o.y2 - Math.sin(ang) * head * 0.6;
    ctx.beginPath();
    ctx.moveTo(o.x1, o.y1);
    ctx.lineTo(head ? ex : o.x2, head ? ey : o.y2);
    ctx.stroke();
    if (head) {
      ctx.beginPath();
      ctx.moveTo(o.x2, o.y2);
      ctx.lineTo(o.x2 - head * Math.cos(ang - 0.45), o.y2 - head * Math.sin(ang - 0.45));
      ctx.lineTo(o.x2 - head * Math.cos(ang + 0.45), o.y2 - head * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function handlesOf(o) {
  if (o.type === "arrow" || o.type === "line") return [{ id: "p1", x: o.x1, y: o.y1 }, { id: "p2", x: o.x2, y: o.y2 }];
  const b = bbox(o);
  return [{ id: "se", x: b.x + b.w, y: b.y + b.h }];
}

function distToSeg(p, o) {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1;
  const t = Math.max(0, Math.min(1, ((p.x - o.x1) * dx + (p.y - o.y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - (o.x1 + t * dx), p.y - (o.y1 + t * dy));
}

let objects = [];
let selected = null;
let keyHandler = null;

export default {
  id: "annoter",
  title: "Texte, emojis et formes",
  desc: "Ajoute un élément, déplace-le sur l'image, tire sa poignée pour l'agrandir. « Appliquer » fige le tout.",
  icon: "smile-plus",
  group: "edit",
  kind: "single",

  mount(body, { ws, toast }) {
    objects = [];
    selected = null;
    const W = ws.width, H = ws.height;
    const base = Math.max(W, H);
    const last = { color: "#FFFFFF", stroke: "#000000", shapeStroke: "#FF3B5C", font: FONTS[0][0] };

    body.innerHTML = `
      <div class="field">
        <span class="label">Ajouter</span>
        <div class="tiles">
          <button class="tile" type="button" data-add="text">${icon("type")} Texte</button>
          <button class="tile" type="button" data-add="emoji">😀 Emoji</button>
          <button class="tile" type="button" data-add="arrow">${icon("arrow-up-right")} Flèche</button>
          <button class="tile" type="button" data-add="rect">${icon("square")} Rectangle</button>
          <button class="tile" type="button" data-add="ellipse">${icon("circle")} Ellipse</button>
          <button class="tile" type="button" data-add="line">${icon("minus")} Ligne</button>
        </div>
      </div>
      <div class="field" id="aEmojiBox" hidden>
        <span class="label">Choisis un emoji</span>
        <div class="emoji-grid">${EMOJIS.map((e) => `<button type="button" data-emoji="${e}">${e}</button>`).join("")}</div>
        <input type="text" id="aEmojiFree" placeholder="…ou colle n'importe quel emoji ici" maxlength="16">
      </div>
      <hr class="sep">
      <div id="aProps"><p class="hint">Clique sur un élément de l'image pour le modifier.</p></div>
      <hr class="sep">
      <button class="btn btn-primary btn-block" type="button" id="aApply">Appliquer sur l'image</button>`;

    const $ = (s) => body.querySelector(s);
    const props = $("#aProps");
    const render = () => ws.requestRender();

    const add = (o) => {
      objects.push(o);
      select(o);
    };

    // Chaque nouvel élément arrive à un endroit différent pour ne pas s'empiler
    const SPOTS = [[0, 0], [-0.22, -0.2], [0.22, -0.2], [-0.22, 0.2], [0.22, 0.2], [0, -0.3], [0, 0.3]];
    const center = () => {
      const [dx, dy] = SPOTS[objects.length % SPOTS.length];
      return { x: W / 2 + dx * W, y: H / 2 + dy * H };
    };

    body.querySelectorAll("[data-add]").forEach((b) =>
      b.addEventListener("click", () => {
        const t = b.dataset.add;
        const c = center();
        $("#aEmojiBox").hidden = t !== "emoji";
        if (t === "emoji") return;
        if (t === "text") add({ type: "text", ...c, text: "Ton texte", size: Math.round(base * 0.07), font: last.font, color: last.color, stroke: last.stroke, strokeW: 8, bold: true, italic: false, bg: false, bgColor: "#000000", opacity: 1 });
        if (t === "rect" || t === "ellipse") {
          const s = base * 0.2;
          add({ type: t, x: c.x - s / 2, y: c.y - s / 2, w: s, h: s * 0.7, stroke: last.shapeStroke, lineW: Math.max(2, Math.round(base * 0.006)), filled: false, fill: "#FFD60A", radius: 8, opacity: 1 });
        }
        if (t === "arrow" || t === "line") {
          const s = base * 0.12;
          add({ type: t, x1: c.x - s, y1: c.y + s * 0.6, x2: c.x + s, y2: c.y - s * 0.6, stroke: last.shapeStroke, lineW: Math.max(2, Math.round(base * 0.008)), opacity: 1 });
        }
      })
    );
    const addEmoji = (ch) => {
      const c = center();
      add({ type: "emoji", ...c, char: ch, size: Math.round(base * 0.12), opacity: 1 });
    };
    body.querySelectorAll("[data-emoji]").forEach((b) => b.addEventListener("click", () => addEmoji(b.dataset.emoji)));
    $("#aEmojiFree").addEventListener("change", (e) => {
      const v = e.target.value.trim();
      if (v) addEmoji(v);
      e.target.value = "";
    });

    /* Panneau des propriétés de l'élément sélectionné */
    function select(o) {
      selected = o;
      render();
      if (!o) {
        props.innerHTML = `<p class="hint">Clique sur un élément de l'image pour le modifier.</p>`;
        return;
      }
      const isLine = o.type === "arrow" || o.type === "line";
      const isShape = o.type === "rect" || o.type === "ellipse";
      props.innerHTML = `
        <p class="section-title" style="margin-bottom:8px">Élément sélectionné</p>
        <div style="display:flex;flex-direction:column;gap:12px">
        ${o.type === "text" ? `
          <div class="field"><label class="label" for="pText">Texte</label><textarea id="pText" rows="2">${esc(o.text)}</textarea></div>
          <div class="field"><label class="label" for="pFont">Police</label><select id="pFont">${FONTS.map(([v, l]) => `<option value="${esc(v)}" ${v === o.font ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          ${rangeField("pSize", "Taille", { min: 8, max: Math.round(base * 0.4), value: o.size, unit: " px" })}
          <div class="row">
            <div class="field"><label class="label" for="pColor">Couleur</label><input type="color" id="pColor" value="${o.color}"></div>
            <div class="field"><label class="label" for="pStroke">Contour</label><input type="color" id="pStroke" value="${o.stroke}"></div>
            <div class="field"><label class="label" for="pBgColor">Fond</label><input type="color" id="pBgColor" value="${o.bgColor}"></div>
          </div>
          ${rangeField("pStrokeW", "Épaisseur du contour", { min: 0, max: 30, value: o.strokeW })}
          <div class="row">
            <label class="check"><input type="checkbox" id="pBold" ${o.bold ? "checked" : ""}> Gras</label>
            <label class="check"><input type="checkbox" id="pItalic" ${o.italic ? "checked" : ""}> Italique</label>
            <label class="check"><input type="checkbox" id="pBg" ${o.bg ? "checked" : ""}> Fond</label>
          </div>` : ""}
        ${o.type === "emoji" ? rangeField("pSize", "Taille", { min: 12, max: Math.round(base * 0.8), value: o.size, unit: " px" }) : ""}
        ${isShape || isLine ? `
          <div class="row">
            <div class="field"><label class="label" for="pStroke">Trait</label><input type="color" id="pStroke" value="${o.stroke}"></div>
            ${isShape ? `<div class="field"><label class="label" for="pFill">Remplissage</label><input type="color" id="pFill" value="${o.fill}"></div>` : ""}
          </div>
          ${rangeField("pLineW", "Épaisseur", { min: isShape ? 0 : 1, max: Math.max(40, Math.round(base * 0.04)), value: o.lineW, unit: " px" })}
          ${isShape ? `<label class="check"><input type="checkbox" id="pFilled" ${o.filled ? "checked" : ""}> Remplir la forme</label>` : ""}
          ${o.type === "rect" ? rangeField("pRadius", "Coins arrondis", { min: 0, max: 50, value: o.radius, unit: " %" }) : ""}` : ""}
        ${rangeField("pOpacity", "Opacité", { min: 10, max: 100, value: Math.round(o.opacity * 100), unit: " %" })}
        <div class="btn-row">
          <button class="btn btn-sm" type="button" id="pFront">Premier plan</button>
          <button class="btn btn-sm" type="button" id="pDup">${icon("copy")}Dupliquer</button>
          <button class="btn btn-sm btn-danger" type="button" id="pDel">${icon("trash-2")}Supprimer</button>
        </div>
        </div>`;

      const q = (s) => props.querySelector(s);
      const on = (sel, ev, fn) => q(sel)?.addEventListener(ev, fn);
      on("#pText", "input", (e) => { o.text = e.target.value || " "; render(); });
      on("#pFont", "change", (e) => { o.font = last.font = e.target.value; render(); });
      on("#pColor", "input", (e) => { o.color = last.color = e.target.value; render(); });
      on("#pStroke", "input", (e) => {
        o.stroke = e.target.value;
        if (o.type === "text") last.stroke = o.stroke; else last.shapeStroke = o.stroke;
        render();
      });
      on("#pBgColor", "input", (e) => { o.bgColor = e.target.value; o.bg = true; q("#pBg").checked = true; render(); });
      on("#pFill", "input", (e) => { o.fill = e.target.value; o.filled = true; q("#pFilled").checked = true; render(); });
      on("#pBold", "change", (e) => { o.bold = e.target.checked; render(); });
      on("#pItalic", "change", (e) => { o.italic = e.target.checked; render(); });
      on("#pBg", "change", (e) => { o.bg = e.target.checked; render(); });
      on("#pFilled", "change", (e) => { o.filled = e.target.checked; render(); });
      if (q("#pSize")) bindRange(props, "pSize", (v) => { o.size = v; render(); });
      if (q("#pStrokeW")) bindRange(props, "pStrokeW", (v) => { o.strokeW = v; render(); });
      if (q("#pLineW")) bindRange(props, "pLineW", (v) => { o.lineW = v; render(); });
      if (q("#pRadius")) bindRange(props, "pRadius", (v) => { o.radius = v; render(); });
      bindRange(props, "pOpacity", (v) => { o.opacity = v / 100; render(); });
      on("#pFront", "click", () => { objects = objects.filter((x) => x !== o).concat(o); render(); });
      on("#pDup", "click", () => {
        const c = structuredClone(o);
        const d = base * 0.03;
        if ("x1" in c) { c.x1 += d; c.x2 += d; c.y1 += d; c.y2 += d; } else { c.x += d; c.y += d; }
        add(c);
      });
      on("#pDel", "click", () => { objects = objects.filter((x) => x !== o); select(null); });
      if (o.type === "text") setTimeout(() => { const t = q("#pText"); t?.focus(); t?.select(); }, 0);
    }

    // Mise à jour du curseur de taille quand on agrandit à la souris
    const syncSize = () => {
      const s = props.querySelector("#pSize");
      if (s && selected && "size" in selected) {
        s.value = Math.round(selected.size);
        props.querySelector("#pSizeOut").textContent = Math.round(selected.size) + " px";
      }
    };

    ws.overlay = (ctx) => {
      for (const o of objects) drawObj(ctx, o);
      if (selected) {
        const p = ws.px(1);
        ctx.save();
        ctx.lineWidth = 1.5 * p;
        ctx.setLineDash([6 * p, 4 * p]);
        ctx.strokeStyle = "#fff";
        if (selected.type !== "arrow" && selected.type !== "line") {
          const b = bbox(selected);
          const m = 6 * p;
          ctx.strokeRect(b.x - m, b.y - m, b.w + 2 * m, b.h + 2 * m);
          ctx.strokeStyle = "#6A4DF5";
          ctx.lineDashOffset = 5 * p;
          ctx.strokeRect(b.x - m, b.y - m, b.w + 2 * m, b.h + 2 * m);
        }
        ctx.setLineDash([]);
        for (const h of handlesOf(selected)) {
          ctx.beginPath();
          ctx.arc(h.x, h.y, 8 * p, 0, Math.PI * 2);
          ctx.fillStyle = "#fff";
          ctx.fill();
          ctx.lineWidth = 2.5 * p;
          ctx.strokeStyle = "#6A4DF5";
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    let drag = null;
    const hitObj = (pt) => {
      const tol = ws.px(10);
      for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        if (o.type === "arrow" || o.type === "line") {
          if (distToSeg(pt, o) < Math.max(tol, o.lineW)) return o;
        } else {
          const b = bbox(o);
          if (pt.x >= b.x - tol && pt.x <= b.x + b.w + tol && pt.y >= b.y - tol && pt.y <= b.y + b.h + tol) return o;
        }
      }
      return null;
    };
    const hitHandle = (pt) => {
      if (!selected) return null;
      const tol = ws.px(14);
      return handlesOf(selected).find((h) => Math.hypot(pt.x - h.x, pt.y - h.y) < tol) || null;
    };

    ws.setInteraction({
      cursor: "default",
      hover(pt) {
        ws.view.style.cursor = hitHandle(pt) ? "nwse-resize" : hitObj(pt) ? "move" : "default";
      },
      down(pt) {
        const h = hitHandle(pt);
        if (h) {
          drag = { mode: h.id, start: pt, orig: structuredClone(selected) };
          return;
        }
        const o = hitObj(pt);
        if (o !== selected) select(o);
        drag = o ? { mode: "move", start: pt, orig: structuredClone(o) } : null;
      },
      move(pt) {
        if (!drag || !selected) return;
        const o = selected, d = drag.orig;
        const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
        if (drag.mode === "move") {
          if ("x1" in o) { o.x1 = d.x1 + dx; o.x2 = d.x2 + dx; o.y1 = d.y1 + dy; o.y2 = d.y2 + dy; }
          else { o.x = d.x + dx; o.y = d.y + dy; }
        } else if (drag.mode === "p1") { o.x1 = pt.x; o.y1 = pt.y; }
        else if (drag.mode === "p2") { o.x2 = pt.x; o.y2 = pt.y; }
        else if (o.type === "text" || o.type === "emoji") {
          // Agrandir depuis le centre
          const r0 = Math.hypot(drag.start.x - d.x, drag.start.y - d.y) || 1;
          const r1 = Math.hypot(pt.x - d.x, pt.y - d.y);
          o.size = Math.max(8, d.size * (r1 / r0));
          syncSize();
        } else {
          o.w = Math.max(4, d.w + dx);
          o.h = Math.max(4, d.h + dy);
        }
        render();
      },
      up() {
        drag = null;
      },
    });

    keyHandler = (e) => {
      if (!selected || e.target.closest("input, textarea, select")) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        objects = objects.filter((x) => x !== selected);
        select(null);
        e.preventDefault();
      }
      if (e.key === "Escape") select(null);
    };
    document.addEventListener("keydown", keyHandler);

    $("#aApply").addEventListener("click", () => {
      if (!objects.length) return toast("Ajoute d'abord un élément.");
      const out = cloneCanvas(ws.image);
      const c = out.getContext("2d");
      for (const o of objects) drawObj(c, o);
      ws.commit(out, `${objects.length} annotation(s)`);
      toast("Annotations appliquées");
    });
  },

  unmount() {
    document.removeEventListener("keydown", keyHandler);
    objects = [];
    selected = null;
  },
};
