#!/usr/bin/env python3
"""A6 calibration card for the Forest Metronome plotter setup.

A6 card (105 x 148 mm, PORTRAIT) placed in a top corner of the
A4 plotter bed (flush with the top and right edges). The SVG document is
A4 (210 x 297 mm) so plotter coordinates match the machine; all ink sits
inside the A6 zone: x 105..210 mm, y 0..148 mm.

Contents (document order = plot order, bottom of card -> top):
  0. two anchor dots on the bottom corners of the card (bbox control)
  1. frame, 3 mm inside every card edge (starts at the bottom-left corner
     of the frame, goes around)
  2. cross marking the exact centre of the card
  3. "555" drawn as pen strokes in the top half of the card
  4. two anchor dots on the top corners of the card (bbox control)

Pen 0.35 mm.
"""
from pathlib import Path
from PIL import Image, ImageDraw

PEN = 0.35
# Calibration offsets measured on the physical setup (2026-08: first test plot
# landed 3 mm too high, ~2 mm too far right -> card origin is at (103, 3), not (105, 0))
# UPDATE 2: offsets had NO effect -> the Inkscape/plotter chain aligns the INK
# BOUNDING BOX to its origin, ignoring page coords. Fix: four tiny anchor dots at
# the exact card corners force the bbox to be exactly the A6 card.
CAL_DX, CAL_DY = 0.0, 0.0
# Card position on the A4 bed: "topleft" or "topright" (flush with page edges)
POSITION = "topleft"
X0 = (0.0 if POSITION == "topleft" else 105.0) + CAL_DX
Y0 = 0.0 + CAL_DY
CW, CH = 105.0, 148.0          # A6 portrait
M = 3.0                        # frame margin inside the card
CROSS = 10.0                   # cross arm length (total)

# Per-axis affine ink calibration, fitted from photo measurements of the
# 2026-08 test plot on the top-left setup (target frame 3 mm; landed
# left 1.3 / right 3.2 / top 1.8 / bottom 3.5 mm):
#   landed_x = AX * drawn_x + BX     landed_y = AY * drawn_y + BY
# We draw at the INVERSE so ink lands where intended. Applied to ink only;
# the corner anchor dots stay fixed (bbox handles the driver aligns to).
# v3 (2026-08, from tick-gauge plot IMG_2735 — raw machine mapping, measured
# with the gauge's own 1 mm pitch as scale): x lands 1.5% narrow, +1.1 mm right;
# y is essentially identity.
AX, BX = 0.985, 1.10
AY, BY = 1.001, 0.10
def g(x, y, corr=True):
    """card-local mm -> A4 document mm (ink calibration unless corr=False)"""
    if corr:
        x = (x - BX) / AX
        y = (y - BY) / AY
    return (X0 + x, Y0 + y)

# 1 - frame: start bottom-left corner, bottom edge -> right side up -> top -> left side down
fx0, fy0, fx1, fy1 = M, M, CW - M, CH - M
frame = [g(fx0, fy1), g(fx1, fy1), g(fx1, fy0), g(fx0, fy0), g(fx0, fy1)]

# 2 - centre cross
cx, cy = CW / 2, CH / 2
cross = [
    [g(cx - CROSS / 2, cy), g(cx + CROSS / 2, cy)],
    [g(cx, cy - CROSS / 2), g(cx, cy + CROSS / 2)],
]

# 3 - "555" as strokes, centred horizontally, in the top half of the card
DW, DH, GAP = 8.0, 14.0, 5.0     # digit width, height, gap
def five(x, yt):
    return [g(x + DW, yt), g(x, yt), g(x, yt + DH / 2), g(x + DW, yt + DH / 2),
            g(x + DW, yt + DH), g(x, yt + DH)]
