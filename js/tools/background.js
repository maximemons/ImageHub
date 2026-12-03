/**
 * Retirer le fond.
 *  - Automatique : modèle d'IA exécuté dans le navigateur (@imgly/background-removal, licence AGPL).
 *    Le modèle (~40 à 80 Mo) est téléchargé une seule fois puis gardé en cache. L'image ne quitte pas l'appareil.
 *  - Couleur unie : clic sur le fond, tolérance réglable (fond vert, fond blanc de produit…).
 */
import { canvasToBlob, blobToCanvas, newCanvas, rangeField, bindRange, bindChoice, rgbToHex, fitCanvas } from "../util.js";

const LIB = "https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm";
let libPromise = null;

function colorKey(src, seed, tol, soft, contiguous) {
  const out = newCanvas(src.width, src.height);
  const c = out.getContext("2d", { willReadFrequently: true });
  c.drawImage(src, 0, 0);
  const img = c.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  const [r0, g0, b0] = seed.rgb;
  const T = (tol / 100) * 441, S = Math.max(1, (soft / 100) * 441);
  const alphaFor = (i) => {
    const dist = Math.hypot(d[i] - r0, d[i + 1] - g0, d[i + 2] - b0);
    if (dist <= T) return 0;
    if (dist < T + S) return (dist - T) / S;
    return 1;
  };
  const w = out.width, h = out.height;
  if (!contiguous) {
    for (let i = 0; i < d.length; i += 4) d[i + 3] *= alphaFor(i);
  } else {
    // Remplissage depuis le point cliqué : seules les zones reliées sont retirées
    const sx = Math.min(w - 1, Math.max(0, Math.round(seed.x * w)));
    const sy = Math.min(h - 1, Math.max(0, Math.round(seed.y * h)));
    const seen = new Uint8Array(w * h);
    const stack = [sy * w + sx];
    seen[sy * w + sx] = 1;
    while (stack.length) {
      const p = stack.pop();
      const a = alphaFor(p * 4);
      if (a >= 1) continue;
      d[p * 4 + 3] *= a;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
    }
  }
  c.putImageData(img, 0, 0);
  return out;
}

function withBackground(src, bg) {
  if (!bg) return src;
  const out = newCanvas(src.width, src.height);
  const c = out.getContext("2d");
  c.fillStyle = bg;
  c.fillRect(0, 0, out.width, out.height);
  c.drawImage(src, 0, 0);
  return out;
}

