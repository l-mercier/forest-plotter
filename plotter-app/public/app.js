// Forest Plotter studio — client. Dither + preview + SVG export in the browser;
// the server only supplies grid-level satellite fractions.
'use strict';
const GREEN = '#98BD3D', PINK = '#FF2A6E';
const PAGE_W = 210, PAGE_H = 297;
const PRESETS = {
  a4: { cardW: 210, cardH: 297, copies: [[0, 0]], tag: '_A4' },
  a6: { cardW: 105, cardH: 148, copies: [[0, 0]], tag: '_A6_topleft' },
  a4x4: { cardW: 105, cardH: 148.5, copies: [[0, 0], [105, 0], [0, 148.5], [105, 148.5]], tag: '_A4x4' },
};
const $ = (id) => document.getElementById(id);
let grid = null;      // last /api/grid response (decoded)
let cls = null;       // dithered classes Int8Array ny*nx
let counts = { g: 0, p: 0 };
let forests = {};

const b64ToU8 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function params() {
  const preset = PRESETS[$('preset').value];
  return {
    forest: $('forest').value, preset,
    pen: +$('pen').value, pitch: +$('pitch').value, dash: +$('dash').value,
    margin: +$('margin').value, block: +$('block').value, start: $('start').value,
    anchors: $('anchors').value === '1',
    layersMode: $('layersMode').value,
    cal: { ax: +$('calAX').value, bx: +$('calBX').value, ay: +$('calAY').value, by: +$('calBY').value },
  };
}

// ---------- dither (port of the Python Floyd-Steinberg, serpentine, 3 classes) ----------
function dither(fG, fP, nx, ny, block) {
  const bx = Math.ceil(nx / block), by = Math.ceil(ny / block);
  const F = new Float64Array(bx * by * 3);
  for (let r = 0; r < by; r++) for (let c = 0; c < bx; c++) {
    let g = 0, p = 0, n = 0;
    for (let dr = 0; dr < block; dr++) for (let dc = 0; dc < block; dc++) {
      const rr = r * block + dr, cc = c * block + dc;
      if (rr < ny && cc < nx) { g += fG[rr * nx + cc] / 255; p += fP[rr * nx + cc] / 255; n++; }
    }
    g /= n; p /= n;
    const o = (r * bx + c) * 3;
    F[o] = Math.max(0, 1 - g - p); F[o + 1] = g; F[o + 2] = p;
  }
  const cb = new Int8Array(bx * by);
  for (let r = 0; r < by; r++) {
    const ltr = r % 2 === 0, d = ltr ? 1 : -1;
    for (let i = 0; i < bx; i++) {
      const c = ltr ? i : bx - 1 - i, o = (r * bx + c) * 3;
      let k = 0;
      if (F[o + 1] > F[o + k]) k = 1;
      if (F[o + 2] > F[o + k]) k = 2;
      cb[r * bx + c] = k;
      const err = [F[o], F[o + 1], F[o + 2]]; err[k] -= 1;
      const spread = (cc, rr, w) => {
        if (cc < 0 || cc >= bx || rr >= by) return;
        const q = (rr * bx + cc) * 3;
        F[q] += err[0] * w; F[q + 1] += err[1] * w; F[q + 2] += err[2] * w;
      };
      spread(c + d, r, 7 / 16);
      spread(c - d, r + 1, 3 / 16); spread(c, r + 1, 5 / 16); spread(c + d, r + 1, 1 / 16);
    }
  }
  const out = new Int8Array(nx * ny);
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++)
    out[r * nx + c] = cb[Math.floor(r / block) * bx + Math.floor(c / block)];
  return out;
}

