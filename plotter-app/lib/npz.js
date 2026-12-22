// Minimal .npz (numpy zip) reader — zero dependencies.
// Supports deflate/stored entries, uint8 .npy arrays (C order).
'use strict';
const zlib = require('zlib');

function readNpy(buf) {
  if (buf.slice(1, 6).toString() !== 'NUMPY') throw new Error('not npy');
  const major = buf[6];
  let hlen, hoff;
  if (major === 1) { hlen = buf.readUInt16LE(8); hoff = 10; }
  else { hlen = buf.readUInt32LE(8); hoff = 12; }
  const header = buf.slice(hoff, hoff + hlen).toString();
  const shape = (header.match(/'shape':\s*\(([^)]*)\)/) || [])[1]
    .split(',').map(s => parseInt(s.trim())).filter(n => !isNaN(n));
  if (!/\|u1|<u1|uint8/.test(header) && !/\|b1/.test(header))
    throw new Error('npy dtype not uint8: ' + header);
  const data = buf.slice(hoff + hlen);
  return { shape, data: new Uint8Array(data.buffer, data.byteOffset, shape.reduce((a, b) => a * b, 1)) };
}

function readNpz(buf) {
  // locate End Of Central Directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('npz: EOCD not found');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('npz: bad central header');
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28);
    const elen = buf.readUInt16LE(off + 30);
    const clen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nlen).toString();
    // local header to find data start
    const lnlen = buf.readUInt16LE(lho + 26);
    const lelen = buf.readUInt16LE(lho + 28);
    const dstart = lho + 30 + lnlen + lelen;
    const raw = buf.slice(dstart, dstart + csize);
    const content = method === 8 ? zlib.inflateRawSync(raw) : raw;
    out[name.replace(/\.npy$/, '')] = readNpy(content);
    off += 46 + nlen + elen + clen;
  }
  return out;
}

module.exports = { readNpz };
