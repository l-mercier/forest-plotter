// Plotter Studio — generic shell (client).
// Owns: pen presets (with calibration), machine control, calibration wizard,
// direct plotting, page preview canvas. Everything about a data set is a
// project plugin (projects/<id>/public/ui.js) that calls Plotter.registerProject().
//
// Plugin contract
//   Plotter.registerProject({
//     id, label,
//     presetFields: ['pitch'],            // ids of project inputs stored inside pen presets
//     mount(root, ctx) -> instance        // root: element to fill with the project's controls
//   })
//   instance = {
//     ready()            -> bool          // a render exists (export / plot enabled)
//     draw(c2d, s)                        // paint the page; s = px per mm; coordinates in mm * s
//     buildSVG()         -> string        // full SVG (A4, inkscape layers named "<n> …")
//     exportName()       -> string        // download file name
//     layers()           -> [{n,label,color,fg?}]   // plot buttons (layer n = SVG layer starting with n)
//     describe(layerN|'all') -> string    // wording for the "plot now?" confirmation
//     onMachineChange(kind)               // 'geometry' (pen/dash) or 'cal'
//   }
//   ctx = { page:{w,h}, machine(), T(x,y), redraw(), stats(html), status(msg), download(name,text), $,
//           canvas (preview element, for pointer/wheel handlers), prefs:{get(k),set(k,v)} }
'use strict';
const PAGE_W = 210, PAGE_H = 297;
const $ = (id) => document.getElementById(id);
const Plotter = { projects: {}, registerProject(def) { this.projects[def.id] = def; } };
window.Plotter = Plotter;

let PREFS = {};
let inst = null;       // active project instance
let projDef = null;
let prefsTimer = null;

function savePrefs() {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => fetch('/api/prefs', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(PREFS) }), 300);
}
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body || {}) }).then((r) => r.json());

// ---------- machine state (pen + calibration) ----------
const GENERIC_FIELDS = ['pen', 'dash', 'bg', 'spDown', 'spUp', 'penUp', 'penDown'];
const DEFAULT_BG = '#ffffff';
const fieldVal = (k) => $(k).type === 'color' ? $(k).value : +$(k).value;
const CAL_FIELDS = ['calAX', 'calBX', 'calAY', 'calBY'];
const CAL_IDENTITY = { calAX: 1, calBX: 0, calAY: 1, calBY: 0 };
let presetFields = [];                       // generic + calibration + project extras
const allFields = () => [...GENERIC_FIELDS, ...CAL_FIELDS, ...presetFields];

function machine() {
  return {
    pen: +$('pen').value, dash: +$('dash').value, bg: $('bg').value,
    cal: { ax: +$('calAX').value, bx: +$('calBX').value, ay: +$('calAY').value, by: +$('calBY').value },
  };
}
const T = (x, y) => { const c = machine().cal; return [(x - c.bx) / c.ax, (y - c.by) / c.ay]; };
const plotOpts = () => ({
  speed_pendown: +$('spDown').value, speed_penup: +$('spUp').value,
  pen_pos_up: +$('penUp').value, pen_pos_down: +$('penDown').value,
});

// ---------- preview canvas ----------
function redraw() {
  if (!inst) return;
  const s = +$('zoom').value;
  $('zoomVal').textContent = s.toFixed(1) + ' px/mm';
  const cv = $('page'), dpr = window.devicePixelRatio || 1;
  const W = Math.round(PAGE_W * s * dpr), H = Math.round(PAGE_H * s * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }   // resizing clears + reallocates: only when needed
  cv.style.width = PAGE_W * s + 'px'; cv.style.height = PAGE_H * s + 'px';
  const c = cv.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  c.scale(dpr, dpr);
  c.fillStyle = $('bg').value; c.fillRect(0, 0, PAGE_W * s, PAGE_H * s);
  inst.draw(c, s);
}
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  a.download = name; a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- tabs ----------
function showTab(id) {
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === id);
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.id === id);
}
for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => showTab(b.dataset.tab);
$('penSummary').onclick = () => showTab('tabMachine');

