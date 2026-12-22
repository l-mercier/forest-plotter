// Project "forest" — browser plugin for Plotter Studio.
// Satellite fractions (GFW tree cover 2000 + loss 2001-2025) -> 3-class
// Floyd-Steinberg dither -> dotted SVG, two Inkscape layers (green / pink).
// Pen, calibration, presets and the driver are handled by the generic shell.
'use strict';
(function () {
  const GREEN = '#98BD3D', PINK = '#FF2A6E';
  const PRESETS = {
    a4: { cardW: 210, cardH: 297, copies: [[0, 0]], tag: '_A4' },
    a6: { cardW: 105, cardH: 148, copies: [[0, 0]], tag: '_A6_topleft' },
    a4x4: { cardW: 105, cardH: 148.5, copies: [[0, 0], [105, 0], [0, 148.5], [105, 148.5]], tag: '_A4x4' },
  };
  const b64ToU8 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  const HTML = `
  <div class="ctl"><label>Forêt</label><select id="forest"></select></div>
  <div class="ctl"><label>Format</label>
    <select id="preset">
      <option value="a4">A4 entier (210 × 297)</option>
      <option value="a4x4" selected>A4 × 4 plots (quadrants)</option>
      <option value="a6">A6 seule (coin haut-gauche)</option>
    </select>
  </div>
  <div class="ctl">
    <label>Espacement des points (pitch) — <span class="pitchval" id="pitchVal">0.70</span> mm</label>
    <input type="range" id="pitch" min="0.1" max="2.0" step="0.01" value="0.70">
    <div class="note">trait du stylo = aplat · 2× trait = pointilliste</div>
  </div>
  <div class="row">
    <div class="ctl"><label>Marge (mm)</label><input type="number" id="margin" value="3" step="0.5" min="0"></div>
    <div class="ctl"><label>Calques</label>
      <select id="layersMode">
        <option value="both">forêt + perte</option>
        <option value="ghost">ghost — perte seule</option>
        <option value="forest">forêt seule</option>
      </select></div>
  </div>
  <div class="row">
    <div class="ctl"><label>Amas (block)</label>
      <select id="block"><option value="1">1 — points isolés</option><option value="2">2 — amas 2×2</option><option value="3">3 — amas 3×3</option></select></div>
    <div class="ctl"><label>Départ</label>
      <select id="start"><option value="bottom">bas → haut</option><option value="top">haut → bas</option></select></div>
  </div>
  <div class="ctl"><label>Ancres de coins</label><select id="anchors"><option value="0">non</option><option value="1">oui</option></select></div>
  <button id="dlBtn" style="background:#d9822b;color:#fff;display:none">Télécharger les données satellite</button>`;

  Plotter.registerProject({
    id: 'forest',
    label: 'Forest Metronome',
    presetFields: ['pitch'],
    mount(root, ctx) {
      root.innerHTML = HTML;
      const $ = ctx.$;
      let grid = null, cls = null, counts = { g: 0, p: 0 }, forests = {};
      let fetchTimer = null, lastQuery = '', fetchSeq = 0;
      const api = (p) => '/api/p/forest/' + p;

      const params = () => ({
        forest: $('forest').value, preset: PRESETS[$('preset').value],
        pitch: +$('pitch').value, margin: +$('margin').value, block: +$('block').value,
        start: $('start').value, anchors: $('anchors').value === '1', layersMode: $('layersMode').value,
        ...ctx.machine(),
      });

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
      function draw(c, s) {
        const p = params();
        c.strokeStyle = '#eee'; c.lineWidth = 1;
        for (const [ox, oy] of p.preset.copies)
          c.strokeRect(ox * s, oy * s, p.preset.cardW * s, p.preset.cardH * s);
        if (!grid || !cls) return;
        const { nx, ny, px, py, x0, y0 } = grid;
        const rad = p.pen / 2 * s;
        for (const [val, col] of [[1, GREEN], [2, PINK]]) {
          if (p.layersMode === 'ghost' && val === 1) continue;
          if (p.layersMode === 'forest' && val === 2) continue;
          c.fillStyle = col;
          c.beginPath();
          for (let r = 0; r < ny; r++) for (let cc = 0; cc < nx; cc++) {
            if (cls[r * nx + cc] !== val) continue;
            const [tx, ty] = ctx.T(x0 + cc * px, y0 + r * py);
            for (const [ox, oy] of p.preset.copies) {
              const X = (ox + tx) * s, Y = (oy + ty) * s;
              c.moveTo(X + rad, Y);
              c.arc(X, Y, rad, 0, 7);
            }
          }
          c.fill();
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
        ctx.stats(
          `grille <b>${grid.nx} × ${grid.ny}</b> par plot · 1 point ≈ <b>${m.cellKm} km</b> · échelle ~1:${m.scaleDen.toLocaleString('fr')}` +
          `<br>par plot : <b class="g" style="color:#7a9a2e">${gq.toLocaleString('fr')} verts</b> + <b style="color:${PINK}">${pq.toLocaleString('fr')} roses</b>${p.layersMode !== 'both' ? ' (mode ' + (p.layersMode === 'ghost' ? 'ghost' : 'forêt seule') + ')' : ''}` +
          (nQ > 1 ? ` · feuille ×${nQ} : <b>${tot.toLocaleString('fr')}</b> points` : '') +
          `<br>traçage estimé : <b>${hrs < 1 ? Math.round(hrs * 60) + ' min' : hrs.toFixed(1) + ' h'}</b> (à 2,5 pts/s)` +
          `<br><span style="color:#999">lon ${m.lonW.toFixed(2)}…${m.lonE.toFixed(2)} · lat ${m.latS.toFixed(2)}…${m.latN.toFixed(2)} · ${m.groundW}×${m.groundH} km</span>`);
      }

      // ---------- data flow ----------
      function clearData(msg) {
        grid = null; cls = null; ctx.redraw();
        ctx.stats(msg || '—');
      }
      function refresh(immediate) {
        clearTimeout(fetchTimer);
        fetchTimer = setTimeout(async () => {
          const p = params();
          const q = new URLSearchParams({
            forest: p.forest, cardW: p.preset.cardW, cardH: p.preset.cardH,
            margin: p.margin, pen: p.pen, pitch: p.pitch, dash: p.dash,
          }).toString();
          const redither = () => {
            cls = dither(b64ToU8(grid.green64), b64ToU8(grid.pink64), grid.nx, grid.ny, p.block);
            counts = { g: 0, p: 0 };
            for (let i = 0; i < cls.length; i++) { if (cls[i] === 1) counts.g++; else if (cls[i] === 2) counts.p++; }
            ctx.redraw(); updateStats();
          };
          if (q === lastQuery && grid) { redither(); return; }
          ctx.status('');
          const seq = ++fetchSeq;
          const res = await fetch(api('grid?') + q);
          if (seq !== fetchSeq) return;   // a newer request superseded this one
          if (res.status === 409) {
            clearData('Données à télécharger pour cette forêt');
            ctx.status('Données absentes pour cette forêt — clique « Télécharger les données satellite ».');
            $('dlBtn').style.display = 'block';
            return;
          }
          if (!res.ok) { ctx.status('Erreur serveur.'); return; }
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
        const T = ctx.T;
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
       Calibration ax=${p.cal.ax} bx=${p.cal.bx} ay=${p.cal.ay} by=${p.cal.by}. Generated by Plotter Studio (project forest). -->
${layer(`1 Forest (green) - ${counts.g} px`, GREEN, 1)}
${layer(`2 Loss (pink) - ${counts.p} px`, PINK, 2)}
</svg>
`;
      }

      // ---------- wiring ----------
      (async () => {
        forests = await (await fetch(api('forests'))).json();
        const sel = $('forest');
        for (const [k, f] of Object.entries(forests)) {
          const o = document.createElement('option');
          o.value = k; o.textContent = f.label + (f.cached ? '' : ' — données à télécharger');
          sel.appendChild(o);
        }
        sel.value = 'tongass';
        refresh(true);
      })();
      for (const id of ['forest', 'preset', 'margin', 'block', 'start', 'anchors', 'layersMode'])
        $(id).addEventListener('change', () => refresh(true));
      // pitch is also a pen-preset field: the shell triggers the refresh through onMachineChange
      const pitchLabel = () => { $('pitchVal').textContent = (+$('pitch').value).toFixed(2); };
      $('pitch').addEventListener('input', pitchLabel);
      $('pitch').addEventListener('preset-applied', pitchLabel);
      $('dlBtn').addEventListener('click', async () => {
        const key = $('forest').value;
        await fetch(api('download?forest=' + key), { method: 'POST' });
        $('dlBtn').disabled = true;
        const poll = setInterval(async () => {
          const j = await (await fetch(api('job?forest=' + key))).json();
          ctx.status(j.done ? (j.error || 'Téléchargement terminé.') : `Téléchargement… rangée ${j.row}/${j.rows}`);
          if (j.done) { clearInterval(poll); $('dlBtn').disabled = false; $('dlBtn').style.display = 'none'; lastQuery = ''; refresh(true); }
        }, 2000);
      });

      return {
        ready: () => !!cls,
        draw,
        buildSVG,
        exportName() {
          const p = params(), f = forests[p.forest];
          return `${f.name}_plotter${p.preset.tag}_margin${p.margin}mm_pen${p.pen}` +
            (p.pitch !== p.pen ? `_pitch${p.pitch}` : '') + `_true-area` + (p.block > 1 ? `_block${p.block}` : '') +
            (p.layersMode === 'ghost' ? '_GHOST' : p.layersMode === 'forest' ? '_FORET' : '') + `.svg`;
        },
        layers: () => [
          { n: 1, label: 'Vert', color: GREEN, fg: '#333' },
          { n: 2, label: 'Rose', color: PINK },
        ],
        describe(layer) {
          const p = params();
          const cg = p.layersMode === 'ghost' ? 0 : counts.g, cp = p.layersMode === 'forest' ? 0 : counts.p;
          const n = layer === 1 ? cg : layer === 2 ? cp : cg + cp;
          return `le rendu actuel — ~${(n * p.preset.copies.length).toLocaleString('fr')} points`;
        },
        onMachineChange(kind) { if (kind === 'geometry') refresh(); else ctx.redraw(); },
      };
    },
  });
})();
