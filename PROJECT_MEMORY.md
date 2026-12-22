---
name: project_forest_metronome
description: Deforestation-metronome art installation — BPM/TPM from Global Forest Watch data; works exclusively in Claude Forest folder
metadata: 
  node_type: memory
  type: project
  originSessionId: 09bfaf7d-515a-4e68-99a5-9ad4a4abcefd
---

Art installation: a series of metronomes each beating at the rhythm of deforestation
of a specific key forest around the world. Tempo unit is TPM (trees per minute).

**Working folder (exclusive):** `/Users/abertin/Dropbox/333Hz/555Hz/Claude Forest`
All files for this project go here — NOT in CodeOcean (that folder holds the separate
[[project_ocean_llm]] work). Set as of 2026-07-15 at the user's explicit request.

**Method (validated on Ukraine test case):**
- Data source: Global Forest Watch dashboards. Pull annual tree cover loss (2001-2025)
  and cumulative tree cover gain per country/region. Query the GFW API directly via the
  browser: `/api/data/dataset/gadm__tcl__iso_change/v20260407/query/?sql=...` for annual
  loss, `gadm__tcl__iso_summary` for cumulative gain (30% canopy threshold).
- Gain is only reported as a single cumulative 2000-2020 total → annualized by ÷20.
  GFW has NO annual gain/net-change layer; net change = gain − loss by definition.
- Net loss (ha/yr) = annual loss − annualized gain.
- TPM = MAX(0, net_loss_ha/yr × tree_density_trees_per_ha ÷ 525600 min/yr).
- Beat is PER-YEAR (dynamic). Negative net (loss < gain) = SILENCE (metronome stops).
- Tree density is per-forest-type and dominates the tempo; must be chosen deliberately.
  Ukraine used ~400 trees/ha (Carpathian old-growth European beech, Uholka/Carpathian
  NNP reference). Range 300-500 for old-growth beech.

**Ukraine result:** avg ~7.9 TPM; silent early years (2001-03, 05-06, 13, 19); 2016 peak
~46 TPM; war years 2022 dipped to ~1.3 TPM then rose to 15-26 TPM (2022 dip is a data
artifact — GFW under-captures conflict damage / logging economy froze).

**Project pivot (2026-07-15):** focus is shifting from countries to KEY FORESTS as the
referential unit. Argument of the piece: ancient forests IN EUROPE are still being felled
while public discourse fixates on tropical forest.

**Carpathians key-forest test (done):** file `Ancient and Primeval Forests of the
Carpathians.xlsx` (tab 1 "Carpathians" = TPM data; tab 2 "Regions used"). Transnational
forest built by aggregating GFW admin-1 regions across 7 countries via
`gadm__tcl__adm1_change` (loss+drivers) and `gadm__tcl__adm1_summary` (gain), 30% threshold.
adm1 is a GADM integer id; get name<->id from Carto: `https://wri-01.carto.com/api/v2/sql?q=
SELECT gid_1,name_1 FROM gadm36_adm1 WHERE gid_0='ISO' ORDER BY gid_1` (alphabetical).
Selected mountain-arc regions (excluding lowlands): UKR[3,7,14,23] ROU[1,3,4,5,6,8,11,13,14,
16,21,22,23,27,28,29,30,32,33,35,36,40,42] SVK[1,3,5,6,8] POL[6,9,12] CZE[7,14] HUN[4,10,13]
SRB[1,23]. Result: 1.20M ha loss 2001-25, avg ~24 TPM, logging ~95%+ (fire negligible here).

**GFW map images:** high-res PNGs stitched from raster tiles in `Carpathians_maps/` subfolder.
Loss tiles: `https://tiles.globalforestwatch.org/umd_tree_cover_loss/v1.13/dynamic/{z}/{x}/{y}.png?tree_cover_density_threshold=30`
(512px, RGBA transparent). Basemap: `https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png`.
Both fetchable from Bash (has internet). Script downloads tile grid over bbox, alpha-composites,
saves _context / _lossonly / _pink_lossonly variants. Retry fetches (Carto rate-limits -> white gaps).