// ---------- pen presets (calibration included) ----------
// Each pen sits differently in the clamp, so its offsets are part of the pen.
// Starter presets (identity calibration) are copied into the user's presets once,
// after which every preset is editable and deletable.
const STARTER_PENS = {
  'Sakura 06 — 0.35': { pen: 0.35, dash: 0.10, pitch: 0.7, spDown: 2000, spUp: 8000, penUp: 0.5, penDown: 5 },
  'Sakura Micron 005 — 0.20': { pen: 0.20, dash: 0.05, pitch: 0.5, spDown: 1500, spUp: 8000, penUp: 0.5, penDown: 5 },
  'Fineliner 0.05': { pen: 0.05, dash: 0.05, pitch: 0.3, spDown: 1000, spUp: 8000, penUp: 0.5, penDown: 4.5 },
  'Gel 0.7': { pen: 0.7, dash: 0.20, pitch: 1.4, spDown: 2500, spUp: 8000, penUp: 0.5, penDown: 5.5 },
};
const customPens = () => PREFS.pens || {};
const presetOf = (name) => name && customPens()[name];
function seedStarterPens() {
  if (PREFS.pensSeeded) return;
  PREFS.pens = { ...Object.fromEntries(Object.entries(STARTER_PENS).map(([n, p]) => [n, { ...CAL_IDENTITY, ...p }])), ...(PREFS.pens || {}) };
  PREFS.pensSeeded = true; savePrefs();
}
const selPreset = () => $('penPreset').value;

function fillPenSelect(selected) {
  const sel = $('penPreset'); sel.innerHTML = '';
  const add = (name, label) => { const o = document.createElement('option'); o.value = name; o.textContent = label || name; sel.appendChild(o); };
  add('', '— réglages manuels —');
  for (const n of Object.keys(customPens())) add(n);
  sel.value = selected !== undefined ? selected : (PREFS.penSel || '');
  if (sel.selectedIndex < 0) sel.value = '';
}
function isDirty() {
  const p = presetOf(selPreset());
  if (!p) return false;
  return allFields().some((k) => $(k) && (p[k] !== undefined || k === 'bg') &&
    ($(k).type === 'color' ? $(k).value.toLowerCase() !== String(p[k] || DEFAULT_BG).toLowerCase() : Math.abs(+$(k).value - +p[k]) > 1e-9));
}
function calIsIdentity() {
  return CAL_FIELDS.every((k) => Math.abs(+$(k).value - CAL_IDENTITY[k]) < 1e-9);
}
function updateIndicators() {
  const name = selPreset(), dirty = isDirty();
  $('presetState').innerHTML = !name ? '' : '<span class="badge ' + (dirty ? 'warn' : 'ok') + '">' + (dirty ? '● modifié — 💾 pour enregistrer' : '✓ enregistré') + '</span>';
  const id = calIsIdentity();
  const calTxt = id ? 'identité' : `AX ${(+$('calAX').value).toFixed(4)} · BX ${(+$('calBX').value).toFixed(2)} · AY ${(+$('calAY').value).toFixed(4)} · BY ${(+$('calBY').value).toFixed(2)}`;
  let where = '';
  if (!name) where = ' <span class="badge warn">sans preset</span>';
  else where = dirty ? ' <span class="badge warn">non enregistrée</span>' : ' <span class="badge ok">dans « ' + name + ' »</span>';
  $('calState').innerHTML = where;
  $('penSummary').innerHTML = `<b>${name || 'réglages manuels'}</b> · trait ${(+$('pen').value)} mm${dirty ? ' · ● modifié' : ''}<br>` +
    `<span style="color:#888">calibration : ${calTxt}</span>`;
}
function persistFields() {
  const o = {}; for (const k of allFields()) if ($(k)) o[k] = $(k).value;
  PREFS.fields = o; savePrefs();
}
function fieldsChanged(kind) {
  persistFields(); updateIndicators();
  if (inst && inst.onMachineChange) inst.onMachineChange(kind);
  redraw();
}
function applyPreset(name) {
  const p = presetOf(name);
  if (!p) return;
  for (const k of allFields()) if (p[k] !== undefined && $(k)) $(k).value = p[k];
  if (p.bg === undefined) $('bg').value = DEFAULT_BG;   // presets saved before the paper colour existed
  for (const k of presetFields) if ($(k)) $(k).dispatchEvent(new Event('preset-applied'));
  persistFields(); updateIndicators();
  if (inst && inst.onMachineChange) inst.onMachineChange('geometry');
  redraw();
}
function storePreset(name) {
  const o = customPens();
  o[name] = Object.fromEntries(allFields().filter((k) => $(k)).map((k) => [k, fieldVal(k)]));
  PREFS.pens = o; PREFS.penSel = name; savePrefs();
  fillPenSelect(name); updateIndicators();
}
// ask for a free name, never overwriting silently, builtins protected
function savePresetAs(suggest) {
  const o = customPens();
  let name = prompt('Nom du preset stylo :', suggest);
  while (name) {
    name = name.trim();
    if (!name) return false;
    if (o[name] && !confirm(`Le preset « ${name} » existe déjà.\n\nOK = écraser avec les réglages actuels\nAnnuler = choisir un autre nom`)) {
      name = prompt('Nouveau nom du preset :', name + ' 2'); continue;
    }
    storePreset(name); return true;
  }
  return false;
}
// save current settings (calibration included) into the selected custom preset,
// or create one. Returns the preset name or null.
function saveToPreset() {
  const cur = selPreset();
  if (cur && customPens()[cur]) { storePreset(cur); return cur; }
  const base = cur || 'Stylo ' + $('pen').value;
  return savePresetAs(base + (cur ? ' calibré' : '')) ? selPreset() : null;
}
$('penPreset').addEventListener('change', () => { PREFS.penSel = selPreset(); savePrefs(); applyPreset(selPreset()); });
$('savePenBtn').onclick = () => {
  const cur = selPreset();
  if (cur && customPens()[cur]) {
    if (confirm(`Mettre à jour le preset « ${cur} » avec les réglages actuels (calibration incluse) ?\n(Annuler = enregistrer sous un nouveau nom)`)) { storePreset(cur); return; }
  }
  savePresetAs(cur || 'Mon stylo ' + $('pen').value);
};
$('delPenBtn').onclick = () => {
  const name = selPreset();
  if (!name) return;
  if (!confirm(`Supprimer le preset « ${name} » ?`)) return;
  const o = customPens(); delete o[name];
  PREFS.pens = o; PREFS.penSel = ''; savePrefs();
  fillPenSelect(''); updateIndicators();
};

