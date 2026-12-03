/**
 * ImageHub — service worker.
 *  - Toute l'appli est en cache : elle fonctionne hors ligne (les images sont traitées dans le navigateur).
 *  - Le module de détourage (jsDelivr) et son modèle (staticimgly.com) sont gérés par le navigateur
 *    et par la bibliothèque elle-même : on ne les intercepte pas.
 */
const VERSION = "imagehub-v1.1.0";
const SHELL = [
  "./",
  "css/style.css",
  "favicon.ico",
  "favicon.svg",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "index.html",
  "js/app.js",
  "js/gif.js",
  "js/imagelist.js",
  "js/imageops.js",
  "js/store.js",
  "js/tools/annotate.js",
  "js/tools/background.js",
  "js/tools/collage.js",
  "js/tools/compress.js",
  "js/tools/crop.js",
  "js/tools/exif.js",
  "js/tools/favicons.js",
  "js/tools/filters.js",
  "js/tools/gif-create.js",
  "js/tools/gif-tools.js",
  "js/tools/index.js",
  "js/tools/palette.js",
  "js/tools/recents.js",
  "js/tools/redact.js",
  "js/tools/resize.js",
  "js/tools/rotate.js",
  "js/tools/watermark.js",
  "js/util.js",
  "js/vendor/gifenc.esm.js",
  "js/vendor/gifuct.esm.js",
  "js/vendor/jszip.min.js",
  "js/vendor/piexif.js",
  "js/workspace.js",
  "manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Tout ce qui n'est pas sur notre origine passe tel quel
  if (url.origin !== self.location.origin) return;

  // Pages : réseau d'abord pour avoir la dernière version, cache si hors ligne
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put("index.html", copy));
          return res;
        })
        .catch(() => caches.match("index.html"))
    );
    return;
  }

  // Fichiers statiques : cache, puis mise à jour en arrière-plan
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const hit = await cache.match(req);
      const net = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