// ---------- preview ----------
function draw() {
  if (!grid || !cls) return;
  const p = params();
  const s = +$('zoom').value;
  $('zoomVal').textContent = s.toFixed(1) + ' px/mm';
  const cv = $('page');
  const dpr = window.devicePixelRatio || 1;
  cv.width = PAGE_W * s * dpr; cv.height = PAGE_H * s * dpr;
  cv.style.width = PAGE_W * s + 'px'; cv.style.height = PAGE_H * s + 'px';
  const ctx = cv.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PAGE_W * s, PAGE_H * s);
  // copy outlines (screen only)
  ctx.strokeStyle = '#eee'; ctx.lineWidth = 1;
  for (const [ox, oy] of p.preset.copies)
    ctx.strokeRect(ox * s, oy * s, p.preset.cardW * s, p.preset.cardH * s);

  const { nx, ny, px, py, x0, y0 } = grid;
  const rad = p.pen / 2 * s;
  const T = (x, y) => [(x - p.cal.bx) / p.cal.ax, (y - p.cal.by) / p.cal.ay];
  for (const [val, col] of [[1, GREEN], [2, PINK]]) {
    if (p.layersMode === 'ghost' && val === 1) continue;
    if (p.layersMode === 'forest' && val === 2) continue;
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
      if (cls[r * nx + c] !== val) continue;
      const [tx, ty] = T(x0 + c * px, y0 + r * py);
      for (const [ox, oy] of p.preset.copies) {
        const X = (ox + tx) * s, Y = (oy + ty) * s;
        ctx.moveTo(X + rad, Y);
        ctx.arc(X, Y, rad, 0, 7);
      }
    }
    ctx.fill();
  }
}

function updateStats() {
  if (!grid) return;
  const p = params();
  const nQ = p.preset.copies.length;
  const gq = p.layersMode === 'ghost' ? 0 : counts.g;
  const pq = p.layersMode === 'forest' ? 0 : counts.p;
  const tot = (gq + pq) * nQ;
  const hrs = tot / 2.5 / 3600;
  const m = grid.meta;
  $('stats').innerHTML =
    `grille <b>${grid.nx} × ${grid.ny}</b> par plot · 1 point ≈ <b>${m.cellKm} km</b> · échelle ~1:${m.scaleDen.toLocaleString('fr')}` +
    `<br>par plot : <b class="g">${gq.toLocaleString('fr')} verts</b> + <b class="p">${pq.toLocaleString('fr')} roses</b>${p.layersMode !== 'both' ? ' (mode ' + (p.layersMode === 'ghost' ? 'ghost' : 'forêt seule') + ')' : ''}` +
    (nQ > 1 ? ` · feuille ×${nQ} : <b>${tot.toLocaleString('fr')}</b> points` : '') +
    `<br>traçage estimé : <b>${hrs < 1 ? Math.round(hrs * 60) + ' min' : hrs.toFixed(1) + ' h'}</b> (à 2,5 pts/s)` +
    `<br><span style="color:#999">lon ${m.lonW.toFixed(2)}…${m.lonE.toFixed(2)} · lat ${m.latS.toFixed(2)}…${m.latN.toFixed(2)} · ${m.groundW}×${m.groundH} km</span>`;
}

// ---------- data flow ----------
let fetchTimer = null, lastQuery = '', fetchSeq = 0;
function clearPage(msg) {
  grid = null; cls = null;
  const cv = $('page'), ctx = cv.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  if (msg) {
    ctx.fillStyle = '#999'; ctx.font = (cv.width / 30) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(msg, cv.width / 2, cv.height / 3);
  }
  $('stats').textContent = '—';
}
async function refresh(immediate) {
  clearTimeout(fetchTimer);
  fetchTimer = setTimeout(async () => {
    const p = params();
    const q = new URLSearchParams({
      forest: p.forest, cardW: p.preset.cardW, cardH: p.preset.cardH,
      margin: p.margin, pen: p.pen, pitch: p.pitch, dash: p.dash,
    }).toString();
    const redither = () => {
      const fG = b64ToU8(grid.green64), fP = b64ToU8(grid.pink64);
      cls = dither(fG, fP, grid.nx, grid.ny, p.block);
      counts = { g: 0, p: 0 };
      for (let i = 0; i < cls.length; i++) { if (cls[i] === 1) counts.g++; else if (cls[i] === 2) counts.p++; }
      draw(); updateStats();
    };
    if (q === lastQuery && grid) { redither(); return; }
    $('status').textContent = '';
    const seq = ++fetchSeq;
    const res = await fetch('/api/grid?' + q);
    if (seq !== fetchSeq) return;   // a newer request superseded this one
    if (res.status === 409) {
      clearPage('Données à télécharger pour cette forêt');
      $('status').textContent = 'Données absentes pour cette forêt — clique « Télécharger les données satellite ».';
      $('dlBtn').style.display = 'block';
      return;
    }
    if (!res.ok) { $('status').textContent = 'Erreur serveur.'; return; }
    const g = await res.json();
    if (seq !== fetchSeq) return;
    grid = { ...g, green64: g.green, pink64: g.pink };
    lastQuery = q;
    $('dlBtn').style.display = 'none';
    redither();
  }, immediate ? 0 : 120);
}

