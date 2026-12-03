/**
 * ImageHub — liste des outils.
 *
 * Chaque outil exporte :
 *   id, title, desc, icon, group,
 *   kind : "single" (agit sur l'image ouverte) | "multi" (sa propre scène),
 *   mount(body, ctx), unmount?(), addFiles?(files), accept?
 */
import crop from "./crop.js";
import resize from "./resize.js";
import rotate from "./rotate.js";
import filters from "./filters.js";
import annotate from "./annotate.js";
import redact from "./redact.js";
import watermark from "./watermark.js";
import background from "./background.js";
import exif from "./exif.js";
import palette from "./palette.js";
import compress from "./compress.js";
import favicons from "./favicons.js";
import gifCreate from "./gif-create.js";
import gifTools from "./gif-tools.js";
import collage from "./collage.js";
import recents from "./recents.js";

export const GROUPS = [
  { id: "export", title: "Exporter" },
  { id: "edit", title: "Retoucher" },
  { id: "info", title: "Infos" },
  { id: "create", title: "Créer" },
  { id: "more", title: "Plus" },
];

export const TOOLS = [
  compress, favicons,
  crop, resize, rotate, filters, annotate, redact, watermark, background,
  exif, palette,
  gifCreate, gifTools, collage,
  recents,
];
