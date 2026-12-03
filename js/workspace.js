/**
 * ImageHub — l'image de travail.
 *
 * Une seule image est ouverte à la fois. Chaque outil la modifie avec commit(),
 * on peut revenir à l'original à tout moment.
 * L'affichage se fait dans un canvas réduit (2048 px max) : les outils dessinent
 * en coordonnées de l'image, la mise à l'échelle est faite ici.
 */
import { blobToCanvas, cloneCanvas, fitCanvas, getPiexif, readAsDataURL, newCanvas } from "./util.js";

const VIEW_MAX = 2048;

export class Workspace extends EventTarget {
  constructor(view) {
    super();
    this.view = view;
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
    this._bindPointer();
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
    this._invalidate();
    this.emit("open");
  }

  commit(canvas, label) {
    this.image = canvas;
    if (label) this.edits.push(label);
    this._invalidate();
    this.emit("commit");
  }

  reset() {
    if (!this.original) return;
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
    this.emit("close");
  }

  emit(type) {
    this.dispatchEvent(new Event(type));
    this.dispatchEvent(new Event("change"));
  }

  /* ---------- Affichage ---------- */

  _invalidate() {
    this._viewImage = null;
    const k = Math.min(1, VIEW_MAX / Math.max(this.image.width, this.image.height));
    this.view.width = Math.max(1, Math.round(this.image.width * k));
    this.view.height = Math.max(1, Math.round(this.image.height * k));
    this.scale = this.view.width / this.image.width;
    this.render();
  }

  /** L'image réduite à la taille de l'affichage (gardée en cache). */
  viewImage() {
    if (!this._viewImage) this._viewImage = fitCanvas(this.image, VIEW_MAX);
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
    this.view.style.cursor = handlers?.cursor || "";
  }

  _bindPointer() {
    let active = false;
    this.view.addEventListener("pointerdown", (e) => {
      if (!this.interaction?.down || !this.image) return;
      e.preventDefault();
      active = true;
      this.view.setPointerCapture(e.pointerId);
      this.interaction.down(this.toImage(e), e);
    });
    this.view.addEventListener("pointermove", (e) => {
      if (!this.interaction || !this.image) return;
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
