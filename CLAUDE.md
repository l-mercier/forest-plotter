# Forest Metronome — project context for Claude Code

Art installation by Antoine Bertin: a series of metronomes, each beating at the
rhythm of deforestation of a key forest of the world. Tempo unit: **TPM (trees
per minute)**, computed from Global Forest Watch data. Exhibition: Media City,
Karlsruhe (Germany). This Dropbox folder is the **exclusive working folder**
for the project — create all new files here.

Read `PROJECT_MEMORY.md` (same folder) for the full project history: method,
per-forest configs, data endpoints, TPM results, old-growth rule, marine
forests, and all validated decisions. It is a copy of Claude's session memory
from the original machine — treat it as authoritative background.

## Folder layout

- `Selected Forests/Selection of 9 for Media City/` — the 9 forests chosen for
  the show: spreadsheet (`.xlsx`, TPM data) + `<name>_maps/` folder per forest
  (6 image styles + animations, generated from GFW tiles).
- `Selected Forests/Other 16 to prepare/` — remaining forests.
- `Test:NotUsed/` — archive (Ukraine test case etc.). Do not rename user files.
- `plotter-app/` — generic plotter studio (driver, calibration, pen presets); `projects/forest/` — everything forest-specific (data caches, SVG output, legacy Python scripts). See `plotter-app/README.md`.

## Pen-plotter SVG work (started 2026-08-14)

Goal: A4 vector files for a drawing machine (pen plotter), opened in Inkscape.
One file per forest, two Inkscape layers:

1. **Forest (green #98BD3D)** — remaining tree cover (GFW tree cover 2000,
   30% canopy threshold)
2. **Loss (pink #FF2A6E)** — tree cover loss 2001–2025 (25 years)

Validated spec (user's decisions — keep these):
- **A4 portrait 210×297 mm, full bleed** (map fills the whole page, no margins).
- **No stretching, ever** — crop a true-proportion A4 window from the real
  Web-Mercator tile mosaic and report the map scale.
- Pen is **0.4 mm**; grid pitch **0.45 mm** per satellite pixel. Each pixel is
  one tiny pen-down mark (0.15 mm dash, round line cap → a dot).
- Plot order: **bottom row of the page first, row by row up to the top**,
  serpentine (alternate direction) to minimise machine travel. Plotter drivers
  follow SVG document order.
- Pixels classified per grid cell by dominant coverage (white/green/pink);
  loss is subtracted from cover so a cell is never both.

Done so far — **Carpathians** (`Selection of 9 for Media City/Ancient and
Primeval Forests of the Carpathians_maps/…_plotter_A4.svg` + `_preview.png`):
- Tiles z8, x 142–147, y 86–92; A4 crop lon 19.96–26.92°E, lat 44.09–50.74°N
- ~523 × 740 km on page → **scale ~1:2,490,000** (at lat 47.5°N; Mercator,
  ±5% top-to-bottom). 1 dot ≈ 1.12 km ground ≈ 125 ha.
- 86,682 green marks + 64,081 pink marks (~many hours of plotting at
  2–3 dots/s — offer coarser pitch or continuous-stroke variant if user wants
  faster plots).

To regenerate or adapt to another forest:

```bash
python3 "projects/forest/scripts/make_plotter_a4.py"
```

Needs `numpy` + `Pillow`. Config block at the top of the script (tile range,
crop offset, forest name). Tiles are cached in `projects/forest/data/carp_mosaic_cache.npz`
after first download. For a new forest, change FOREST_NAME/Z/XR/YR/CROP_X
(pick tile ranges so the arc/region of interest fits the A4 crop; check the
preview PNG). GFW tile endpoints and other layers (satellite, basemap,
year-in-red-channel animation trick) are documented in `PROJECT_MEMORY.md`.

## Data endpoints (quick reference)

- Loss: `https://tiles.globalforestwatch.org/umd_tree_cover_loss/v1.13/dynamic/{z}/{x}/{y}.png?tree_cover_density_threshold=30` (512px, alpha = loss; R channel = year−2000)
- Cover: `https://tiles.globalforestwatch.org/umd_tree_cover_density_2000/v1.8/tcd_30/{z}/{x}/{y}.png`
- Stats API (no key needed, via www proxy):
  `https://www.globalforestwatch.org/api/data/dataset/<ds>/<version>/query/?sql=...`

## `old-to-delete/` (local only, gitignored)

Obsolete files removed from Git but kept on disk in case: old Inkscape SVGs
(`Ghost Forests*.svg`, `colombianamazonfinal.svg`), `555_Carpathians*_Inkscape.md`
(SVGs named .md), `IMG_27xx.HEIC`, and the superseded alignment sheets /
`make_calibration_*.py` (replaced by the generic calibration mire in plotter-app).
Never commit this folder, never read from it; delete it once the user confirms.
