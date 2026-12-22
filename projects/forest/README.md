# Projet « forest » — Forest Metronome

Plugin de Plotter Studio : cartes pointillistes de la forêt restante (vert)
et de la perte 2001–2025 (rose) à partir de Global Forest Watch.

- `server.js` — catalogue des forêts, calcul de la grille (fractions satellite
  moyennées), téléchargement des tuiles GFW (`/api/p/forest/…`)
- `public/ui.js` — contrôles (forêt, format A4 / A4×4 / A6, pitch, marge,
  calques, dither, ancres), aperçu, export SVG
- `lib/` — décodeurs `npz` / `png`, téléchargeur de tuiles `gfw.js`,
  `forests_extra.json` (généré par `gen_forests.js`)
- `data/` — caches de tuiles (`*.npz` hérités de Python, `*.bin` générés en JS)
- `output/` — SVG exportés
- `scripts/` — pipeline Python d'origine (référence ; l'app JS le remplace)
