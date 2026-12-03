/** Filigrane : texte ou logo, dans un coin ou en mosaïque. */
import { cloneCanvas, rangeField, bindRange, bindChoice, blobToCanvas, esc } from "../util.js";

const POS = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"];
const ARROWS = { tl: "↖", tc: "↑", tr: "↗", ml: "←", mc: "•", mr: "→", bl: "↙", bc: "↓", br: "↘" };

let logo = null; // gardé entre deux visites de l'outil

function drawWatermark(ctx, W, H, o) {
  const side = Math.max(W, H);
  ctx.save();
  ctx.globalAlpha = o.opacity / 100;

  // Élément à poser : texte ou logo, mesuré en pixels
  let ew, eh, draw;
  if (o.kind === "logo" && logo) {
    ew = (W * o.size) / 100;
    eh = (ew * logo.height) / logo.width;
    draw = (x, y) => ctx.drawImage(logo, x - ew / 2, y - eh / 2, ew, eh);
  } else {
    const fs = (side * o.size) / 300;
    ctx.font = `700 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ew = ctx.measureText(o.text).width;
    eh = fs;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    draw = (x, y) => {
      if (o.shadow) {
        ctx.shadowColor = "rgba(0,0,0,.45)";
        ctx.shadowBlur = fs * 0.15;
      }
      ctx.fillStyle = o.color;
      ctx.fillText(o.text, x, y);
    };
  }

  if (o.tile) {
    const gap = (side * o.gap) / 100;
    const stepX = ew + gap, stepY = eh + gap;
    ctx.translate(W / 2, H / 2);
    ctx.rotate((o.angle * Math.PI) / 180);
    const R = Math.hypot(W, H) / 2 + Math.max(stepX, stepY);
    let row = 0;
    for (let y = -R; y <= R; y += stepY, row++) {
      const off = row % 2 ? stepX / 2 : 0;
      for (let x = -R; x <= R; x += stepX) draw(x + off, y);
    }
  } else {
    const m = (side * o.margin) / 100;
    const col = o.pos[1], rowp = o.pos[0];
    const x = col === "l" ? m + ew / 2 : col === "r" ? W - m - ew / 2 : W / 2;
    const y = rowp === "t" ? m + eh / 2 : rowp === "b" ? H - m - eh / 2 : H / 2;
    ctx.translate(x, y);
    ctx.rotate((o.angle * Math.PI) / 180);
    draw(0, 0);
  }
  ctx.restore();
}

export default {
  id: "filigrane",
  title: "Filigrane",
  desc: "Signe tes images avec un texte ou un logo, dans un coin ou répété sur toute l'image.",
  icon: "stamp",
  group: "edit",
  kind: "single",

  mount(body, { ws, toast, pickFiles }) {
    const o = { kind: "text", text: "© Mon nom", color: "#ffffff", shadow: true, opacity: 60, size: 6, margin: 3, pos: "br", tile: false, angle: 0, gap: 8 };

    body.innerHTML = `
      <div class="seg" id="wKind">
        <button type="button" data-v="text">Texte</button>
        <button type="button" data-v="logo">Logo / image</button>
      </div>
      <div id="wTextBox" style="display:flex;flex-direction:column;gap:12px">
        <div class="field"><label class="label" for="wText">Texte</label><input type="text" id="wText" value="${esc(o.text)}"></div>
        <div class="row">
          <div class="field none"><label class="label" for="wColor">Couleur</label><input type="color" id="wColor" value="${o.color}"></div>
          <label class="check" style="padding-bottom:8px"><input type="checkbox" id="wShadow" checked> Ombre pour rester lisible</label>
        </div>
      </div>
      <div id="wLogoBox" hidden>
        <button class="add-tile" type="button" id="wLogoPick">${logo ? "Changer de logo" : "Choisir un logo (PNG transparent idéal)"}</button>
      </div>
      <div class="field">
        <span class="label">Placement</span>
        <div class="seg" id="wTile">
          <button type="button" data-v="one">Une fois</button>
          <button type="button" data-v="tile">Mosaïque</button>
        </div>
      </div>
      <div class="field" id="wPosBox">
        <div class="tiles" id="wPos" style="max-width:180px">${POS.map((p) => `<button type="button" class="tile" data-v="${p}" aria-label="${p}">${ARROWS[p]}</button>`).join("")}</div>
      </div>
      ${rangeField("wSize", "Taille", { min: 1, max: 40, value: o.size })}
      ${rangeField("wOpacity", "Opacité", { min: 5, max: 100, value: o.opacity, unit: " %" })}
      <div id="wMarginBox">${rangeField("wMargin", "Marge", { min: 0, max: 15, value: o.margin, step: 0.5, unit: " %" })}</div>
      <div id="wGapBox" hidden>${rangeField("wGap", "Espacement", { min: 0, max: 40, value: o.gap, unit: " %" })}</div>
      ${rangeField("wAngle", "Angle", { min: -90, max: 90, value: o.angle, unit: "°" })}
      <button class="btn btn-primary btn-block" type="button" id="wApply">Appliquer le filigrane</button>`;

    const $ = (s) => body.querySelector(s);
    const render = () => ws.requestRender();

    bindChoice($("#wKind"), (v) => {
      o.kind = v;
      $("#wTextBox").hidden = v !== "text";
      $("#wLogoBox").hidden = v !== "logo";
      if (v === "logo" && !logo) $("#wLogoPick").click();
      render();
    }).set(o.kind);
    $("#wText").addEventListener("input", (e) => { o.text = e.target.value; render(); });
    $("#wColor").addEventListener("input", (e) => { o.color = e.target.value; render(); });
    $("#wShadow").addEventListener("change", (e) => { o.shadow = e.target.checked; render(); });
    $("#wLogoPick").addEventListener("click", async () => {
      const [f] = await pickFiles();
      if (!f) return;
      try {
        logo = await blobToCanvas(f);
        $("#wLogoPick").textContent = "Changer de logo";
        if (o.size < 10) { o.size = 20; sizeCtl.set(20); }
        render();
      } catch {
        toast("Logo illisible.", "error");
      }
    });
    bindChoice($("#wTile"), (v) => {
      o.tile = v === "tile";
      $("#wPosBox").hidden = o.tile;
      $("#wMarginBox").hidden = o.tile;
      $("#wGapBox").hidden = !o.tile;
      if (o.tile && !o.angle) { o.angle = -30; angleCtl.set(-30); }
      render();
    }).set("one");
    bindChoice($("#wPos"), (v) => { o.pos = v; render(); }).set(o.pos);
    const sizeCtl = bindRange(body, "wSize", (v) => { o.size = v; render(); });
    bindRange(body, "wOpacity", (v) => { o.opacity = v; render(); });
    bindRange(body, "wMargin", (v) => { o.margin = v; render(); });
    bindRange(body, "wGap", (v) => { o.gap = v; render(); });
    const angleCtl = bindRange(body, "wAngle", (v) => { o.angle = v; render(); });

    ws.overlay = (ctx) => drawWatermark(ctx, ws.width, ws.height, o);

    $("#wApply").addEventListener("click", () => {
      if (o.kind === "logo" && !logo) return toast("Choisis d'abord un logo.");
      if (o.kind === "text" && !o.text.trim()) return toast("Écris d'abord un texte.");
      const out = cloneCanvas(ws.image);
      drawWatermark(out.getContext("2d"), out.width, out.height, o);
      ws.commit(out, "filigrane");
      toast("Filigrane appliqué");
    });
  },
};
