/* ==========================================================================
   Squelch level solver / difficulty meter.
   --------------------------------------------------------------------------
   Exhaustively searches single-branch levels (no splitter/coupler/combiner/
   repeater) for the FEWEST components that win, then counts how many distinct
   optimal layouts exist. Few solutions = a tight puzzle; many = mush.

   Mirrors game.js rules. Anything it finds is re-validated in the real browser
   simulator by playtest.js, so divergence cannot hide.
   ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const SHOT = path.join(ROOT, 'tools', 'artifacts') + path.sep;
fs.mkdirSync(SHOT, { recursive: true });

function loadLevels() {
  const m = { exports: {} };
  new Function('module', fs.readFileSync(path.join(ROOT, 'levels.js'), 'utf8') +
    '\nmodule.exports = { LEVELS, DEMO_LEVEL };')(m);
  return m.exports;
}

const DIRS = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const REFLECT = {
  NE: { S: 'E', W: 'N' }, ES: { W: 'S', N: 'E' },
  SW: { N: 'W', E: 'S' }, WN: { E: 'N', S: 'W' }
};
const REFLECTOR_ROTS = ['NE', 'ES', 'SW', 'WN'];
const GAIN = 30, MIX_LOSS = 10;
const UNSUPPORTED = ['splitter', 'coupler', 'combiner', 'repeater'];

const key = (x, y) => x + ',' + y;

function analyse(lv) {
  const inv = lv.inventory || {};
  const kinds = Object.keys(inv).filter(t => (inv[t] | 0) > 0);
  if (kinds.some(t => UNSUPPORTED.includes(t))) {
    return { supported: false, reason: 'uses ' + kinds.filter(t => UNSUPPORTED.includes(t)).join('/') };
  }
  if (lv.rx.length !== 1) return { supported: false, reason: 'multiple receivers' };

  const wallSet = new Set((lv.walls || []).map(w => key(w[0], w[1])));
  const filterMap = new Map((lv.filters || []).map(f => [key(f.x, f.y), f]));
  const noiseSrc = new Set((lv.noise || []).map(n => key(n.x, n.y)));
  const rx = lv.rx[0];

  const drain = [];
  for (let y = 0; y < lv.rows; y++) {
    drain[y] = [];
    for (let x = 0; x < lv.cols; x++) {
      let d = 0;
      for (const n of lv.noise || []) {
        if (Math.max(Math.abs(x - n.x), Math.abs(y - n.y)) <= n.r) d += n.drain;
      }
      drain[y][x] = d;
    }
  }

  const placeable = (x, y) =>
    !(lv.tx.x === x && lv.tx.y === y) && !(rx.x === x && rx.y === y) &&
    !wallSet.has(key(x, y)) && !filterMap.has(key(x, y)) && !noiseSrc.has(key(x, y));

  const freqs = lv.frequencies || [null];
  const stockOrder = kinds.slice().sort();

  /* ---- core search -------------------------------------------------- */
  // limit: max components. collect: null (existence) or an array to fill.
  function search(limit, startFreq, collect) {
    const memo = new Map();
    let best = null;
    let nodes = 0;
    const CAP = 4e6, SOL_CAP = 400;

    const stock = {};
    for (const t of stockOrder) stock[t] = inv[t] | 0;

    const placed = new Map();
    const onPath = new Set();

    function stockKey() { return stockOrder.map(t => stock[t]).join('.'); }

    function step(x, y, dir, s, freq, used) {
      if (++nodes > CAP) return;
      if (collect && collect.length >= SOL_CAP) return;

      const d = DIRS[dir];
      const nx = x + d[0], ny = y + d[1];
      if (nx < 0 || ny < 0 || nx >= lv.cols || ny >= lv.rows) return;

      let ns = s - lv.decay - drain[ny][nx];
      if (ns <= 0) return;
      const k = key(nx, ny);
      if (wallSet.has(k)) return;

      const f = filterMap.get(k);
      if (f && !(freq !== null && freq >= f.lo && freq <= f.hi)) return;

      if (nx === rx.x && ny === rx.y) {
        const all = [...placed].map(([kk, v]) => kk + ':' + v.type + ':' + v.or).sort();
        // The route is what the player has to FIND; where exactly an amplifier
        // sits inside its survivable window is forgiveness, not puzzle content.
        const route = [...placed].filter(([, v]) => v.type !== 'amplifier')
          .map(([kk, v]) => kk + ':' + v.type + ':' + v.or).sort();
        const sol = { parts: used, arrival: ns, layout: all, route };
        if (collect) collect.push(sol);
        if (!best || sol.parts < best.parts || (sol.parts === best.parts && sol.arrival > best.arrival)) best = sol;
        return;
      }

      const stateKey = k + '|' + dir + '|' + freq + '|' + stockKey();
      if (!collect) {
        const seen = memo.get(stateKey);
        if (seen !== undefined && seen >= ns) return;
        memo.set(stateKey, ns);
      }

      const guard = k + '|' + dir;
      if (onPath.has(guard)) return;
      onPath.add(guard);

      const existing = placed.get(k);
      if (existing) {
        applyAndGo(existing.type, existing.or, nx, ny, dir, ns, freq, used, false);
      } else {
        // 1. leave the tile empty
        step(nx, ny, dir, ns, freq, used);
        // 2. or spend a component here
        if (used < limit && placeable(nx, ny)) {
          for (const t of stockOrder) {
            if (stock[t] <= 0) continue;
            for (const or of orientationsFor(t, dir)) {
              stock[t]--;
              placed.set(k, { type: t, or });
              applyAndGo(t, or, nx, ny, dir, ns, freq, used + 1, true);
              placed.delete(k);
              stock[t]++;
            }
          }
        }
      }
      onPath.delete(guard);
    }

    function applyAndGo(type, or, nx, ny, dir, ns, freq, used) {
      if (type === 'reflector') {
        const nd = REFLECT[or][dir];
        if (!nd) return;
        step(nx, ny, nd, ns, freq, used);
      } else if (type === 'amplifier') {
        if (or !== dir) return;
        step(nx, ny, dir, ns + GAIN, freq, used);
      } else if (type === 'mixer') {
        const nf = or === 'up' ? freq + (lv.lo || 0) : freq - (lv.lo || 0);
        if (freq === null || nf <= 0) return;
        const s2 = ns - MIX_LOSS;
        if (s2 <= 0) return;
        step(nx, ny, dir, s2, nf, used);
      }
    }

    function orientationsFor(type, dir) {
      if (type === 'reflector') return REFLECTOR_ROTS.filter(o => REFLECT[o][dir]);
      if (type === 'amplifier') return [dir];
      if (type === 'mixer') return ['up', 'down'];
      return [];
    }

    step(lv.tx.x, lv.tx.y, lv.tx.dir, lv.startStrength, startFreq, 0);
    return { best, nodes, capped: nodes > CAP };
  }

  /* ---- minimum parts across every selectable frequency --------------- */
  const totalStock = stockOrder.reduce((n, t) => n + inv[t], 0);
  let min = null, minFreq = null;
  for (let limit = 0; limit <= totalStock && min === null; limit++) {
    for (const fq of freqs) {
      const r = search(limit, fq, null);
      if (r.best) { min = limit; minFreq = fq; break; }
    }
  }
  if (min === null) return { supported: true, solvable: false };

  // How many distinct layouts hit that minimum, and the best arrival among them
  const found = [];
  for (const fq of freqs) search(min, fq, found);
  // What is the STRONGEST arrival reachable inside the par component budget?
  // That, not the cheapest win, is what the three-star target actually asks.
  let atPar = null;
  const starRoutes = new Set();
  for (const fq of freqs) {
    const pool = [];
    search(lv.par.components, fq, pool);
    for (const s of pool) {
      if (!atPar || s.arrival > atPar.arrival) atPar = s;
      // Routes that actually earn three stars: inside par on BOTH counts.
      if (s.parts <= lv.par.components && Math.round(s.arrival) >= lv.par.strength) {
        starRoutes.add(s.route.join('|'));
      }
    }
  }

  const optimal = found.filter(s => s.parts === min);
  const distinct = new Set(optimal.map(s => s.layout.join('|')));
  const routes = new Set(optimal.map(s => s.route.join('|')));
  const bestArrival = optimal.reduce((m, s) => Math.max(m, s.arrival), 0);

  return {
    supported: true, solvable: true,
    minParts: min, freq: minFreq,
    solutions: distinct.size, routes: routes.size, routeList: [...routes],
    capped: optimal.length >= 400,
    bestArrival: Math.round(bestArrival),
    starRoutes: starRoutes.size,
    parArrival: atPar ? Math.round(atPar.arrival) : null,
    parLayout: atPar ? atPar.layout : null,
    parParts: atPar ? atPar.parts : null,
    stock: totalStock
  };
}

