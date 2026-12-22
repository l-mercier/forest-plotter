# Plotter Studio — studio web générique pour pen plotter (JS, zéro dépendance)

Serveur Node + interface web pour préparer et tracer des dessins sur un
plotter UUNA TEK / iDraw 2 (via le driver Inkscape officiel, sans Inkscape).

## Lancer

Double-cliquer sur **`Plotter Studio.command`** — démarre le serveur
(Node 22 dans `runtime/`, téléchargé au premier lancement) et ouvre
http://localhost:3434. Variable `PORT=…` pour changer de port.

## Architecture

```
plotter-app/            GÉNÉRIQUE — ne connaît aucun jeu de données
  server.js             HTTP, prefs, driver (tracer / stop / stylo / home), chargeur de projets
  idraw_cli.py          lanceur du driver iDraw (correctif USB CH9102 / macOS 26)
  public/               interface : onglets Projet · Stylo & machine · Calibration
  prefs.json            presets stylo (avec calibration) + dernier état
projects/<id>/          UN DOSSIER PAR PROJET
  server.js             exporte { id, label, handle(route, req, url, send, readBody) }
  public/ui.js          plugin navigateur : Plotter.registerProject({...})
  output/               SVG exportés (proposés comme sources de traçage)
  data/, scripts/…      tout le reste est libre
```

Un projet est détecté si `projects/<id>/public/ui.js` existe. Ses routes sont
montées sous `/api/p/<id>/…`, ses fichiers statiques sous `/p/<id>/…`.
Le contrat du plugin navigateur est documenté en tête de `public/app.js`
(`mount(root, ctx)` → `{ ready, draw, buildSVG, exportName, layers, describe, onMachineChange }`).
Le shell fournit au projet : la page A4, `machine()` (stylo + calibration),
`T(x, y)` (coordonnées corrigées par la calibration), `redraw()`, `stats()`, `status()`.

Pour créer un nouveau projet : copier l'esprit de `projects/forest/` — un
`ui.js` qui dessine l'aperçu et produit un SVG A4 avec des calques Inkscape
nommés « 1 … », « 2 … » ; un `server.js` seulement si des calculs/données
serveur sont nécessaires.

## Stylo, calibration, presets

- Un **preset stylo** = trait, dash, vitesses, hauteurs Z **+ calibration**
  (AX/BX/AY/BY) + réglages propres au projet déclarés via `presetFields`
  (forêt : `pitch`). Les presets intégrés sont en identité de calibration.
- Choisir un preset charge tout, calibration comprise. L'indicateur
  « ✓ enregistré / ● modifié » montre si les champs ont dérivé du preset.
- L'assistant de calibration (onglet **Calibration**) trace une mire unique
  (cadre 3 mm + jauges 1 mm sur les 4 bords, croix optionnelles), mesure le
  décalage, et **enregistre le résultat dans le preset sélectionné**
  (ou propose d'en créer un).

## Traçage direct (USB)

Sources : le rendu courant du projet, ou un SVG de `projects/*/output/`.
Boutons de calque générés par le projet + « Tout ». Un auto-home précède
chaque tracé. **⏹ Arrêter** est toujours visible (pied du panneau).
Firmware GRBL (DrawCore V2.21) sur /dev/cu.usbmodem*, 115200 bauds.
