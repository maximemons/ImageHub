/**
 * ImageHub — stockage local.
 *
 * Tout reste dans le navigateur (localStorage) : préférences et récents.
 * Les récents gardent une miniature (640 px max), jamais l'image complète,
 * pour rester sous la limite d'environ 5 Mo du localStorage.
 */

const LS = {
  prefs: "ih:prefs",
  recents: "ih:recents",
};
export const MAX_RECENTS = 30;

const DEFAULT_PREFS = {
  theme: "auto",
  keepHistory: true,
  format: "image/webp",
  quality: 82,
};

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}
const newId = () =>
  crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);

export class Store extends EventTarget {
  /* ---------- Préférences ---------- */

  getPrefs() {
    return { ...DEFAULT_PREFS, ...readJSON(LS.prefs, {}) };
  }

  setPrefs(patch) {
    const next = { ...this.getPrefs(), ...patch };
    try {
      writeJSON(LS.prefs, next);
    } catch (err) {
      console.warn("Préférences non enregistrées.", err);
    }
    this.dispatchEvent(new Event("prefs"));
    return next;
  }

  /* ---------- Récents ---------- */

  getRecents() {
    return readJSON(LS.recents, []);
  }

  /**
   * Ajoute un export aux récents.
   * Si le stockage est plein, on retire les plus anciens jusqu'à ce que ça passe.
   */
  addRecent(entry) {
    if (!this.getPrefs().keepHistory) return null;
    const item = { id: newId(), date: Date.now(), ...entry };
    let list = [item, ...this.getRecents()].slice(0, MAX_RECENTS);
    while (list.length) {
      try {
        writeJSON(LS.recents, list);
        this.dispatchEvent(new Event("recents"));
        return item;
      } catch {
        if (list.length === 1) break;
        list = list.slice(0, -1);
      }
    }
    console.warn("Stockage local plein : récent non enregistré.");
    return null;
  }

  removeRecent(id) {
    try {
      writeJSON(LS.recents, this.getRecents().filter((r) => r.id !== id));
    } catch {}
    this.dispatchEvent(new Event("recents"));
  }

  clearRecents() {
    localStorage.removeItem(LS.recents);
    this.dispatchEvent(new Event("recents"));
  }

  wipe() {
    Object.values(LS).forEach((k) => localStorage.removeItem(k));
    this.dispatchEvent(new Event("recents"));
    this.dispatchEvent(new Event("prefs"));
  }

  /** Taille occupée par ImageHub dans le localStorage (en octets, approx.). */
  usage() {
    let n = 0;
    for (const k of Object.values(LS)) n += (localStorage.getItem(k) || "").length * 2;
    return n;
  }
}
