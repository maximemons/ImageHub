/**
 * ImageHub — application.
 * Navigation entre outils (ancres #outil), ouverture des fichiers, réglages, récents.
 */
import { Store } from "./store.js";
import { Workspace } from "./workspace.js";
import { TOOLS, GROUPS } from "./tools/index.js";
import {
  $, $$, icon, esc, formatBytes, download, blobToCanvas, fitCanvas, canvasToBlob, readAsDataURL,
  encodableFormats, isImageFile, canEncode,
} from "./util.js";

const store = new Store();
const ws = new Workspace($("#view"));

const els = {
  nav: $("#toolNav"),
  stage: $("#stage"),
  dropzone: $("#dropzone"),
  view: $("#view"),
  viewport: $("#viewport"),
  zoombar: $("#zoombar"),
  zoomVal: $("#zoomVal"),
  zoomFit: $("#zoomFit"),
  stageAlt: $("#stageAlt"),
  busy: $("#busy"),
  busyText: $("#busyText"),
  busyProgress: $("#busyProgress"),
  dropHint: $("#dropHint"),
  infobar: $("#infobar"),
  infoName: $("#infoName"),
  infoMeta: $("#infoMeta"),
  title: $("#toolTitle"),
  desc: $("#toolDesc"),
  body: $("#toolBody"),
  fileInput: $("#fileInput"),
  toast: $("#toast"),
};

const DEFAULT_TOOL = "compresser";
let current = null; // outil affiché
let mounted = false;

/* ---------- Messages et attente ---------- */

let toastTimer;
function toast(msg, kind = "") {
  els.toast.textContent = msg;
  els.toast.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (els.toast.className = "toast"), kind === "error" ? 5000 : 2600);
}

function busy(text = "Traitement…", progress = null) {
  els.busy.hidden = false;
  els.busyText.textContent = text;
  if (progress == null) els.busyProgress.hidden = true;
  else {
    els.busyProgress.hidden = false;
    els.busyProgress.value = progress;
  }
}
function idle() {
  els.busy.hidden = true;
}

/* ---------- Enregistrer un export (+ récents) ---------- */

async function makeThumb(source) {
  const canvas = source instanceof Blob ? await blobToCanvas(source) : source;
  const small = fitCanvas(canvas, 640);
  const type = canEncode("image/webp") ? "image/webp" : "image/jpeg";
  return { thumb: await readAsDataURL(await canvasToBlob(small, type, 0.78)), w: canvas.width, h: canvas.height };
}

/**
 * Télécharge le fichier et l'ajoute aux récents.
 * thumbSource : canvas (ou blob image) servant à faire la miniature.
 */
async function save(blob, filename, { tool = current?.title, thumbSource = null, w, h } = {}) {
  download(blob, filename);
  toast(`${filename} — ${formatBytes(blob.size)}`);
  if (!store.getPrefs().keepHistory) return;
  try {
    const src = thumbSource || (blob.type.startsWith("image/") ? blob : null);
    if (!src) return;
    const t = await makeThumb(src);
    store.addRecent({ name: filename, tool, type: blob.type, bytes: blob.size, w: w ?? t.w, h: h ?? t.h, thumb: t.thumb });
  } catch (err) {
    console.warn("Miniature non créée", err);
  }
}

/* ---------- Choisir des fichiers ---------- */

function pickFiles({ multiple = false, accept = "image/*,.heic,.heif" } = {}) {
  return new Promise((resolve) => {
    const input = els.fileInput;
    input.multiple = multiple;
    input.accept = accept;
    input.value = "";
    input.onchange = () => resolve([...input.files]);
    input.click();
  });
}

async function openInWorkspace(file) {
  if (!isImageFile(file)) {
    toast("Ce fichier n'est pas une image.", "error");
    return;
  }
  busy("Ouverture…");
  try {
    await ws.open(file, file.name);
    if (!current || current.kind !== "single") go(DEFAULT_TOOL);
  } catch (err) {
    toast(err.message || "Image illisible.", "error");
  } finally {
    idle();
  }
}

function openCanvasInEditor(canvas, name, toolId = DEFAULT_TOOL) {
  ws.openCanvas(canvas, name);
  go(toolId);
  toast("Image ouverte dans l'éditeur");
}

async function handleFiles(files) {
  files = files.filter(isImageFile);
  if (!files.length) return toast("Aucune image dans ces fichiers.", "error");
  if (current?.addFiles) return current.addFiles(files);
  if (files.length > 1) toast("Une image à la fois ici : j'ouvre la première.");
  await openInWorkspace(files[0]);
}

/* ---------- Contexte donné aux outils ---------- */

const ctx = {
  ws,
  store,
  stageAlt: els.stageAlt,
  toast,
  busy,
  idle,
  save,
  pickFiles,
  go,
  openInEditor: openCanvasInEditor,
  prefs: () => store.getPrefs(),
  formats: encodableFormats,
};

