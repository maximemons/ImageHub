/**
 * ImageHub — liste d'images réordonnable (créer un GIF, montage).
 * Glisser-déposer sur ordinateur, flèches haut/bas partout.
 */
import { blobToCanvas, fitCanvas, icon, esc, isImageFile } from "./util.js";

let uid = 0;

export class ImageList {
  /**
   * @param {HTMLElement} container
   * @param {{ onChange: Function, extra?: (item) => string, bindExtra?: (row, item) => void, max?: number }} opts
   */
  constructor(container, opts) {
    this.el = container;
    this.items = [];
    this.opts = opts;
    this.dragIndex = -1;
  }

  async addFiles(files, onProgress) {
    const imgs = files.filter(isImageFile).slice(0, (this.opts.max || 200) - this.items.length);
    for (let i = 0; i < imgs.length; i++) {
      onProgress?.(i, imgs.length);
      try {
        const canvas = await blobToCanvas(imgs[i]);
        this.items.push(this._item(canvas, imgs[i].name));
      } catch {
        /* image illisible ignorée */
      }
    }
    this.render();
    this.opts.onChange?.();
  }

  addCanvas(canvas, name, extra = {}) {
    this.items.push({ ...this._item(canvas, name), ...extra });
  }

  _item(canvas, name) {
    return { id: ++uid, name, canvas, thumb: fitCanvas(canvas, 96).toDataURL("image/png") };
  }

  move(from, to) {
    if (to < 0 || to >= this.items.length || from === to) return;
    const [it] = this.items.splice(from, 1);
    this.items.splice(to, 0, it);
    this.render();
    this.opts.onChange?.();
  }

  remove(i) {
    this.items.splice(i, 1);
    this.render();
    this.opts.onChange?.();
  }

  clear() {
    this.items = [];
    this.render();
    this.opts.onChange?.();
  }

  render() {
    const n = this.items.length;
    this.el.innerHTML = this.items
      .map(
        (it, i) => `<div class="thumb-row" draggable="true" data-i="${i}">
          <span class="grip" title="Glisser pour réordonner">⋮⋮</span>
          <img src="${it.thumb}" alt="">
          <div class="t-main"><strong>${i + 1}. ${esc(it.name)}</strong><span>${it.canvas.width} × ${it.canvas.height}</span></div>
          ${this.opts.extra ? this.opts.extra(it, i) : ""}
          <div class="t-actions">
            <button class="icon-btn sm" type="button" data-up="${i}" ${i === 0 ? "disabled" : ""} aria-label="Monter">${icon("arrow-up")}</button>
            <button class="icon-btn sm" type="button" data-down="${i}" ${i === n - 1 ? "disabled" : ""} aria-label="Descendre">${icon("arrow-down")}</button>
            <button class="icon-btn sm" type="button" data-rm="${i}" aria-label="Retirer">${icon("x")}</button>
          </div>
        </div>`
      )
      .join("");

    this.el.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", () => this.move(+b.dataset.up, +b.dataset.up - 1)));
    this.el.querySelectorAll("[data-down]").forEach((b) => b.addEventListener("click", () => this.move(+b.dataset.down, +b.dataset.down + 1)));
    this.el.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => this.remove(+b.dataset.rm)));

    this.el.querySelectorAll(".thumb-row").forEach((row) => {
      const i = +row.dataset.i;
      this.opts.bindExtra?.(row, this.items[i], i);
      row.addEventListener("dragstart", (e) => {
        if (e.target.closest("input, button")) return e.preventDefault();
        this.dragIndex = i;
        row.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(i));
      });
      row.addEventListener("dragend", () => {
        row.classList.remove("dragging");
        this.el.querySelectorAll(".drop-before").forEach((r) => r.classList.remove("drop-before"));
      });
      row.addEventListener("dragover", (e) => {
        if (this.dragIndex < 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.el.querySelectorAll(".drop-before").forEach((r) => r.classList.remove("drop-before"));
        row.classList.add("drop-before");
      });
      row.addEventListener("drop", (e) => {
        if (this.dragIndex < 0) return;
        e.preventDefault();
        e.stopPropagation();
        const from = this.dragIndex;
        this.dragIndex = -1;
        this.move(from, from < i ? i - 1 : i);
      });
    });
  }
}
