# Forest Plotter — studio web (JS, zéro dépendance)

Réécriture JavaScript complète du pipeline Python (scripts/make_plotter_a4.py) :
serveur Node + interface web pour ajuster le rendu pointilliste en temps réel
et exporter les SVG pour le plotter (UUNA TEK, via Inkscape).

## Lancer

Double-cliquer sur **`Forest Plotter.command`** — ça démarre le serveur
(Node 22 embarqué dans `runtime/`, rien à installer) et ouvre
http://localhost:3434 dans le navigateur. Fermer la fenêtre Terminal = arrêt.

## Ce que fait l'interface

- **Forêt** : Tongass (+Great Bear), Colombian Amazon, Carpates — lit les caches
  de tuiles GFW existants (`scripts/*.npz`), peut télécharger les données
  manquantes (bouton orange, ~15–25 min, progression affichée, reprise par rangée).
- **Format** : A4 entier · A4 ×4 quadrants · A6 seule (coin haut-gauche).
- **Pitch** (slider temps réel) : espacement des points. = trait du stylo → aplat ;
  2× trait → pointilliste. Le recadrage géographique, l'échelle et les marges
  se recalculent à la volée.
- Stylo, marge, amas (dither block 1/2/3), ordre de traçage (bas→haut),
  dash, calibration affine (landed = A·drawn + B), ancres de coins optionnelles.
- Stats live : grille, points par couleur, km/point, échelle, temps de traçage.
- **Exporter le SVG** : mêmes conventions que les fichiers Python (2 calques
  Inkscape vert/rose, serpentin, true-area dither, nom de fichier identique).
- **Feuille d'alignement** : cadre 3 mm + croix + jauges 1 mm (comme
  A4_alignment_quad.svg).

## Traçage direct (USB)

La section « Traçage direct » de l'interface envoie le dessin à la machine
sans ouvrir Inkscape : le serveur lance le driver officiel iDraw 2 (celui de
l'extension Inkscape, non modifié) via `idraw_cli.py`, qui corrige au passage
un bug macOS 26 : la puce USB CH9102 perd des caractères si on lit le port
série < 300 ms après ouverture, ce qui faisait échouer la détection
(« Failed to connect to iDraw2 »).

- **▶ Vert / ▶ Rose** : trace un seul calque (mode layers du driver — les
  calques s'appellent « 1 Forest » / « 2 Loss », le changement de stylo se
  fait entre les deux). **▶ Tout** : les deux calques d'affilée.
- **⏹ Arrêter** : interruption propre (le driver remonte le stylo). La pause
  physique reste le bouton PAUSE de la machine.
- Vitesses et hauteurs de stylo (Z haut/bas) = mêmes unités que dans Inkscape;
  défauts repris de la conf du driver (2000/8000, 0.5/5).
- Le firmware est GRBL (DrawCore V2.21) sur /dev/cu.usbmodem*, 115200 bauds.

## Technique

- `server.js` — http natif, API : `/api/forests`, `/api/grid` (fractions
  satellite moyennées sur la grille), `/api/download` + `/api/job`.
- `lib/npz.js` — lecture directe des caches numpy (.npz) en JS.
- `lib/png.js` — décodeur PNG maison (tuiles GFW).
- `lib/gfw.js` — téléchargement des tuiles à haute résolution (src_z) et
  moyennage en fractions réelles (cache `scripts/<forêt>_src<z>_js.*`).
- `public/app.js` — dither Floyd-Steinberg 3 classes (port exact du Python),
  aperçu canvas, génération SVG côté client.

Les données et la géométrie sont identiques au pipeline Python d'origine
(vérifié : mêmes grilles, mêmes comptes de points à ±1 près).