/* ---------- Navigation ---------- */

function buildNav() {
  els.nav.innerHTML = GROUPS.map(
    (g) => `<div class="nav-group">
      <div class="nav-group-title">${g.title}</div>
      ${TOOLS.filter((t) => t.group === g.id)
        .map((t) => `<a class="nav-item" href="#${t.id}" data-tool="${t.id}" title="${esc(t.title)}">${icon(t.icon)}<span>${t.title}</span></a>`)
        .join("")}
    </div>`
  ).join("");
}

function go(id) {
  if (location.hash.slice(1) !== id) location.hash = id;
  else activate(id);
}

function activate(id) {
  const tool = TOOLS.find((t) => t.id === id) || TOOLS.find((t) => t.id === DEFAULT_TOOL);
  unmountCurrent();
  current = tool;
  $$(".nav-item", els.nav).forEach((a) => (a.dataset.tool === tool.id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  $(`.nav-item[data-tool="${tool.id}"]`, els.nav)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  document.title = `${tool.title} · ImageHub`;
  els.title.textContent = tool.title;
  els.desc.textContent = tool.desc;
  mountCurrent();
}

function unmountCurrent() {
  if (current && mounted) {
    try {
      current.unmount?.();
    } catch (err) {
      console.error(err);
    }
  }
  mounted = false;
  ws.drawBase = null;
  ws.overlay = null;
  ws.lightPreview = false;
  ws.setInteraction(null);
  els.stageAlt.innerHTML = "";
  els.stageAlt.className = "stage-alt";
  els.body.innerHTML = "";
  els.body.dataset.tool = "";
}

function mountCurrent() {
  const tool = current;
  const single = tool.kind === "single";
  els.stageAlt.hidden = single;
  els.viewport.hidden = els.zoombar.hidden = !single || !ws.has();
  els.dropzone.hidden = !single || ws.has();
  els.infobar.hidden = !single || !ws.has();
  updateInfo();

  if (single && !ws.has()) {
    els.body.innerHTML = `<div class="panel-empty">
      <p>Ouvre une image pour utiliser cet outil.</p>
      <button class="btn btn-primary" type="button" data-open>${icon("folder-open")}<span>Ouvrir une image</span></button>
    </div>`;
    renderDropzoneRecents();
    return;
  }
  els.body.dataset.tool = tool.id;
  try {
    tool.mount(els.body, ctx);
    mounted = true;
    if (single) ws.refresh();
  } catch (err) {
    console.error(err);
    toast("Erreur dans l'outil : " + err.message, "error");
  }
}

function remount() {
  if (!current) return;
  unmountCurrent();
  mountCurrent();
}

function updateInfo() {
  if (!ws.has()) return;
  els.infoName.textContent = ws.name;
  const parts = [`${ws.width} × ${ws.height} px`];
  if (ws.origBlob) parts.push(`original ${formatBytes(ws.origBlob.size)}`);
  if (ws.edits.length) parts.push(`${ws.edits.length} modif. : ${ws.edits.slice(-3).join(", ")}`);
  els.infoMeta.textContent = parts.join(" · ");
  $("#resetBtn").disabled = !ws.edits.length;
}

/* ---------- Zoom ---------- */

const ZOOM_STEP = 1.25;

function updateZoomUI() {
  if (!ws.has()) return;
  const pct = ws.zoom * 100;
  els.zoomVal.textContent = (pct < 10 ? pct.toFixed(1) : Math.round(pct)) + " %";
  els.zoomFit.setAttribute("aria-pressed", String(ws.fit));
  $('[data-zoom="out"]', els.zoombar).disabled = ws.zoom <= ws.minZoom() + 1e-6;
  $('[data-zoom="in"]', els.zoombar).disabled = ws.zoom >= ws.maxZoom() - 1e-6;
}
ws.addEventListener("zoom", updateZoomUI);

const zoomActions = {
  in: () => ws.zoomBy(ZOOM_STEP),
  out: () => ws.zoomBy(1 / ZOOM_STEP),
  fit: () => ws.fitToView(),
  100: () => ws.actualSize(),
};
els.zoombar.addEventListener("click", (e) => {
  const b = e.target.closest("[data-zoom]");
  if (b) zoomActions[b.dataset.zoom]();
});

// Raccourcis : + / − / 0 (ajuster) / 1 (100 %), hors champs de saisie
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || els.viewport.hidden || !ws.has()) return;
  if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  const act = { "+": "in", "=": "in", "-": "out", _: "out", 0: "fit", 1: "100" }[e.key];
  if (!act) return;
  e.preventDefault();
  zoomActions[act]();
});

/* ---------- Récents sur l'écran d'accueil ---------- */

