/** Redimensionner : en pixels ou en pourcentage, proportions verrouillées ou non. */
import { scaleCanvas, bindChoice, clamp } from "../util.js";

const PRESETS = [
  ["25", "25 %"], ["50", "50 %"], ["75", "75 %"],
  ["w3840", "4K · 3840"], ["w1920", "Full HD · 1920"], ["w1280", "HD · 1280"],
  ["w1080", "Insta · 1080"], ["w800", "Web · 800"], ["w400", "Mini · 400"],
];

export default {
  id: "redimensionner",
  title: "Redimensionner",
  desc: "Change la taille en pixels. Réduire allège aussi beaucoup le fichier.",
  icon: "scaling",
  group: "edit",
  kind: "single",

  mount(body, { ws, toast }) {
    const W = ws.width, H = ws.height;
    body.innerHTML = `
      <div class="field">
        <span class="label">Tailles rapides</span>
        <div class="tiles" id="rPresets">${PRESETS.map(([v, l]) => `<button type="button" class="tile" data-v="${v}">${l}</button>`).join("")}</div>
      </div>
      <div class="seg" id="rUnit">
        <button type="button" data-v="px">Pixels</button>
        <button type="button" data-v="pct">Pourcentage</button>
      </div>
      <div class="row" id="rPx">
        <div class="field"><label class="label" for="rW">Largeur</label><div class="unit-input"><input type="number" id="rW" min="1" max="20000"><span>px</span></div></div>
        <button class="icon-btn none" type="button" id="rLock" title="Proportions verrouillées" aria-pressed="true" style="margin-bottom:0">🔗</button>
        <div class="field"><label class="label" for="rH">Hauteur</label><div class="unit-input"><input type="number" id="rH" min="1" max="20000"><span>px</span></div></div>
      </div>
      <div class="field" id="rPctBox" hidden>
        <label class="label" for="rPct">Échelle <output id="rPctOut">100 %</output></label>
        <input type="range" id="rPct" min="1" max="300" value="100">
      </div>
      <label class="check"><input type="checkbox" id="rSmooth" checked> Lissage (décocher pour du pixel art)</label>
      <div class="stats">
        <div class="stat"><span>Actuelle</span><strong>${W} × ${H}</strong></div>
        <div class="stat"><span>Nouvelle</span><strong id="rNew">${W} × ${H}</strong></div>
      </div>
      <p class="hint" id="rWarn" hidden>Agrandir une image ne crée pas de détails : elle sera plus floue.</p>
      <button class="btn btn-primary btn-block" type="button" id="rApply">Redimensionner</button>`;

    const $ = (s) => body.querySelector(s);
    const wIn = $("#rW"), hIn = $("#rH"), pct = $("#rPct"), lock = $("#rLock");
    let locked = true;
    let w = W, h = H;

    const show = () => {
      wIn.value = w;
      hIn.value = h;
      $("#rNew").textContent = `${w} × ${h}`;
      $("#rWarn").hidden = !(w > W || h > H);
    };

    const setW = (v) => {
      w = clamp(Math.round(v) || 1, 1, 20000);
      if (locked) h = clamp(Math.round((w * H) / W), 1, 20000);
      show();
    };
    const setH = (v) => {
      h = clamp(Math.round(v) || 1, 1, 20000);
      if (locked) w = clamp(Math.round((h * W) / H), 1, 20000);
      show();
    };

    wIn.addEventListener("input", () => setW(+wIn.value));
    hIn.addEventListener("input", () => setH(+hIn.value));
    lock.addEventListener("click", () => {
      locked = !locked;
      lock.setAttribute("aria-pressed", String(locked));
      lock.textContent = locked ? "🔗" : "⛓️‍💥";
      lock.title = locked ? "Proportions verrouillées" : "Proportions libres";
      if (locked) setW(w);
    });
    pct.addEventListener("input", () => {
      $("#rPctOut").textContent = pct.value + " %";
      w = Math.max(1, Math.round((W * pct.value) / 100));
      h = Math.max(1, Math.round((H * pct.value) / 100));
      show();
    });

    bindChoice($("#rUnit"), (v) => {
      $("#rPx").hidden = v !== "px";
      $("#rPctBox").hidden = v !== "pct";
    }).set("px");

    bindChoice($("#rPresets"), (v) => {
      if (v.startsWith("w")) {
        if (!locked) lock.click();
        const target = +v.slice(1);
        // Le côté le plus long prend la taille demandée
        if (W >= H) setW(target);
        else setH(target);
      } else {
        pct.value = v;
        pct.dispatchEvent(new Event("input"));
      }
    });

    $("#rApply").addEventListener("click", () => {
      if (w === W && h === H) return toast("Même taille qu'actuellement.");
      ws.commit(scaleCanvas(ws.image, w, h, $("#rSmooth").checked), `taille ${w}×${h}`);
      toast(`Redimensionnée en ${w} × ${h} px`);
    });

    show();
  },
};