// ---------- machine buttons ----------
let pollTimer = null;
async function pollPlot() {
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    const st = await (await fetch('/api/plot/status')).json();
    if (!st.running && !st.label) { $('plotStatus').textContent = ''; clearInterval(pollTimer); return; }
    const t = st.elapsed >= 60 ? Math.floor(st.elapsed / 60) + ' min ' + st.elapsed % 60 + ' s' : st.elapsed + ' s';
    $('plotStatus').textContent = st.running
      ? `⏳ Traçage (${st.label}) — ${t}\n${(st.log || []).slice(-2).join('\n')}`
      : `✔ Terminé (${st.label}, ${t})${st.exit ? ' — code ' + st.exit : ''}\n${(st.log || []).slice(-2).join('\n')}`;
    if (!st.running) clearInterval(pollTimer);
  }, 1500);
}
async function sendPlot(body, msg) {
  $('plotStatus').textContent = '⏳ ' + msg;
  const r = await post('/api/plot', body);
  if (r.error) $('plotStatus').textContent = r.error === 'plot_running' ? 'Un traçage est déjà en cours.' : r.error;
  pollPlot();
}
$('stopBtn').onclick = () => post('/api/plot/stop');
// the driver's "toggle" is broken in this fork; raise_pen / lower_pen work
const penMove = (type) => async () => {
  $('plotStatus').textContent = '⏳ Commande stylo envoyée…';
  await post('/api/plot/manual', { args: ['--mode=setup', '--setup_type=' + type,
    '--pen_pos_up=' + $('penUp').value, '--pen_pos_down=' + $('penDown').value] });
  pollPlot();
};
$('penUpBtn').onclick = penMove('raise_pen');
$('penDownBtn').onclick = penMove('lower_pen');
$('homeBtn').onclick = async () => {
  $('plotStatus').textContent = '⏳ Auto home envoyé (la machine réagit après ~5–10 s)…';
  await post('/api/plot/manual', { args: ['--mode=manual', '--manual_cmd=machine_origin'] });
  pollPlot();
};