**CRITICAL DATA FIX (2026-07-15):** GFW uses GADM **4.1**, NOT gadm36. Carto gadm36 ids are
WRONG for countries with a capital-district insertion (e.g. Colombia: "Bogotá D.C." = adm1 5
shifts Caquetá 8->9, Meta 20->21). Get AUTHORITATIVE adm1 id<->name from the same-origin proxy:
`/api/data/dataset/gadm_administrative_boundaries/latest/query/?sql=SELECT DISTINCT gid_1,name_1
FROM data WHERE gid_0='ISO' AND gid_1 IS NOT NULL` (adm1 int = number in gid_1 like COL.9_1).
The data-api.globalforestwatch.org host needs an API key + blocks CORS — always use the www proxy.
Carpathian sheet was re-verified against GADM4.1 and is CORRECT (those 7 countries' ids matched).

**Colombian Amazon test (done):** file `Colombian Amazon.xlsx` (tabs "Colombian Amazon" +
"Regions used"). 6 Amazon-biome depts (GADM4.1 ids): Amazonas1, Caquetá9, Guainía16, Guaviare17,
Putumayo24, Vaupés32. Meta(21) excluded (mostly Orinoco llanos; would ~double totals). Adapted
params: DENSITY=600 trees/ha (tropical terra firme, dbh>=10cm), t0=10 (faster tropical closure).
Result: 1.87M ha loss 2001-25, **88% Permanent agriculture** (pasture -> permanent, no regrowth),
avg ~80 TPM, peak 159 (2018 post-conflict surge). Whole Amazon would be ~thousands TPM (too high).

**Extra map tile endpoints (all Bash-fetchable):** green tree-cover extent
`tiles.globalforestwatch.org/umd_tree_cover_density_2000/v1.8/tcd_30/{z}/{x}/{y}.png`; primary
forest `.../umd_regional_primary_forest_2001/v201901/default/{z}/{x}/{y}.png`; satellite (Esri,
256px -> upscale to 512) `server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`.
Image styles built in `Colombian_Amazon_maps/`: 0 satellite plain, 1 loss+light-basemap,
2 satellite+loss(pink), 3 tree-cover-green+loss, 4 primary-forest+loss, 5 loss-only transparent.
IMPORTANT: normalize all tiles to 512px in compositing (Esri is 256px -> checkerboard gaps if not).

**Spreadsheet columns (STANDARD for all forests going forward):** the main tab must include the
top-3 dominant-driver columns G-I ("Driver N (trees)" = driver_ha x density, most trees first),
with permanent-conversion drivers (agriculture/settlements/hard commodities) shaded. Added to
Colombian Amazon AND Carpathian sheets on 2026-07-15 (user asked for it in all of them).

**Year-by-year loss ANIMATION (done, technique is reusable):** the GFW loss tile ENCODES loss
year in the RED channel: year = 2000 + R (R=1..25 = 2001..2025), where alpha>0. So ONE tile
download per position gives every year. Build a lossyear mosaic (numpy uint8), then for each year
Y draw cumulative(<=Y) in red + current-year(==Y) bright-yellow over a FIXED Esri satellite
backdrop, add year label + timeline bar, ffmpeg -> mp4 + PIL -> looping gif. Script:
scratchpad build_colombia_animation logic. Output: `Colombian_Amazon_maps/colombian_amazon_arc_animation.mp4`
(+ .gif). ffmpeg at /usr/local/bin, Arial at /System/Library/Fonts/Supplemental/Arial.ttf.

**Exhibition is in KARLSRUHE, Germany.** So local/regional forests matter. Chose BLACK FOREST first.

**Black Forest (Schwarzwald) test (done):** files `Black Forest Schwarzwald.xlsx` (+ driver cols) and
`Black_Forest_maps/` (6 image styles x overview z10 + detail z12, plus animation mp4/gif). Region =
14 Baden-Wurttemberg districts via admin-2 (`gadm__tcl__adm2_change`, iso='DEU', adm1=1, adm2 IN
[2,7,8,9,10,12,13,23,28,30,31,36,38,44]). DENSITY=500 (spruce-fir-beech), t0=15. Result: only 42,264 ha
loss 2001-25, avg ~1.2 TPM (SLOW) but sharply ACCELERATING: peak 5,480 ha in 2020. ~97% "Logging" =
SALVAGE logging of BARK-BEETLE (Borkenkafer)/drought-killed spruce 2019-25 (climate cause hidden inside
the logging figure). NB: umd_regional_primary_forest_2001 layer is TROPICAL-ONLY, so the "_4_primaryforest"
image is empty/redundant for temperate forests (=just loss over basemap).

**admin-2 method:** for sub-national forests inside one region, use adm2 (Landkreise/county). Get names
from gadm_administrative_boundaries via gid_2 (e.g. DEU.1.44_1 -> adm1=1 adm2=44). Same www-proxy pattern.

**KEY UNLOCK — full automation:** the GFW www proxy IS reachable from Bash/curl (no API key, no CORS):
`https://www.globalforestwatch.org/api/data/dataset/<ds>/<version>/query/?sql=...`. One config-driven
script fetches + builds any forest with zero transcription: scratchpad/make_all_forests.py
(level iso|adm1|adm2, ids, density, t0, k, notes). REUSE THIS for every new forest.

**All 10 forests built (2026-07-16), avg TPM ranking:**
Brazilian Amazon 2055 (48.4M ha, 76% perm agri) | Congo Basin 706 (27.9M, 77% shifting cultivation) |
Scandinavian Boreal 465 (12.6M, **98% logging**) | Krasnoyarsk Taiga 397 (11.9M, 78% wildfire) |
Peruvian Amazon 150 (3.8M) | Colombian Amazon 80 (1.87M) | Ukraine 30 | Carpathians 24 (1.2M) |
Tongass 1.4 (54k, 70% logging) | Black Forest 1.2 (42k).
Densities: tropical terra firme 600, Congo 450, Scandinavian boreal 600, Siberia 500, Tongass 400,
Carpathian/Ukraine 400, Black Forest 500. t0: tropics 10-12, temperate 15, boreal 20, Tongass 25.

**CRITICAL DESIGN FINDING:** a standard mechanical metronome spans only ~40-208 BPM. ONLY Colombian(80)
and Peruvian(150) Amazon fall inside it. European/temperate forests are TOO SLOW (1.2-30) and the giants
TOO FAST (397-2055; Brazilian Amazon = 34 ticks/sec = a ~34 Hz drone, not a tick). The ~1700x range IS
the message but needs custom/electronic devices or an explicit scaling decision. Raise this with user.

Other Karlsruhe-area forest options considered: Pfalzerwald (UNESCO biosphere, transboundary w/ Vosges),
Bienwald + Rhine floodplain (ancient local woodland), Hainich (~200km, truly primeval UNESCO beech).

Next ideas: TRUE Planet NICFI year-by-year imagery (2015+, needs key); reusable template sheet;
more Karlsruhe-area forests (Pfalzerwald etc.).

**OLD-GROWTH / NO-SUBSTITUTION RULE (2026-07-16, user's decision — now standard):**
An ancient tree is NOT replaced by a new one (carbon, structure, dead wood, fungal networks,
biodiversity). So each forest's loss is SPLIT and only the secondary part gets a regrowth credit:
  OLD-GROWTH = `is__umd_regional_primary_forest_2001 = true` OR `is__ifl_intact_forest_landscapes_2000 = true`
               OR `wdpa_protected_area__iucn_cat = 'Category Ia/b or II'`   (union; rows are pre-aggregated so no double count)
  net = old_growth_loss + MAX(0, secondary_loss - secondary_regrowth)   # OG never offset
Bialowieza uses og_override=1.0 (whole UNESCO forest is primeval; auto rule would catch only 2%).
Sheet layout now: A Year | B Gross | C Old-growth loss | D Modeled regrowth (secondary only) |
E Net | F Trees/yr | G TPM | H-J Drivers. Tab2 "Regions used" gains an OLD-GROWTH SPLIT block
(total / OG / secondary + overlapping components) and a per-region old-growth % column.
Scripts: scratchpad/rebuild_oldgrowth.py (engine) + run_all_oldgrowth.py (all 17 configs, incl. paths).

**OG% результат:** Bialowieza 100 | BrazilAmazon 71 | FrenchGuiana 70.7 | PeruAmazon 69 | ColombiaAmazon 65.8
| PNG 54.1 | Krasnoyarsk 50 | Congo 38.2 | Borneo 37.4 | Khabarovsk 36.1 | Ussuri 32.2 | SalmonForest 32.1
| Sumatra 30.1 | Sundarbans 22.3 | **Carpathians 0.7 | Scandinavia 0.2 | BlackForest 0.2**.
KEY INSIGHT: Europe has almost no old-growth LEFT to lose — it destroyed it centuries ago; only the
fragments (Bialowieza, UNESCO Carpathian cores) remain and those ARE still cut. Complicates the
project thesis in a productive way. CAVEAT: IFL is a landscape-scale criterion (needs large roadless
blocks), so it UNDERSTATES old-growth in fragmented Europe — Sweden's contested last old-growth patches
fail the size test. Scandinavia's 0.2% is a floor, not a truth.

**User's file organisation (do not rename):** `Selection of 9 for Media City/` holds the 9 chosen for the
event (Alaskan Tongass Oceanic Forest = my Salmon Forest, Carpathians, Black Forest, Brazilian+Colombian
Amazon, Congo, Khabarovsk Krai Taiga, PNG, Scandinavian Boreal). Root holds the rest. `Test:NotUsed/`
holds Ukraine + old standalone Tongass. User names files by forest TYPE + WHERE.

**Batch 3 built (2026-07-16) — 9 forests via run_batch3.py (engine=rebuild_oldgrowth.py):**
Selva Maya (MEX 4,5,23,31 + GTM 12 + BLZ all) 196 TPM, OG 32% | Annamite Range (VNM 41,29,46,50,54,47,48,34,21,15,16,37 + LAO 5,3,6,12,11,17,1,18) 160 TPM, snaring=empty-forest note | Madagascar Eastern (adm2multi MDG 5:[1,2,3] 3:[2,5] 2:[2]) 115 TPM, tavy | Valdivian (CHL 3,9,10 + ARG 4,15,16) 26 TPM, dens 400 t0 25 | Choco (COL 11,13,22,31 + ECU 8) 24 TPM | Kauri (NZL 1,11,17, PLANTED EXCLUDED via gfw_planted_forests__type IS NULL) 2.8 TPM native-only (was 13.6 w/ pine plantations!) | Western Ghats (adm2multi IND KA/KL/TN/GA/MH Ghats districts) 8 TPM but LOOSE envelope-read OG col | Daintree Wet Tropics (adm2multi AUS 7:[13,15,63,31,73,74], excl Cook) 1.5 TPM, ancient/protected | Colchic Caucasus (GEO 2,3,4,9 + TUR 10,65,75,34) 0.6 TPM genuinely quiet/intact.
CAVEATS baked into sheets: Western Ghats = districts extend to Deccan plains, gross loss diluted, read old-growth col. Kauri = native-only + real threat is dieback DISEASE (invisible). Annamite = snaring empties fauna, canopy stands (like Sundarbans standing death). Daintree/Colchic = quiet/protected (real).

**Slot 25 candidates given to user (pick 1):** Mediterranean: Sasso Fratino/Foreste Casentinesi (IT, UNESCO primeval beech = same site as Carpathians/Bialowieza), Pollino (IT, Italus oldest tree in Europe ~1230yr), Corsican Laricio pine (FR). Middle East: Hyrcanian (Iran, 25-50M-yr relict, UNESCO) ⭐. Japan: Shirakami-Sanchi (virgin beech) / Yakushima (ancient cedar). China: Xishuangbanna (Yunnan, rubber). USA/Trump-point: Pacific NW old-growth (OR/WA nat'l forests, 2025 logging-expansion EO) ⭐ — Tongass already in Salmon Forest.

**MARINE "forests" added (2026-07-16) — a new evidence class (NOT GFW; literature/rate-modelled):**
Two sheets in Claude Forest root: "Northern California Bull Kelp Forest.xlsx" and "Posidonia Meadows (Mediterranean).xlsx".
Both beat in m2 PER MINUTE (user chose m2 for Posidonia; kelp density too variable for plants/min).
- KELP (N. California bull kelp, Nereocystis): CLIFF not ramp. Silent 2001-13, violent 2014-16 collapse (sea-star wasting
  2013 + 'the Blob' heatwave -> urchin barrens), peak ~36 m2/min in 2015, then SILENCE = absence (>95% gone, no recovery).
  Standing-canopy trajectory MODELLED to Landsat milestones (>50km2 max; <2km2 by 2016). Refs: Rogers-Bennett&Catton 2019,
  McPherson 2021. Not old-growth (kelp grows m/day) but permanent via regime shift.
- POSIDONIA (Mediterranean, whole basin): the PUREST no-substitution case. Clones 12,500-200,000 yr old (poss. oldest life
  on Earth); grows 1cm/yr, matte 1mm/yr; anchor/trawl destroys millennia in seconds; ZERO regrowth credited. Extent
  1,224,707 ha (Telesca 2015), decline 1.22%/yr (editable, up to 5%) -> STEADY ~284 m2/min (~football pitch every 25 min).
  shoots/min col = context only (~114k/min at 400 shoots/m2). Drivers: anchoring/trawling/coastal dev/warming/Caulerpa.
Build script: scratchpad/build_marine.py. These extend the thesis: the ocean has forests too, and the oldest one is Posidonia.

**Kauri + Posidonia revisions (2026-07-16, build_kauri_posidonia.py):**
KAURI (now at "Claude Forest/Other 16 to prepare/Kauri Forest (Aotearoa).xlsx" - user moved/renamed): integrated the
DIEBACK disease die-off as a computed column D (was only a note). Hybrid sheet: B-C = GFW native clearing (measured,
planted pine excluded), D = kauri dieback die-off (MODELLED: 60,000 ha kauri forest x rising functional-mortality rate,
~0 pre-2006 detection -> ~1.2%/yr by 2025, x density 400). Story: visible clearing FALLING since ~2016, invisible
disease RISING - the two cross. Dieback kills 1000-2000yr giants (few in count, ancient in value - like old-growth).
Phytophthora agathidicida; Waitakere 19% infected by 2016. Refs Bradshaw 2020.
POSIDONIA: user wanted VARIATION (was flat 284 m2/min). Now beat = extent x baseline 1.22%/yr x per-year MULTIPLIER
(col B) = acceleration trend (0.7->1.5, 2001->2025) + Mediterranean marine-heatwave spikes (2003,2015,2018,2022,2023).
Range now ~199-635 m2/min, avg ~342, peak in record 2022-23 heatwaves. Multiplier documented as modelled/illustrative.

**User's current file org:** "Claude Forest/Selection of 9 for Media City/" (9 chosen), "Claude Forest/Other 16 to prepare/"
(the rest incl. Kauri), root has some + the 2 marine + Posidonia. Test:NotUsed = archive. Names = forest TYPE + PLACE.

**FULL MEDIA BATCH done (2026-07-16, scratchpad/forest_media.py):** for all 23 tile-based selected forests in
"Claude Forest/Selected Forests/{Selection of 9 for Media City, Other 16 to prepare}", generated per forest a
"<stem>_maps/" folder with 6 image styles (_0 satellite plain, _1 loss+basemap, _2 satellite+loss(pink), _3
treecover-green+loss, _4 primaryforest+loss, _5 loss-only transparent) + 2 ANIMATION versions x (mp4+gif):
"_animation_banner_centered" (black top banner, YEAR + title CENTERED) and "_animation_clean" (no overlay).
Config = curated bbox+zoom per forest in forest_media.py FORESTS list (reusable). Uses year-in-red-channel decode.
SKIPPED (no spatial loss tile layer exists): Northern California Bull Kelp, Posidonia Meadows — marine, need bespoke.
Stale OLD map folders to delete (superseded, different names): Colombian_Amazon_maps, Black_Forest_maps, Carpathians_maps.
