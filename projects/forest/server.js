// Project "forest" — server side. Everything specific to the Forest Metronome
// data lives here: GFW tile caches, forest catalogue, grid computation.
// Loaded by plotter-app/server.js, which supplies the generic parts
// (HTTP, pen presets, calibration, driver).
//
// Routes (mounted under /api/p/forest/):
//   GET  forests            catalogue + cache state
//   GET  grid?forest=…      satellite fractions averaged onto the plot grid
//   POST download?forest=…  fetch missing GFW tiles
//   GET  job?forest=…       download progress
'use strict';
const fs = require('fs');
const path = require('path');
const { readNpz } = require('./lib/npz');
const { buildMosaic } = require('./lib/gfw');

const DATA = path.join(__dirname, 'data');           // tile caches
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

// ---- forest configs (ported from scripts/make_plotter_a4.py) ----
const FORESTS = {
  tongass: {
    label: 'Alaskan Tongass Oceanic Forest (+ Great Bear)',
    name: 'Alaskan Tongass Oceanic Forest',
    z: 7, src_z: 10, xr: range(14, 20), yr: range(36, 45),
    crop_x: 20, crop_y: 358, crop_w: 2731,
    npz: 'tongass_mosaic_cache_src10.npz',
  },
  colombian_amazon: {
    label: 'Colombian Amazon',
    name: 'Colombian Amazon',
    z: 8, src_z: 11, xr: range(72, 80), yr: range(123, 133),
    crop_x: 420, crop_y: 394, crop_w: 2912,
    npz: 'colamazon_mosaic_cache_src11.npz',
  },
  carpathians: {
    label: 'Carpathians (données z8 — surestime la perte)',
    name: 'Ancient and Primeval Forests of the Carpathians',
    z: 8, src_z: 11, xr: range(142, 148), yr: range(86, 93),
    crop_x: 100, crop_y: null, crop_w: null,
    npz: 'carp_mosaic_cache.npz', npzLegacy: true, // keys loss/tcd, binary z8
  },
};

// generated catalogue (gen_forests.js): remaining land forests, data downloaded on demand
try {
  const extra = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'forests_extra.json')));
  for (const [k, c] of Object.entries(extra)) {
    if (FORESTS[k]) continue;
    FORESTS[k] = { ...c, xr: range(c.xr[0], c.xr[1]), yr: range(c.yr[0], c.yr[1]) };
  }
} catch (e) { console.error('forests_extra.json:', e.message); }

// ---- mosaic loading (RAM cache) ----
const mosaics = {}; // key -> {w,h,loss,green} fractions 0..255
function cacheBase(key) { const c = FORESTS[key]; return path.join(DATA, `${key}_src${c.src_z}_js`); }

function loadMosaic(key) {
  if (mosaics[key]) return mosaics[key];
  const cfg = FORESTS[key];
  // 1 - JS-built cache
  const base = cacheBase(key);
  if (fs.existsSync(base + '.json')) {
    const meta = JSON.parse(fs.readFileSync(base + '.json'));
    if (meta.complete) {
      mosaics[key] = { w: meta.w, h: meta.h,
        loss: new Uint8Array(fs.readFileSync(base + '.loss.bin')),
        green: new Uint8Array(fs.readFileSync(base + '.green.bin')) };
      return mosaics[key];
    }
  }
  // 2 - legacy Python npz cache
  const npzPath = cfg.npz ? path.join(DATA, cfg.npz) : null;
  if (npzPath && fs.existsSync(npzPath)) {
    const d = readNpz(fs.readFileSync(npzPath));
    let loss, green;
    const h = d.loss.shape[0], w = d.loss.shape[1];
    if (cfg.npzLegacy) { // binary alpha masks loss/tcd -> inflated fractions
      loss = new Uint8Array(w * h); green = new Uint8Array(w * h);
      const L = d.loss.data, T = (d.tcd || d.green).data;
      for (let i = 0; i < w * h; i++) {
        if (L[i] > 0) loss[i] = 255; else if (T[i] > 0) green[i] = 255;
      }
    } else { loss = d.loss.data; green = d.green.data; }
    mosaics[key] = { w, h, loss, green };
    return mosaics[key];
  }
  return null;
}

