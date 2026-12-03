/**
 * ImageHub — l'image de travail.
 *
 * Une seule image est ouverte à la fois. Chaque outil la modifie avec commit(),
 * on peut revenir à l'original à tout moment.
 * L'affichage se fait dans un canvas réduit (2048 px de base) : les outils dessinent
 * en coordonnées de l'image, la mise à l'échelle est faite ici.
 *
 * Le canvas est placé dans une zone défilante (le « viewport ») :
 *  - à l'ouverture, l'image est ajustée à la place disponible (agrandie ou réduite) ;
 *  - on peut zoomer (boutons, Ctrl/⌘ + molette, pincement, + / − / 0 / 1) et faire défiler
 *    (molette, barres, glisser, barre d'espace + glisser, clic molette).
 * Quand on zoome sur une grande image, la résolution du canvas augmente pour rester nette,
 * sauf pour les outils dont l'aperçu est recalculé à chaque image (ws.lightPreview = true).
 */
import { blobToCanvas, cloneCanvas, fitCanvas, getPiexif, readAsDataURL, newCanvas } from "./util.js";

export const VIEW_MAX = 2048; // résolution d'affichage de base (côté le plus long)
const VIEW_AREA_MAX = 12_000_000; // plafond en pixels quand on zoome (mémoire, iOS)
const ZOOM_MAX = 32; // 3200 %
const PIXELATED_FROM = 3; // au-delà de ×3 par pixel d'écran, on montre les pixels nets

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Workspace extends EventTarget {
  constructor(view) {
    super();
    this.view = view;
    this.viewport = view.parentElement;
    this.ctx = view.getContext("2d");
    this.image = null; // canvas pleine résolution
    this.original = null;
    this.origBlob = null;
    this.name = "";
    this.exif = null; // objet piexif (JPEG uniquement)
    this.origExif = null;
    this.edits = [];
    this.scale = 1;
    this.drawBase = null; // (ctx, ws) => void : remplace le dessin de l'image
    this.overlay = null; // (ctx, ws) => void : dessiné en coordonnées image
    this.interaction = null;
    this._viewImage = null;
    this._raf = 0;
    this.zoom = 1; // pixels CSS par pixel image
    this.fit = true; // le zoom suit la taille de la fenêtre
    this.lightPreview = false; // garder l'affichage à 2048 px (aperçus coûteux)
    this._backingTimer = 0;
    this._pinch = null;
    this._space = false;
    this._bindPointer();
    this._bindViewport();
    new ResizeObserver(() => {
      if (this.image) this._layout();
    }).observe(this.viewport);
  }

  has() {
    return !!this.image;
  }

  get width() {
    return this.image?.width || 0;
  }
  get height() {
    return this.image?.height || 0;
  }

  async open(blob, name = "image") {
    const canvas = await blobToCanvas(blob);
    this.origBlob = blob;
    this.origType = blob.type;
    this.exif = null;
    this.origExif = null;
    if (/jpe?g/i.test(blob.type) || /\.jpe?g$/i.test(name)) {
      try {
        const piexif = await getPiexif();
        const data = await readAsDataURL(blob);
        this.origExif = piexif.load(data);
        this.exif = structuredClone(this.origExif);
      } catch (err) {
        console.info("EXIF non lus :", err.message);
      }
    }
    this._set(canvas, name);
  }

  /** Ouvre un canvas déjà prêt (montage, image de GIF, récent…). */
  openCanvas(canvas, name = "image", origBlob = null) {
    this.origBlob = origBlob;
    this.origType = origBlob?.type || "";
    this.exif = null;
    this.origExif = null;
    this._set(canvas, name);
  }

  _set(canvas, name) {
    this.original = cloneCanvas(canvas);
    this.image = canvas;
    this.name = name;
    this.edits = [];
    this.fit = true;
    this._invalidate();
    this.emit("open");
  }

  commit(canvas, label) {
    // Nouvelles dimensions (recadrage, rotation…) : on réajuste à la fenêtre
    if (!this.image || canvas.width !== this.image.width || canvas.height !== this.image.height) this.fit = true;
    this.image = canvas;
    if (label) this.edits.push(label);
    this._invalidate();
    this.emit("commit");
  }

  reset() {
    if (!this.original) return;
    if (this.original.width !== this.image.width || this.original.height !== this.image.height) this.fit = true;
    this.image = cloneCanvas(this.original);
    this.edits = [];
    this.exif = this.origExif ? structuredClone(this.origExif) : null;
    this._invalidate();
    this.emit("reset");
  }

  close() {
    this.image = this.original = this.origBlob = this.exif = this.origExif = null;
    this.name = "";
    this.edits = [];
    this.drawBase = this.overlay = this.interaction = null;
    this.fit = true;
    this.zoom = 1;
    this.emit("close");
  }

  emit(type) {
    this.dispatchEvent(new Event(type));
    this.dispatchEvent(new Event("change"));
  }

  /* ---------- Affichage ---------- */

  _invalidate() {
    this._viewImage = null;
    if (this.fit) this.zoom = this.fitZoom();
    this._applySize();
    if (!this._updateBacking(true)) this.render();
    this.dispatchEvent(new Event("zoom"));
  }

  /** À appeler après le montage d'un outil : ajuste la résolution puis redessine. */
  refresh() {
    if (!this.image) return;
    if (!this._updateBacking(true)) this.render();
  }

  /** L'image réduite à la taille du canvas d'affichage (gardée en cache). */
  viewImage() {
    if (!this._viewImage) this._viewImage = fitCanvas(this.image, Math.max(this.view.width, this.view.height));
    return this._viewImage;
  }

  render() {
    if (!this.image) return;
    const { ctx, view } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    if (this.drawBase) this.drawBase(ctx, this);
    else ctx.drawImage(this.viewImage(), 0, 0, view.width, view.height);
    if (this.overlay) {
      ctx.save();
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      this.overlay(ctx, this);
      ctx.restore();
    }
  }

  /* ---------- Zoom et défilement ---------- */

  _padding() {
    const cs = getComputedStyle(this.viewport);
    return {
      x: parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight),
      y: parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom),
    };
  }

  /** Zoom qui fait tenir toute l'image dans la zone visible. */
  _rawFit() {
    const pad = this._padding();
    const w = this.viewport.clientWidth - pad.x;
    const h = this.viewport.clientHeight - pad.y;
    if (w <= 0 || h <= 0 || !this.image) return 0;
    return Math.min(w / this.image.width, h / this.image.height);
  }

  fitZoom() {
    const f = this._rawFit();
    return f ? clamp(f, this.minZoom(), ZOOM_MAX) : this.zoom;
  }

  minZoom() {
    const f = this._rawFit() || 1;
    return Math.max(0.01, Math.min(f, 1) / 4);
  }

  maxZoom() {
    return ZOOM_MAX;
  }

  /** Zoome en gardant fixe le point sous `at` ({clientX, clientY}), ou le centre de la vue. */
  setZoom(z, at = null) {
    if (!this.image) return;
    z = clamp(z, this.minZoom(), ZOOM_MAX);
    const vp = this.viewport;
    const vr = vp.getBoundingClientRect();
    const cx = at ? at.clientX : vr.left + vp.clientWidth / 2;
    const cy = at ? at.clientY : vr.top + vp.clientHeight / 2;
    const before = this.view.getBoundingClientRect();
    const fx = before.width ? (cx - before.left) / before.width : 0.5;
    const fy = before.height ? (cy - before.top) / before.height : 0.5;
    this.fit = false;
    this.zoom = z;
    this._applySize();
    const after = this.view.getBoundingClientRect();
    vp.scrollLeft += after.left + fx * after.width - cx;
    vp.scrollTop += after.top + fy * after.height - cy;
    this._scheduleBacking();
    this.dispatchEvent(new Event("zoom"));
  }

  zoomBy(factor, at = null) {
    this.setZoom(this.zoom * factor, at);
  }

  /** Revient à « toute l'image visible ». */
  fitToView() {
    this.fit = true;
    this._layout();
  }

  /** 100 % : un pixel de l'image = un pixel CSS. */
  actualSize() {
    this.setZoom(1);
  }

  _layout() {
    if (!this.image) return;
    if (this.fit) this.zoom = this.fitZoom();
    this._applySize();
    this._scheduleBacking();
    this.dispatchEvent(new Event("zoom"));
  }

  _applySize() {
    if (!this.image) return;
    const s = this.view.style;
    s.width = Math.max(1, Math.floor(this.image.width * this.zoom)) + "px";
    s.height = Math.max(1, Math.floor(this.image.height * this.zoom)) + "px";
    const dpr = window.devicePixelRatio || 1;
    const ratio = (this.image.width * this.zoom * dpr) / this.view.width;
    this.view.classList.toggle("pixelated", ratio >= PIXELATED_FROM);
  }

  /** Échelle voulue pour le canvas (pixels canvas / pixels image). */
  _targetScale() {
    const W = this.image.width, H = this.image.height;
    const base = VIEW_MAX / Math.max(W, H);
    let k = base;
    if (!this.lightPreview) {
      const dpr = window.devicePixelRatio || 1;
      k = Math.max(base, Math.min(this.zoom * dpr, Math.sqrt(VIEW_AREA_MAX / (W * H))));
    }
    return Math.min(1, k);
  }

  /**
   * Ajuste la résolution du canvas. exact = toujours prendre la cible ;
   * sinon on ne change que si l'écart vaut la peine (évite de tout recalculer à chaque cran).
   * Retourne true si le canvas a été redimensionné (et donc redessiné).
   */
  _updateBacking(exact) {
    if (!this.image) return false;
    const W = this.image.width, H = this.image.height;
    const k = this._targetScale();
    const w = Math.max(1, Math.round(W * k));
    const h = Math.max(1, Math.round(H * k));
    if (w === this.view.width && h === this.view.height) return false;
    if (!exact) {
      const cur = this.view.width / W;
      const grow = k > cur * 1.15 || (k === 1 && cur < 1);
      const shrink = k < cur / 1.6;
      if (!grow && !shrink) return false;
    }
    this.view.width = w;
    this.view.height = h;
    this.scale = w / W;
    this._viewImage = null;
    this._applySize();
    this.render();
    this.dispatchEvent(new Event("viewresize"));
    return true;
  }

  _scheduleBacking() {
    clearTimeout(this._backingTimer);
    this._backingTimer = setTimeout(() => this._updateBacking(false), 160);
  }

  _bindViewport() {
    const vp = this.viewport;

    // Ctrl/⌘ + molette (et pincement du pavé tactile) : zoom sous le curseur
    vp.addEventListener(
      "wheel",
      (e) => {
        if (!this.image || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
        const d = clamp(e.deltaY * unit, -120, 120);
        this.zoomBy(Math.exp(-d * 0.0025), e);
      },
      { passive: false }
    );

    // Glisser pour défiler : souris sans outil interactif, barre d'espace, ou clic molette
    let pan = null;
    vp.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.image || e.pointerType === "touch") return;
        const wanted = e.button === 1 || (e.button === 0 && (this._space || !this.interaction?.down));
        if (!wanted) return;
        e.preventDefault();
        e.stopPropagation();
        pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: vp.scrollLeft, st: vp.scrollTop };
        vp.setPointerCapture(e.pointerId);
        vp.classList.add("panning");
      },
      true
    );
    vp.addEventListener("pointermove", (e) => {
      if (!pan || e.pointerId !== pan.id) return;
      vp.scrollLeft = pan.sl - (e.clientX - pan.x);
      vp.scrollTop = pan.st - (e.clientY - pan.y);
    });
    const endPan = (e) => {
      if (!pan || e.pointerId !== pan.id) return;
      pan = null;
      vp.classList.remove("panning");
    };
    vp.addEventListener("pointerup", endPan);
    vp.addEventListener("pointercancel", endPan);
    vp.addEventListener("mousedown", (e) => e.button === 1 && e.preventDefault()); // pas d'auto-défilement

    // Barre d'espace maintenue : main pour défiler, même avec un outil actif
    const editable = (t) => t?.closest?.("input, textarea, select, button, [contenteditable]");
    window.addEventListener("keydown", (e) => {
      if (e.code !== "Space" || e.repeat || editable(e.target) || !this.image || vp.hidden) return;
      e.preventDefault();
      this._space = true;
      vp.classList.add("pan-ready");
    });
    const spaceOff = () => {
      this._space = false;
      vp.classList.remove("pan-ready");
    };
    window.addEventListener("keyup", (e) => e.code === "Space" && spaceOff());
    window.addEventListener("blur", spaceOff);

    // Pincement à deux doigts : zoom + défilement
    const mid = (t) => ({ clientX: (t[0].clientX + t[1].clientX) / 2, clientY: (t[0].clientY + t[1].clientY) / 2 });
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    vp.addEventListener(
      "touchstart",
      (e) => {
        if (!this.image || e.touches.length !== 2) return;
        this._pinch = { d: dist(e.touches) || 1, z: this.zoom, c: mid(e.touches) };
      },
      { passive: true }
    );
    vp.addEventListener(
      "touchmove",
      (e) => {
        if (!this._pinch || e.touches.length !== 2) return;
        if (e.cancelable) e.preventDefault();
        const c = mid(e.touches);
        this.setZoom((this._pinch.z * dist(e.touches)) / this._pinch.d, c);
        vp.scrollLeft -= c.clientX - this._pinch.c.clientX;
        vp.scrollTop -= c.clientY - this._pinch.c.clientY;
        this._pinch.c = c;
      },
      { passive: false }
    );
    const endPinch = (e) => {
      if (this._pinch && e.touches.length < 2) this._pinch = null;
    };
    vp.addEventListener("touchend", endPinch);
    vp.addEventListener("touchcancel", endPinch);
  }

  requestRender() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this.render();
    });
  }

  /** Taille d'un pixel écran, en pixels image (pour dessiner poignées et traits). */
  px(n = 1) {
    const r = this.view.getBoundingClientRect();
    return r.width ? (n * this.image.width) / r.width : n;
  }

  /** Position du pointeur en coordonnées image. */
  toImage(e) {
    const r = this.view.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * this.image.width,
      y: ((e.clientY - r.top) / r.height) * this.image.height,
    };
  }

  /** Les outils interactifs déclarent { down, move, up, hover, cursor }. */
  setInteraction(handlers) {
    this.interaction = handlers;
    this.view.classList.toggle("interactive", !!handlers);
    this.viewport.classList.toggle("can-pan", !handlers?.down);
    this.view.style.cursor = handlers?.cursor || "";
  }

  _bindPointer() {
    let active = false;
    this.view.addEventListener("pointerdown", (e) => {
      if (!this.interaction?.down || !this.image || !e.isPrimary) return;
      e.preventDefault();
      active = true;
      this.view.setPointerCapture(e.pointerId);
      this.interaction.down(this.toImage(e), e);
    });
    this.view.addEventListener("pointermove", (e) => {
      if (!this.interaction || !this.image || this._pinch) return;
      const p = this.toImage(e);
      if (active) this.interaction.move?.(p, e);
      else this.interaction.hover?.(p, e);
    });
    const end = (e) => {
      if (!active) return;
      active = false;
      this.interaction?.up?.(this.toImage(e), e);
    };
    this.view.addEventListener("pointerup", end);
    this.view.addEventListener("pointercancel", end);
  }

  /** Copie de l'image de travail (pour les outils qui la transforment). */
  copy() {
    return cloneCanvas(this.image);
  }

  blank(w = this.width, h = this.height) {
    return newCanvas(w, h);
  }
}
