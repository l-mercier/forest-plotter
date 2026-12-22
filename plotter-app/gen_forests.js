// Generates lib/forests_extra.json: tile configs for every land forest of the
// project, from geographic windows (lon west/east, top latitude, layout zoom).
// The A4 portrait aspect fixes the bottom latitude. src_z = min(z+3, 12).
'use strict';
const fs = require('fs');

// key, label, name (file naming, matches the project's spreadsheets), lonW, lonE, latTop, z
const B = [
  ['brazilian_amazon', 'Brazilian Amazon (arc de déforestation)', 'Brazilian Amazon', -63.5, -50.5, 0.5, 7],
  ['congo_basin', 'Congo Basin Rainforest', 'Congo Basin Rainforest', 15, 28, 3.5, 7],
  ['peruvian_amazon', 'Peruvian Amazon', 'Peruvian Amazon', -78.5, -69.5, -2.0, 8],
  ['papua_new_guinea', 'Papua New Guinea Rainforest', 'Papua New Guinea Rainforest', 140.8, 150.5, -1.0, 8],
  ['scandinavian_boreal', 'Scandinavian Boreal Forest', 'Scandinavian Boreal Forest', 11, 31, 69.5, 6],
  ['black_forest', 'The Black Forest (Schwarzwald)', 'The Black Forest', 7.5, 9.0, 49.1, 10],
  ['ussuri', 'Ussuri / Khabarovsk & Amur', 'Ussuri Forest (Southern Khabarovsk & Amur River)', 130, 141, 52, 7],
  ['borneo', 'Borneo Rainforest', 'Borneo Rainforest', 108.5, 119.5, 7.5, 7],
  ['sumatra', 'Sumatra Rainforest', 'Sumatra Rainforest', 95, 107, 6, 7],
  ['selva_maya', 'Selva Maya (MEX-GTM-BLZ)', 'Selva Maya (Mexico-Guatemala-Belize)', -92.5, -87.5, 21.5, 9],
  ['choco', 'Chocó (Colombie-Équateur)', 'Choco Rainforest', -79.5, -75.5, 8.5, 9],
  ['french_guiana', 'French Guiana Rainforest', 'French Guiana Rainforest', -54.8, -51.3, 6.0, 9],
  ['madagascar_eastern', 'Madagascar Eastern Rainforest', 'Madagascar Eastern Rainforest', 45.5, 50.5, -14.5, 9],
  ['annamite', 'Annamite Range (Vietnam-Laos)', 'Annamite Range (Vietnam-Laos)', 103.5, 109, 20.5, 8],
  ['western_ghats', 'Western Ghats (Inde)', 'Western Ghats Rainforest (India)', 73, 78, 16, 8],
  ['sundarbans', 'Sundarbans Mangrove Forest', 'Sundarbans Mangrove Forest', 88, 90.5, 22.6, 10],
  ['daintree', 'Daintree Wet Tropics (Australie)', 'Daintree Wet Tropics Rainforest', 144.8, 146.8, -15.6, 10],
  ['valdivian', 'Valdivian Temperate Rainforest', 'Valdivian Temperate Rainforest', -75, -71.5, -38.3, 9],
  ['kauri', 'Kauri Forest (Aotearoa)', 'Kauri Forest (Aotearoa)', 172.8, 175.0, -34.4, 10],
  ['bialowieza', 'Białowieża Primeval Forest', 'Bialowieza Primeval Forest', 23.2, 24.3, 53.1, 11],
];

const out = {};
for (const [key, label, name, lonW, lonE, latTop, z] of B) {
  const S = 2 ** z * 512;
  const px = (lon) => (lon + 180) / 360 * S;
  const py = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * S;
  const cropW = Math.round(px(lonE) - px(lonW));
  const CH = Math.round(cropW * 297 / 210);
  const x0 = px(lonW), y0 = py(latTop);
  const xr = [Math.floor(x0 / 512), Math.ceil(px(lonE) / 512)];
  const yr = [Math.floor(y0 / 512), Math.ceil((y0 + CH) / 512)];
  const cfg = {
    label, name, z, src_z: Math.min(z + 3, 12),
    xr, yr,
    crop_x: Math.round(x0) - xr[0] * 512,
    crop_y: Math.round(y0) - yr[0] * 512,
    crop_w: cropW,
  };
  // sanity
  const W = (xr[1] - xr[0]) * 512, H = (yr[1] - yr[0]) * 512;
  if (cfg.crop_x + cropW > W || cfg.crop_y + CH > H) throw new Error('crop overflow ' + key);
  const latBot = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y0 + CH) / S))) * 180 / Math.PI;
  const tiles = (xr[1] - xr[0]) * (yr[1] - yr[0]);
  const K = 2 ** (cfg.src_z - z);
  console.log(`${key.padEnd(20)} z${z} src${cfg.src_z} tiles ${String(tiles).padStart(3)} ` +
    `(x${K * K}sub = ${tiles * K * K * 2} fetches) lat ${latTop}..${latBot.toFixed(1)} cropW ${cropW}`);
  out[key] = cfg;
}
fs.writeFileSync(__dirname + '/lib/forests_extra.json', JSON.stringify(out, null, 1));
console.log('wrote lib/forests_extra.json,', Object.keys(out).length, 'forests');