// ---- geometry (exact port of make_plotter_a4.py) ----
function computeGrid(key, q) {
  const cfg = FORESTS[key];
  const m = loadMosaic(key);
  if (!m) return { error: 'no_cache' };
  const pen = q.pen, pitch = q.pitch, dash = q.dash, margin = q.margin;
  const CARD_W = q.cardW, CARD_H = q.cardH;
  const DRAW_W = CARD_W - 2 * margin, DRAW_H = CARD_H - 2 * margin;
  const INK_X = pen + dash, INK_Y = pen;
  const NX = Math.max(2, Math.floor((DRAW_W - INK_X) / pitch) + 1);
  const NY = Math.max(2, Math.floor((DRAW_H - INK_Y) / pitch) + 1);
  const PX = (DRAW_W - INK_X) / (NX - 1), PY = (DRAW_H - INK_Y) / (NY - 1);
  const X0 = margin + INK_X / 2, Y0 = margin + INK_Y / 2;
  const GRID_W = NX * PX, GRID_H = NY * PY;

  // true-proportion crop matching the grid aspect
  const HM = m.h, WM = m.w;
  let crop_x, crop_y, CW, H;
  const pageRatio = 210 / 297;
  if (cfg.crop_y == null) {
    crop_y = 0; H = HM;
    const CW_BLEED = Math.round(H * pageRatio);
    CW = Math.round(H * GRID_W / GRID_H);
    crop_x = cfg.crop_x + Math.floor((CW_BLEED - CW) / 2);
  } else {
    const CW_BLEED = cfg.crop_w;
    const CH_BLEED = Math.round(CW_BLEED / pageRatio);
    CW = Math.round(CW_BLEED * Math.min(1, (GRID_W / GRID_H) / pageRatio));
    H = Math.round(CW * GRID_H / GRID_W);
    crop_x = cfg.crop_x + Math.floor((CW_BLEED - CW) / 2);
    crop_y = cfg.crop_y + Math.floor((CH_BLEED - H) / 2);
  }
  // user reframing: zoom (1 = configured crop) + shift (dx, dy, in units of the default crop width)
  const CW0 = CW, cx0 = crop_x + CW / 2, cy0 = crop_y + H / 2;
  const zoomMin = Math.max(CW0 / WM, (CW0 * GRID_H / GRID_W) / HM);
  const zoom = Math.max(zoomMin, Math.min(16, q.zoom || 1));
  CW = Math.max(2, Math.round(CW0 / zoom));
  H = Math.max(2, Math.round(CW * GRID_H / GRID_W));
  crop_x = Math.max(0, Math.min(Math.round(cx0 + (q.dx || 0) * CW0 - CW / 2), WM - CW));
  crop_y = Math.max(0, Math.min(Math.round(cy0 + (q.dy || 0) * CW0 - H / 2), HM - H));
  const view = { zoom, zoomMin, dx: (crop_x + CW / 2 - cx0) / CW0, dy: (crop_y + H / 2 - cy0) / CW0 };

  // geo meta
  const n = 2 ** cfg.z;
  const px2lon = (px) => (cfg.xr[0] + px / 512) / n * 360 - 180;
  const py2lat = (py) => {
    const yt = (cfg.yr[0] + py / 512) / n;
    return Math.atan(Math.sinh(Math.PI * (1 - 2 * yt))) * 180 / Math.PI;
  };
  const latC = py2lat(crop_y + H / 2);
  const mpp = 156543.03392 * Math.cos(latC * Math.PI / 180) / (2 ** cfg.z) / 2;
  const scaleDen = CW * mpp * 1000 / GRID_W;
  const cellKm = mpp * (CW / NX) / 1000;

  // box-mean fractions onto NX x NY (area-weighted, fractional edges)
  const fG = new Uint8Array(NX * NY), fP = new Uint8Array(NX * NY);
  const { loss, green } = m;
  for (let r = 0; r < NY; r++) {
    const y0 = crop_y + r * H / NY, y1 = crop_y + (r + 1) * H / NY;
    const iy0 = Math.floor(y0), iy1 = Math.min(HM, Math.ceil(y1));
    for (let c = 0; c < NX; c++) {
      const x0 = crop_x + c * CW / NX, x1 = crop_x + (c + 1) * CW / NX;
      const ix0 = Math.floor(x0), ix1 = Math.min(WM, Math.ceil(x1));
      let sL = 0, sG = 0, area = 0;
      for (let y = iy0; y < iy1; y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        const row = y * WM;
        for (let x = ix0; x < ix1; x++) {
          const wx = Math.min(x + 1, x1) - Math.max(x, x0);
          const wgt = wx * wy;
          sL += loss[row + x] * wgt; sG += green[row + x] * wgt; area += wgt;
        }
      }
      fP[r * NX + c] = Math.round(sL / area);
      fG[r * NX + c] = Math.round(sG / area);
    }
  }
  return {
    nx: NX, ny: NY, px: PX, py: PY, x0: X0, y0: Y0,
    green: Buffer.from(fG).toString('base64'),
    pink: Buffer.from(fP).toString('base64'),
    meta: {
      lonW: px2lon(crop_x), lonE: px2lon(crop_x + CW),
      latN: py2lat(crop_y), latS: py2lat(crop_y + H),
      scaleDen: Math.round(scaleDen), cellKm: +cellKm.toFixed(2),
      groundW: Math.round(CW * mpp / 1000), groundH: Math.round(H * mpp / 1000),
      crop: { x: crop_x, y: crop_y, w: CW, h: H }, forestName: cfg.name, view,
    },
  };
}

