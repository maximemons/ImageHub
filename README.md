# ImageHub

> Boîte à outils d'images 100 % dans le navigateur : compresser, convertir, recadrer, annoter, détourer, créer des GIF et des montages. Aucune image n'est envoyée sur Internet.

**Démo :** https://maximemons.github.io/ImageHub

Une seule page, sans serveur ni compte. Tout le travail est fait par ton navigateur, sur ton appareil. Le site s'installe comme une appli (PWA) et marche hors ligne, sauf le détourage par IA qui doit télécharger son modèle la première fois.

## Fonctionnalités

| Groupe | Outil | Ce qu'il fait |
|---|---|---|
| Exporter | **Compresser et convertir** | JPEG, PNG, WebP et AVIF (si le navigateur sait l'encoder). Réglage par qualité ou par poids cible en Ko, taille max, PNG réduit à 256 couleurs, aperçu du résultat réel et gain affiché. |
| | **Favicons et icônes** | Pack ZIP : `favicon.ico` (16/32/48), PNG de 16 à 512, `apple-touch-icon`, icône *maskable*, `site.webmanifest` et le code HTML à coller. |
| Retoucher | **Recadrer** | Cadre libre ou ratio fixe (1:1, 4:3, 16:9, 9:16…), poignées, valeurs au pixel près, grille des tiers. |
| | **Redimensionner** | En pixels ou en %, proportions verrouillées, tailles rapides (4K, Full HD, Insta…), réduction de bonne qualité par paliers. |
| | **Rotation et miroir** | Quarts de tour, miroirs, angle libre avec recadrage automatique ou coins transparents/colorés. |
| | **Filtres et réglages** | Luminosité, contraste, saturation, température, teinte, N&B, sépia, négatif, vignette, netteté, flou et 9 préréglages. |
| | **Texte, emojis et formes** | Texte (police, contour, fond), emojis, rectangles, ellipses, flèches, lignes. Tout se déplace et se redimensionne à la souris ou au doigt. |
| | **Flouter une zone** | Pixellisation, flou ou cache plein sur des rectangles ou ovales tracés à la main. |
| | **Filigrane** | Texte ou logo, dans un des 9 emplacements ou en mosaïque inclinée. |
| | **Retirer le fond** | Automatique par IA ([@imgly/background-removal](https://github.com/imgly/background-removal-js), exécuté localement) ou couleur unie avec tolérance. |
| Infos | **Métadonnées EXIF** | Lire, modifier, ajouter, supprimer (dont la position GPS). Écriture à l'export JPEG, ou dans l'original sans recompression. |
| | **Palette de couleurs** | Couleurs dominantes (k-moyennes), pipette, copie HEX / variables CSS, export PNG de la palette. |
| Créer | **Créer un GIF** | Plusieurs images → GIF animé : ordre par glisser-déposer, durée globale ou par image, format, boucle, aller-retour, nombre de couleurs, transparence. |
| | **Outils GIF** | Ouvrir un GIF : extraire les images (ZIP), retirer des images, inverser, changer la vitesse, aller-retour, réduire la taille. |
| | **Montage photo** | Grille, bandes, mises en page « 1 + 2 », « 1 + 3 », « 2 + 3 », mosaïque ; espacement, bordure, coins arrondis, fond. |
| Plus | **Récents** | Les 30 derniers exports en miniature (localStorage), à rouvrir dans l'éditeur. Désactivable dans les réglages. |

Les retouches s'enchaînent sur la même image ; le bouton **Original** revient à l'image de départ à tout moment.

**Zoom et défilement.** À l'ouverture, l'image s'ajuste à la zone d'affichage (agrandie ou réduite). La barre en bas à droite permet de zoomer, dézoomer, revenir à 100 % ou réajuster. Raccourcis : `Ctrl`/`⌘` + molette ou pincement (zoom sous le curseur), `+` `−`, `0` (ajuster), `1` (100 %). Pour se déplacer : molette, barres de défilement, glisser l'image, ou `Espace` + glisser / clic molette quand un outil utilise la souris.

## Vie privée

- Les images ne quittent jamais l'appareil : pas de serveur, pas de statistiques, pas de cookies.
- Le localStorage contient seulement les réglages et, si l'option est activée, une miniature (640 px max) de chaque export. **Réglages → Effacer les données de cet appareil** supprime tout.
- Seul le détourage IA va sur le réseau, pour télécharger la bibliothèque (jsDelivr) et le modèle (staticimgly.com, 40 à 80 Mo, gardé en cache). L'image, elle, reste sur l'appareil.

## Structure

```
ImageHub/
├── index.html              # coquille : en-tête, navigation, scène, panneau, réglages
├── manifest.webmanifest    # PWA
├── sw.js                   # service worker (hors ligne)
├── favicon.svg / favicon.ico
├── icons/                  # icônes de l'appli
├── css/style.css           # thème clair/sombre, mise en page responsive
└── js/
    ├── app.js              # navigation (#outil), ouverture des fichiers, récents, réglages
    ├── workspace.js        # image de travail, affichage, interactions pointeur
    ├── store.js            # localStorage : préférences et récents
    ├── util.js             # fonctions partagées
    ├── imageops.js         # filtres, flou, pixellisation (calculés à la main)
    ├── gif.js              # encodage / décodage GIF
    ├── imagelist.js        # liste d'images réordonnable
    ├── tools/              # un fichier par outil
    └── vendor/             # bibliothèques (voir plus bas)
```

Ajouter un outil = créer `js/tools/mon-outil.js` (`id`, `title`, `desc`, `icon`, `group`, `kind`, `mount()`) puis l'inscrire dans `js/tools/index.js`.

## Lancer en local

Les modules JavaScript ne se chargent pas en `file://`, il faut un petit serveur :

```bash
python3 -m http.server 8000
# puis http://localhost:8000
```

## Publier sur GitHub Pages

1. Pousse le dossier dans un dépôt `ImageHub`.
2. **Settings → Pages → Deploy from a branch** → `main` / `(root)`.
3. Après une mise à jour, change `VERSION` dans `sw.js` pour que les visiteurs reçoivent la nouvelle version.

## Bibliothèques

| Bibliothèque | Rôle | Licence |
|---|---|---|
| [gifenc](https://github.com/mattdesl/gifenc) | Encodage GIF, réduction de couleurs | MIT |
| [gifuct-js](https://github.com/matt-way/gifuct-js) | Décodage GIF | MIT |
| [piexifjs](https://github.com/hMatoba/piexifjs) | Lecture / écriture EXIF | MIT |
| [JSZip](https://stuk.github.io/jszip/) | Archives ZIP | MIT |
| [Lucide](https://lucide.dev) | Icônes | ISC |
| [@imgly/background-removal](https://github.com/imgly/background-removal-js) | Détourage IA (chargé depuis jsDelivr à la demande) | AGPL-3.0 |

> Le module de détourage est sous licence AGPL-3.0. Ça ne pose pas de problème pour un site au code public comme celui-ci. Pour un usage commercial fermé, il faut retirer cet outil ou prendre une licence chez IMG.LY.
