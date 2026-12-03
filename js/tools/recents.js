/** Récents : les derniers exports, gardés en miniature dans ce navigateur (localStorage). */
import { icon, esc, formatBytes, formatOf, dataURLToBlob, download } from "../util.js";
import { MAX_RECENTS } from "../store.js";

const fmtDate = (t) =>
  new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(t));

const typeLabel = (t) =>
  t === "application/zip" ? "ZIP" : t === "image/x-icon" ? "ICO" : t === "image/gif" ? "GIF" : formatOf(t)?.label || t;

export default {
  id: "recents",
  title: "Récents",
  desc: `Tes ${MAX_RECENTS} derniers exports, en miniature. Ils restent uniquement dans ce navigateur.`,
  icon: "history",
  group: "more",
  kind: "multi",

  mount(body, { store, stageAlt, toast, reopenRecent }) {
    const list = store.getRecents();
    const prefs = store.getPrefs();

    body.innerHTML = `
      <label class="switch-row">
        <span>Garder les récents<small>Désactivé : plus rien n'est enregistré.</small></span>
        <input type="checkbox" class="switch" id="hKeep" ${prefs.keepHistory ? "checked" : ""}>
      </label>
      <p class="note">On ne garde qu'un aperçu réduit (640 px max) de chaque export, pas le fichier complet. « Rouvrir » charge cet aperçu dans l'éditeur.</p>
      <p class="hint">${list.length} récent(s) · ${formatBytes(store.usage())} utilisés.</p>
      <button class="btn btn-danger btn-block" type="button" id="hClear" ${list.length ? "" : "disabled"}>${icon("trash-2")}Tout effacer</button>`;

    body.querySelector("#hKeep").addEventListener("change", (e) => {
      store.setPrefs({ keepHistory: e.target.checked });
      toast(e.target.checked ? "Récents activés" : "Récents désactivés");
    });
    body.querySelector("#hClear").addEventListener("click", () => {
      if (confirm("Effacer tous les récents ?")) store.clearRecents();
    });

    if (!list.length) {
      stageAlt.classList.add("center");
      stageAlt.innerHTML = `<div class="empty-state">${icon("history")}<p>Aucun export pour l'instant.<br>Ce que tu télécharges apparaîtra ici.</p></div>`;
      return;
    }

    stageAlt.innerHTML = `<div class="recent-grid">${list
      .map(
        (r) => `<article class="recent-card">
          <div class="rc-img"><img src="${r.thumb}" alt="" loading="lazy"></div>
          <div class="rc-body">
            <strong title="${esc(r.name)}">${esc(r.name)}</strong>
            <span>${r.w && r.h ? `${r.w} × ${r.h} · ` : ""}${typeLabel(r.type)} · ${formatBytes(r.bytes)}</span>
            <span>${fmtDate(r.date)}</span>
            ${r.tool ? `<span class="rc-tag">${esc(r.tool)}</span>` : ""}
          </div>
          <div class="rc-actions">
            <button class="btn btn-sm" type="button" data-reopen="${r.id}">Rouvrir</button>
            <button class="icon-btn sm" type="button" data-dl="${r.id}" title="Télécharger l'aperçu" aria-label="Télécharger l'aperçu">${icon("download")}</button>
            <button class="icon-btn sm" type="button" data-del="${r.id}" title="Retirer" aria-label="Retirer des récents">${icon("x")}</button>
          </div>
        </article>`
      )
      .join("")}</div>`;

    stageAlt.firstElementChild.addEventListener("click", (e) => {
      const re = e.target.closest("[data-reopen]");
      const dl = e.target.closest("[data-dl]");
      const del = e.target.closest("[data-del]");
      if (re) reopenRecent(re.dataset.reopen);
      if (del) store.removeRecent(del.dataset.del);
      if (dl) {
        const r = store.getRecents().find((x) => x.id === dl.dataset.dl);
        if (!r) return;
        const blob = dataURLToBlob(r.thumb);
        const ext = blob.type.split("/")[1] || "png";
        download(blob, r.name.replace(/\.[a-z0-9]+$/i, "") + `-apercu.${ext}`);
      }
    });
  },
};
