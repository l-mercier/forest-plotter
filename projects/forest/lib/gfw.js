// GFW tile download -> fraction mosaic (pure JS port of the Python pipeline).
// Reads data at src_z (near-native resolution) and block-averages down to the
// layout zoom z, giving TRUE loss / remaining-cover fractions per mosaic pixel
// (0..255). Caches to disk as <name>.json + <name>.loss.bin + <name>.green.bin.
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const { decodePNG } = require('./png');

const TS = 512;
const LOSS_URL = (z, x, y) =>
  `https://tiles.globalforestwatch.org/umd_tree_cover_loss/v1.13/dynamic/${z}/${x}/${y}.png?tree_cover_density_threshold=30`;
const TCD_URL = (z, x, y) =>
  `https://tiles.globalforestwatch.org/umd_tree_cover_density_2000/v1.8/tcd_30/${z}/${x}/${y}.png`;

function fetchBuf(url, tries = 4) {
  return new Promise((resolve) => {
    const attempt = (n) => {
      https.get(url, { timeout: 30000 }, (res) => {
        if (res.statusCode !== 200) { res.resume(); return retry(n, 'HTTP ' + res.statusCode); }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', (e) => retry(n, e.message));
      }).on('error', (e) => retry(n, e.message)).on('timeout', function () { this.destroy(); });
    };
    const retry = (n, why) => {
      if (n >= tries) return resolve(null);
      setTimeout(() => attempt(n + 1), 1500 * n);
    };
    attempt(1);
  });
}

async function alphaMask(url) {
  const buf = await fetchBuf(url);
  const mask = new Uint8Array(TS * TS);
  if (!buf) return mask; // missing tile -> empty
  try {
    const { width, height, rgba } = decodePNG(buf);
    for (let y = 0; y < TS; y++) {
      const sy = Math.min(height - 1, Math.floor(y * height / TS));
      for (let x = 0; x < TS; x++) {
        const sx = Math.min(width - 1, Math.floor(x * width / TS));
        mask[y * TS + x] = rgba[(sy * width + sx) * 4 + 3] > 0 ? 1 : 0;
      }
    }
  } catch (e) { console.error('png decode failed:', e.message); }
  return mask;
}

// Build the fraction mosaic for one forest config; progress(rowsDone, rowsTotal).
async function buildMosaic(cfg, cacheBase, progress) {
  const K = 2 ** (cfg.src_z - cfg.z);
  const W = cfg.xr.length * TS, H = cfg.yr.length * TS;
  const loss = new Uint8Array(W * H), green = new Uint8Array(W * H);
  const CONCURRENCY = 8;
  for (let yi = 0; yi < cfg.yr.length; yi++) {
    for (let xi = 0; xi < cfg.xr.length; xi++) {
      const x = cfg.xr[xi], y = cfg.yr[yi];
      // accumulate sums of K*K subtiles into a TS x TS fraction tile
      const sumL = new Float32Array(TS * TS), sumG = new Float32Array(TS * TS);
      const jobs = [];
      for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) jobs.push([i, j]);
      for (let b = 0; b < jobs.length; b += CONCURRENCY) {
        await Promise.all(jobs.slice(b, b + CONCURRENCY).map(async ([i, j]) => {
          const sx = x * K + i, sy = y * K + j;
          const [l, t] = await Promise.all([
            alphaMask(LOSS_URL(cfg.src_z, sx, sy)), alphaMask(TCD_URL(cfg.src_z, sx, sy))]);
          // each src pixel maps to a 1/K cell of the base tile
          for (let py = 0; py < TS; py++) {
            const ty = Math.floor((j * TS + py) / K);
            for (let px = 0; px < TS; px++) {
              const tx = Math.floor((i * TS + px) / K);
              const o = ty * TS + tx;
              if (l[py * TS + px]) sumL[o] += 1;
              else if (t[py * TS + px]) sumG[o] += 1;
            }
          }
        }));
      }
      const inv = 255 / (K * K);
      for (let ty = 0; ty < TS; ty++) for (let tx = 0; tx < TS; tx++) {
        const o = (yi * TS + ty) * W + (xi * TS + tx);
        loss[o] = Math.round(sumL[ty * TS + tx] * inv);
        green[o] = Math.round(sumG[ty * TS + tx] * inv);
      }
    }
    progress && progress(yi + 1, cfg.yr.length);
    // checkpoint per row
    fs.writeFileSync(cacheBase + '.loss.bin', Buffer.from(loss));
    fs.writeFileSync(cacheBase + '.green.bin', Buffer.from(green));
    fs.writeFileSync(cacheBase + '.json', JSON.stringify({ w: W, h: H, rows_done: yi + 1, rows: cfg.yr.length }));
  }
  fs.writeFileSync(cacheBase + '.json', JSON.stringify({ w: W, h: H, rows_done: cfg.yr.length, rows: cfg.yr.length, complete: true }));
  return { w: W, h: H, loss, green };
}

module.exports = { buildMosaic };
