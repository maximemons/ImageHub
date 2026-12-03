/**
 * EXIF : lire, modifier, ajouter ou supprimer les métadonnées (JPEG).
 * Les EXIF modifiés sont écrits à l'export en JPEG, ou directement dans
 * le fichier d'origine sans le recompresser.
 */
import { getPiexif, readAsDataURL, dataURLToBlob, esc, icon, baseName } from "../util.js";

const IFDS = [
  ["0th", "Image"],
  ["Exif", "Prise de vue"],
  ["GPS", "Position"],
  ["Interop", "Interopérabilité"],
];

// Noms lisibles pour les champs les plus courants
const FR = {
  Make: "Marque", Model: "Modèle", Software: "Logiciel", DateTime: "Date de modification", Artist: "Auteur",
  Copyright: "Droits d'auteur", ImageDescription: "Description", Orientation: "Orientation",
  XResolution: "Résolution X", YResolution: "Résolution Y", ResolutionUnit: "Unité de résolution",
  DateTimeOriginal: "Date de prise de vue", DateTimeDigitized: "Date de numérisation", ExposureTime: "Temps de pose",
  FNumber: "Ouverture (f/)", ISOSpeedRatings: "ISO", FocalLength: "Focale (mm)", Flash: "Flash", LensModel: "Objectif",
  LensMake: "Marque de l'objectif", PixelXDimension: "Largeur (px)", PixelYDimension: "Hauteur (px)",
  ExposureBiasValue: "Correction d'exposition", WhiteBalance: "Balance des blancs", BodySerialNumber: "N° de série du boîtier",
  CameraOwnerName: "Propriétaire", GPSLatitude: "Latitude", GPSLongitude: "Longitude", GPSAltitude: "Altitude",
  GPSLatitudeRef: "Réf. latitude", GPSLongitudeRef: "Réf. longitude", GPSAltitudeRef: "Réf. altitude",
  GPSDateStamp: "Date GPS", GPSTimeStamp: "Heure GPS", GPSImgDirection: "Direction",
};

// Champs proposés dans « Ajouter un champ » : [ifd, nom du tag]
const ADDABLE = [
  ["0th", "Artist"], ["0th", "Copyright"], ["0th", "ImageDescription"], ["0th", "Make"], ["0th", "Model"],
  ["0th", "Software"], ["0th", "DateTime"], ["Exif", "DateTimeOriginal"], ["Exif", "CameraOwnerName"],
  ["Exif", "LensModel"], ["Exif", "BodySerialNumber"],
];

const EDITABLE = new Set(["Ascii", "Short", "Long", "Rational", "SRational", "SLong"]);

const isRational = (t) => t === "Rational" || t === "SRational";
const ratToNum = (r) => (r[1] ? r[0] / r[1] : 0);
function numToRat(v) {
  if (Number.isInteger(v)) return [v, 1];
  const den = 10000;
  return [Math.round(v * den), den];
}

function formatValue(val, type) {
  if (val == null) return "";
  if (type === "Ascii") return String(val).replace(/\0+$/, "");
  if (isRational(type)) {
    const arr = Array.isArray(val[0]) ? val : [val];
    return arr.map((r) => +ratToNum(r).toFixed(6)).join(", ");
  }
  if (Array.isArray(val)) return val.join(", ");
  return String(val);
}

function parseValue(text, type, old) {
  if (type === "Ascii") return text;
  const nums = text.split(/[,;]\s*|\s+/).filter(Boolean).map(Number);
  if (nums.some(isNaN)) throw new Error("Valeur numérique attendue.");
  const multi = Array.isArray(old) && (isRational(type) ? Array.isArray(old[0]) : true);
  if (isRational(type)) {
    const rats = nums.map(numToRat);
    return multi || rats.length > 1 ? rats : rats[0];
  }
  const ints = nums.map(Math.round);
  return multi || ints.length > 1 ? ints : ints[0];
}