// ---------- SVG export (port of make_plotter_a4.py output) ----------
function buildSVG() {
  const p = params();
  const { nx, ny, px, py, x0, y0 } = grid;
  const m = grid.meta;
  const T = (x, y) => [(x - p.cal.bx) / p.cal.ax, (y - p.cal.by) / p.cal.ay];
  // bands: copies grouped by vertical offset; bottom first unless start=top
  const bands = {};
  for (const [ox, oy] of p.preset.copies) (bands[oy] = bands[oy] || []).push(ox);
  const bandList = Object.entries(bands).map(([oy, oxs]) => [parseFloat(oy), oxs.sort((a, b) => a - b)])
    .sort((a, b) => p.start === 'bottom' ? b[0] - a[0] : a[0] - b[0]);
  const rowOrder = [];
  if (p.start === 'bottom') for (let r = ny - 1; r >= 0; r--) rowOrder.push(r);
  else for (let r = 0; r < ny; r++) rowOrder.push(r);

  const rr = p.pen / 2;
  const anchorsFor = (ox, oy) => [
    [ox + rr, oy + p.preset.cardH - rr], [ox + p.preset.cardW - rr, oy + p.preset.cardH - rr],
    [ox + rr, oy + rr], [ox + p.preset.cardW - rr, oy + rr]];
  const dot = ([x, y]) => `    <path d="M ${x.toFixed(3)} ${y.toFixed(3)} h 0"/>`;

  function layerPaths(val) {
    const parts = []; let k = 0;
    for (const [oy, oxs] of bandList) {
      for (const r of rowOrder) {
        const xs = [];
        for (const ox of oxs) for (let c = 0; c < nx; c++) {
          if (cls[r * nx + c] === val) xs.push(ox + T(x0 + c * px, 0)[0]);
        }
        if (!xs.length) continue;
        if (k % 2 === 1) xs.reverse();
        k++;
        const yd = oy + T(0, y0 + r * py)[1];
        parts.push('    <path d="' + xs.map((x) => `M ${(x - p.dash / 2).toFixed(3)} ${yd.toFixed(3)} h ${p.dash}`).join(' ') + '"/>');
      }
    }
    return parts.join('\n');
  }
  const aFirst = [], aLast = [];
  if (p.anchors) for (const [ox, oy] of p.preset.copies) {
    const an = anchorsFor(ox, oy);
    const bottomFirst = p.start === 'bottom';
    (bottomFirst ? an.slice(0, 2) : an.slice(2)).forEach((a) => aFirst.push(dot(a)));
    (bottomFirst ? an.slice(2) : an.slice(0, 2)).forEach((a) => aLast.push(dot(a)));
  }
  const hideVal = p.layersMode === 'ghost' ? 1 : p.layersMode === 'forest' ? 2 : 0;
  const layer = (label, color, val) =>
    `  <g inkscape:groupmode="layer" inkscape:label="${label}"\n` +
    `     style="${val === hideVal ? 'display:none;' : ''}fill:none;stroke:${color};stroke-width:${p.pen};stroke-linecap:round">\n` +
    aFirst.join('\n') + (aFirst.length ? '\n' : '') + layerPaths(val) +
    (aLast.length ? '\n' + aLast.join('\n') : '') + '\n  </g>';

  const nQ = p.preset.copies.length;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
     width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1">
  <sodipodi:namedview inkscape:document-units="mm"/>
  <!-- ${m.forestName}: tree cover 2000 (green) + loss 2001-2025 (pink), GFW 30% threshold.
       ${nQ > 1 ? nQ + ' copies, ' : ''}true-proportion crop, pitch ${p.pitch} mm, pen ${p.pen} mm, margin ${p.margin} mm.
       lon ${m.lonW.toFixed(3)}..${m.lonE.toFixed(3)}, lat ${m.latS.toFixed(3)}..${m.latN.toFixed(3)}
       SCALE ~1:${m.scaleDen.toLocaleString('en')} - 1 dot = ~${m.cellKm} km ground.
       True-area dither block ${p.block}. Marks ordered ${p.start === 'bottom' ? 'bottom -> top' : 'top -> bottom'}, serpentine.
       Calibration ax=${p.cal.ax} bx=${p.cal.bx} ay=${p.cal.ay} by=${p.cal.by}. Generated by plotter-app. -->
${layer(`1 Forest (green) - ${counts.g} px`, GREEN, 1)}
${layer(`2 Loss (pink) - ${counts.p} px`, PINK, 2)}
</svg>
`;
}

// ---------- alignment sheet (port of make_calibration_a4quad.py) ----------
function buildAlignSVG() {
  const p = params();
  const T = (x, y) => [(x - p.cal.bx) / p.cal.ax, (y - p.cal.by) / p.cal.ay];
  const M = 3, CROSS = 8, TK = 6, rr = p.pen / 2;
  const segs = []; // [sortY, pts]
  const L = (pts) => '    <path d="M ' + pts.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join(' L ') + '"/>';
  const tl = (pts) => pts.map(([x, y]) => T(x, y));
  segs.push([PAGE_H, L(tl([[M, PAGE_H - M], [PAGE_W - M, PAGE_H - M], [PAGE_W - M, M], [M, M], [M, PAGE_H - M]]))]);
  if (p.preset.copies.length > 1) {
    const qx = PAGE_W / 2, qy = PAGE_H / 2;
    segs.push([PAGE_H, L(tl([[qx, PAGE_H - M], [qx, PAGE_H - M - TK]]))]);
    segs.push([qy + TK, L(tl([[M, qy], [M + TK, qy]]))]);
    segs.push([qy + TK, L(tl([[PAGE_W - M, qy], [PAGE_W - M - TK, qy]]))]);
    segs.push([M + TK, L(tl([[qx, M], [qx, M + TK]]))]);
    for (const cx of [PAGE_W / 4, 3 * PAGE_W / 4, qx]) for (const cy of cx === qx ? [qy] : [PAGE_H / 4, 3 * PAGE_H / 4]) {
      segs.push([cy, L(tl([[cx - CROSS / 2, cy], [cx + CROSS / 2, cy]]))]);
      segs.push([cy, L(tl([[cx, cy - CROSS / 2], [cx, cy + CROSS / 2]]))]);
    }
  } else {
    const cx = PAGE_W / 2, cy = PAGE_H / 2;
    segs.push([cy, L(tl([[cx - CROSS / 2, cy], [cx + CROSS / 2, cy]]))]);
    segs.push([cy, L(tl([[cx, cy - CROSS / 2], [cx, cy + CROSS / 2]]))]);
  }
  // raw gauges
  for (const e of ['L', 'R', 'T', 'B']) {
    for (let k = 0; k <= 10; k++) {
      const len = k === 0 ? 10 : (k === 5 ? 6 : 3);
      const q = Math.max(k, rr);
      let a, b;
      if (e === 'L') { a = [q, PAGE_H / 2 - 20 - len / 2]; b = [q, PAGE_H / 2 - 20 + len / 2]; }
      else if (e === 'R') { a = [PAGE_W - q, PAGE_H / 2 - 20 - len / 2]; b = [PAGE_W - q, PAGE_H / 2 - 20 + len / 2]; }
      else if (e === 'T') { a = [PAGE_W / 2 - 20 - len / 2, q]; b = [PAGE_W / 2 - 20 + len / 2, q]; }
      else { a = [PAGE_W / 2 - 20 - len / 2, PAGE_H - q]; b = [PAGE_W / 2 - 20 + len / 2, PAGE_H - q]; }
      segs.push([Math.max(a[1], b[1]), L([a, b])]);
    }
  }
  const dots = [[rr, PAGE_H - rr], [PAGE_W - rr, PAGE_H - rr], [rr, rr], [PAGE_W - rr, rr]];
  const body = [
    ...dots.slice(0, 2).map(([x, y]) => `    <path d="M ${x} ${y} h 0"/>`),
    ...segs.sort((a, b) => b[0] - a[0]).map((s) => s[1]),
    ...dots.slice(2).map(([x, y]) => `    <path d="M ${x} ${y} h 0"/>`),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
     width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1">
  <sodipodi:namedview inkscape:document-units="mm"/>
  <!-- A4 alignment sheet. Frame 3 mm; gauges raw (1 mm pitch, long tick = page edge,
       medium = 5 mm); calibration ax=${p.cal.ax} bx=${p.cal.bx} ay=${p.cal.ay} by=${p.cal.by}. -->
  <g inkscape:groupmode="layer" inkscape:label="alignment"
     style="fill:none;stroke:#000000;stroke-width:${p.pen};stroke-linecap:round;stroke-linejoin:round">
${body.join('\n')}
  </g>
</svg>
`;
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  a.download = name; a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- wiring ----------
let PREFS = {};
let prefsTimer = null;
function savePrefs() {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => fetch('/api/prefs', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(PREFS) }), 300);
}

