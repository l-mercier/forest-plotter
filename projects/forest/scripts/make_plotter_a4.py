#!/usr/bin/env python3
"""A4 pen-plotter SVG generator — Forest Metronome project.

Downloads Global Forest Watch tiles (tree cover 2000 + tree cover loss
2001-2025, 30% canopy threshold), crops a TRUE-PROPORTION A4 window
(no stretching), and writes an SVG with two Inkscape layers:

  layer 1  Forest (green #98BD3D)  - remaining tree cover
  layer 2  Loss   (pink  #FF2A6E)  - 25 years of deforestation

Every cell of the plot grid becomes one tiny pen-down mark
(short dash, round cap -> reads as a dot). Marks are ordered bottom
of page -> top, serpentine within rows, to minimise plotter travel.
Requires: python3, numpy, Pillow.

Usage:
    python3 make_plotter_a4.py                # default forest (see DEFAULT)
    python3 make_plotter_a4.py tongass        # any key of FORESTS

Paths are relative to this script's location, so it works on any
machine where the Dropbox "Claude Forest" folder is synced.
"""
import io, math, sys, time, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

PAGE_W, PAGE_H = 210.0, 297.0   # A4 portrait
GREEN_HEX, PINK_HEX = "#98BD3D", "#FF2A6E"
TS = 512
LOSS_URL = ("https://tiles.globalforestwatch.org/umd_tree_cover_loss/v1.13/"
            "dynamic/{z}/{x}/{y}.png?tree_cover_density_threshold=30")
TCD_URL = ("https://tiles.globalforestwatch.org/umd_tree_cover_density_2000/"
           "v1.8/tcd_30/{z}/{x}/{y}.png")