// ---- download jobs ----
const jobs = {}; // key -> {row, rows, done, error}
function startDownload(key) {
  const cfg = FORESTS[key];
  if (jobs[key] && !jobs[key].done) return;
  jobs[key] = { row: 0, rows: cfg.yr.length, done: false };
  buildMosaic(cfg, cacheBase(key), (r, rows) => { jobs[key].row = r; jobs[key].rows = rows; })
    .then((m) => { mosaics[key] = m; jobs[key].done = true; })
    .catch((e) => { jobs[key].error = String(e); jobs[key].done = true; });
}

// ---- route handler (called by the generic server) ----
function handle(route, req, url, send) {
  if (route === 'forests') {
    const out = {};
    for (const [k, c] of Object.entries(FORESTS)) {
      const jsCache = fs.existsSync(cacheBase(k) + '.json') &&
        JSON.parse(fs.readFileSync(cacheBase(k) + '.json')).complete;
      out[k] = {
        label: c.label, name: c.name, src_z: c.src_z,
        cached: jsCache || (c.npz && fs.existsSync(path.join(DATA, c.npz))) || false,
        legacy: !jsCache && !!c.npzLegacy,
        job: jobs[k] || null,
      };
    }
    return send(200, out), true;
  }
  if (route === 'grid') {
    const key = url.searchParams.get('forest');
    if (!FORESTS[key]) return send(400, { error: 'unknown forest' }), true;
    const num = (p, d) => { const v = parseFloat(url.searchParams.get(p)); return isNaN(v) ? d : v; };
    const q = {
      cardW: num('cardW', 210), cardH: num('cardH', 297),
      margin: num('margin', 3), pen: num('pen', 0.35),
      pitch: num('pitch', 0.7), dash: num('dash', 0.1),
      zoom: num('zoom', 1), dx: num('dx', 0), dy: num('dy', 0),
    };
    if (q.pitch < q.pen * 0.5) q.pitch = q.pen * 0.5;
    // guard: cap the grid at ~8M cells so a too-fine pitch can't freeze things
    const estCells = ((q.cardW - 2 * q.margin) / q.pitch) * ((q.cardH - 2 * q.margin) / q.pitch);
    if (estCells > 8e6) q.pitch = Math.sqrt((q.cardW - 2 * q.margin) * (q.cardH - 2 * q.margin) / 8e6);
    const g = computeGrid(key, q);
    g.pitchUsed = q.pitch;
    return send(g.error ? 409 : 200, g), true;
  }
  if (route === 'download' && req.method === 'POST') {
    const key = url.searchParams.get('forest');
    if (!FORESTS[key]) return send(400, { error: 'unknown forest' }), true;
    startDownload(key);
    return send(200, { started: true }), true;
  }
  if (route === 'job') {
    return send(200, jobs[url.searchParams.get('forest')] || {}), true;
  }
  return false;
}

module.exports = { id: 'forest', label: 'Forest Metronome', handle };