/** Retire ce que piexif ne sait pas réécrire, puis renvoie les octets EXIF. */
export async function dumpExif(exif, { width, height, resetOrientation = true } = {}) {
  const piexif = await getPiexif();
  const clean = { "0th": {}, Exif: {}, GPS: {}, Interop: {}, "1st": {}, thumbnail: null };
  for (const [ifd] of IFDS) {
    for (const [tag, val] of Object.entries(exif?.[ifd] || {})) {
      try {
        piexif.dump({ [ifd]: { [tag]: val } });
        clean[ifd][tag] = val;
      } catch {
        /* champ illisible : ignoré */
      }
    }
  }
  // Le navigateur a déjà redressé l'image : l'orientation repart à 1
  if (resetOrientation) clean["0th"][piexif.ImageIFD.Orientation] = 1;
  if (width && height) {
    clean.Exif[piexif.ExifIFD.PixelXDimension] = width;
    clean.Exif[piexif.ExifIFD.PixelYDimension] = height;
  }
  return piexif.dump(clean);
}

/** Insère les EXIF dans un blob JPEG. */
export async function jpegWithExif(blob, exif, opts) {
  const piexif = await getPiexif();
  const bytes = await dumpExif(exif, opts);
  const data = await readAsDataURL(blob);
  return dataURLToBlob(piexif.insert(bytes, data));
}

export function exifCount(exif) {
  if (!exif) return 0;
  return IFDS.reduce((n, [ifd]) => n + Object.keys(exif[ifd] || {}).length, 0);
}