/* ---- report ---------------------------------------------------------- */
const { LEVELS } = loadLevels();

// `node solver.js 8` dumps every optimal route for one level, so a design can
// be tightened against the specific alternatives that exist.
const only = process.argv[2] ? Number(process.argv[2]) : null;
if (only) {
  const lv = LEVELS.find(l => l.id === only);
  const a = analyse(lv);
  console.log('L' + only + ' ' + lv.name + ' — min ' + a.minParts + ' parts, ' +
    a.routes + ' routes, best arrival ' + a.bestArrival);
  console.log(JSON.stringify(a.routeList, null, 1));
  console.log('best within par (' + lv.par.components + ' parts): arrives ' + a.parArrival +
    ' using ' + a.parParts + '\n ' + JSON.stringify(a.parLayout));
  process.exit(0);
}
console.log('lvl  name              stock  min  par  routes  3star  best/par');
console.log('-'.repeat(72));
let flags = 0;
for (const lv of LEVELS) {
  const a = analyse(lv);
  if (!a.supported) {
    console.log(String(lv.id).padStart(3) + '  ' + lv.name.padEnd(18) + '  (' + a.reason + ')');
    continue;
  }
  if (!a.solvable) {
    console.log(String(lv.id).padStart(3) + '  ' + lv.name.padEnd(18) + '  UNSOLVABLE');
    flags++;
    continue;
  }
  const notes = [];
  if (a.parArrival !== null && a.parArrival < lv.par.strength) {
    notes.push('THREE STARS IMPOSSIBLE: best within par is ' + a.parArrival);
  } else if (a.starRoutes === 0) {
    notes.push('no three-star route found');
  } else if (a.starRoutes > 4) {
    notes.push('LOOSE: ' + a.starRoutes + ' different routes all three-star it');
  }
  if (notes.length) flags++;
  console.log(
    String(lv.id).padStart(3) + '  ' + lv.name.padEnd(18) +
    String(a.stock).padStart(5) + String(a.minParts).padStart(5) +
    String(lv.par.components).padStart(5) +
    String(a.capped ? '400+' : a.routes).padStart(8) +
    String(a.starRoutes).padStart(8) +
    ('  ' + a.parArrival + '/' + lv.par.strength).padStart(12) +
    (notes.length ? '\n     -> ' + notes.join('; ') : '')
  );
}
console.log('\n' + (flags ? flags + ' level(s) flagged' : 'all analysed levels look tight'));