async function init() {
  try { PREFS = await (await fetch('/api/prefs')).json(); } catch { PREFS = {}; }
  // one-time migration from this browser's old localStorage
  try {
    if (!PREFS.pens && localStorage.getItem('forestPens')) PREFS.pens = JSON.parse(localStorage.getItem('forestPens'));
    if (!PREFS.fields && localStorage.getItem('forestCal')) PREFS.fields = JSON.parse(localStorage.getItem('forestCal'));
    if (!PREFS.penSel && localStorage.getItem('forestPenSel')) PREFS.penSel = localStorage.getItem('forestPenSel');
  } catch {}
  forests = await (await fetch('/api/forests')).json();
  const sel = $('forest');
  for (const [k, f] of Object.entries(forests)) {
    const o = document.createElement('option');
    o.value = k; o.textContent = f.label + (f.cached ? '' : ' — données à télécharger');
    sel.appendChild(o);
  }
  sel.value = 'tongass';
  for (const id of ['forest', 'preset', 'pen', 'margin', 'dash', 'block', 'start', 'anchors', 'layersMode', 'calAX', 'calBX', 'calAY', 'calBY'])
    $(id).addEventListener('change', () => refresh(true));
  $('pitch').addEventListener('input', () => { $('pitchVal').textContent = (+$('pitch').value).toFixed(2); refresh(); });
  $('zoom').addEventListener('input', draw);
  $('exportBtn').addEventListener('click', () => {
    if (!cls) return;
    const p = params();
    const f = forests[p.forest];
    const name = `${f.name}_plotter${p.preset.tag}_margin${p.margin}mm_pen${p.pen}` +
      (p.pitch !== p.pen ? `_pitch${p.pitch}` : '') + `_true-area` + (p.block > 1 ? `_block${p.block}` : '') +
      (p.layersMode === 'ghost' ? '_GHOST' : p.layersMode === 'forest' ? '_FORET' : '') + `.svg`;
    download(name, buildSVG());
  });
  $('alignBtn').addEventListener('click', () => download('A4_alignment.svg', buildAlignSVG()));
  $('dlBtn').addEventListener('click', async () => {
    const key = $('forest').value;
    await fetch('/api/download?forest=' + key, { method: 'POST' });
    $('dlBtn').disabled = true;
    const poll = setInterval(async () => {
      const j = await (await fetch('/api/job?forest=' + key)).json();
      $('status').textContent = j.done ? (j.error || 'Téléchargement terminé.') : `Téléchargement… rangée ${j.row}/${j.rows}`;
      if (j.done) { clearInterval(poll); $('dlBtn').disabled = false; $('dlBtn').style.display = 'none'; lastQuery = ''; refresh(true); }
    }, 2000);
  });
  // ---- direct plotting ----
  const plotOpts = () => ({
    speed_pendown: +$('spDown').value, speed_penup: +$('spUp').value,
    pen_pos_up: +$('penUp').value, pen_pos_down: +$('penDown').value,
  });
  async function plot(layer) {
    const file = $('plotSource').value;
    let what, body;
    if (file) {
      what = `« ${file} »`;
      body = { file, layer, opts: plotOpts() };
    } else {
      if (!cls) return;
      const pp = params();
      const cg = pp.layersMode === 'ghost' ? 0 : counts.g, cp = pp.layersMode === 'forest' ? 0 : counts.p;
      const nDots = layer === 1 ? cg : layer === 2 ? cp : cg + cp;
      const nQ = params().preset.copies.length;
      what = `le rendu actuel — ~${(nDots * nQ).toLocaleString('fr')} points`;
      body = { svg: buildSVG(), layer, opts: plotOpts() };
    }
    if (!confirm(`Tracer ${layer === 'all' ? 'les 2 calques' : 'calque ' + layer} de ${what}.\nLa machine démarre immédiatement. Stylo et papier prêts ?`)) return;
    $('plotStatus').textContent = '⏳ Envoi…';
    const r = await (await fetch('/api/plot', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body) })).json();
    if (r.error) $('plotStatus').textContent = r.error === 'plot_running' ? 'Un traçage est déjà en cours.' : r.error;
    pollPlot();
  }
  (async () => {
    try {
      const files = await (await fetch('/api/svgfiles')).json();
      for (const f of files) {
        const o = document.createElement('option');
        o.value = f.name; o.textContent = `${f.name} (${f.mb} Mo)`;
        $('plotSource').appendChild(o);
      }
    } catch {}
  })();
  $('plot1Btn').onclick = () => plot(1);
  $('plot2Btn').onclick = () => plot(2);
  $('plotAllBtn').onclick = () => plot('all');
  $('plotAlignBtn').onclick = async () => {
    if (!confirm('Tracer la feuille d\'alignement A4 (cadre 3 mm, croix, jauges) ?\nLa machine démarre immédiatement. Papier A4 vierge en place ?')) return;
    $('plotStatus').textContent = '⏳ Feuille d\'alignement envoyée…';
    const r = await (await fetch('/api/plot', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ svg: buildAlignSVG(), layer: 'all', opts: plotOpts() }) })).json();
    if (r.error) $('plotStatus').textContent = r.error === 'plot_running' ? 'Un traçage est déjà en cours.' : r.error;
    pollPlot();
  };
  $('stopBtn').onclick = async () => { await fetch('/api/plot/stop', { method: 'POST' }); };
  // the driver's "toggle" is broken in this fork; raise_pen / lower_pen work
  const penMove = (type) => async () => {
    $('plotStatus').textContent = '⏳ Commande stylo envoyée…';
    await fetch('/api/plot/manual', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ args: ['--mode=setup', '--setup_type=' + type,
        '--pen_pos_up=' + $('penUp').value, '--pen_pos_down=' + $('penDown').value] }) });
    pollPlot();
  };
  $('penUpBtn').onclick = penMove('raise_pen');
  $('penDownBtn').onclick = penMove('lower_pen');
  $('homeBtn').onclick = async () => {
    $('plotStatus').textContent = '⏳ Auto home envoyé (la machine réagit après ~5–10 s)…';
    await fetch('/api/plot/manual', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ args: ['--mode=manual', '--manual_cmd=machine_origin'] }) });
    pollPlot();
  };
  // ---- calibration wizard ----
  function buildMireSVG() {
    // frame (calibrated) + raw edge gauges only - fast plot
    const p = params();
    const T = (x, y) => [(x - p.cal.bx) / p.cal.ax, (y - p.cal.by) / p.cal.ay];
    const M = 3, rr = p.pen / 2;
    const L = (pts) => '    <path d="M ' + pts.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join(' L ') + '"/>';
    const body = [L([[M, PAGE_H - M], [PAGE_W - M, PAGE_H - M], [PAGE_W - M, M], [M, M], [M, PAGE_H - M]].map(([x, y]) => T(x, y)))];
    for (const e of ['L', 'R', 'T', 'B']) for (let k = 0; k <= 10; k++) {
      const len = k === 0 ? 10 : (k === 5 ? 6 : 3);
      const q = Math.max(k, rr);
      let a, b;
      if (e === 'L') { a = [q, PAGE_H / 2 - 20 - len / 2]; b = [q, PAGE_H / 2 - 20 + len / 2]; }
      else if (e === 'R') { a = [PAGE_W - q, PAGE_H / 2 - 20 - len / 2]; b = [PAGE_W - q, PAGE_H / 2 - 20 + len / 2]; }
      else if (e === 'T') { a = [PAGE_W / 2 - 20 - len / 2, q]; b = [PAGE_W / 2 - 20 + len / 2, q]; }
      else { a = [PAGE_W / 2 - 20 - len / 2, PAGE_H - q]; b = [PAGE_W / 2 - 20 + len / 2, PAGE_H - q]; }
      body.push(L([a, b]));
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1">
  <g inkscape:groupmode="layer" inkscape:label="mire"
     style="fill:none;stroke:#000;stroke-width:${p.pen};stroke-linecap:round;stroke-linejoin:round">
${body.join('\n')}
  </g>
</svg>
`;
  }
  $('plotMireBtn').onclick = async () => {
    if (!confirm('Tracer la mire de calibration ?\nFeuille A4 en place, auto home fait ?')) return;
    $('plotStatus').textContent = '⏳ Mire envoyée…';
    await fetch('/api/plot', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ svg: buildMireSVG(), layer: 'all', opts: plotOpts() }) });
    pollPlot();
  };
  $('applyCalBtn').onclick = () => {
    const v = (id) => $(id).value === '' ? null : +$(id).value;
    const dL = v('mireL'), dR = v('mireR'), dT = v('mireT'), dB = v('mireB');
    // gauges are RAW: long tick drawn at ~0 from the edge; landed = A*drawn + B
    if (dL != null && dR != null) {
      const ax = (PAGE_W - dR - dL) / (PAGE_W - 0.35);
      $('calAX').value = ax.toFixed(4); $('calBX').value = dL.toFixed(2);
    } else if (dL != null) { $('calAX').value = 1; $('calBX').value = dL.toFixed(2); }
    if (dT != null && dB != null) {
      const ay = (PAGE_H - dB - dT) / (PAGE_H - 0.35);
      $('calAY').value = ay.toFixed(4); $('calBY').value = dT.toFixed(2);
    } else if (dT != null) { $('calAY').value = 1; $('calBY').value = dT.toFixed(2); }
    saveCal();
    $('calResult').textContent = `Appliqué : AX=${$('calAX').value} BX=${$('calBX').value} · AY=${$('calAY').value} BY=${$('calBY').value}. ` +
      'Tous les tracés sont maintenant corrigés. Retrace la mire pour vérifier (grandes graduations sur les bords, cadre à 3 mm). ' +
      'Pense à 💾 le preset stylo pour y attacher cette calibration.';
    refresh(true);
  };
  // ---- pen presets: width + dash + machine settings per physical pen ----
  // includes the machine calibration: each pen sits differently in the clamp,
  // so its offsets are part of the pen. Builtin presets carry no calibration
  // (fields left untouched when absent); saved presets capture yours.
  const PEN_FIELDS = ['pen', 'dash', 'pitch', 'spDown', 'spUp', 'penUp', 'penDown',
                      'calAX', 'calBX', 'calAY', 'calBY'];
  // pitch: pointillist default = 2x the pen width
  const BUILTIN_PENS = {
    'Sakura 06 — 0.35': { pen: 0.35, dash: 0.10, pitch: 0.7, spDown: 2000, spUp: 8000, penUp: 0.5, penDown: 5 },
    'Sakura Micron 005 — 0.20': { pen: 0.20, dash: 0.05, pitch: 0.5, spDown: 1500, spUp: 8000, penUp: 0.5, penDown: 5 },
    'Fineliner 0.05': { pen: 0.05, dash: 0.05, pitch: 0.3, spDown: 1000, spUp: 8000, penUp: 0.5, penDown: 4.5 },
    'Gel 0.7': { pen: 0.7, dash: 0.20, pitch: 1.4, spDown: 2500, spUp: 8000, penUp: 0.5, penDown: 5.5 },
  };
  const customPens = () => PREFS.pens || {};
  function fillPenSelect(selected) {
    const sel = $('penPreset'); sel.innerHTML = '';
    const add = (name, tag) => { const o = document.createElement('option'); o.value = name; o.textContent = name + (tag || ''); sel.appendChild(o); };
    add('', ''); sel.options[0].textContent = '— réglages manuels —';
    for (const n of Object.keys(BUILTIN_PENS)) add(n);
    for (const n of Object.keys(customPens())) add(n, ' ★');
    sel.value = selected || PREFS.penSel || '';
    if (sel.selectedIndex < 0) sel.value = '';
  }
  function applyPen(name) {
    const p = BUILTIN_PENS[name] || customPens()[name];
    if (!p) return;
    for (const k of PEN_FIELDS) if (p[k] !== undefined) $(k).value = p[k];
    $('pitchVal').textContent = (+$('pitch').value).toFixed(2);
    saveCal(); refresh(true);
  }
  $('penPreset').addEventListener('change', () => {
    PREFS.penSel = $('penPreset').value; savePrefs();
    applyPen($('penPreset').value);
  });
  $('savePenBtn').onclick = () => {
    const cur = $('penPreset').value;
    const o = customPens();
    const store = (name) => {
      o[name] = Object.fromEntries(PEN_FIELDS.map((k) => [k, +$(k).value]));
      PREFS.pens = o; PREFS.penSel = name; savePrefs();
      fillPenSelect(name);
    };
    // a custom preset is selected: one click = update it, no typing
    if (cur && o[cur]) {
      if (confirm(`Mettre à jour le preset « ${cur} » avec les réglages actuels ?\n(Annuler = enregistrer sous un nouveau nom)`)) { store(cur); return; }
    }
    let name = prompt('Nom du preset stylo :', cur && !BUILTIN_PENS[cur] && !o[cur] ? cur : 'Mon stylo ' + $('pen').value);
    while (name) {
      name = name.trim();
      if (!name) return;
      if (BUILTIN_PENS[name]) {
        name = prompt(`« ${name} » est un preset intégré, non modifiable.\nChoisis un autre nom :`, name + ' ★');
        continue;
      }
      if (o[name] && !confirm(`Le preset « ${name} » existe déjà.\n\nOK = écraser avec les réglages actuels\nAnnuler = choisir un autre nom`)) {
        name = prompt('Nouveau nom du preset :', name + ' 2');
        continue;
      }
      store(name);
      return;
    }
  };
  $('delPenBtn').onclick = () => {
    const name = $('penPreset').value;
    if (!name) return;
    if (BUILTIN_PENS[name]) { alert('Preset intégré — non supprimable.'); return; }
    if (!confirm(`Supprimer le preset « ${name} » ?`)) return;
    const o = customPens(); delete o[name];
    PREFS.pens = o; PREFS.penSel = ''; savePrefs();
    fillPenSelect('');
  };
  fillPenSelect();
  // manual edits keep the preset selected (it stays the base to update with one
  // click on the save button); a builtin being non-editable, deviating from one
  // switches to "manuels" so its values stay truthful.
  for (const k of PEN_FIELDS) $(k).addEventListener('input', () => {
    const cur = $('penPreset').value;
    if (BUILTIN_PENS[cur] && +$(k).value !== +BUILTIN_PENS[cur][k]) {
      $('penPreset').value = ''; PREFS.penSel = ''; savePrefs();
    }
  });

  const CAL_KEYS = ['calAX', 'calBX', 'calAY', 'calBY', 'spDown', 'spUp', 'penUp', 'penDown', 'pen', 'dash'];
  function saveCal() { const o = {}; for (const k of CAL_KEYS) o[k] = $(k).value; PREFS.fields = o; savePrefs(); }
  try { const o = PREFS.fields || {};
    for (const k of CAL_KEYS) if (o[k] !== undefined) $(k).value = o[k]; } catch {}
  for (const k of CAL_KEYS) $(k).addEventListener('change', saveCal);

  let pollTimer = null;
  async function pollPlot() {
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      const st = await (await fetch('/api/plot/status')).json();
      if (!st.running && st.exit === null && !st.label) { $('plotStatus').textContent = ''; clearInterval(pollTimer); return; }
      const t = st.elapsed >= 60 ? Math.floor(st.elapsed / 60) + ' min ' + st.elapsed % 60 + ' s' : st.elapsed + ' s';
      $('plotStatus').textContent = st.running
        ? `⏳ Traçage (${st.label}) — ${t}\n${(st.log || []).slice(-2).join('\n')}`
        : `✔ Terminé (${st.label}, ${t})${st.exit ? ' — code ' + st.exit : ''}\n${(st.log || []).slice(-2).join('\n')}`;
      if (!st.running) clearInterval(pollTimer);
    }, 1500);
  }
  pollPlot();
  refresh(true);
}
init();