export default {
  id: "exif",
  title: "Métadonnées EXIF",
  desc: "Consulte, modifie, ajoute ou supprime les infos cachées d'une photo : appareil, date, position GPS…",
  icon: "info",
  group: "info",
  kind: "single",

  async mount(body, ctx) {
    const { ws, toast, save } = ctx;
    body.dataset.tool = "exif";
    const piexif = await getPiexif();
    if (body.dataset.tool !== "exif") return; // l'utilisateur a changé d'outil entre-temps
    const isJpeg = /jpe?g/i.test(ws.origType || "");
    const ensure = () => (ws.exif ||= { "0th": {}, Exif: {}, GPS: {}, Interop: {}, "1st": {}, thumbnail: null });

    const tagName = (ifd, tag) => piexif.TAGS[ifd]?.[tag]?.name || `Tag ${tag}`;
    const tagType = (ifd, tag) => piexif.TAGS[ifd]?.[tag]?.type || "Undefined";
    const findTag = (ifd, name) => Object.entries(piexif.TAGS[ifd]).find(([, v]) => v.name === name)?.[0];

    const gpsDecimal = () => {
      const g = ws.exif?.GPS;
      if (!g?.[2] || !g?.[4]) return null;
      try {
        return {
          lat: piexif.GPSHelper.dmsRationalToDeg(g[2], g[1] || "N"),
          lon: piexif.GPSHelper.dmsRationalToDeg(g[4], g[3] || "E"),
        };
      } catch {
        return null;
      }
    };

    const draw = () => {
      const n = exifCount(ws.exif);
      const gps = gpsDecimal();
      const z = ws.exif || {};
      const get = (ifd, name) => {
        const t = findTag(ifd, name);
        return t != null && z[ifd]?.[t] != null ? formatValue(z[ifd][t], tagType(ifd, t)) : "";
      };

      let status;
      if (!isJpeg && !n) status = `<p class="note">Les EXIF ne sont lus que dans les fichiers JPEG${ws.origType ? ` (ce fichier : ${esc(ws.origType.replace("image/", "").toUpperCase())})` : ""}. Tu peux quand même en ajouter : ils seront écrits si tu exportes en JPEG.</p>`;
      else if (!n) status = `<p class="note">Aucune métadonnée EXIF dans ce fichier.</p>`;
      else status = `<div class="stats">
          <div class="stat"><span>Champs</span><strong>${n}</strong></div>
          <div class="stat ${gps ? "bad" : "good"}"><span>Position GPS</span><strong>${gps ? "Présente" : "Aucune"}</strong></div>
        </div>`;

      const summary = n
        ? `<div class="note" style="display:grid;gap:2px">
            ${get("0th", "Make") || get("0th", "Model") ? `<div>📷 ${esc([get("0th", "Make"), get("0th", "Model")].filter(Boolean).join(" "))}</div>` : ""}
            ${get("Exif", "DateTimeOriginal") ? `<div>🗓️ ${esc(get("Exif", "DateTimeOriginal"))}</div>` : ""}
            ${get("Exif", "FNumber") || get("Exif", "ExposureTime") ? `<div>⚙️ ${esc([get("Exif", "FNumber") && "f/" + get("Exif", "FNumber"), get("Exif", "ExposureTime") && get("Exif", "ExposureTime") + " s", get("Exif", "ISOSpeedRatings") && "ISO " + get("Exif", "ISOSpeedRatings"), get("Exif", "FocalLength") && get("Exif", "FocalLength") + " mm"].filter(Boolean).join(" · "))}</div>` : ""}
            ${gps ? `<div>📍 ${gps.lat.toFixed(5)}, ${gps.lon.toFixed(5)} — <a href="https://www.openstreetmap.org/?mlat=${gps.lat}&mlon=${gps.lon}#map=15/${gps.lat}/${gps.lon}" target="_blank" rel="noopener">voir sur la carte</a></div>` : ""}
          </div>`
        : "";

      const groups = IFDS.map(([ifd, label]) => {
        const entries = Object.entries(z[ifd] || {});
        if (!entries.length) return "";
        return `<p class="exif-ifd">${label}</p>` +
          entries.map(([tag, val]) => {
            const name = tagName(ifd, tag);
            const type = tagType(ifd, tag);
            const editable = EDITABLE.has(type) && !(ifd === "GPS" && (name === "GPSLatitude" || name === "GPSLongitude"));
            const id = `x_${ifd}_${tag}`;
            const shown = type === "Undefined" || type === "Byte"
              ? (typeof val === "string" ? `${val.length} octets` : formatValue(val, type)).slice(0, 80)
              : formatValue(val, type);
            return `<div class="exif-item">
              <label for="${id}">${esc(FR[name] || name)}${FR[name] ? `<small>${esc(name)}</small>` : ""}</label>
              ${editable ? `<input type="text" id="${id}" data-ifd="${ifd}" data-tag="${tag}" value="${esc(shown)}">` : `<div class="ro">${esc(shown)}</div>`}
              <button class="icon-btn sm" type="button" data-del="${ifd}:${tag}" title="Supprimer ce champ" aria-label="Supprimer ${esc(name)}">${icon("trash-2")}</button>
            </div>`;
          }).join("");
      }).join("");

      body.innerHTML = `
        ${status}
        ${summary}
        <div class="btn-row">
          <button class="btn btn-sm" type="button" id="xNoGps" ${gps ? "" : "disabled"}>Retirer la position</button>
          <button class="btn btn-sm btn-danger" type="button" id="xWipe" ${n ? "" : "disabled"}>${icon("trash-2")}Tout supprimer</button>
        </div>

        <hr class="sep">
        <p class="section-title">Ajouter ou remplacer</p>
        <div class="row">
          <div class="field"><label class="label" for="xAddTag">Champ</label>
            <select id="xAddTag">${ADDABLE.map(([ifd, name]) => `<option value="${ifd}:${name}">${FR[name] || name}</option>`).join("")}</select></div>
        </div>
        <div class="row">
          <div class="field"><input type="text" id="xAddVal" placeholder="Valeur"></div>
          <button class="btn none" type="button" id="xAdd">${icon("plus")}Ajouter</button>
        </div>
        <p class="hint" id="xAddHint"></p>
        <details>
          <summary style="cursor:pointer;font-weight:600;font-size:14px">Définir une position GPS</summary>
          <div class="row" style="margin-top:10px">
            <div class="field"><label class="label" for="xLat">Latitude</label><input type="number" step="any" id="xLat" placeholder="48.8584" value="${gps ? gps.lat.toFixed(6) : ""}"></div>
            <div class="field"><label class="label" for="xLon">Longitude</label><input type="number" step="any" id="xLon" placeholder="2.2945" value="${gps ? gps.lon.toFixed(6) : ""}"></div>
            <button class="btn none" type="button" id="xSetGps">OK</button>
          </div>
        </details>

        ${n ? `<hr class="sep"><p class="section-title">Tous les champs</p><div class="exif-list">${groups}</div>` : ""}

        <hr class="sep">
        <p class="hint">Les modifications sont gardées avec l'image. Elles sont écrites à l'export en JPEG (outil « Compresser et convertir », option EXIF cochée).</p>
        <button class="btn btn-primary btn-block" type="button" id="xSaveOrig" ${isJpeg && ws.origBlob ? "" : "disabled"}>${icon("download")}Télécharger l'original avec ces EXIF</button>
        <p class="hint">${isJpeg ? "Sans recompression : la qualité de l'image reste identique." : "Possible seulement quand le fichier d'origine est un JPEG."}${ws.edits.length && isJpeg ? " ⚠️ Les retouches faites depuis l'ouverture ne seront pas incluses." : ""}</p>`;

      bind();
    };

    const updateHint = () => {
      const [ifd, name] = body.querySelector("#xAddTag").value.split(":");
      const t = findTag(ifd, name);
      const cur = t != null ? ws.exif?.[ifd]?.[t] : null;
      const isDate = /DateTime/.test(name);
      body.querySelector("#xAddVal").placeholder = isDate ? "AAAA:MM:JJ HH:MM:SS" : "Valeur";
      if (isDate && !body.querySelector("#xAddVal").value) {
        const d = new Date();
        const p = (x) => String(x).padStart(2, "0");
        body.querySelector("#xAddVal").value = `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
      }
      body.querySelector("#xAddHint").textContent = cur != null ? `Valeur actuelle : ${formatValue(cur, tagType(ifd, t))}` : "";
    };

    const bind = () => {
      const q = (s) => body.querySelector(s);

      body.querySelectorAll("input[data-tag]").forEach((inp) =>
        inp.addEventListener("change", () => {
          const { ifd, tag } = inp.dataset;
          try {
            ws.exif[ifd][tag] = parseValue(inp.value, tagType(ifd, tag), ws.exif[ifd][tag]);
            toast("Champ modifié");
          } catch (err) {
            toast(err.message, "error");
            inp.value = formatValue(ws.exif[ifd][tag], tagType(ifd, tag));
          }
        })
      );
      body.querySelectorAll("[data-del]").forEach((b) =>
        b.addEventListener("click", () => {
          const [ifd, tag] = b.dataset.del.split(":");
          delete ws.exif[ifd][tag];
          draw();
        })
      );
      q("#xWipe").addEventListener("click", () => {
        ws.exif = { "0th": {}, Exif: {}, GPS: {}, Interop: {}, "1st": {}, thumbnail: null };
        toast("Toutes les métadonnées sont retirées");
        draw();
      });
      q("#xNoGps").addEventListener("click", () => {
        ws.exif.GPS = {};
        toast("Position GPS retirée");
        draw();
      });
      q("#xAddTag").addEventListener("change", () => {
        q("#xAddVal").value = "";
        updateHint();
      });
      q("#xAdd").addEventListener("click", () => {
        const [ifd, name] = q("#xAddTag").value.split(":");
        const val = q("#xAddVal").value.trim();
        if (!val) return toast("Écris une valeur.");
        if (/DateTime/.test(name) && !/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(val)) return toast("Format de date : AAAA:MM:JJ HH:MM:SS", "error");
        ensure()[ifd] ||= {};
        ws.exif[ifd][findTag(ifd, name)] = val;
        toast(`${FR[name] || name} enregistré`);
        draw();
      });
      q("#xSetGps").addEventListener("click", () => {
        const lat = parseFloat(q("#xLat").value), lon = parseFloat(q("#xLon").value);
        if (isNaN(lat) || isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return toast("Latitude entre -90 et 90, longitude entre -180 et 180.", "error");
        const g = (ensure().GPS ||= {});
        g[0] = [2, 3, 0, 0]; // GPSVersionID
        g[1] = lat >= 0 ? "N" : "S";
        g[2] = piexif.GPSHelper.degToDmsRational(Math.abs(lat));
        g[3] = lon >= 0 ? "E" : "W";
        g[4] = piexif.GPSHelper.degToDmsRational(Math.abs(lon));
        toast("Position GPS définie");
        draw();
      });
      q("#xSaveOrig").addEventListener("click", async () => {
        try {
          const out = await jpegWithExif(ws.origBlob, ws.exif, { resetOrientation: false });
          await save(out, `${baseName(ws.name)}-exif.jpg`, { tool: "EXIF" });
        } catch (err) {
          console.error(err);
          toast("Écriture des EXIF impossible : " + err.message, "error");
        }
      });
      updateHint();
    };

    draw();
  },
};