export default {
  id: "detourer",
  title: "Retirer le fond",
  desc: "Détoure automatiquement le sujet, ou efface un fond de couleur unie.",
  icon: "wand-sparkles",
  group: "edit",
  kind: "single",

  mount(body, { ws, toast, busy, idle }) {
    ws.lightPreview = true; // aperçu recalculé à chaque image : affichage gardé à 2048 px
    let mode = "ai";
    let pending = null; // résultat pleine taille en attente de validation
    let pendingView = null;
    let seed = null;
    let tol = 18, soft = 10, contiguous = true;
    let bgMode = "none";
    let bgColor = "#ffffff";

    body.innerHTML = `
      <div class="seg" id="bMode">
        <button type="button" data-v="ai">Automatique (IA)</button>
        <button type="button" data-v="color">Couleur unie</button>
      </div>

      <div id="bAi" style="display:flex;flex-direction:column;gap:12px">
        <div class="field">
          <span class="label">Modèle</span>
          <div class="seg" id="bModel">
            <button type="button" data-v="isnet_quint8">Rapide · 40 Mo</button>
            <button type="button" data-v="isnet_fp16">Précis · 80 Mo</button>
          </div>
        </div>
        <p class="note">Le modèle est téléchargé une seule fois (connexion nécessaire), puis tout se passe sur ton appareil : l'image n'est envoyée nulle part. Compte 5 à 30 secondes selon l'appareil.</p>
        <button class="btn btn-primary btn-block" type="button" id="bRun">Retirer le fond</button>
      </div>

      <div id="bColor" hidden style="display:flex;flex-direction:column;gap:12px">
        <p class="note" id="bSeedInfo">Clique sur le fond dans l'image pour choisir la couleur à retirer.</p>
        ${rangeField("bTol", "Tolérance", { min: 0, max: 60, value: tol, unit: " %" })}
        ${rangeField("bSoft", "Adoucir les bords", { min: 0, max: 40, value: soft, unit: " %" })}
        <label class="check"><input type="checkbox" id="bContig" checked> Seulement la zone reliée au clic</label>
      </div>

      <div id="bResult" hidden style="display:flex;flex-direction:column;gap:12px">
        <hr class="sep">
        <div class="field">
          <span class="label">Nouveau fond</span>
          <div class="seg" id="bBg">
            <button type="button" data-v="none">Transparent</button>
            <button type="button" data-v="color">Couleur</button>
          </div>
        </div>
        <div class="field" id="bBgColorBox" hidden><label class="label" for="bBgColor">Couleur</label><input type="color" id="bBgColor" value="#ffffff"></div>
        <p class="hint">Pour garder la transparence, exporte ensuite en PNG ou WebP.</p>
        <div class="btn-row">
          <button class="btn" type="button" id="bCancel">Annuler</button>
          <button class="btn btn-primary" type="button" id="bApply">Appliquer</button>
        </div>
      </div>`;

    const $ = (s) => body.querySelector(s);
    const render = () => ws.requestRender();
    const showResult = (on) => ($("#bResult").hidden = !on);

    ws.drawBase = (ctx) => {
      const src = pendingView || ws.viewImage();
      const img = withBackground(src, bgMode === "color" ? bgColor : null);
      ctx.drawImage(img, 0, 0, ws.view.width, ws.view.height);
    };

    bindChoice($("#bMode"), (v) => {
      mode = v;
      $("#bAi").hidden = v !== "ai";
      $("#bColor").hidden = v !== "color";
      pending = pendingView = null;
      showResult(false);
      ws.setInteraction(v === "color" ? colorInteraction : null);
      render();
    }).set(mode);
    let model = "isnet_quint8";
    bindChoice($("#bModel"), (v) => (model = v)).set(model);

    $("#bRun").addEventListener("click", async () => {
      busy("Chargement du module d'IA…");
      try {
        libPromise ||= import(LIB);
        const lib = await libPromise;
        const removeBackground = lib.removeBackground || lib.default;
        const input = await canvasToBlob(ws.image, "image/png");
        const seenKeys = new Set();
        const result = await removeBackground(input, {
          model,
          device: navigator.gpu ? "gpu" : "cpu",
          output: { format: "image/png", type: "foreground" },
          progress: (key, cur, total) => {
            if (/fetch/i.test(key) && total) busy(`Téléchargement du modèle… ${Math.round((cur / total) * 100)} %`, cur / total);
            else if (!seenKeys.has(key)) {
              seenKeys.add(key);
              busy("Détourage en cours…");
            }
          },
        });
        pending = await blobToCanvas(result);
        pendingView = fitCanvas(pending, Math.max(ws.view.width, ws.view.height));
        showResult(true);
        render();
        toast("Fond retiré : vérifie puis applique");
      } catch (err) {
        console.error(err);
        libPromise = null;
        toast(navigator.onLine ? "Le détourage a échoué : " + (err.message || err) : "Connexion nécessaire pour télécharger le modèle la première fois.", "error");
      } finally {
        idle();
      }
    });

    /* Mode couleur unie */
    const recompute = () => {
      if (!seed) return;
      pendingView = colorKey(ws.viewImage(), seed, tol, soft, contiguous);
      pending = "color"; // calculé en pleine taille au moment d'appliquer
      showResult(true);
      render();
    };
    const colorInteraction = {
      cursor: "crosshair",
      down(pt) {
        const x = Math.floor(pt.x), y = Math.floor(pt.y);
        if (x < 0 || y < 0 || x >= ws.width || y >= ws.height) return;
        const px = ws.image.getContext("2d").getImageData(x, y, 1, 1).data;
        seed = { x: pt.x / ws.width, y: pt.y / ws.height, rgb: [px[0], px[1], px[2]] };
        $("#bSeedInfo").innerHTML = `Couleur retirée : <b style="display:inline-block;width:14px;height:14px;border-radius:4px;vertical-align:-2px;background:${rgbToHex(...seed.rgb)}"></b> ${rgbToHex(...seed.rgb)}. Clique ailleurs pour changer.`;
        recompute();
      },
    };
    bindRange(body, "bTol", (v) => { tol = v; recompute(); });
    bindRange(body, "bSoft", (v) => { soft = v; recompute(); });
    $("#bContig").addEventListener("change", (e) => { contiguous = e.target.checked; recompute(); });

    bindChoice($("#bBg"), (v) => {
      bgMode = v;
      $("#bBgColorBox").hidden = v !== "color";
      render();
    }).set(bgMode);
    $("#bBgColor").addEventListener("input", (e) => { bgColor = e.target.value; render(); });

    $("#bCancel").addEventListener("click", () => {
      pending = pendingView = seed = null;
      showResult(false);
      render();
    });
    $("#bApply").addEventListener("click", async () => {
      if (!pending) return;
      busy("Application…");
      await new Promise((r) => setTimeout(r, 30));
      try {
        let full = pending === "color" ? colorKey(ws.image, seed, tol, soft, contiguous) : pending;
        if (full.width !== ws.width || full.height !== ws.height) {
          const fixed = newCanvas(ws.width, ws.height);
          fixed.getContext("2d").drawImage(full, 0, 0, ws.width, ws.height);
          full = fixed;
        }
        ws.commit(withBackground(full, bgMode === "color" ? bgColor : null), "fond retiré");
        toast("Fond retiré");
      } finally {
        idle();
      }
    });
  },
};