# ---------------- per-forest configs ----------------
# z        tile zoom (Web Mercator, 512 px GFW tiles)
# xr, yr   tile column / row ranges of the downloaded mosaic
# crop_x   west offset (px) of the FULL-BLEED A4 crop inside the mosaic
# crop_y   north offset (px) of the crop (None = use full mosaic height,
#          crop width derived from it; else height derived from crop_w)
# crop_w   crop width in px when crop_y is given (height follows A4 ratio)
# margin   blank border on all four sides, mm (0 = full bleed)
# pen      pen width, mm     pitch: grid pitch, mm (one dataset pixel = one dot)
# dash     pen-down dash length, mm
FORESTS = {
    "carpathians": dict(
        name="Ancient and Primeval Forests of the Carpathians",
        out_dir="Selected Forests/Selection of 9 for Media City/"
                "Ancient and Primeval Forests of the Carpathians_maps",
        cache="carp_mosaic_cache.npz",
        z=8, xr=range(142, 148), yr=range(86, 93), crop_x=100, crop_y=None,
        margin=5.0, pen=0.4, pitch=0.45, dash=0.15),
    "tongass": dict(
        name="Alaskan Tongass Oceanic Forest",   # Tongass + Great Bear Rainforest
        out_dir="Selected Forests/Selection of 9 for Media City/"
                "Alaskan Tongass Oceanic Forest_maps",
        cache="tongass_mosaic_cache.npz",
        # lon ~140.5..125.5 W, lat ~48.5..60.5 N: Yakutat/Haines -> Haida Gwaii
        # -> Great Bear coast -> Mount Waddington / N Vancouver Island
        z=7, xr=range(14, 20), yr=range(36, 45), crop_x=20, crop_y=358, crop_w=2731,
        margin=3.0, pen=0.35, pitch=0.35, dash=0.10),
    "colombian_amazon": dict(
        name="Colombian Amazon",
        out_dir="Selected Forests/Selection of 9 for Media City/Colombian Amazon_maps",
        cache="colamazon_mosaic_cache.npz",
        # lon ~77.6..69.6 W, lat ~5.9 S..5.4 N: Andes foothills + Putumayo/Caqueta/
        # Guaviare deforestation arc (top), Vaupes, Amazonas down to Leticia
        z=8, xr=range(72, 80), yr=range(123, 133), crop_x=420, crop_y=394, crop_w=2912,
        src_z=11,   # read data at ~38 m/px (near-native), average to true fractions
        margin=1.0, pen=0.35, pitch=0.35, dash=0.10, start="top", classify="dither"),
    "colombian_amazon_a6": dict(
        name="Colombian Amazon",
        out_dir="projects/forest/output/A6 plotter",
        cache="colamazon_mosaic_cache.npz",
        z=8, xr=range(72, 80), yr=range(123, 133), crop_x=420, crop_y=394, crop_w=2912,
        src_z=11,   # reuses the existing _src11 cache
        margin=3.0, pen=0.45, pitch=0.45, dash=0.15, start="bottom",   # Sakura Micron 06
        classify="dither", dither_block=2,
        card_size=(105.0, 148.0), card_pos=(0.0, 0.0),
        cal=(0.985, 1.10, 1.001, 0.10), tag="_A6_topleft"),
    "tongass_a6": dict(
        name="Alaskan Tongass Oceanic Forest",   # Tongass + Great Bear Rainforest
        out_dir="projects/forest/output/A6 plotter",
        cache="tongass_mosaic_cache.npz",
        z=7, xr=range(14, 20), yr=range(36, 45), crop_x=20, crop_y=358, crop_w=2731,
        src_z=10,   # ~44 m/px source, averaged to true fractions
        margin=3.0, pen=0.45, pitch=0.45, dash=0.15, start="bottom",   # Sakura Micron 06
        classify="dither", dither_block=2,
        # A6 card, portrait, flush with the TOP-LEFT corner of the A4 bed.
        # cal = (AX,BX,AY,BY) machine mapping landed = A*drawn + B, measured with
        # the tick-gauge card (scripts/make_calibration_a6.py, v3 2026-08).
        card_size=(105.0, 148.0), card_pos=(0.0, 0.0),
        cal=(0.985, 1.10, 1.001, 0.10), tag="_A6_topleft"),
    "tongass_a4x4": dict(
        name="Alaskan Tongass Oceanic Forest",
        out_dir="projects/forest/output/A4 x4 plotter",
        cache="tongass_mosaic_cache.npz",
        z=7, xr=range(14, 20), yr=range(36, 45), crop_x=20, crop_y=358, crop_w=2731,
        src_z=10,
        # pitch 2x pen = pointillist: white space around every dot, even in
        # dense forest (pitch 0.35 = touching dots = solid fill, no texture)
        margin=3.0, pen=0.35, pitch=0.7, dash=0.10, start="bottom",   # Sakura 06 (0.35 mm)
        classify="dither", dither_block=2,
        # 4 identical plots, one per A4 quadrant. Absolute positioning (user
        # aligns the sheet to the machine's real origin, Nov 2026): identity
        # calibration, no anchor dots.
        card_size=(105.0, 148.5), copies=[(0, 0), (105, 0), (0, 148.5), (105, 148.5)],
        anchors=False, tag="_A4x4"),
}
DEFAULT = "tongass_a4x4"

key = sys.argv[1] if len(sys.argv) > 1 else DEFAULT
C = FORESTS[key]
if len(sys.argv) > 2:
    C["dither_block"] = int(sys.argv[2])
FOREST_NAME, Z, XR, YR = C["name"], C["z"], C["xr"], C["yr"]
MARGIN, PEN, PITCH_TARGET, DASH = C["margin"], C["pen"], C["pitch"], C["dash"]
CARD_W, CARD_H = C.get("card_size", (PAGE_W, PAGE_H))
OFFX, OFFY = C.get("card_pos", (0.0, 0.0))
AXc, BXc, AYc, BYc = C.get("cal", (1.0, 0.0, 1.0, 0.0))
def T(x, y):
    """card-local TARGET mm -> document mm (pre-compensates machine mapping)"""
    return (OFFX + (x - BXc) / AXc, OFFY + (y - BYc) / AYc)

ROOT = Path(__file__).resolve().parents[3]   # repo root
OUT_DIR = ROOT / C["out_dir"]
START = C.get("start", "bottom")   # "bottom": plot bottom row first, up; "top": top row first, down
SUFFIX = f"_margin{MARGIN:g}mm" if MARGIN > 0 else ""
if PEN != 0.4:
    SUFFIX += f"_pen{PEN:g}"