// ---------- direct plotting of the project's render / exported files ----------
function buildPlotButtons() {
  const box = $('plotButtons'); box.innerHTML = '';
  const mk = (label, bg, fg, layer) => {
    const b = document.createElement('button');
    b.textContent = '▶ ' + label; b.style.background = bg; b.style.color = fg; b.style.fontWeight = 600;
    b.onclick = () => plot(layer); box.appendChild(b);
  };
  for (const l of inst.layers()) mk(l.label, l.color, l.fg || '#fff', l.n);
  mk('Tout', '#555', '#fff', 'all');
}
async function plot(layer) {
  const file = $('plotSource').value;
  let what, body;
  if (file) { what = `« ${file} »`; body = { file, layer, opts: plotOpts() }; }
  else {
    if (!inst.ready()) return;
    what = inst.describe(layer);
    body = { svg: inst.buildSVG(), layer, opts: plotOpts() };
  }
  if (!confirm(`Tracer ${layer === 'all' ? 'tous les calques' : 'calque ' + layer} de ${what}.\nLa machine démarre immédiatement. Stylo et papier prêts ?`)) return;
  await sendPlot(body, 'Envoi…');
}

// ---------- calibration: mire + wizard ----------
// ONE test sheet: calibrated frame + raw 1 mm gauges on the four edges
// (+ optional control crosses). Used to measure the offset, then to verify it.
function buildMireSVG() {
  const m = machine(), M = 3, rr = m.pen / 2, cross = $('mireCross').checked;
  const L = (pts) => '    <path d="M ' + pts.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join(' L ') + '"/>';
  const tl = (pts) => pts.map(([x, y]) => T(x, y));
  const body = [L(tl([[M, PAGE_H - M], [PAGE_W - M, PAGE_H - M], [PAGE_W - M, M], [M, M], [M, PAGE_H - M]]))];
  if (cross) {
    const qx = PAGE_W / 2, qy = PAGE_H / 2;
    for (const [cx, cy] of [[qx, qy], [PAGE_W / 4, PAGE_H / 4], [3 * PAGE_W / 4, PAGE_H / 4], [PAGE_W / 4, 3 * PAGE_H / 4], [3 * PAGE_W / 4, 3 * PAGE_H / 4]]) {
      body.push(L(tl([[cx - 4, cy], [cx + 4, cy]])), L(tl([[cx, cy - 4], [cx, cy + 4]])));
    }
  }
  for (const e of ['L', 'R', 'T', 'B']) for (let k = 0; k <= 10; k++) {
    const len = k === 0 ? 10 : (k === 5 ? 6 : 3), q = Math.max(k, rr);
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
  <!-- calibration sheet: frame 3 mm (calibrated), raw gauges 1 mm pitch (long tick = page edge, medium = 5 mm).
       calibration ax=${m.cal.ax} bx=${m.cal.bx} ay=${m.cal.ay} by=${m.cal.by} -->
  <g inkscape:groupmode="layer" inkscape:label="mire"
     style="fill:none;stroke:#000;stroke-width:${m.pen};stroke-linecap:round;stroke-linejoin:round">
${body.join('\n')}
  </g>
</svg>
`;
}
$('plotMireBtn').onclick = async () => {
  if (!confirm('Tracer la mire de calibration ?\nFeuille A4 en place, auto home fait ?')) return;
  await sendPlot({ svg: buildMireSVG(), layer: 'all', opts: plotOpts() }, 'Mire envoyée…');
};
$('dlMireBtn').onclick = () => download('calibration_mire.svg', buildMireSVG());
$('calResetBtn').onclick = () => { for (const k of CAL_FIELDS) $(k).value = CAL_IDENTITY[k]; fieldsChanged('cal'); };
$('calSaveBtn').onclick = () => {
  const n = saveToPreset();
  $('calResult').textContent = n ? `Calibration enregistrée dans le preset « ${n} ».` : 'Non enregistrée (aucun preset choisi).';
};
$('applyCalBtn').onclick = () => {
  const v = (id) => $(id).value === '' ? null : +$(id).value;
  const dL = v('mireL'), dR = v('mireR'), dT = v('mireT'), dB = v('mireB');
  // gauges are RAW: long tick drawn at ~0 from the edge; landed = A*drawn + B
  if (dL != null && dR != null) {
    $('calAX').value = ((PAGE_W - dR - dL) / (PAGE_W - 0.35)).toFixed(4); $('calBX').value = dL.toFixed(2);
  } else if (dL != null) { $('calAX').value = 1; $('calBX').value = dL.toFixed(2); }
  if (dT != null && dB != null) {
    $('calAY').value = ((PAGE_H - dB - dT) / (PAGE_H - 0.35)).toFixed(4); $('calBY').value = dT.toFixed(2);
  } else if (dT != null) { $('calAY').value = 1; $('calBY').value = dT.toFixed(2); }
  fieldsChanged('cal');
  const saved = saveToPreset();   // calibration lives with the pen preset
  $('calResult').textContent = `Appliqué : AX=${$('calAX').value} BX=${$('calBX').value} · AY=${$('calAY').value} BY=${$('calBY').value}. ` +
    (saved ? `Enregistré dans le preset « ${saved} ». ` : 'Pas enregistré dans un preset (💾 pour le faire). ') +
    'Retrace la mire pour vérifier (grandes graduations sur les bords, cadre à 3 mm).';
};

// ---------- boot ----------
async function loadProject(id) {
  projDef = Plotter.projects[id];
  $('projTitle').textContent = '· ' + projDef.label;
  presetFields = projDef.presetFields || [];
  const ctx = {
    page: { w: PAGE_W, h: PAGE_H }, machine, T, redraw, download, $,
    stats: (html) => { $('stats').innerHTML = html; },
    status: (msg) => { $('status').textContent = msg || ''; },
    refreshPresetState: updateIndicators,
    canvas: $('page'),
    prefs: { get: (k) => PREFS[k], set: (k, v) => { PREFS[k] = v; savePrefs(); } },
  };
  inst = projDef.mount($('projectRoot'), ctx);
  // restore the last working state (pen + calibration + project extras)
  const f = PREFS.fields || {};
  for (const k of allFields()) if (f[k] !== undefined && $(k)) $(k).value = f[k];
  for (const k of presetFields) if ($(k)) $(k).dispatchEvent(new Event('preset-applied'));
  for (const k of allFields()) if ($(k)) $(k).addEventListener('input', () => fieldsChanged(CAL_FIELDS.includes(k) ? 'cal' : 'geometry'));
  fillPenSelect(); updateIndicators();
  buildPlotButtons();
  $('exportBtn').onclick = () => { if (inst.ready()) download(inst.exportName(), inst.buildSVG()); };
  if (inst.onMachineChange) inst.onMachineChange('geometry');
  redraw();
}

async function init() {
  try { PREFS = await (await fetch('/api/prefs')).json(); } catch { PREFS = {}; }
  // one-time migration from this browser's old localStorage
  try {
    if (!PREFS.pens && localStorage.getItem('forestPens')) PREFS.pens = JSON.parse(localStorage.getItem('forestPens'));
    if (!PREFS.fields && localStorage.getItem('forestCal')) PREFS.fields = JSON.parse(localStorage.getItem('forestCal'));
    if (!PREFS.penSel && localStorage.getItem('forestPenSel')) PREFS.penSel = localStorage.getItem('forestPenSel');
  } catch {}
  seedStarterPens();
  const list = await (await fetch('/api/projects')).json();
  if (!list.length) { $('projectRoot').textContent = 'Aucun projet dans projects/.'; return; }
  const sel = $('project');
  for (const p of list) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.label; sel.appendChild(o); }
  const id = list.some((p) => p.id === PREFS.project) ? PREFS.project : list[0].id;
  sel.value = id;
  if (list.length > 1) sel.style.display = 'block';
  sel.onchange = () => { PREFS.project = sel.value; savePrefs(); setTimeout(() => location.reload(), 400); };
  // load the project's plugin script, then mount it
  await new Promise((res, rej) => { const s = document.createElement('script'); s.src = `/p/${id}/ui.js`; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  try {
    const files = await (await fetch('/api/svgfiles')).json();
    for (const f of files) {
      const o = document.createElement('option');
      o.value = f.name; o.textContent = `${f.name} (${f.mb} Mo)`;
      $('plotSource').appendChild(o);
    }
  } catch {}
  $('zoom').addEventListener('input', redraw);
  // Ctrl/⌘ + wheel (and trackpad pinch) zooms the preview; plain wheel is left to the project
  $('viewport').addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const z = $('zoom'); z.value = Math.max(+z.min, Math.min(+z.max, +z.value * Math.exp(-e.deltaY * 0.01)));
    redraw();
  }, { passive: false });
  await loadProject(id);
  pollPlot();
}
init();
$('bgResetBtn').onclick = () => { $('bg').value = DEFAULT_BG; fieldsChanged('cal'); };
