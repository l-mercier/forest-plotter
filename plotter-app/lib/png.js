// Minimal PNG decoder — zero dependencies. Returns RGBA Uint8Array.
// Supports color types 0 (grey), 2 (RGB), 3 (palette, depths 1/2/4/8), 4, 6;
// depth 8 for non-palette types; no interlacing.
'use strict';
const zlib = require('zlib');

function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
}

function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not png');
  let pos = 8, w = 0, h = 0, depth = 8, ctype = 6, interlace = 0;
  let palette = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.slice(pos + 4, pos + 8).toString();
    const data = buf.slice(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      depth = data[8]; ctype = data[9]; interlace = data[12];
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (interlace) throw new Error('interlaced png unsupported');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (ctype !== 3 && depth !== 8) throw new Error('depth ' + depth + ' unsupported for ctype ' + ctype);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bitsPerPx = channels * depth;
  const bpl = Math.ceil(w * bitsPerPx / 8);          // bytes per scanline (packed)
  const bpp = Math.max(1, bitsPerPx >> 3);           // filter unit
  const lines = new Uint8Array(h * bpl);
  let prev = new Uint8Array(bpl);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (bpl + 1)];
    const line = raw.slice(y * (bpl + 1) + 1, y * (bpl + 1) + 1 + bpl);
    for (let x = 0; x < bpl; x++) {
      const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      if (f === 1) line[x] = (line[x] + a) & 255;
      else if (f === 2) line[x] = (line[x] + b) & 255;
      else if (f === 3) line[x] = (line[x] + ((a + b) >> 1)) & 255;
      else if (f === 4) line[x] = (line[x] + paeth(a, b, c)) & 255;
    }
    lines.set(line, y * bpl); prev = line;
  }
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (ctype === 3) {
        let idx;
        if (depth === 8) idx = lines[y * bpl + x];
        else {
          const bit = x * depth, byte = lines[y * bpl + (bit >> 3)];
          idx = (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
        }
        out[o] = palette[idx * 3]; out[o + 1] = palette[idx * 3 + 1]; out[o + 2] = palette[idx * 3 + 2];
        out[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      } else {
        const s = y * bpl + x * channels;
        if (ctype === 0) { out[o] = out[o + 1] = out[o + 2] = lines[s]; out[o + 3] = 255; }
        else if (ctype === 2) { out[o] = lines[s]; out[o + 1] = lines[s + 1]; out[o + 2] = lines[s + 2]; out[o + 3] = 255; }
        else if (ctype === 4) { out[o] = out[o + 1] = out[o + 2] = lines[s]; out[o + 3] = lines[s + 1]; }
        else { out[o] = lines[s]; out[o + 1] = lines[s + 1]; out[o + 2] = lines[s + 2]; out[o + 3] = lines[s + 3]; }
      }
    }
  }
  return { width: w, height: h, rgba: out };
}

module.exports = { decodePNG };