if START == "top":
    SUFFIX += "_fromTop"
if PITCH_TARGET != PEN:
    SUFFIX += f"_pitch{PITCH_TARGET:g}"
if C.get("classify", "dominant") == "dither":
    SUFFIX += "_true-area" + (f"_block{C['dither_block']}" if C.get("dither_block", 1) > 1 else "")
TAG = C.get("tag", "_A4")
OUT_SVG = OUT_DIR / f"{FOREST_NAME}_plotter{TAG}{SUFFIX}.svg"
CACHE = Path(__file__).resolve().parent.parent / "data" / C["cache"]

# ---------------- tiles ----------------
def fetch(url, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return Image.open(io.BytesIO(r.read())).convert("RGBA")
        except Exception as e:
            print("  retry", i + 1, e)
            time.sleep(1.5 * (i + 1))
    return None

# SRC_Z: zoom at which the data is actually read. GFW dynamic tiles are a binary
# "any loss inside this pixel" mask, so at low zoom (z8 = ~300 m px) scattered
# loss is inflated up to ~10x. Reading at z11 (~38 m px, close to the native
# 30 m Landsat data) and averaging down gives TRUE loss / cover fractions per
# mosaic pixel. The mosaic itself is still laid out at zoom Z (config unchanged).
SRC_Z = C.get("src_z", Z)
K = 2 ** (SRC_Z - Z)              # sub-tiles per side inside one Z tile
CACHE = CACHE.with_name(CACHE.stem + (f"_src{SRC_Z}" if SRC_Z != Z else "") + ".npz")

def alpha(url, z, x, y):
    im = fetch(url.format(z=z, x=x, y=y))
    if im is None:
        print("MISSING tile", z, x, y); return np.zeros((TS, TS), bool)
    if im.size != (TS, TS):
        im = im.resize((TS, TS), Image.NEAREST)
    return np.asarray(im)[:, :, 3] > 0

def block_mean(b, k):
    """mean of k x k blocks of a 2-D array -> uint8 fraction 0..255"""
    h, w = b.shape
    return (b.reshape(h // k, k, w // k, k).mean(axis=(1, 3)) * 255).round().astype(np.uint8)

def read_z_tile(x, y):
    """returns (loss_frac, green_frac) uint8 TSxTS for Z tile x,y, sourced at SRC_Z"""
    if K == 1:
        l = alpha(LOSS_URL, Z, x, y); t = alpha(TCD_URL, Z, x, y)
        return (l * 255).astype(np.uint8), ((t & ~l) * 255).astype(np.uint8)
    L = np.zeros((TS * K, TS * K), bool); G = np.zeros_like(L)
    from concurrent.futures import ThreadPoolExecutor
    def one(ij):
        i, j = ij
        l = alpha(LOSS_URL, SRC_Z, x * K + i, y * K + j)
        t = alpha(TCD_URL, SRC_Z, x * K + i, y * K + j)
        return i, j, l, t
    with ThreadPoolExecutor(8) as ex:
        for i, j, l, t in ex.map(one, [(i, j) for i in range(K) for j in range(K)]):
            L[j*TS:(j+1)*TS, i*TS:(i+1)*TS] = l
            G[j*TS:(j+1)*TS, i*TS:(i+1)*TS] = t & ~l
    return block_mean(L, K), block_mean(G, K)

PARTIAL = CACHE.with_name(CACHE.stem + "_partial.npz")
if CACHE.exists():
    d = np.load(CACHE)
    loss_a, green_a = d["loss"], d["green"]
    print("loaded tile cache", CACHE.name)
else:
    W, H = len(XR) * TS, len(YR) * TS
    loss_a = np.zeros((H, W), np.uint8)
    green_a = np.zeros((H, W), np.uint8)
    done_rows = 0
    if PARTIAL.exists():
        d = np.load(PARTIAL)
        loss_a, green_a, done_rows = d["loss"], d["green"], int(d["rows"])
        print("resuming from partial cache,", done_rows, "rows done")
    for yi, y in enumerate(YR):
        if yi < done_rows:
            continue
        for xi, x in enumerate(XR):
            l, g = read_z_tile(x, y)
            loss_a[yi*TS:(yi+1)*TS, xi*TS:(xi+1)*TS] = l
            green_a[yi*TS:(yi+1)*TS, xi*TS:(xi+1)*TS] = g
        np.savez_compressed(PARTIAL, loss=loss_a, green=green_a, rows=yi + 1)
        print("tile row", y, "done", time.strftime("%H:%M:%S"), flush=True)
    np.savez_compressed(CACHE, loss=loss_a, green=green_a)
    PARTIAL.unlink(missing_ok=True)
    print("saved tile cache", CACHE.name)

# fractions 0..1: loss, and cover-that-is-not-loss (never both in one pixel)
loss = loss_a.astype(np.float32) / 255.0
green = green_a.astype(np.float32) / 255.0
HM, WM = loss.shape

# ---------------- plot grid: exact, equal ink margin on all four sides ----------------
# The outermost INK edge (dot radius PEN/2 + half dash) sits exactly MARGIN mm from
# every page edge; the grid is centred inside the drawing area.
DRAW_W, DRAW_H = CARD_W - 2 * MARGIN, CARD_H - 2 * MARGIN
INK_X, INK_Y = PEN + DASH, PEN            # ink footprint of one dot (w, h)
NX = int((DRAW_W - INK_X) // PITCH_TARGET) + 1
NY = int((DRAW_H - INK_Y) // PITCH_TARGET) + 1
# pitch absorbs the sub-pitch remainder in each axis (<0.1 %) so the ink extents
# fill the drawing area exactly and the margin is identical on all four sides
PX, PY = (DRAW_W - INK_X) / (NX - 1), (DRAW_H - INK_Y) / (NY - 1)
X0, Y0 = MARGIN + INK_X / 2, MARGIN + INK_Y / 2              # centre of dot (0,0)
# geographic aspect of the drawn window = aspect of the grid cell centres' cell area
GRID_W, GRID_H = NX * PX, NY * PY

# ---------------- true-proportion crop matching the grid aspect ----------------
if C.get("crop_y") is None:
    # full mosaic height (Carpathians convention), width from grid aspect
    crop_y, H = 0, HM
    CW_BLEED = int(round(H * PAGE_W / PAGE_H))
    CW = int(round(H * GRID_W / GRID_H))
    crop_x = C["crop_x"] + (CW_BLEED - CW) // 2   # keep centred on the same region
else:
    CW_BLEED = C["crop_w"]
    CH_BLEED = int(round(CW_BLEED * PAGE_H / PAGE_W))
    CW = int(round(CW_BLEED * min(1.0, (GRID_W / GRID_H) / (PAGE_W / PAGE_H))))
    H = int(round(CW * GRID_H / GRID_W))
    crop_x = C["crop_x"] + (CW_BLEED - CW) // 2
    crop_y = C["crop_y"] + (CH_BLEED - H) // 2
assert crop_x >= 0 and crop_y >= 0 and crop_x + CW <= WM and crop_y + H <= HM, \
    f"crop {crop_x},{crop_y} {CW}x{H} exceeds mosaic {WM}x{HM}"
crop_loss = loss[crop_y:crop_y + H, crop_x:crop_x + CW]
crop_green = green[crop_y:crop_y + H, crop_x:crop_x + CW]

n = 2 ** Z
def px2lon(px): return (XR.start + px / TS) / n * 360.0 - 180.0
def py2lat(py):
    yt = (YR.start + py / TS) / n
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * yt))))
lon_w, lon_e = px2lon(crop_x), px2lon(crop_x + CW)
lat_n, lat_s, lat_c = py2lat(crop_y), py2lat(crop_y + H), py2lat(crop_y + H / 2)
mpp = 156543.03392 * math.cos(math.radians(lat_c)) / (2 ** Z) / 2  # m/px (512px tiles)
scale_den = (CW * mpp * 1000) / GRID_W
print(f"crop {CW}x{H}px at ({crop_x},{crop_y})  lon {lon_w:.2f}..{lon_e:.2f}  lat {lat_s:.2f}..{lat_n:.2f}")
print(f"ground ~{CW*mpp/1000:.0f} x {H*mpp/1000:.0f} km   scale 1:{scale_den:,.0f} (lat {lat_c:.1f})")

# ---------------- classify onto plot grid ----------------
def frac(m):
    """area-weighted mean of a 0..1 fraction map onto the NX x NY plot grid"""
    return np.asarray(Image.fromarray(m).resize((NX, NY), Image.BOX), np.float32)
f_pink, f_green = frac(crop_loss), frac(crop_green)
CLASSIFY = C.get("classify", "dominant")
if CLASSIFY == "dominant":
    # each dot = dominant class of its cell (white / forest / loss); hides loss < 50 % of a cell
    cls = np.stack([1.0 - f_pink - f_green, f_green, f_pink]).argmax(axis=0)
else:
    # "dither": Floyd-Steinberg error diffusion over the 3 classes. The number of
    # pink / green / white dots in any neighbourhood matches the true satellite
    # fractions, so the AREA of each colour on paper equals the measured area.
    # Deterministic (no randomness). Serpentine scan to avoid directional bias.
    # BLOCK: dither in BLOCK x BLOCK dot clusters (1 = single dots, 2/3 = small
    # clumps, less "salt-and-pepper", same total area per colour).
    BLOCK = int(C.get("dither_block", 1))
    bx, by = -(-NX // BLOCK), -(-NY // BLOCK)
    def coarse(f):
        return np.asarray(Image.fromarray(np.ascontiguousarray(f)).resize((bx, by), Image.BOX), np.float64) \
            if BLOCK > 1 else f.astype(np.float64)
    fp, fg = coarse(f_pink), coarse(f_green)
    F = np.clip(np.stack([1.0 - fp - fg, fg, fp], axis=-1), 0, None)
    cb = np.zeros((by, bx), np.int8)
    for r in range(by):
        rng = range(bx) if r % 2 == 0 else range(bx - 1, -1, -1)
        d = 1 if r % 2 == 0 else -1
        for c in rng:
            v = F[r, c]
            k = int(v.argmax()); cb[r, c] = k
            err = v.copy(); err[k] -= 1.0          # what this dot failed to represent
            if 0 <= c + d < bx:      F[r, c + d]     += err * 7 / 16
            if r + 1 < by:
                if 0 <= c - d < bx:  F[r + 1, c - d] += err * 3 / 16
                F[r + 1, c]                          += err * 5 / 16
                if 0 <= c + d < bx:  F[r + 1, c + d] += err * 1 / 16
    cls = np.repeat(np.repeat(cb, BLOCK, axis=0), BLOCK, axis=1)[:NY, :NX]
    print(f"dither: true pink area {f_pink.sum():.0f} cells, drawn {(cls==2).sum()};"
          f" true green {f_green.sum():.0f}, drawn {(cls==1).sum()}")
n_green, n_pink = int((cls == 1).sum()), int((cls == 2).sum())
cell_km = mpp * (CW / NX) / 1000
print(f"grid {NX}x{NY}  cell {PX:.3f}mm = {cell_km:.2f} km  green {n_green}  pink {n_pink}")

# ---------------- SVG (row order per START, serpentine) ----------------
ROW_ORDER = range(NY - 1, -1, -1) if START == "bottom" else range(NY)
QUADS = C.get("copies", [(0.0, 0.0)])
# bands = groups of copies sharing a vertical offset; plot lower bands first
# (START=="bottom") or upper first, serpentine across all copies in the band.
_bands = {}
for _ox, _oy in QUADS:
    _bands.setdefault(_oy, []).append(_ox)
BANDS = sorted(_bands.items(), key=lambda t: -t[0] if START == "bottom" else t[0])

def layer_paths(value):
    parts, k = [], 0
    for oy, oxs in BANDS:
        for r in ROW_ORDER:
            cols = np.nonzero(cls[r] == value)[0]
            if cols.size == 0:
                continue
            xs_row = [ox + OFFX + (X0 + c * PX - BXc) / AXc
                      for ox in sorted(oxs) for c in cols]
            if k % 2 == 1:
                xs_row = xs_row[::-1]
            k += 1
            yd = oy + OFFY + (Y0 + r * PY - BYc) / AYc
            parts.append('    <path d="' + " ".join(
                f"M {x - DASH/2:.3f} {yd:.3f} h {DASH}" for x in xs_row) + '"/>')
    return "\n".join(parts)

# card mode: 4 anchor dots at the exact card corners IN EACH PEN LAYER (layers are
# plotted separately, and the driver aligns each job's ink bounding box, so every
# layer needs its own bbox handles). Drawn RAW (no calibration): they define the bbox.
IS_CARD = "card_size" in C and C.get("anchors", True)
rr = PEN / 2
if IS_CARD:
    corners = [(OFFX + rr, OFFY + CARD_H - rr), (OFFX + CARD_W - rr, OFFY + CARD_H - rr),
               (OFFX + rr, OFFY + rr), (OFFX + CARD_W - rr, OFFY + rr)]
    A_BOT = "\n".join(f'    <path d="M {x:.3f} {y:.3f} h 0"/>' for x, y in corners[:2])
    A_TOP = "\n".join(f'    <path d="M {x:.3f} {y:.3f} h 0"/>' for x, y in corners[2:])
    if START == "top":
        A_FIRST, A_LAST = A_TOP, A_BOT
    else:
        A_FIRST, A_LAST = A_BOT, A_TOP
    GUIDE = ""   # no card-outline layer: some plot chains trace it as a frame
else:
    A_FIRST = A_LAST = ""; GUIDE = ""

svg = f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
     width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1">
  <sodipodi:namedview inkscape:document-units="mm"/>
{GUIDE}
  <!-- {FOREST_NAME}: tree cover 2000 (green) + loss 2001-2025 (pink), GFW 30% threshold.
       True-proportion A4 crop; outermost ink exactly {MARGIN:g} mm from every page edge. Web Mercator z{Z}:
       lon {lon_w:.3f}..{lon_e:.3f}, lat {lat_s:.3f}..{lat_n:.3f}
       SCALE ~1:{scale_den:,.0f} (at lat {lat_c:.1f}).
       Grid {NX}x{NY}, 1 dot = {PX:.3f} mm paper = ~{cell_km:.2f} km ground. Pen {PEN} mm.
       Marks ordered {"bottom of page -> top" if START == "bottom" else "top of page -> bottom"}, serpentine. -->
  <g inkscape:groupmode="layer" inkscape:label="1 Forest (green) - {n_green} px"
     style="fill:none;stroke:{GREEN_HEX};stroke-width:{PEN};stroke-linecap:round">
{A_FIRST}
{layer_paths(1)}
{A_LAST}
  </g>
  <g inkscape:groupmode="layer" inkscape:label="2 Loss (pink) - {n_pink} px"
     style="fill:none;stroke:{PINK_HEX};stroke-width:{PEN};stroke-linecap:round">
{A_FIRST}
{layer_paths(2)}
{A_LAST}
  </g>
</svg>
'''
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_SVG.write_text(svg)
print("wrote", OUT_SVG, f"({OUT_SVG.stat().st_size/1e6:.1f} MB)")

# ---------------- raster preview ----------------
scale = 6
pv = Image.new("RGB", (int(PAGE_W * scale), int(PAGE_H * scale)), "white")
dr = ImageDraw.Draw(pv)
rad = PEN / 2 * scale
if IS_CARD:
    dr.rectangle([OFFX*scale, OFFY*scale, (OFFX+CARD_W)*scale, (OFFY+CARD_H)*scale],
                 outline=(190, 190, 220), width=2)
for value, col in ((1, GREEN_HEX), (2, PINK_HEX)):
    ys, xs = np.nonzero(cls == value)
    for ox, oy in QUADS:
        for r, c in zip(ys, xs):
            px_ = ox + OFFX + (X0 + c*PX - BXc)/AXc
            py_ = oy + OFFY + (Y0 + r*PY - BYc)/AYc
            dr.ellipse([px_*scale - rad, py_*scale - rad, px_*scale + rad, py_*scale + rad], fill=col)
pv.save(str(OUT_SVG).replace(".svg", "_preview.png"))
print("preview written")
