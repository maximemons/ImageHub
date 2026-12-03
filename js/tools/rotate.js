/** Rotation et miroir : quarts de tour, retournements, angle libre. */
import { newCanvas, bindRange, rangeField, icon } from "../util.js";

function rotated(src, deg, fill) {
  const a = (deg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const w = Math.round(src.width * cos + src.height * sin);
  const h = Math.round(src.width * sin + src.height * cos);
  const out = newCanvas(w, h);
  const c = out.getContext("2d");
  if (fill) {
    c.fillStyle = fill;
    c.fillRect(0, 0, w, h);
  }
  c.imageSmoothingQuality = "high";
  c.translate(w / 2, h / 2);
  c.rotate(a);
  c.drawImage(src, -src.width / 2, -src.height / 2);
  return out;
}

/** Rotation puis recadrage au plus grand rectangle sans bord vide. */
function rotatedCropped(src, deg) {
  const r = rotated(src, deg);
  const a = Math.abs((deg * Math.PI) / 180) % Math.PI;
  const ang = a > Math.PI / 2 ? Math.PI - a : a;
  const W = src.width, H = src.height;
  const long = Math.max(W, H), short = Math.min(W, H);
  const sinA = Math.sin(ang), cosA = Math.cos(ang);
  let wr, hr;
  if (short <= 2 * sinA * cosA * long || Math.abs(sinA - cosA) < 1e-10) {
    const x = 0.5 * short;
    [wr, hr] = W >= H ? [x / sinA, x / cosA] : [x / cosA, x / sinA];
  } else {
    const cos2a = cosA * cosA - sinA * sinA;
    wr = (W * cosA - H * sinA) / cos2a;
    hr = (H * cosA - W * sinA) / cos2a;
  }
  wr = Math.floor(wr); hr = Math.floor(hr);
  const out = newCanvas(wr, hr);
  out.getContext("2d").drawImage(r, Math.round((r.width - wr) / 2), Math.round((r.height - hr) / 2), wr, hr, 0, 0, wr, hr);
  return out;
}

function flipped(src, horizontal) {
  const out = newCanvas(src.width, src.height);
  const c = out.getContext("2d");
  if (horizontal) { c.translate(src.width, 0); c.scale(-1, 1); }
  else { c.translate(0, src.height); c.scale(1, -1); }
  c.drawImage(src, 0, 0);
  return out;
}

export default {
  id: "rotation",
  title: "Rotation et miroir",
  desc: "Tourne d'un quart de tour, retourne, ou redresse un horizon penché.",
  icon: "rotate-cw",
  group: "edit",
  kind: "single",

  mount(body, { ws, toast }) {
    ws.lightPreview = true; // aperçu recalculé à chaque image : affichage gardé à 2048 px
    body.innerHTML = `
      <div class="grid2">
        <button class="btn" type="button" data-act="ccw">${icon("rotate-ccw")}<span>90° gauche</span></button>
        <button class="btn" type="button" data-act="cw">${icon("rotate-cw")}<span>90° droite</span></button>
        <button class="btn" type="button" data-act="fh">${icon("flip-horizontal-2")}<span>Miroir horizontal</span></button>
        <button class="btn" type="button" data-act="fv">${icon("flip-vertical-2")}<span>Miroir vertical</span></button>
      </div>
      <button class="btn" type="button" data-act="180">Demi-tour (180°)</button>
      <hr class="sep">
      <p class="section-title">Angle libre</p>
      ${rangeField("rAngle", "Angle", { min: -45, max: 45, step: 0.5, value: 0, unit: "°" })}
      <div class="field">
        <span class="label">Coins vides</span>
        <div class="seg" id="rFillMode">
          <button type="button" data-v="crop" aria-pressed="true">Recadrer</button>
          <button type="button" data-v="transparent">Transparent</button>
          <button type="button" data-v="color">Couleur</button>
        </div>
      </div>
      <div class="field" id="rColorBox" hidden><label class="label" for="rColor">Couleur de fond</label><input type="color" id="rColor" value="#ffffff"></div>
      <div class="btn-row">
        <button class="btn" type="button" id="rZero">Remettre à 0</button>
        <button class="btn btn-primary" type="button" id="rApply">Appliquer l'angle</button>
      </div>`;

    const $ = (s) => body.querySelector(s);
    let mode = "crop";
    let angle = 0;

    const quick = {
      cw: () => ws.commit(rotated(ws.image, 90), "rotation 90°"),
      ccw: () => ws.commit(rotated(ws.image, -90), "rotation -90°"),
      180: () => ws.commit(rotated(ws.image, 180), "rotation 180°"),
      fh: () => ws.commit(flipped(ws.image, true), "miroir H"),
      fv: () => ws.commit(flipped(ws.image, false), "miroir V"),
    };
    body.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => quick[b.dataset.act]()));

    // Aperçu : image tournée dans le cadre actuel + grille de repère
    ws.drawBase = (ctx) => {
      const v = ws.view;
      const src = ws.viewImage();
      if (!angle) return ctx.drawImage(src, 0, 0, v.width, v.height);
      const preview =
        mode === "crop" ? rotatedCropped(src, angle) : rotated(src, angle, mode === "color" ? $("#rColor").value : null);
      const k = Math.min(v.width / preview.width, v.height / preview.height);
      const pw = preview.width * k, ph = preview.height * k;
      ctx.drawImage(preview, (v.width - pw) / 2, (v.height - ph) / 2, pw, ph);
      // Grille pour aligner l'horizon
      ctx.strokeStyle = "rgba(255,255,255,.5)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < 6; i++) {
        ctx.moveTo(0, (v.height * i) / 6); ctx.lineTo(v.width, (v.height * i) / 6);
        ctx.moveTo((v.width * i) / 6, 0); ctx.lineTo((v.width * i) / 6, v.height);
      }
      ctx.stroke();
    };

    const angleCtl = bindRange(body, "rAngle", (v) => {
      angle = v;
      ws.requestRender();
    });
    const modeSeg = $("#rFillMode");
    modeSeg.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () => {
        mode = b.dataset.v;
        modeSeg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        $("#rColorBox").hidden = mode !== "color";
        ws.requestRender();
      })
    );
    $("#rColor").addEventListener("input", () => ws.requestRender());
    $("#rZero").addEventListener("click", () => {
      angle = 0;
      angleCtl.set(0);
      ws.requestRender();
    });
    $("#rApply").addEventListener("click", () => {
      if (!angle) return toast("Choisis d'abord un angle.");
      const out =
        mode === "crop" ? rotatedCropped(ws.image, angle) : rotated(ws.image, angle, mode === "color" ? $("#rColor").value : null);
      ws.commit(out, `rotation ${angle}°`);
      toast(`Tournée de ${angle}°`);
    });
  },
};
