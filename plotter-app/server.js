#!/usr/bin/env node
// Plotter Studio — generic pen-plotter server (zero dependency).
//
// Generic part  : HTTP, pen presets + calibration (prefs.json), iDraw driver
//                 (plot / stop / pen up-down / home), project loader.
// Project part  : everything about a given data set lives in ../projects/<id>/
//                   server.js        exports { id, label, handle(route, req, url, send, readBody) }
//                   public/ui.js     browser plugin (Plotter.registerProject)
//                   output/          exported SVGs (listed as plot sources)
//                 Routes are mounted under /api/p/<id>/…, static files under /p/<id>/…
'use strict';
const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PROJECTS = path.join(ROOT, 'projects');
const PUBLIC = path.join(__dirname, 'public');
const PORT = +process.env.PORT || 3434;

// ---- project loader ----
const projects = {}; // id -> { id, label, dir, mod }
for (const d of fs.existsSync(PROJECTS) ? fs.readdirSync(PROJECTS) : []) {
  const dir = path.join(PROJECTS, d);
  if (!fs.statSync(dir).isDirectory() || !fs.existsSync(path.join(dir, 'public', 'ui.js'))) continue;
  try {
    const mod = fs.existsSync(path.join(dir, 'server.js')) ? require(path.join(dir, 'server.js')) : {};
    projects[d] = { id: d, label: mod.label || d, dir, mod };
  } catch (e) { console.error(`project ${d}:`, e); }
}

// ---- direct plotting via the official iDraw driver (through idraw_cli.py) ----
const PY = '/usr/bin/python3';
const TMP = os.tmpdir();
let plotJob = null; // {proc, startedAt, log, running, exit, label}
const emptySvgPath = () => {
  const p = path.join(TMP, 'plotter_empty.svg');
  fs.writeFileSync(p, '<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297"/>');
  return p;
};
function startPlot(svgText, layer, opts) {
  if (plotJob && plotJob.running) return { error: 'plot_running' };
  const svgPath = path.join(TMP, 'plotter_job.svg');
  fs.writeFileSync(svgPath, svgText);
  const label = layer === 'all' ? 'tout' : 'calque ' + layer;
  plotJob = { proc: null, startedAt: Date.now(), log: [], running: true, exit: null,
              label: 'auto home avant ' + label, stopRequested: false };
  const onData = (d) => {
    for (const l of d.toString().split('\n')) if (l.trim()) plotJob.log.push(l.trim());
    if (plotJob.log.length > 200) plotJob.log = plotJob.log.slice(-200);
  };
  // phase 1: auto home (same machine_origin sequence as the manual button)
  const home = spawn(PY, [path.join(__dirname, 'idraw_cli.py'),
    '--mode=manual', '--manual_cmd=machine_origin', emptySvgPath()], { cwd: __dirname });
  plotJob.proc = home;
  home.stdout.on('data', onData); home.stderr.on('data', onData);
  home.on('exit', () => {
    if (plotJob.stopRequested) { plotJob.running = false; plotJob.exit = 0; return; }
    // phase 2: the plot itself
    plotJob.label = label;
    const args = [path.join(__dirname, 'idraw_cli.py')];
    if (layer === 'all') args.push('--mode=plot');
    else args.push('--mode=layers', '--layer=' + layer);
    for (const [k, v] of Object.entries(opts || {}))
      if (v !== undefined && v !== null && v !== '') args.push(`--${k}=${v}`);
    args.push(svgPath);
    const proc = spawn(PY, args, { cwd: __dirname });
    plotJob.proc = proc;
    proc.stdout.on('data', onData); proc.stderr.on('data', onData);
    proc.on('exit', (code) => { plotJob.running = false; plotJob.exit = code; });
  });
  return { started: true };
}
function manualCmd(args) {
  if (plotJob && plotJob.running) return { error: 'plot_running' };
  const proc = spawn(PY, [path.join(__dirname, 'idraw_cli.py'), ...args, emptySvgPath()], { cwd: __dirname });
  plotJob = { proc, startedAt: Date.now(), log: [], running: true, exit: null, label: 'commande' };
  const onData = (d) => { for (const l of d.toString().split('\n')) if (l.trim()) plotJob.log.push(l.trim()); };
  proc.stdout.on('data', onData); proc.stderr.on('data', onData);
  proc.on('exit', (code) => { plotJob.running = false; plotJob.exit = code; });
  return { started: true };
}
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks))); } catch { resolve({}); } });
  });
}

