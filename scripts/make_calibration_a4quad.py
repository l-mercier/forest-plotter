#!/usr/bin/env python3
"""A4 alignment sheet for the 4-plots-per-page (quadrant) series.

Regular A4 sheet (210 x 297 mm, portrait) flat on the plotter bed, flush with
the bed's top-left corner like the A6 cards were. The SVG document is A4.

Contents (document order = plot order, bottom of page -> top):
  0. two anchor dots on the bottom page corners (bounding-box control: the
     Inkscape/plotter chain aligns the INK bounding box, not the page)
  1. frame 3 mm inside the page edges
  2. quadrant dividers: short dashes marking the 4 plot zones (full cross
     would run through future drawings, so only edge ticks + centre marks)
  3. centre cross of each quadrant
  4. edge tick gauges (1 mm pitch, 0..10 mm; long tick = intended page edge,
     medium tick = 5 mm) on all four page edges, drawn RAW (no calibration)
     to measure the machine's true offset at A4 scale
  5. two anchor dots on the top page corners

Calibration: identity (v4) — the pen is auto-homed on the sheet's top-right
corner, so coordinates are absolute. Gauges will reveal any residual offset.

Pen: Sakura Micron 06 (0.45 mm).
"""
from pathlib import Path
from PIL import Image, ImageDraw

PEN = 0.45
PW, PH = 210.0, 297.0          # the sheet IS the page
M = 3.0                        # frame margin
CROSS = 8.0                    # quadrant-centre cross arm length (total)
# v4 (2026-11): user now auto-homes the pen on the sheet's top-right corner =
# absolute positioning. The old Aug-2026 bbox-based affine no longer applies and
# was pushing right-edge lines ~2 mm right (off the paper). Identity until the
# gauge plot says otherwise.
AX, BX = 1.0, 0.0
AY, BY = 1.0, 0.0

def g(x, y, corr=True):
    """page mm (target) -> document mm (pre-compensated), corr=False = raw"""
    if corr:
        x = (x - BX) / AX
        y = (y - BY) / AY
    return (x, y)

def path(pts):
    return '    <path d="' + "M " + " L ".join(f"{x:.3f} {y:.3f}" for x, y in pts) + '"/>'

segs = []  # (sort_y, svg) — assembled bottom -> top at the end

# 1 - frame, 3 mm inside the page
f = [g(M, PH - M), g(PW - M, PH - M), g(PW - M, M), g(M, M), g(M, PH - M)]
segs.append((PH, path(f)))

# 2 - quadrant dividers: ticks where the quadrant lines meet the frame, plus a
# small cross where the two quadrant lines meet (page centre). Quadrants are
# 105 x 148.5. Ticks 6 mm long, pointing inward from the frame.
TK = 6.0
qx, qy = PW / 2, PH / 2
segs.append((PH, path([g(qx, PH - M), g(qx, PH - M - TK)])))          # bottom edge
segs.append((qy + TK, path([g(M, qy), g(M + TK, qy)])))               # left edge
segs.append((qy + TK, path([g(PW - M, qy), g(PW - M - TK, qy)])))     # right edge
segs.append((M + TK, path([g(qx, M), g(qx, M + TK)])))                # top edge
segs.append((qy + CROSS / 2, path([g(qx - CROSS / 2, qy), g(qx + CROSS / 2, qy)])))
segs.append((qy + CROSS / 2, path([g(qx, qy - CROSS / 2), g(qx, qy + CROSS / 2)])))

# 3 - centre cross of each quadrant
for cx in (PW / 4, 3 * PW / 4):
    for cy in (PH / 4, 3 * PH / 4):
        segs.append((cy + CROSS / 2, path([g(cx - CROSS / 2, cy), g(cx + CROSS / 2, cy)])))
        segs.append((cy + CROSS / 2, path([g(cx, cy - CROSS / 2), g(cx, cy + CROSS / 2)])))

# 4 - edge tick gauges, RAW (they measure the machine, so no calibration)
rr = PEN / 2
def comb(edge):
    out = []
    for k in range(11):
        L = 10.0 if k == 0 else (6.0 if k == 5 else 3.0)
        q = max(k, rr)   # keep the 0-tick's ink inside the page/bbox
        if edge == 'L':   a, b = (q, PH/2 - 20 - L/2), (q, PH/2 - 20 + L/2)
        elif edge == 'R': a, b = (PW - q, PH/2 - 20 - L/2), (PW - q, PH/2 - 20 + L/2)
        elif edge == 'T': a, b = (PW/2 - 20 - L/2, q), (PW/2 - 20 + L/2, q)
        else:             a, b = (PW/2 - 20 - L/2, PH - q), (PW/2 - 20 + L/2, PH - q)
        out.append([a, b])
    return out
for e in 'LRTB':
    for a, b in comb(e):
        segs.append((max(a[1], b[1]), path([a, b])))

# 0/5 - anchor dots at the exact page corners (raw, bbox handles)
dots_bottom = [(rr, PH - rr), (PW - rr, PH - rr)]
dots_top = [(rr, rr), (PW - rr, rr)]
dot = lambda x, y: f'    <path d="M {x:.3f} {y:.3f} h 0"/>'

# assemble bottom -> top (larger y first; SVG y grows downward)
body = [dot(*d) for d in dots_bottom]
body += [s for _, s in sorted(segs, key=lambda t: -t[0])]
body += [dot(*d) for d in dots_top]

svg = f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
     width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1">
  <sodipodi:namedview inkscape:document-units="mm"/>
  <!-- A4 alignment sheet for the 4-quadrant plot series. Frame 3 mm inside the
       page; quadrant ticks + 5 crosses (page centre + 4 quadrant centres);
       1 mm tick gauges on all edges (RAW, for reading machine offset: count
       ticks from paper edge to the LONG tick = offset in mm; MEDIUM tick = 5 mm).
       Calibration: identity (absolute positioning via auto-home). Plot order bottom -> top.
       Pen {PEN} mm (Sakura Micron 06). -->
  <g inkscape:groupmode="layer" inkscape:label="alignment"
     style="fill:none;stroke:#000000;stroke-width:{PEN};stroke-linecap:round;stroke-linejoin:round">
{chr(10).join(body)}
  </g>
</svg>
'''
ROOT = Path(__file__).resolve().parent.parent
out = ROOT / "A4 x4 plotter" / "A4_alignment_quad.svg"
out.parent.mkdir(exist_ok=True)
out.write_text(svg)
print("wrote", out)

# preview
s6 = 6
pv = Image.new("RGB", (int(PW * s6), int(PH * s6)), "white")
dr = ImageDraw.Draw(pv)
import re
for d in re.findall(r'd="([^"]+)"', svg):
    pts = [(float(a) * s6, float(b) * s6) for a, b in re.findall(r'([\d.-]+) ([\d.-]+)', d)]
    if len(pts) == 1:
        x, y = pts[0]; dr.ellipse([x - 2, y - 2, x + 2, y + 2], fill="black")
    else:
        dr.line(pts, fill="black", width=3)
pv.save(out.with_suffix(".png"))
print("preview written")