function renderDropzoneRecents() {
  const list = store.getRecents().slice(0, 8);
  $("#dzRecent").hidden = !list.length;
  $("#dzRecentList").innerHTML = list
    .map((r) => `<button type="button" data-recent="${r.id}" title="${esc(r.name)}"><img src="${r.thumb}" alt="${esc(r.name)}"></button>`)
    .join("");
}

async function reopenRecent(id) {
  const r = store.getRecents().find((x) => x.id === id);
  if (!r) return;
  const blob = await (await fetch(r.thumb)).blob();
  const canvas = await blobToCanvas(blob);
  ws.openCanvas(canvas, r.name.replace(/(\.[a-z0-9]+)$/i, " (aperçu)$1"));
  go(DEFAULT_TOOL);
  toast("Aperçu réduit rouvert (640 px max)");
}
ctx.reopenRecent = reopenRecent;

/* ---------- Réglages ---------- */

function applyTheme(theme) {
  if (theme === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

function initSettings() {
  const dlg = $("#settings");
  const seg = $("#themeSeg");
  const hist = $("#prefHistory");
  const fmt = $("#prefFormat");
  const q = $("#prefQuality");
  const qOut = $("#prefQualityOut");

  fmt.innerHTML = encodableFormats().map((f) => `<option value="${f.mime}">${f.label}</option>`).join("");

  const fill = () => {
    const p = store.getPrefs();
    $$("button", seg).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === p.theme)));
    hist.checked = p.keepHistory;
    fmt.value = canEncode(p.format) ? p.format : "image/png";
    q.value = p.quality;
    qOut.textContent = p.quality + " %";
    $("#storageLine").textContent = `Espace utilisé par ImageHub : ${formatBytes(store.usage())} (${store.getRecents().length} récent(s)).`;
  };

  $("#settingsBtn").addEventListener("click", () => {
    fill();
    dlg.showModal();
  });
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
  $$("button", seg).forEach((b) =>
    b.addEventListener("click", () => {
      store.setPrefs({ theme: b.dataset.v });
      applyTheme(b.dataset.v);
      fill();
    })
  );
  hist.addEventListener("change", () => {
    store.setPrefs({ keepHistory: hist.checked });
    if (!hist.checked && store.getRecents().length && confirm("Effacer aussi les récents déjà enregistrés ?")) store.clearRecents();
    fill();
  });
  fmt.addEventListener("change", () => store.setPrefs({ format: fmt.value }));
  q.addEventListener("input", () => {
    qOut.textContent = q.value + " %";
    store.setPrefs({ quality: +q.value });
  });
  $("#wipeBtn").addEventListener("click", () => {
    if (!confirm("Effacer les réglages et les récents de cet appareil ?")) return;
    store.wipe();
    applyTheme("auto");
    fill();
    toast("Données effacées");
  });
}

/* ---------- Glisser-déposer et boutons ---------- */

function initFileHandling() {
  $("#openBtn").addEventListener("click", async () => {
    const multi = !!current?.addFiles;
    const files = await pickFiles({ multiple: multi, accept: current?.accept || "image/*,.heic,.heif" });
    if (files.length) handleFiles(files);
  });

  document.addEventListener("click", async (e) => {
    const openBtn = e.target.closest("[data-open]");
    if (openBtn) {
      const files = await pickFiles();
      if (files.length) handleFiles(files);
      return;
    }
    const rec = e.target.closest("[data-recent]");
    if (rec) reopenRecent(rec.dataset.recent);
  });

  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    els.dropHint.hidden = false;
    els.dropHint.querySelector("p").textContent = current?.addFiles ? "Lâche pour ajouter" : "Lâche pour ouvrir";
  });
  window.addEventListener("dragover", (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  window.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (!depth) els.dropHint.hidden = true;
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    els.dropHint.hidden = true;
    handleFiles([...e.dataTransfer.files]);
  });

  $("#resetBtn").addEventListener("click", () => {
    ws.reset();
    toast("Retour à l'image d'origine");
  });
  $("#closeBtn").addEventListener("click", () => {
    if (ws.edits.length && !confirm("Fermer l'image ? Les modifications non exportées seront perdues.")) return;
    ws.close();
  });
}

/* ---------- Démarrage ---------- */

buildNav();
initSettings();
initFileHandling();

ws.addEventListener("change", () => {
  if (current?.kind === "single") remount();
  else updateInfo();
});
store.addEventListener("recents", () => {
  if (current?.id === "recents") remount();
  else if (!ws.has()) renderDropzoneRecents();
});
window.addEventListener("hashchange", () => activate(location.hash.slice(1)));
activate(location.hash.slice(1) || DEFAULT_TOOL);

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

// Garde-fou : prévenir avant de quitter avec des modifications en cours
window.addEventListener("beforeunload", (e) => {
  if (ws.has() && ws.edits.length) {
    e.preventDefault();
    e.returnValue = "";
  }
});