# 4 - edge gauges: ticks at EXACT 1 mm pitch from each card edge, 0..10 mm.
# The tick AT the intended edge (0) is 10 mm long, the 5 mm tick is 6 mm,
# the rest are 3 mm. Count ticks from the card edge to the long tick: that
# count in mm = how far the ink is shifted onto the card on that side.
# Ticks that fall off the card mean the shift is the other way.
# Gauges are drawn UNCALIBRATED (corr=False): they measure the machine's raw
# offset directly, which is exactly what we want to read back.
def comb(edge):
    out = []
    rr = PEN / 2
    for k in range(11):
        L = 10.0 if k == 0 else (6.0 if k == 5 else 3.0)
        q = max(k, rr)   # keep the 0-tick's ink just inside the card/bbox
        A2 = lambda x, y: g(x, y, corr=False)
        if edge == 'L':   a, b = A2(q, 74 - L / 2), A2(q, 74 + L / 2)
        elif edge == 'R': a, b = A2(CW - q, 74 - L / 2), A2(CW - q, 74 + L / 2)
        elif edge == 'T': a, b = A2(52.5 - L / 2, q), A2(52.5 + L / 2, q)
        else:             a, b = A2(52.5 - L / 2, CH - q), A2(52.5 + L / 2, CH - q)
        out.append([a, b])
    return out
gauges = [seg for e in 'LRTB' for seg in comb(e)]

text_w = 3 * DW + 2 * GAP
tx = (CW - text_w) / 2
ty = 30.0                        # digit top, well inside the top half (0..74)
digits = [five(tx + i * (DW + GAP), ty) for i in range(3)]

def path(pts):
    d = "M " + " L ".join(f"{x:.3f} {y:.3f}" for x, y in pts)
    return f'    <path d="{d}"/>'

# anchor dots: zero-length segments with round caps at the exact card corners.
# They extend the ink bounding box to the full 105 x 148 card so bbox-aligning
# drivers place everything correctly. Plotted as 4 tiny dots ON the card corners.
r = PEN / 2   # keep the INK (not the path) inside the card: inset by pen radius
A = lambda x, y: g(x, y, corr=False)
anchors = [[A(r, CH - r), A(r, CH - r)], [A(CW - r, CH - r), A(CW - r, CH - r)],
           [A(r, r), A(r, r)], [A(CW - r, r), A(CW - r, r)]]
def dot(pts):
    (x, y), _ = pts
    return f'    <path d="M {x:.3f} {y:.3f} h 0"/>'
paths = ([dot(a) for a in anchors[:2]] + [path(frame)] + [path(p) for p in cross]
         + [path(p) for p in gauges] + [path(p) for p in digits] + [dot(a) for a in anchors[2:]])

svg = f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
     width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1">
  <sodipodi:namedview inkscape:document-units="mm"/>
  <!-- A6 calibration card, PORTRAIT, card flush with the {POSITION.upper()} corner of the
       A4 bed, with measured calibration offsets dx={CAL_DX:g} dy={CAL_DY:g} mm
       (card zone x {X0:g}..{X0+CW:g}, y {Y0:g}..{Y0+CH:g} mm). Frame 3 mm inside the
       card edges; cross = card centre ({X0+CW/2:g}, {Y0+CH/2:g} in A4 coords); 555 in the top half.
       Plot order: frame (from bottom-left of frame), cross, 555. Pen {PEN} mm. -->
  <g inkscape:groupmode="layer" inkscape:label="GUIDE card edge - DO NOT PLOT"
     sodipodi:insensitive="true"
     style="fill:none;stroke:#b0b0d8;stroke-width:0.2;stroke-dasharray:2,1.5">
    <rect x="{X0:g}" y="{Y0:g}" width="{CW:g}" height="{CH:g}"/>
  </g>
  <g inkscape:groupmode="layer" inkscape:label="calibration"
     style="fill:none;stroke:#000000;stroke-width:{PEN};stroke-linecap:round;stroke-linejoin:round">
{chr(10).join(paths)}
  </g>
</svg>
'''
ROOT = Path(__file__).resolve().parent.parent
out = ROOT / "A6 plotter" / f"A6_calibration_{POSITION}.svg"
out.parent.mkdir(exist_ok=True)
out.write_text(svg)
print("wrote", out)

# preview: A4 page, card outline dashed, ink black
s = 6
pv = Image.new("RGB", (int(210 * s), int(297 * s)), "white")
dr = ImageDraw.Draw(pv)
dr.rectangle([X0 * s, Y0 * s, (X0 + CW) * s, (Y0 + CH) * s], outline=(200, 200, 200), width=2)
def line(pts, w=3):
    dr.line([(x * s, y * s) for x, y in pts], fill="black", width=w)
line(frame); [line(p) for p in cross]; [line(p) for p in digits]
[line(p, 2) for p in gauges]
pv.save(out.with_suffix(".png"))
print("preview written")
