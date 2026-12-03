/** Filtres et réglages : préréglages + curseurs, aperçu en direct. */
import { rangeField, bindRange, rafThrottle } from "../util.js";
import { applyAdjustments, DEFAULT_ADJUST, isNeutral } from "../imageops.js";

const SLIDERS = [
  ["brightness", "Luminosité", -100, 100],
  ["contrast", "Contraste", -100, 100],
  ["saturation", "Saturation", -100, 100],
  ["temperature", "Température", -100, 100],
  ["hue", "Teinte", -180, 180, "°"],
  ["grayscale", "Noir et blanc", 0, 100],
  ["sepia", "Sépia", 0, 100],
  ["invert", "Négatif", 0, 100],
  ["vignette", "Vignette", 0, 100],
  ["sharpen", "Netteté", 0, 100],
  ["blur", "Flou", 0, 30],
];

const PRESETS = {
  Aucun: {},
  "Noir et blanc": { grayscale: 100, contrast: 10 },
  Sépia: { sepia: 85, contrast: 5 },
  Vintage: { sepia: 30, contrast: -10, saturation: -20, temperature: 20, vignette: 45 },
  Vif: { saturation: 40, contrast: 15, sharpen: 20 },
  Chaud: { temperature: 40, saturation: 10 },
  Froid: { temperature: -40, saturation: -5 },
  Dramatique: { contrast: 45, saturation: -25, vignette: 55, brightness: -5 },
  Doux: { contrast: -18, brightness: 8, saturation: -10 },
};

export default {
  id: "filtres",
  title: "Filtres et réglages",
  desc: "Choisis un préréglage puis ajuste les curseurs. L'aperçu est immédiat.",
  icon: "sliders-horizontal",
  group: "edit",
  kind: "single",

  mount(body, { ws, toast, busy, idle }) {
    ws.lightPreview = true; // aperçu recalculé à chaque image : affichage gardé à 2048 px
    const params = { ...DEFAULT_ADJUST };
    let compare = false;
    body.innerHTML = `
      <div class="field">
        <span class="label">Préréglages</span>
        <div class="tiles" id="fPresets">${Object.keys(PRESETS).map((k) => `<button type="button" class="tile" data-p="${k}">${k}</button>`).join("")}</div>
      </div>
      ${SLIDERS.map(([k, l, min, max, unit = ""]) => rangeField("f_" + k, l, { min, max, value: 0, unit })).join("")}
      <div class="btn-row">
        <button class="btn" type="button" id="fCompare" title="Maintenir pour voir l'original">Voir l'original</button>
        <button class="btn" type="button" id="fReset">Tout à zéro</button>
      </div>
      <button class="btn btn-primary btn-block" type="button" id="fApply">Appliquer</button>`;

    const ctl = {};
    const update = rafThrottle(() => ws.render());
    for (const [k] of SLIDERS) {
      ctl[k] = bindRange(body, "f_" + k, (v) => {
        params[k] = v;
        body.querySelectorAll("[data-p]").forEach((b) => b.classList.remove("on"));
        update();
      });
    }
    const setAll = (p) => {
      for (const [k] of SLIDERS) {
        params[k] = p[k] || 0;
        ctl[k].set(params[k]);
      }
      update();
    };

    body.querySelectorAll("[data-p]").forEach((b) =>
      b.addEventListener("click", () => {
        setAll(PRESETS[b.dataset.p]);
        body.querySelectorAll("[data-p]").forEach((x) => x.classList.toggle("on", x === b));
      })
    );
    body.querySelector("#fReset").addEventListener("click", () => setAll({}));

    const cmp = body.querySelector("#fCompare");
    const on = () => { compare = true; ws.render(); };
    const off = () => { compare = false; ws.render(); };
    cmp.addEventListener("pointerdown", on);
    cmp.addEventListener("pointerup", off);
    cmp.addEventListener("pointerleave", off);

    // L'aperçu est calculé sur l'image réduite à la taille d'affichage
    ws.drawBase = (ctx) => {
      const src = ws.viewImage();
      const out = compare || isNeutral(params) ? src : applyAdjustments(src, params, ws.scale);
      ctx.drawImage(out, 0, 0, ws.view.width, ws.view.height);
    };

    body.querySelector("#fApply").addEventListener("click", async () => {
      if (isNeutral(params)) return toast("Aucun réglage à appliquer.");
      busy("Application des réglages…");
      await new Promise((r) => setTimeout(r, 30));
      try {
        ws.commit(applyAdjustments(ws.image, params, 1), "filtres");
        toast("Réglages appliqués");
      } finally {
        idle();
      }
    });
  },
};