// ---- prefs (pen presets + calibration), file-backed so every browser shares ----
const PREFS_FILE = path.join(__dirname, 'prefs.json');
function readPrefs() { try { return JSON.parse(fs.readFileSync(PREFS_FILE)); } catch { return {}; } }

// ---- exported SVGs available as plot sources: projects/*/output/**.svg ----
function listSvgs() {
  const out = [];
  const walk = (dir, depth) => {
    for (const f of fs.readdirSync(dir)) {
      const fp = path.join(dir, f), st = fs.statSync(fp);
      if (st.isDirectory() && depth < 3) walk(fp, depth + 1);
      else if (st.isFile() && f.toLowerCase().endsWith('.svg'))
        out.push({ name: path.relative(PROJECTS, fp), mb: +(st.size / 1e6).toFixed(1), mtime: st.mtimeMs });
    }
  };
  for (const p of Object.values(projects)) {
    const dir = path.join(p.dir, 'output');
    if (fs.existsSync(dir)) walk(dir, 0);
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

// ---- http ----
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
function serveStatic(res, base, rel) {
  const fp = path.join(base, path.normalize(rel));
  if (fp.startsWith(base) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(fp));
    return true;
  }
  return false;
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  try {
    // project-scoped API
    let m = url.pathname.match(/^\/api\/p\/([^/]+)\/(.+)$/);
    if (m) {
      const p = projects[m[1]];
      if (!p || !p.mod.handle) return send(404, { error: 'unknown project' });
      if (p.mod.handle(m[2], req, url, send, readBody)) return;
      return send(404, { error: 'unknown route' });
    }
    // project static files (browser plugin + assets)
    m = url.pathname.match(/^\/p\/([^/]+)\/(.+)$/);
    if (m && projects[m[1]]) {
      if (serveStatic(res, path.join(projects[m[1]].dir, 'public'), m[2])) return;
      res.writeHead(404); return res.end('not found');
    }
    if (url.pathname === '/api/projects')
      return send(200, Object.values(projects).map((p) => ({ id: p.id, label: p.label })));
    if (url.pathname === '/api/prefs' && req.method === 'GET') return send(200, readPrefs());
    if (url.pathname === '/api/prefs' && req.method === 'POST') {
      return readBody(req).then((b) => {
        fs.writeFileSync(PREFS_FILE, JSON.stringify({ ...readPrefs(), ...b }, null, 1));
        send(200, { ok: true });
      });
    }
    if (url.pathname === '/api/svgfiles') return send(200, listSvgs());
    if (url.pathname === '/api/plot' && req.method === 'POST') {
      return readBody(req).then((b) => {
        let svg = b.svg;
        if (b.file) {
          const fp = path.resolve(PROJECTS, b.file);
          if (!fp.startsWith(PROJECTS + path.sep) || !fp.toLowerCase().endsWith('.svg') || !fs.existsSync(fp))
            return send(400, { error: 'bad_file' });
          svg = fs.readFileSync(fp, 'utf8');
        }
        send(200, startPlot(svg, b.layer || 'all', b.opts));
      });
    }
    if (url.pathname === '/api/plot/stop' && req.method === 'POST') {
      if (plotJob && plotJob.running) {
        plotJob.stopRequested = true;
        if (plotJob.proc) plotJob.proc.kill('SIGINT');
        return send(200, { stopping: true });
      }
      return send(200, { running: false });
    }
    if (url.pathname === '/api/plot/manual' && req.method === 'POST')
      return readBody(req).then((b) => send(200, manualCmd(b.args || [])));
    if (url.pathname === '/api/plot/status') {
      if (!plotJob) return send(200, { running: false });
      return send(200, { running: plotJob.running, exit: plotJob.exit, label: plotJob.label,
        elapsed: Math.round((Date.now() - plotJob.startedAt) / 1000), log: plotJob.log.slice(-12) });
    }
    // generic static UI
    if (serveStatic(res, PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname)) return;
    res.writeHead(404); res.end('not found');
  } catch (e) {
    console.error(e);
    send(500, { error: String(e) });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Plotter Studio: http://localhost:${PORT}  (projets : ${Object.keys(projects).join(', ') || 'aucun'})`);
});
