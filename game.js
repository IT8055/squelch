/* ==========================================================================
   Squelch — RF routing puzzle
   --------------------------------------------------------------------------
   One file, no dependencies. Sections:
     constants · state · audio · storage · orientation gate · layout
     renderer · simulation · input · UI · level select · boot
   ========================================================================== */
'use strict';

/* --------------------------------------------------------------------------
   Constants
   -------------------------------------------------------------------------- */

const DIRS = {
  N: { dx:  0, dy: -1, angle: -Math.PI / 2 },
  E: { dx:  1, dy:  0, angle: 0 },
  S: { dx:  0, dy:  1, angle: Math.PI / 2 },
  W: { dx: -1, dy:  0, angle: Math.PI }
};

/* Reflectors are corner pieces, not mirrors: each connects two adjacent sides
   of its tile, so all four rotations are distinct. A signal arriving on either
   connected side leaves by the other; arriving on either other side is blocked.
   Keyed by travel direction, since a signal heading E enters by the W side. */
const REFLECT = {
  NE: { S: 'E', W: 'N' },      // ┗  connects north and east
  ES: { W: 'S', N: 'E' },      // ┏  connects east and south
  SW: { N: 'W', E: 'S' },      // ┓  connects south and west
  WN: { E: 'N', S: 'W' }       // ┛  connects west and north
};

const CORNER_LABEL = {
  NE: 'north ↔ east', ES: 'east ↔ south', SW: 'south ↔ west', WN: 'west ↔ north'
};

const PERPENDICULAR = { E: ['N', 'S'], W: ['N', 'S'], N: ['E', 'W'], S: ['E', 'W'] };
const CLOCKWISE = { E: 'S', S: 'W', W: 'N', N: 'E' };

const DIR_NAME = { N: 'north', E: 'east', S: 'south', W: 'west' };

/* Tuning lives here so levels.js stays pure data. */
const COMPONENTS = {
  reflector: { label: 'Reflector', color: '#7fd4ff', rotations: ['NE', 'ES', 'SW', 'WN'],
               blurb: 'Connects two adjacent sides. The signal must arrive on one of them.' },
  amplifier: { label: 'Amplifier', color: '#8affa0', rotations: ['E', 'S', 'W', 'N'], gain: 30,
               blurb: 'Adds a flat +30 dBu, not a percentage. One-way: must face the way the signal travels.' },
  splitter:  { label: 'Splitter',  color: '#c79bff', rotations: ['E', 'S', 'W', 'N'], ratio: 0.55,
               blurb: 'Takes the signal head-on and sends 55% of it out of each side.' },
  coupler:   { label: 'Coupler',   color: '#9ad4a0', rotations: ['E', 'S', 'W', 'N'],
               through: 0.75, tap: 0.25,
               blurb: 'Passes 75% straight on and taps 25% off to its right.' },
  combiner:  { label: 'Combiner',  color: '#ffd08a', rotations: ['E', 'S', 'W', 'N'],
               blurb: 'Waits for signals on both sides, then sends their sum onward.' },
  mixer:     { label: 'Mixer',     color: '#ff9ae0', rotations: ['up', 'down'], loss: 10,
               blurb: 'Shifts the frequency by the level LO. Costs a flat 10 dBu.' },
  repeater:  { label: 'Repeater',  color: '#ff8fb1', rotations: ['*'], radius: 1,
               blurb: 'Restores full strength to every tile within one square.' }
};

const ORDER = ['reflector', 'amplifier', 'splitter', 'coupler', 'combiner', 'mixer', 'repeater'];

const PALETTE = {
  boardBg:   '#0a0f16',
  tile:      '#0e151e',
  tileEdge:  '#182433',
  wall:      '#1b2432',
  wallEdge:  '#2b394c',
  wallHatch: '#0b1017',
  noise:     '#ff5f56',
  tx:        '#35e0d0',
  rx:        '#ffb648',
  pass:      '#5ee08d',
  block:     '#ff5f56',
  beamHot:   '#7ffff0',
  beamCold:  '#ff6a4d'
};

const FAIL_TEXT = {
  dead:     (f) => 'Signal died at ' + f.x + ',' + f.y + '. It ran out of strength before it arrived.',
  blocked:  (f) => 'Blocked by a wall at ' + f.x + ',' + f.y + '.',
  edge:     (f) => 'Signal ran off the grid past ' + f.x + ',' + f.y + '.',
  filter:   (f) => 'Frequency mismatch at the filter on ' + f.x + ',' + f.y + '. It carried ' +
                   f.at + ' MHz; the filter passes ' + f.band.lo + '–' + f.band.hi + ' MHz.',
  reflect:  (f) => 'Reflector at ' + f.x + ',' + f.y + ' was hit on a side it does not connect ' +
                   '(it joins ' + CORNER_LABEL[f.or] + '). Rotate it.',
  amp:      (f) => 'Amplifier at ' + f.x + ',' + f.y + ' was fed from behind. It only works one way.',
  split:    (f) => 'Splitter at ' + f.x + ',' + f.y + ' was fed from the side. It takes the signal head-on.',
  couple:   (f) => 'Coupler at ' + f.x + ',' + f.y + ' was fed from the side. It takes the signal head-on.',
  combside: (f) => 'Combiner at ' + f.x + ',' + f.y + ' was fed head-on. It takes two inputs from its sides.',
  combine:  (f) => 'Combiner at ' + f.x + ',' + f.y + ' only ever received one input, so nothing came out.',
  mix:      (f) => 'Mixer at ' + f.x + ',' + f.y + ' produced ' + f.to + ' MHz, which is not a real frequency.',
  loop:     (f) => 'Signal caught in a loop at ' + f.x + ',' + f.y + '.',
  none:     ()  => 'No path reaches every receiver.'
};

/* Which failure is most worth telling the player about. */
const FAIL_PRIORITY = ['filter', 'mix', 'reflect', 'amp', 'split', 'couple', 'combside',
                       'combine', 'blocked', 'dead', 'loop', 'edge'];

const MAX_DPR = 3;
const MIN_TILE = 44;              // touch-target floor; padding gives way first
const BOARD_PADS = [8, 4, 0];
const HIT_PAD = 6;                // forgiving tap padding beyond the board rim
const LONG_PRESS_MS = 450;
const TAP_SLOP = 12;              // px of finger travel still counted as a tap
const MS_PER_TILE = 135;          // beam travel speed — slow enough to read
const SAVE_KEY = 'squelch.progress.v2';   // v1 progress predates the level rebuild
const MUTE_KEY = 'squelch.muted.v1';

/* --------------------------------------------------------------------------
   State
   -------------------------------------------------------------------------- */

const state = {
  level: null,
  board: new Map(),        // 'x,y' -> { type, rot }
  stock: {},               // remaining inventory this attempt
  frequency: null,
  selected: null,          // tray component type awaiting placement
  pendingRot: 0,           // orientation the next placement will use
  focus: null,             // {x,y} last piece placed or tapped — Rotate acts here
  menuAt: null,            // {x,y} of the piece whose menu is open
  sim: null,               // last simulation result
  beam: { segments: [], maxStep: 0, progress: 0, running: false, done: false },
  layout: { tile: 0, ox: 0, oy: 0, w: 0, h: 0, cssW: 0, cssH: 0, dpr: 1 },
  progress: {},            // levelId -> stars
  gated: false,
  needsRelayout: false,
  screen: 'levels'
};

const els = {};
let ctx = null;

const key = (x, y) => x + ',' + y;
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

/* --------------------------------------------------------------------------
   Audio — small WebAudio synth, no assets. Everything is a shaped oscillator.
   -------------------------------------------------------------------------- */

const Sound = (() => {
  let actx = null, master = null, muted = false;

  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (_) {}

  function ensure() {
    if (actx) return actx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      actx = new AC();
      master = actx.createGain();
      master.gain.value = 0.20;
      master.connect(actx.destination);
    } catch (_) { actx = null; }
    return actx;
  }

  /* Autoplay policy: contexts start suspended until a real gesture. */
  function unlock() {
    const a = ensure();
    if (a && a.state === 'suspended') a.resume().catch(() => {});
  }

  function tone(o) {
    if (muted) return;
    const a = ensure();
    if (!a || a.state === 'suspended') return;
    const t0 = a.currentTime + (o.delay || 0);
    const dur = o.dur || 0.08;
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.from, t0);
    if (o.to && o.to !== o.from) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t0 + dur);
    // Short attack, exponential tail — avoids clicks without needing samples.
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.3, t0 + Math.min(0.012, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  return {
    unlock,
    isMuted: () => muted,
    toggle() {
      muted = !muted;
      try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (_) {}
      if (!muted) { unlock(); tone({ from: 880, dur: 0.06, type: 'square', vol: 0.25 }); }
      return muted;
    },
    select()  { tone({ from: 760, to: 900, dur: 0.05, type: 'square', vol: 0.16 }); },
    place()   { tone({ from: 320, to: 190, dur: 0.11, type: 'triangle', vol: 0.34 }); },
    remove()  { tone({ from: 240, to: 110, dur: 0.10, type: 'sawtooth', vol: 0.22 }); },
    rotate()  { tone({ from: 1150, to: 1400, dur: 0.045, type: 'square', vol: 0.14 }); },
    deny()    { tone({ from: 170, to: 120, dur: 0.13, type: 'sawtooth', vol: 0.26 }); },
    tune()    { tone({ from: 500, to: 1100, dur: 0.10, type: 'sine', vol: 0.22 }); },
    runStart(){ tone({ from: 200, to: 700, dur: 0.20, type: 'sine', vol: 0.26 }); },
    /* Pitch tracks remaining strength, so you HEAR the signal weakening. */
    step(ratio) {
      tone({ from: 180 + 760 * clamp(ratio, 0, 1), dur: 0.05, type: 'sine', vol: 0.13 });
    },
    amp()     { tone({ from: 420, to: 950, dur: 0.13, type: 'triangle', vol: 0.28 }); },
    split()   { tone({ from: 600, to: 420, dur: 0.10, type: 'triangle', vol: 0.22 });
                tone({ from: 600, to: 820, dur: 0.10, type: 'triangle', vol: 0.22, delay: 0.03 }); },
    mix()     { tone({ from: 300, to: 1200, dur: 0.18, type: 'sawtooth', vol: 0.18 }); },
    combine() { tone({ from: 380, to: 760, dur: 0.16, type: 'triangle', vol: 0.28 }); },
    repeat()  { tone({ from: 500, to: 1500, dur: 0.16, type: 'sine', vol: 0.26 }); },
    win(stars) {
      const notes = [523, 659, 784, 1047];
      for (let i = 0; i < stars + 1; i++) {
        tone({ from: notes[i], dur: 0.24, type: 'triangle', vol: 0.30, delay: i * 0.11 });
      }
    },
    fail() {
      tone({ from: 300, to: 90, dur: 0.42, type: 'sawtooth', vol: 0.28 });
    }
  };
})();

/* --------------------------------------------------------------------------
   Progress persistence
   -------------------------------------------------------------------------- */

function loadProgress() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_) {
    return {};                     // private mode, disabled storage — play on
  }
}

function saveProgress() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state.progress)); } catch (_) {}
}

function starsFor(id) { return state.progress[id] | 0; }
function isUnlocked(id) { return id === 1 || starsFor(id - 1) > 0; }

function recordResult(id, stars) {
  if (stars > starsFor(id)) {
    state.progress[id] = stars;
    saveProgress();
  }
}

/* --------------------------------------------------------------------------
   Orientation gate
   -------------------------------------------------------------------------- */

const portraitMQ = window.matchMedia('(orientation: portrait) and (max-width: 900px)');

function isPortraitBlocked() {
  if (portraitMQ.matches) return true;
  return window.innerHeight > window.innerWidth && window.innerWidth <= 900;
}

function applyGate() {
  const blocked = isPortraitBlocked();
  state.gated = blocked;
  document.body.classList.toggle('force-rotate-gate', blocked);
  els.gate.setAttribute('aria-hidden', blocked ? 'false' : 'true');
  if (!blocked && state.needsRelayout) {
    state.needsRelayout = false;
    relayout();
  }
}

/* Best effort only: works when installed or fullscreen, rejected by iOS
   Safari. The CSS gate is the actual guarantee. */
let lockAttempted = false;
function tryLockLandscape() {
  if (lockAttempted) return;
  lockAttempted = true;
  const so = screen.orientation;
  if (!so || typeof so.lock !== 'function') return;
  try {
    const p = so.lock('landscape');
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (_) {}
}

/* --------------------------------------------------------------------------
   Layout — everything derived from the live viewport, never fixed pixels
   -------------------------------------------------------------------------- */

function relayout() {
  if (state.gated || !state.level) { state.needsRelayout = true; return; }

  const rect = els.gridWrap.getBoundingClientRect();
  // Round rather than floor: #grid-wrap clips overflow, so matching its
  // fractional size exactly beats leaving a sliver of unpainted background.
  const cssW = Math.round(rect.width);
  const cssH = Math.round(rect.height);
  if (cssW < 2 || cssH < 2) { state.needsRelayout = true; return; }

  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const L = state.layout;
  L.cssW = cssW; L.cssH = cssH; L.dpr = dpr;

  els.canvas.style.width = cssW + 'px';
  els.canvas.style.height = cssH + 'px';
  els.canvas.width = Math.round(cssW * dpr);
  els.canvas.height = Math.round(cssH * dpr);

  const lv = state.level;
  const fit = (pad) => Math.floor(Math.min(
    (cssW - pad * 2) / lv.cols,
    (cssH - pad * 2) / lv.rows
  ));

  // Take the widest board margin that still clears the touch-target floor.
  // On a short landscape phone the margin is what gives, not the tile.
  let tile = fit(BOARD_PADS[BOARD_PADS.length - 1]);
  for (const pad of BOARD_PADS) {
    const t = fit(pad);
    if (t >= MIN_TILE) { tile = t; break; }
  }

  L.tile = Math.max(tile, 12);
  L.w = L.tile * lv.cols;
  L.h = L.tile * lv.rows;
  L.ox = Math.round((cssW - L.w) / 2);
  L.oy = Math.round((cssH - L.h) / 2);

  if (state.menuAt) positionMenu(state.menuAt);
  draw();
}

function cellToScreen(x, y) {
  const L = state.layout;
  return { x: L.ox + x * L.tile, y: L.oy + y * L.tile, size: L.tile };
}

function screenToCell(px, py) {
  const L = state.layout;
  const lv = state.level;
  if (!L.tile || !lv) return null;
  // HIT_PAD widens the board's outer edge so rim tiles stay easy to hit.
  if (px < L.ox - HIT_PAD || px > L.ox + L.w + HIT_PAD) return null;
  if (py < L.oy - HIT_PAD || py > L.oy + L.h + HIT_PAD) return null;
  return {
    x: clamp(Math.floor((px - L.ox) / L.tile), 0, lv.cols - 1),
    y: clamp(Math.floor((py - L.oy) / L.tile), 0, lv.rows - 1)
  };
}

/* --------------------------------------------------------------------------
   Board queries
   -------------------------------------------------------------------------- */

const isWall = (x, y) => state.level.walls.some(w => w[0] === x && w[1] === y);
const isTx = (x, y) => state.level.tx.x === x && state.level.tx.y === y;
const rxIndexAt = (x, y) => state.level.rx.findIndex(r => r.x === x && r.y === y);
const filterAt = (x, y) => (state.level.filters || []).find(f => f.x === x && f.y === y) || null;
const noiseAt = (x, y) => (state.level.noise || []).find(n => n.x === x && n.y === y) || null;

function noiseDrainAt(x, y) {
  let drain = 0;
  for (const n of state.level.noise || []) {
    if (Math.max(Math.abs(x - n.x), Math.abs(y - n.y)) <= n.r) drain += n.drain;
  }
  return drain;
}

function repeaterCovers(x, y) {
  const r = COMPONENTS.repeater.radius;
  for (const [k, piece] of state.board) {
    if (piece.type !== 'repeater') continue;
    const [px, py] = k.split(',').map(Number);
    if (Math.max(Math.abs(x - px), Math.abs(y - py)) <= r) return true;
  }
  return false;
}

function canPlace(x, y) {
  if (isTx(x, y) || rxIndexAt(x, y) >= 0) return false;
  if (isWall(x, y) || filterAt(x, y) || noiseAt(x, y)) return false;
  return !state.board.has(key(x, y));
}

function orientOf(piece) { return COMPONENTS[piece.type].rotations[piece.rot]; }
function passes(f, freq) { return freq !== null && freq >= f.lo && freq <= f.hi; }

/* --------------------------------------------------------------------------
   Simulation
   --------------------------------------------------------------------------
   Traces every branch to termination. A branch that dies is only a failure if
   some receiver ends up unfed — feeding them all wins regardless of strays.
   Frequency travels with the branch, so a mixer can retune part of a route.
   -------------------------------------------------------------------------- */

function simulate() {
  const lv = state.level;
  const tileStrength = new Map();
  const tileFreq = new Map();
  const segments = [];
  const arrivals = new Map();
  const fails = [];
  const pendingCombine = new Map();   // 'x,y' -> a half-fed combiner

  const maxSteps = lv.cols * lv.rows * 4;
  const branches = [{
    x: lv.tx.x, y: lv.tx.y, dir: lv.tx.dir,
    s: lv.startStrength, freq: state.frequency, step: 0, seen: new Set()
  }];
  tileStrength.set(key(lv.tx.x, lv.tx.y), lv.startStrength);

  let spawned = 0;
  while (branches.length) {
    const b = branches.pop();
    let x = b.x, y = b.y, dir = b.dir, s = b.s, step = b.step, freq = b.freq;
    const seen = b.seen;

    for (;;) {
      if (step > maxSteps) { fails.push({ code: 'loop', x, y }); break; }

      const d = DIRS[dir];
      const nx = x + d.dx, ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= lv.cols || ny >= lv.rows) {
        fails.push({ code: 'edge', x, y });
        break;
      }

      step++;
      s -= lv.decay;
      s -= noiseDrainAt(nx, ny);
      let regen = false;
      if (repeaterCovers(nx, ny) && s < lv.startStrength) { s = lv.startStrength; regen = true; }

      segments.push({ x0: x, y0: y, x1: nx, y1: ny, s, step, regen });
      const k = key(nx, ny);
      const prev = tileStrength.has(k) ? tileStrength.get(k) : -Infinity;
      tileStrength.set(k, Math.max(prev, s));
      tileFreq.set(k, freq);

      if (s <= 0) { fails.push({ code: 'dead', x: nx, y: ny }); break; }
      if (isWall(nx, ny)) { fails.push({ code: 'blocked', x: nx, y: ny }); break; }

      const f = filterAt(nx, ny);
      if (f && !passes(f, freq)) {
        fails.push({ code: 'filter', x: nx, y: ny, band: f, at: freq === null ? 'no' : freq });
        break;
      }

      const ri = rxIndexAt(nx, ny);
      if (ri >= 0) {
        const rk = 'rx' + ri;
        arrivals.set(rk, Math.max(arrivals.has(rk) ? arrivals.get(rk) : -Infinity, s));
        break;                       // the receiver absorbs the signal
      }

      const piece = state.board.get(k);
      if (piece) {
        const or = orientOf(piece);

        if (piece.type === 'reflector') {
          const turned = REFLECT[or][dir];
          if (!turned) { fails.push({ code: 'reflect', x: nx, y: ny, or }); break; }
          dir = turned;

        } else if (piece.type === 'amplifier') {
          if (dir !== or) { fails.push({ code: 'amp', x: nx, y: ny }); break; }
          s += COMPONENTS.amplifier.gain;
          tileStrength.set(k, s);      // report what LEFT, as mixer/combiner do
          segments[segments.length - 1].boost = true;

        } else if (piece.type === 'splitter') {
          if (dir !== or) { fails.push({ code: 'split', x: nx, y: ny }); break; }
          const child = s * COMPONENTS.splitter.ratio;
          segments[segments.length - 1].fork = true;
          for (const nd of PERPENDICULAR[or]) {
            if (spawned++ < 64) {
              branches.push({ x: nx, y: ny, dir: nd, s: child, freq, step, seen: new Set(seen) });
            }
          }
          break;

        } else if (piece.type === 'coupler') {
          if (dir !== or) { fails.push({ code: 'couple', x: nx, y: ny }); break; }
          segments[segments.length - 1].fork = true;
          if (spawned++ < 64) {
            branches.push({
              x: nx, y: ny, dir: CLOCKWISE[or], s: s * COMPONENTS.coupler.tap,
              freq, step, seen: new Set(seen)
            });
          }
          s *= COMPONENTS.coupler.through;   // main run carries on unturned

        } else if (piece.type === 'combiner') {
          if (PERPENDICULAR[or].indexOf(dir) < 0) {
            fails.push({ code: 'combside', x: nx, y: ny });
            break;
          }
          const held = pendingCombine.get(k);
          if (held && held.dir !== dir) {
            // Second input has arrived — merge and carry on as one signal.
            pendingCombine.delete(k);
            s += held.s;
            step = Math.max(step, held.step);
            dir = or;
            segments[segments.length - 1].merge = true;
            tileStrength.set(k, s);       // report the sum, not the larger input
          } else {
            // First input: park it. The partner branch resumes from here.
            pendingCombine.set(k, { dir, s, step, freq, x: nx, y: ny });
            break;
          }

        } else if (piece.type === 'mixer') {
          const lo = lv.lo || 0;
          const next = or === 'up' ? (freq || 0) + lo : (freq || 0) - lo;
          if (freq === null || next <= 0) {
            fails.push({ code: 'mix', x: nx, y: ny, to: next });
            break;
          }
          freq = next;
          s -= COMPONENTS.mixer.loss;
          segments[segments.length - 1].mixed = true;
          tileStrength.set(k, s);
          if (s <= 0) { fails.push({ code: 'dead', x: nx, y: ny }); break; }
        }
        /* repeater is positional — already applied above */
      }

      const sk = nx + ',' + ny + ',' + dir;
      if (seen.has(sk)) { fails.push({ code: 'loop', x: nx, y: ny }); break; }
      seen.add(sk);

      x = nx; y = ny;
    }
  }

  const win = lv.rx.every((_, i) => arrivals.has('rx' + i));

  // A combiner left holding one input swallowed a signal — say so.
  if (!win) {
    for (const held of pendingCombine.values()) {
      fails.push({ code: 'combine', x: held.x, y: held.y });
    }
  }

  let minArrival = Infinity;
  for (const v of arrivals.values()) minArrival = Math.min(minArrival, v);
  if (!isFinite(minArrival)) minArrival = 0;

  let fail = null;
  if (!win) {
    for (const code of FAIL_PRIORITY) {
      const hit = fails.find(ff => ff.code === code);
      if (hit) { fail = hit; break; }
    }
    if (!fail) fail = { code: 'none' };
  }

  const used = state.board.size;
  let stars = 0;
  if (win) {
    stars = 1;
    if (used <= lv.par.components) stars++;
    if (Math.round(minArrival) >= lv.par.strength) stars++;
  }

  return { win, stars, used, minArrival, arrivals, segments, tileStrength, tileFreq, fail };
}

/* --------------------------------------------------------------------------
   Renderer
   -------------------------------------------------------------------------- */

function draw() {
  if (!ctx || !state.level || !state.layout.tile) return;
  const L = state.layout;

  ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
  ctx.clearRect(0, 0, L.cssW, L.cssH);
  ctx.fillStyle = PALETTE.boardBg;
  ctx.fillRect(0, 0, L.cssW, L.cssH);

  drawTiles();
  drawNoiseFields();
  drawRepeaterAuras();
  drawWalls();
  drawFilters();
  drawBeam();
  drawPlacedComponents();
  drawEndpoints();
  drawTileStrengths();
  drawSelectionHint();
}

function drawTiles() {
  const lv = state.level, L = state.layout;
  ctx.fillStyle = PALETTE.tile;
  ctx.strokeStyle = PALETTE.tileEdge;
  ctx.lineWidth = 1;
  for (let y = 0; y < lv.rows; y++) {
    for (let x = 0; x < lv.cols; x++) {
      const p = cellToScreen(x, y);
      ctx.fillRect(p.x + 1, p.y + 1, L.tile - 2, L.tile - 2);
      ctx.strokeRect(p.x + 1.5, p.y + 1.5, L.tile - 3, L.tile - 3);
    }
  }
}

function drawWalls() {
  const L = state.layout;
  for (const [x, y] of state.level.walls) {
    const p = cellToScreen(x, y);
    ctx.fillStyle = PALETTE.wall;
    ctx.fillRect(p.x + 1, p.y + 1, L.tile - 2, L.tile - 2);

    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x + 1, p.y + 1, L.tile - 2, L.tile - 2);
    ctx.clip();
    ctx.strokeStyle = PALETTE.wallHatch;
    ctx.lineWidth = Math.max(2, L.tile * 0.08);
    const step = Math.max(6, L.tile / 4);
    for (let i = -L.tile; i < L.tile * 2; i += step) {
      ctx.beginPath();
      ctx.moveTo(p.x + i, p.y);
      ctx.lineTo(p.x + i + L.tile, p.y + L.tile);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = PALETTE.wallEdge;
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x + 1.5, p.y + 1.5, L.tile - 3, L.tile - 3);
  }
}

function drawNoiseFields() {
  const lv = state.level, L = state.layout;
  for (const n of lv.noise || []) {
    for (let y = n.y - n.r; y <= n.y + n.r; y++) {
      for (let x = n.x - n.r; x <= n.x + n.r; x++) {
        if (x < 0 || y < 0 || x >= lv.cols || y >= lv.rows) continue;
        const p = cellToScreen(x, y);
        const dist = Math.max(Math.abs(x - n.x), Math.abs(y - n.y));
        ctx.fillStyle = 'rgba(255,95,86,' + (0.18 - dist * 0.045).toFixed(3) + ')';
        ctx.fillRect(p.x + 1, p.y + 1, L.tile - 2, L.tile - 2);
      }
    }
    const c = cellToScreen(n.x, n.y);
    const cx = c.x + L.tile / 2, cy = c.y + L.tile / 2;
    ctx.strokeStyle = PALETTE.noise;
    ctx.lineWidth = Math.max(1.5, L.tile * 0.05);
    for (let i = 1; i <= 3; i++) {
      ctx.globalAlpha = 0.75 - i * 0.16;
      ctx.beginPath();
      ctx.arc(cx, cy, L.tile * 0.12 * i, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = PALETTE.noise;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(2, L.tile * 0.07), 0, Math.PI * 2);
    ctx.fill();

    // Cost label so the hazard's bite is legible without running.
    if (L.tile >= 40) {
      ctx.fillStyle = PALETTE.noise;
      ctx.font = '700 ' + Math.round(L.tile * 0.18) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('−' + n.drain, cx, c.y + L.tile - L.tile * 0.10);
    }
  }
}

function drawRepeaterAuras() {
  const lv = state.level, L = state.layout;
  const r = COMPONENTS.repeater.radius;
  for (const [k, piece] of state.board) {
    if (piece.type !== 'repeater') continue;
    const [px, py] = k.split(',').map(Number);
    for (let y = py - r; y <= py + r; y++) {
      for (let x = px - r; x <= px + r; x++) {
        if (x < 0 || y < 0 || x >= lv.cols || y >= lv.rows) continue;
        const p = cellToScreen(x, y);
        ctx.fillStyle = 'rgba(255,143,177,0.13)';
        ctx.fillRect(p.x + 1, p.y + 1, L.tile - 2, L.tile - 2);
      }
    }
  }
}

function drawFilters() {
  const L = state.layout;
  for (const f of state.level.filters || []) {
    const p = cellToScreen(f.x, f.y);
    // After a run, judge the filter by the frequency that actually reached it
    // (a mixer upstream may have retuned the signal); otherwise by the TX.
    const seen = state.sim && state.sim.tileFreq.get(key(f.x, f.y));
    const at = (seen === undefined || seen === null) ? state.frequency : seen;
    const ok = passes(f, at);
    const col = ok ? PALETTE.pass : PALETTE.block;

    ctx.fillStyle = ok ? 'rgba(94,224,141,0.12)' : 'rgba(255,95,86,0.12)';
    ctx.fillRect(p.x + 1, p.y + 1, L.tile - 2, L.tile - 2);
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.5, L.tile * 0.04);
    ctx.strokeRect(p.x + 2, p.y + 2, L.tile - 4, L.tile - 4);

    drawFilterCurve(ctx, p.x, p.y, L.tile, col);

    if (L.tile >= 40) {
      ctx.fillStyle = col;
      ctx.font = '600 ' + Math.round(L.tile * 0.17) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(f.lo + '–' + f.hi, p.x + L.tile / 2, p.y + L.tile - L.tile * 0.09);
    }
  }
}

function drawFilterCurve(c, ox, oy, size, color) {
  const r = size / 2, cx = ox + r, cy = oy + r - size * 0.10;
  const a = r * 0.48;
  c.save();
  c.strokeStyle = color;
  c.lineWidth = Math.max(1.5, size * 0.06);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(cx - a, cy + a * 0.6);
  c.lineTo(cx - a * 0.4, cy + a * 0.6);
  c.lineTo(cx - a * 0.18, cy - a * 0.7);
  c.lineTo(cx + a * 0.18, cy - a * 0.7);
  c.lineTo(cx + a * 0.4, cy + a * 0.6);
  c.lineTo(cx + a, cy + a * 0.6);
  c.stroke();
  c.restore();
}

function drawBeam() {
  const B = state.beam;
  if (!B.segments.length) return;
  const L = state.layout;
  const half = L.tile / 2;
  const full = state.level.startStrength || 100;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const seg of B.segments) {
    if (seg.step > B.progress) continue;
    const x0 = L.ox + seg.x0 * L.tile + half;
    const y0 = L.oy + seg.y0 * L.tile + half;
    const x1 = L.ox + seg.x1 * L.tile + half;
    const y1 = L.oy + seg.y1 * L.tile + half;
    const t = clamp(seg.s / full, 0, 1);

    ctx.strokeStyle = mixColor(PALETTE.beamCold, PALETTE.beamHot, t);
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = Math.max(6, L.tile * 0.34);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(2, L.tile * 0.11);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }

  // Bright head on every branch still travelling.
  if (B.running) {
    for (const seg of B.segments) {
      if (seg.step > B.progress || seg.step < B.progress - 1) continue;
      const x1 = L.ox + seg.x1 * L.tile + half;
      const y1 = L.oy + seg.y1 * L.tile + half;
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#eafffd';
      ctx.beginPath();
      ctx.arc(x1, y1, Math.max(3, L.tile * 0.11), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  const fail = state.sim && state.sim.fail;
  if (fail && fail.x !== undefined && B.done) {
    const p = cellToScreen(fail.x, fail.y);
    ctx.save();
    ctx.strokeStyle = PALETTE.block;
    ctx.lineWidth = Math.max(2, L.tile * 0.07);
    const m = L.tile * 0.28;
    ctx.beginPath();
    ctx.moveTo(p.x + m, p.y + m); ctx.lineTo(p.x + L.tile - m, p.y + L.tile - m);
    ctx.moveTo(p.x + L.tile - m, p.y + m); ctx.lineTo(p.x + m, p.y + L.tile - m);
    ctx.stroke();
    ctx.restore();
  }
}

/* Per-tile strength readout — the clearest possible answer to "how fast does
   it run out?". Drawn once the run finishes so it never fights the beam. */
function drawTileStrengths() {
  if (!state.sim || !state.beam.done) return;
  const L = state.layout;
  if (L.tile < 38) return;
  const full = state.level.startStrength || 100;

  ctx.save();
  ctx.font = '700 ' + Math.round(L.tile * 0.20) + 'px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (const [k, s] of state.sim.tileStrength) {
    const [x, y] = k.split(',').map(Number);
    const p = cellToScreen(x, y);
    const t = clamp(s / full, 0, 1);
    ctx.fillStyle = mixColor(PALETTE.beamCold, PALETTE.beamHot, t);
    ctx.globalAlpha = 0.92;
    ctx.fillText(String(Math.max(0, Math.round(s))), p.x + L.tile * 0.10, p.y + L.tile * 0.08);
  }
  ctx.restore();
}

function mixColor(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = Math.round((pa >> 16 & 255) * (1 - t) + (pb >> 16 & 255) * t);
  const g = Math.round((pa >> 8 & 255) * (1 - t) + (pb >> 8 & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return 'rgb(' + r + ',' + g + ',' + bl + ')';
}

function drawEndpoints() {
  const lv = state.level, L = state.layout, r = L.tile / 2;

  const t = cellToScreen(lv.tx.x, lv.tx.y);
  const tcx = t.x + r, tcy = t.y + r;
  ctx.fillStyle = 'rgba(53,224,208,0.14)';
  ctx.fillRect(t.x + 1, t.y + 1, L.tile - 2, L.tile - 2);
  ctx.strokeStyle = PALETTE.tx;
  ctx.lineWidth = Math.max(1.5, L.tile * 0.045);
  ctx.strokeRect(t.x + 2, t.y + 2, L.tile - 4, L.tile - 4);
  ctx.beginPath();
  ctx.moveTo(tcx, tcy + r * 0.45);
  ctx.lineTo(tcx, tcy - r * 0.30);
  ctx.stroke();
  for (let i = 1; i <= 2; i++) {
    ctx.globalAlpha = 0.85 - i * 0.25;
    ctx.beginPath();
    ctx.arc(tcx, tcy - r * 0.30, r * 0.20 * i, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  drawArrow(tcx, tcy, lv.tx.dir, r * 0.62, PALETTE.tx);

  const arrivals = state.sim && state.sim.arrivals;
  lv.rx.forEach((rx, i) => {
    const p = cellToScreen(rx.x, rx.y);
    const cx = p.x + r, cy = p.y + r;
    const fed = arrivals && arrivals.has('rx' + i) && state.beam.done;
    ctx.fillStyle = fed ? 'rgba(94,224,141,0.20)' : 'rgba(255,182,72,0.12)';
    ctx.fillRect(p.x + 1, p.y + 1, L.tile - 2, L.tile - 2);
    ctx.strokeStyle = fed ? PALETTE.pass : PALETTE.rx;
    ctx.lineWidth = Math.max(1.5, L.tile * 0.045);
    ctx.strokeRect(p.x + 2, p.y + 2, L.tile - 4, L.tile - 4);
    for (let k = 1; k <= 2; k++) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.22 * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = fed ? PALETTE.pass : PALETTE.rx;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1.5, r * 0.10), 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawArrow(cx, cy, dir, len, color) {
  const d = DIRS[dir] || DIRS.E;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(d.angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(len, 0);
  ctx.lineTo(len - len * 0.42, -len * 0.30);
  ctx.lineTo(len - len * 0.42, len * 0.30);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPlacedComponents() {
  const L = state.layout;
  for (const [k, piece] of state.board) {
    const [x, y] = k.split(',').map(Number);
    const p = cellToScreen(x, y);
    const focused = state.focus && state.focus.x === x && state.focus.y === y;
    if (focused) {
      ctx.fillStyle = 'rgba(53,224,208,0.10)';
      ctx.fillRect(p.x + 1, p.y + 1, L.tile - 2, L.tile - 2);
      ctx.strokeStyle = PALETTE.tx;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(p.x + 2.5, p.y + 2.5, L.tile - 5, L.tile - 5);
      ctx.setLineDash([]);
    }
    // Knock the beam back under the part so the glyph stays readable where
    // the two overlap.
    ctx.fillStyle = 'rgba(10,15,22,0.5)';
    ctx.fillRect(p.x + 2, p.y + 2, L.tile - 4, L.tile - 4);

    drawComponentGlyph(ctx, piece.type, orientOf(piece), p.x, p.y, L.tile);

    // Every part that changes the signal states its number on the tile, the
    // same way noise sources and filters do.
    const label = componentValueLabel(piece.type, orientOf(piece));
    if (label && L.tile >= 40) {
      ctx.save();
      ctx.fillStyle = COMPONENTS[piece.type].color;
      ctx.font = '700 ' + Math.round(L.tile * 0.17) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(label, p.x + L.tile / 2, p.y + L.tile - L.tile * 0.09);
      ctx.restore();
    }
  }
}

/* Short "what this does to the signal" tag, shown on the tile and in the tray. */
function componentValueLabel(type, orient) {
  const C = COMPONENTS;
  switch (type) {
    case 'amplifier': return '+' + C.amplifier.gain;
    case 'splitter':  return Math.round(C.splitter.ratio * 100) + '%';
    case 'coupler':   return Math.round(C.coupler.through * 100) + '/' +
                             Math.round(C.coupler.tap * 100);
    case 'combiner':  return 'sum';
    case 'mixer':     return (orient === 'up' ? '+' : '−') + ((state.level && state.level.lo) || 0);
    case 'repeater':  return 'full';
    default:          return null;      // reflectors cost nothing
  }
}

function drawSelectionHint() {
  if (!state.selected) return;
  const lv = state.level, L = state.layout;
  ctx.save();
  ctx.strokeStyle = COMPONENTS[state.selected].color;
  ctx.globalAlpha = 0.30;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 4]);
  for (let y = 0; y < lv.rows; y++) {
    for (let x = 0; x < lv.cols; x++) {
      if (!canPlace(x, y)) continue;
      const p = cellToScreen(x, y);
      ctx.strokeRect(p.x + 3.5, p.y + 3.5, L.tile - 7, L.tile - 7);
    }
  }
  ctx.restore();
}

/* Component art, shared by the board and the tray icons. */
function drawComponentGlyph(c, type, orient, ox, oy, size) {
  const meta = COMPONENTS[type];
  if (!meta) return;
  const r = size / 2, cx = ox + r, cy = oy + r;
  const stroke = Math.max(1.5, size * 0.075);

  c.save();
  c.strokeStyle = meta.color;
  c.fillStyle = meta.color;
  c.lineWidth = stroke;
  c.lineCap = 'round';
  c.lineJoin = 'round';

  if (type === 'reflector') {
    // An elbow reaching the two sides it connects, drawn once and rotated in
    // 90° steps — so every rotation is visibly a different piece.
    const a = r * 0.74;
    const i = COMPONENTS.reflector.rotations.indexOf(orient);
    c.translate(cx, cy);
    c.rotate((i < 0 ? 0 : i) * Math.PI / 2);   // base pose is NE: up and right
    c.beginPath();
    c.moveTo(0, -a);
    c.lineTo(0, 0);
    c.lineTo(a, 0);
    c.stroke();
    // Faint 45° face showing which way it actually bounces.
    c.globalAlpha = 0.40;
    c.lineWidth = stroke * 0.55;
    c.beginPath();
    c.moveTo(-a * 0.42, -a * 0.42);
    c.lineTo(a * 0.42, a * 0.42);
    c.stroke();
    c.restore();
    return;
  }

  if (type === 'mixer') {
    // Standard mixer symbol: a circle with a cross, plus the conversion sense.
    const a = r * 0.46;
    c.translate(cx, cy);
    c.beginPath(); c.arc(0, 0, a, 0, Math.PI * 2); c.stroke();
    const d = a * 0.62;
    c.beginPath();
    c.moveTo(-d, -d); c.lineTo(d, d);
    c.moveTo(d, -d);  c.lineTo(-d, d);
    c.stroke();
    const up = orient === 'up';
    const ay = a * 1.55;
    c.lineWidth = stroke * 0.9;
    c.beginPath();
    c.moveTo(0, up ? ay : -ay); c.lineTo(0, up ? -ay : ay);
    c.stroke();
    c.beginPath();
    const tip = up ? -ay : ay, back = up ? -ay + a * 0.5 : ay - a * 0.5;
    c.moveTo(0, tip); c.lineTo(-a * 0.34, back); c.lineTo(a * 0.34, back);
    c.closePath(); c.fill();
    c.restore();
    return;
  }

  c.translate(cx, cy);
  c.rotate((DIRS[orient] || DIRS.E).angle);

  if (type === 'amplifier') {
    const a = r * 0.56;
    c.beginPath();
    c.moveTo(-a, -a); c.lineTo(a, 0); c.lineTo(-a, a); c.closePath();
    c.stroke();
    c.beginPath();
    c.moveTo(a, 0); c.lineTo(a * 1.38, 0);
    c.stroke();

  } else if (type === 'splitter') {
    // Stem takes the signal head-on; the bar throws it out both sides.
    const a = r * 0.60;
    c.beginPath();
    c.moveTo(-a * 1.05, 0); c.lineTo(0, 0);
    c.moveTo(0, -a); c.lineTo(0, a);
    c.stroke();
    for (const sy of [-1, 1]) {
      c.beginPath();
      c.moveTo(0, sy * a);
      c.lineTo(-a * 0.30, sy * (a - a * 0.36));
      c.moveTo(0, sy * a);
      c.lineTo(a * 0.30, sy * (a - a * 0.36));
      c.stroke();
    }

  } else if (type === 'coupler') {
    // Fat main line carrying on, thin tap peeling away to the right.
    const a = r * 0.66;
    c.beginPath();
    c.moveTo(-a, -a * 0.28); c.lineTo(a * 0.62, -a * 0.28);
    c.stroke();
    c.beginPath();
    c.moveTo(a, -a * 0.28);
    c.lineTo(a * 0.50, -a * 0.58); c.lineTo(a * 0.50, a * 0.02);
    c.closePath(); c.fill();

    c.lineWidth = stroke * 0.62;
    c.beginPath();
    c.moveTo(-a * 0.20, -a * 0.28);
    c.lineTo(-a * 0.20, a * 0.52);
    c.stroke();
    c.beginPath();
    c.moveTo(-a * 0.20, a * 0.92);
    c.lineTo(-a * 0.48, a * 0.46); c.lineTo(a * 0.08, a * 0.46);
    c.closePath(); c.fill();

  } else if (type === 'combiner') {
    // Inverse of the splitter: two sides in, one out.
    const a = r * 0.60;
    c.beginPath();
    c.moveTo(0, 0); c.lineTo(a * 1.05, 0);
    c.moveTo(0, -a); c.lineTo(0, a);
    c.stroke();
    c.beginPath();
    c.moveTo(a * 1.05, 0);
    c.lineTo(a * 0.62, -a * 0.30); c.lineTo(a * 0.62, a * 0.30);
    c.closePath(); c.fill();
    c.lineWidth = stroke * 0.7;
    for (const sy of [-1, 1]) {
      c.beginPath();
      c.moveTo(0, sy * a * 0.42);
      c.lineTo(-a * 0.26, sy * a * 0.72);
      c.moveTo(0, sy * a * 0.42);
      c.lineTo(a * 0.26, sy * a * 0.72);
      c.stroke();
    }

  } else if (type === 'repeater') {
    const a = r * 0.55;
    c.beginPath();
    c.arc(0, 0, a * 0.40, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = stroke * 0.75;
    for (let i = 1; i <= 2; i++) {
      c.globalAlpha = 0.8 - i * 0.22;
      c.beginPath();
      c.arc(0, 0, a * (0.40 + i * 0.36), 0, Math.PI * 2);
      c.stroke();
    }
  }

  c.restore();
}

/* --------------------------------------------------------------------------
   Run animation
   -------------------------------------------------------------------------- */

let beamRAF = 0;

function runSimulation() {
  closeMenu();
  hideTooltip();
  Sound.unlock();
  Sound.runStart();

  const sim = simulate();
  state.sim = sim;

  const maxStep = sim.segments.reduce((m, s) => Math.max(m, s.step), 0);
  state.beam = { segments: sim.segments, maxStep, progress: 0, running: true, done: false };

  // Deliberately unhurried: you should be able to watch the meter drain.
  const duration = clamp(maxStep * MS_PER_TILE, 700, 6000);
  const t0 = performance.now();
  let lastStep = 0;

  cancelAnimationFrame(beamRAF);
  const tick = (now) => {
    const t = clamp((now - t0) / duration, 0, 1);
    state.beam.progress = t * maxStep;
    updateReadout();

    // One tick per tile crossed, pitched by remaining strength.
    const crossed = Math.floor(state.beam.progress);
    while (lastStep < crossed) {
      lastStep++;
      const seg = sim.segments.find(s => s.step === lastStep);
      if (seg) {
        if (seg.boost) Sound.amp();
        else if (seg.fork) Sound.split();
        else if (seg.merge) Sound.combine();
        else if (seg.mixed) Sound.mix();
        else if (seg.regen) Sound.repeat();
        else Sound.step(seg.s / (state.level.startStrength || 100));
      }
    }

    draw();
    if (t < 1) {
      beamRAF = requestAnimationFrame(tick);
    } else {
      state.beam.progress = maxStep;
      state.beam.running = false;
      state.beam.done = true;
      updateReadout();
      draw();
      finishRun(sim);
    }
  };
  beamRAF = requestAnimationFrame(tick);
}

function finishRun(sim) {
  if (sim.win) { recordResult(state.level.id, sim.stars); Sound.win(sim.stars); }
  else Sound.fail();
  updateInfoStrip();
  // Let the board's final state register before the overlay covers it.
  setTimeout(() => showResult(sim), sim.win ? 620 : 480);
}

/* --------------------------------------------------------------------------
   Input — one Pointer Events path for mouse, pen and touch
   -------------------------------------------------------------------------- */

const press = { id: null, x: 0, y: 0, cell: null, timer: 0, longFired: false, moved: false };

function bindCanvas() {
  const cv = els.canvas;

  cv.addEventListener('pointerdown', (e) => {
    if (press.id !== null) return;                 // ignore extra fingers
    press.id = e.pointerId;
    press.x = e.clientX; press.y = e.clientY;
    press.longFired = false;
    press.moved = false;
    press.cell = cellFromEvent(e);
    cv.setPointerCapture(e.pointerId);

    clearTimeout(press.timer);
    press.timer = setTimeout(() => {
      press.longFired = true;
      if (press.cell) showTileInfo(press.cell);
    }, LONG_PRESS_MS);
  });

  cv.addEventListener('pointermove', (e) => {
    if (e.pointerId !== press.id) return;
    if (Math.abs(e.clientX - press.x) > TAP_SLOP || Math.abs(e.clientY - press.y) > TAP_SLOP) {
      press.moved = true;
      clearTimeout(press.timer);
    }
  });

  const end = (e) => {
    if (e.pointerId !== press.id) return;
    clearTimeout(press.timer);
    const cell = press.cell;
    const fired = press.longFired, moved = press.moved;
    press.id = null; press.cell = null;
    if (!fired && !moved && cell) handleTap(cell);
  };

  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', (e) => {
    if (e.pointerId !== press.id) return;
    clearTimeout(press.timer);
    press.id = null; press.cell = null;
  });

  cv.addEventListener('contextmenu', (e) => e.preventDefault());
}

function cellFromEvent(e) {
  const r = els.canvas.getBoundingClientRect();
  return screenToCell(e.clientX - r.left, e.clientY - r.top);
}

function handleTap(cell) {
  hideTooltip();
  const k = key(cell.x, cell.y);
  const piece = state.board.get(k);

  if (state.menuAt) {
    const same = state.menuAt.x === cell.x && state.menuAt.y === cell.y;
    closeMenu();
    if (same) return;
  }

  if (piece) {
    state.selected = null;
    state.focus = { x: cell.x, y: cell.y };
    syncTray();
    openMenu(cell);
    return;
  }

  if (state.selected) {
    if (!canPlace(cell.x, cell.y)) { Sound.deny(); toast('Cannot place there'); return; }
    placeComponent(cell.x, cell.y, state.selected, state.pendingRot);
    return;
  }

  state.focus = null;
  syncRotateButton();
  draw();
}

function placeComponent(x, y, type, rot) {
  if ((state.stock[type] | 0) <= 0) return;
  const rots = COMPONENTS[type].rotations;
  state.board.set(key(x, y), { type, rot: rot % rots.length });
  state.stock[type]--;
  state.focus = { x, y };
  if (state.stock[type] <= 0) state.selected = null;
  Sound.place();
  invalidateRun();
  syncTray();
  syncRotateButton();
  updateInfoStrip();
  draw();
}

function removeComponent(x, y) {
  const k = key(x, y);
  const piece = state.board.get(k);
  if (!piece) return;
  state.board.delete(k);
  state.stock[piece.type] = (state.stock[piece.type] | 0) + 1;
  state.focus = null;
  Sound.remove();
  closeMenu();
  invalidateRun();
  syncTray();
  updateInfoStrip();
  draw();
}

function rotatePiece(x, y) {
  const piece = state.board.get(key(x, y));
  if (!piece) return false;
  const rots = COMPONENTS[piece.type].rotations;
  if (rots.length < 2) { Sound.deny(); toast(COMPONENTS[piece.type].label + ' has no orientation'); return false; }
  piece.rot = (piece.rot + 1) % rots.length;
  state.focus = { x, y };
  Sound.rotate();
  toast(labelForOrientation(piece.type, rots[piece.rot]));
  invalidateRun();
  draw();
  return true;
}

/* Any board edit makes the last run stale. */
function invalidateRun() {
  state.sim = null;
  state.beam = { segments: [], maxStep: 0, progress: 0, running: false, done: false };
  cancelAnimationFrame(beamRAF);
  updateReadout();
}

/* --------------------------------------------------------------------------
   Inline tile menu
   -------------------------------------------------------------------------- */

function openMenu(cell) {
  state.menuAt = { x: cell.x, y: cell.y };
  els.menu.hidden = false;
  positionMenu(state.menuAt);
  syncRotateButton();
  draw();
}

function closeMenu() {
  if (!state.menuAt) return;
  state.menuAt = null;
  els.menu.hidden = true;
  syncRotateButton();
  draw();
}

function positionMenu(cell) {
  const L = state.layout;
  const p = cellToScreen(cell.x, cell.y);
  const mw = els.menu.offsetWidth || 100;
  const mh = els.menu.offsetHeight || 48;

  let top = p.y - mh - 6;
  if (top < 2) top = p.y + L.tile + 6;
  if (top + mh > L.cssH - 2) top = clamp(p.y + (L.tile - mh) / 2, 2, L.cssH - mh - 2);

  const left = clamp(p.x + (L.tile - mw) / 2, 2, L.cssW - mw - 2);
  els.menu.style.left = Math.round(left) + 'px';
  els.menu.style.top = Math.round(top) + 'px';
}

/* --------------------------------------------------------------------------
   Long-press tile readout
   -------------------------------------------------------------------------- */

function showTileInfo(cell) {
  const { x, y } = cell;
  const lines = [];

  if (isTx(x, y)) lines.push('Transmitter · ' + state.level.startStrength + ' dBu out');
  const ri = rxIndexAt(x, y);
  if (ri >= 0) lines.push('Receiver ' + (ri + 1));
  if (isWall(x, y)) lines.push('Attenuator — blocks everything');

  const f = filterAt(x, y);
  if (f) {
    const seen = state.sim && state.sim.tileFreq.get(key(x, y));
    const at = (seen === undefined || seen === null) ? state.frequency : seen;
    lines.push('Bandpass ' + f.lo + '–' + f.hi + ' MHz · ' +
      (passes(f, at) ? 'passing' : 'blocking') + ' at ' + at + ' MHz');
  }

  const piece = state.board.get(key(x, y));
  if (piece) {
    lines.push(labelForOrientation(piece.type, orientOf(piece)));
    lines.push(COMPONENTS[piece.type].blurb);
  }

  const drain = noiseDrainAt(x, y);
  if (drain) lines.push('Noise −' + drain + ' dBu on top of decay');
  if (repeaterCovers(x, y)) lines.push('Repeater field — restores full strength');

  if (state.sim) {
    const s = state.sim.tileStrength.get(key(x, y));
    lines.unshift(s === undefined
      ? 'No signal reached here'
      : 'Signal ' + Math.max(0, Math.round(s)) + ' dBu');
  } else {
    lines.unshift('Run to measure this tile');
  }

  showTooltip(cell, lines.join('\n'));
}

function showTooltip(cell, text) {
  const L = state.layout;
  els.tooltip.textContent = text;
  els.tooltip.hidden = false;
  const p = cellToScreen(cell.x, cell.y);
  const tw = els.tooltip.offsetWidth, th = els.tooltip.offsetHeight;
  let top = p.y - th - 6;
  if (top < 2) top = p.y + L.tile + 6;
  els.tooltip.style.left = Math.round(clamp(p.x + (L.tile - tw) / 2, 2, L.cssW - tw - 2)) + 'px';
  els.tooltip.style.top = Math.round(clamp(top, 2, L.cssH - th - 2)) + 'px';
}

function hideTooltip() { els.tooltip.hidden = true; }

let toastTimer = 0;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 1500);
}

/* --------------------------------------------------------------------------
   Tray
   -------------------------------------------------------------------------- */

function buildTray() {
  els.tray.textContent = '';
  let any = false;

  for (const type of ORDER) {
    if ((state.level.inventory[type] | 0) <= 0) continue;
    any = true;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tray-item';
    btn.dataset.component = type;

    const icon = document.createElement('canvas');
    icon.className = 'tray-icon';
    const badge = document.createElement('span');
    badge.className = 'tray-count';
    btn.append(icon, badge);
    els.tray.append(btn);

    btn.addEventListener('click', () => selectComponent(type));
  }

  if (!any) {
    const empty = document.createElement('p');
    empty.className = 'tray-empty';
    empty.textContent = 'No parts';
    els.tray.append(empty);
  }
  syncTray();
}

function selectComponent(type) {
  Sound.unlock();
  if ((state.stock[type] | 0) <= 0) { Sound.deny(); toast('None left'); return; }
  closeMenu();
  hideTooltip();
  if (state.selected === type) {
    state.selected = null;                 // second tap deselects
  } else {
    state.selected = type;
    state.pendingRot = 0;
    state.focus = null;
    Sound.select();
    toast(COMPONENTS[type].label + ' — ' + COMPONENTS[type].blurb);
  }
  syncTray();
  syncRotateButton();
  draw();
}

function syncTray() {
  const px = 40, dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  for (const btn of els.tray.querySelectorAll('.tray-item')) {
    const type = btn.dataset.component;
    const left = state.stock[type] | 0;
    const sel = state.selected === type;

    btn.classList.toggle('selected', sel);
    btn.classList.toggle('depleted', left === 0);
    btn.setAttribute('aria-pressed', sel ? 'true' : 'false');
    btn.setAttribute('aria-label', COMPONENTS[type].label + ', ' + left + ' left');
    btn.querySelector('.tray-count').textContent = left;

    const icon = btn.querySelector('.tray-icon');
    icon.width = px * dpr; icon.height = px * dpr;
    icon.style.width = px + 'px'; icon.style.height = px + 'px';
    const ic = icon.getContext('2d');
    ic.setTransform(dpr, 0, 0, dpr, 0, 0);
    ic.clearRect(0, 0, px, px);
    const rots = COMPONENTS[type].rotations;
    // A selected item previews the orientation the next placement will use.
    drawComponentGlyph(ic, type, rots[(sel ? state.pendingRot : 0) % rots.length], 0, 0, px);
  }
}

/* --------------------------------------------------------------------------
   Controls, power meter and info strip
   -------------------------------------------------------------------------- */

/* The bottom-bar Rotate acts on the focused piece — the last one you placed or
   tapped — or on the pending tray selection. Never a no-op when it looks live. */
function rotateTarget() {
  if (state.menuAt) return { kind: 'piece', x: state.menuAt.x, y: state.menuAt.y };
  if (state.focus && state.board.has(key(state.focus.x, state.focus.y))) {
    const piece = state.board.get(key(state.focus.x, state.focus.y));
    if (COMPONENTS[piece.type].rotations.length > 1) {
      return { kind: 'piece', x: state.focus.x, y: state.focus.y };
    }
  }
  if (state.selected && COMPONENTS[state.selected].rotations.length > 1) return { kind: 'pending' };
  return null;
}

function syncRotateButton() {
  const t = rotateTarget();
  els.btnRotate.disabled = !t;
  els.btnRotate.dataset.target = t ? t.kind : '';
}

function onRotate() {
  const t = rotateTarget();
  if (!t) { Sound.deny(); toast('Select or tap a part first'); return; }
  if (t.kind === 'piece') {
    rotatePiece(t.x, t.y);
  } else {
    const rots = COMPONENTS[state.selected].rotations;
    state.pendingRot = (state.pendingRot + 1) % rots.length;
    Sound.rotate();
    syncTray();
    toast(labelForOrientation(state.selected, rots[state.pendingRot]));
  }
  syncRotateButton();
}

function labelForOrientation(type, or) {
  if (type === 'reflector') return 'Reflector ' + CORNER_LABEL[or];
  if (type === 'mixer') return 'Mixer ' + (or === 'up' ? 'up-converting' : 'down-converting');
  if (or === '*') return COMPONENTS[type].label;
  return COMPONENTS[type].label + ' facing ' + DIR_NAME[or];
}

function cycleFrequency() {
  const list = state.level.frequencies;
  if (!list || list.length < 2) return;
  const i = list.indexOf(state.frequency);
  state.frequency = list[(i + 1) % list.length];
  Sound.tune();
  invalidateRun();
  updateInfoStrip();
  syncFreqButton();
  draw();
}

function syncFreqButton() {
  const list = state.level.frequencies;
  if (!list) { els.btnFreq.hidden = true; return; }
  els.btnFreq.hidden = false;
  els.btnFreq.disabled = list.length < 2;
  els.freqValue.textContent = state.frequency;
  els.btnFreq.setAttribute('aria-label',
    'Transmit frequency ' + state.frequency + ' megahertz' +
    (list.length > 1 ? ', tap to change' : ''));
}

function syncSoundButton() {
  const muted = Sound.isMuted();
  els.btnSound.classList.toggle('muted', muted);
  els.btnSound.setAttribute('aria-pressed', muted ? 'false' : 'true');
  els.btnSound.setAttribute('aria-label', muted ? 'Sound off, tap to enable' : 'Sound on, tap to mute');
}

/* The power meter. A bare number never explained itself — this shows the bar
   draining, the per-tile cost, and how many more tiles the signal can cross. */
function updateReadout() {
  const lv = state.level;
  if (!lv) return;

  let cur = lv.startStrength;
  if (state.sim && state.beam.maxStep) {
    for (const seg of state.beam.segments) {
      if (seg.step <= state.beam.progress) cur = seg.s;
    }
  }
  cur = Math.max(0, cur);

  const pct = clamp(cur / lv.startStrength, 0, 1);
  els.meterFill.style.width = (pct * 100).toFixed(1) + '%';
  els.meterFill.className = 'meter-fill ' + (pct > 0.55 ? 'good' : pct > 0.25 ? 'warn' : 'bad');
  els.readout.textContent = Math.round(cur);
  els.readoutDecay.textContent = '−' + lv.decay + '/tile';
  els.readoutRange.textContent = Math.floor(cur / lv.decay) + ' tiles left';
}

function starString(n) { return '★★★☆☆☆'.slice(3 - n, 6 - n); }

function updateInfoStrip() {
  const lv = state.level;
  els.infoTitle.textContent = 'Level ' + lv.id + ' — ' + lv.name;
  els.infoDecayChip.textContent = '−' + lv.decay + ' dBu/tile';
  els.infoStars.textContent = starString(starsFor(lv.id));
  els.infoPar.textContent = lv.par.components + ' parts · ' + lv.par.strength + ' dBu';
  els.infoFreq.textContent = state.frequency
    ? state.frequency + ' MHz' + (lv.lo ? ' · LO ' + lv.lo : '')
    : 'wideband';
  els.infoDecay.textContent = lv.decay + ' dBu / tile';
  els.infoBudget.textContent = lv.startStrength + ' dBu · ' +
    Math.floor(lv.startStrength / lv.decay) + ' tiles unaided';
  els.infoUsed.textContent = state.board.size + ' placed';
  els.infoHint.textContent = lv.hint || '';
  updateReadout();
}

function toggleInfo() {
  const collapsed = els.infoStrip.classList.toggle('collapsed');
  els.infoToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  closeMenu();
  relayout();
}

/* --------------------------------------------------------------------------
   Result overlay
   -------------------------------------------------------------------------- */

function showResult(sim) {
  const lv = state.level;
  els.resultTitle.textContent = sim.win ? 'Link established' : 'Link failed';
  els.resultTitle.className = sim.win ? 'win' : 'fail';
  els.resultStars.textContent = sim.win ? starString(sim.stars) : '';
  els.resultStars.hidden = !sim.win;

  if (sim.win) {
    const bits = [
      'Arrived at ' + Math.round(sim.minArrival) + ' dBu with ' + sim.used +
      ' part' + (sim.used === 1 ? '' : 's') + '.'
    ];
    if (sim.stars < 3) {
      const want = [];
      if (sim.used > lv.par.components) want.push(lv.par.components + ' parts or fewer');
      if (Math.round(sim.minArrival) < lv.par.strength) want.push(lv.par.strength + ' dBu or better');
      bits.push('For three stars: ' + want.join(' and ') + '.');
    }
    els.resultMsg.textContent = bits.join(' ');
  } else {
    const f = sim.fail || { code: 'none' };
    els.resultMsg.textContent = (FAIL_TEXT[f.code] || FAIL_TEXT.none)(f);
  }

  const next = LEVELS.find(l => l.id === lv.id + 1);
  els.btnResultNext.hidden = !(sim.win && next);
  els.overlay.hidden = false;
  els.btnResultRetry.focus({ preventScroll: true });
}

function hideResult() { els.overlay.hidden = true; }

/* --------------------------------------------------------------------------
   Level lifecycle
   -------------------------------------------------------------------------- */

function resetLevel() {
  const lv = state.level;
  state.board.clear();
  state.stock = Object.assign({}, lv.inventory);
  state.selected = null;
  state.pendingRot = 0;
  state.focus = null;
  state.frequency = lv.frequencies ? lv.frequencies[0] : null;
  closeMenu();
  hideTooltip();
  hideResult();
  invalidateRun();
  syncTray();
  syncFreqButton();
  syncRotateButton();
  updateInfoStrip();
  draw();
}

function loadLevel(level) {
  state.level = level;
  buildTray();
  resetLevel();
  relayout();
}

function showPuzzle(level) {
  state.screen = 'puzzle';
  els.levelScreen.hidden = true;
  loadLevel(level);
}

/* --------------------------------------------------------------------------
   Level select
   -------------------------------------------------------------------------- */

function showLevelSelect() {
  state.screen = 'levels';
  closeMenu();
  hideTooltip();
  hideResult();
  buildLevelGrid();
  els.levelScreen.hidden = false;
}

function buildLevelGrid() {
  const grid = els.levelGrid;
  grid.textContent = '';
  let total = 0;

  for (const lv of LEVELS) {
    total += starsFor(lv.id);
    const unlocked = isUnlocked(lv.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'level-cell' + (unlocked ? '' : ' locked');
    btn.disabled = !unlocked;
    btn.setAttribute('aria-label', unlocked
      ? 'Level ' + lv.id + ', ' + lv.name + ', ' + starsFor(lv.id) + ' of 3 stars'
      : 'Level ' + lv.id + ', locked');

    const num = document.createElement('span');
    num.className = 'lc-num';
    num.textContent = unlocked ? lv.id : '🔒';

    const st = document.createElement('span');
    st.className = 'lc-stars';
    st.textContent = unlocked ? starString(starsFor(lv.id)) : '';

    btn.append(num, st);
    if (unlocked) btn.addEventListener('click', () => showPuzzle(lv));
    grid.append(btn);
  }

  els.lsTotal.textContent = total + ' / ' + (LEVELS.length * 3) + ' stars';
}

/* --------------------------------------------------------------------------
   Resize handling — debounced, driven by every signal that matters
   -------------------------------------------------------------------------- */

let resizeTimer = 0, resizeRAF = 0;

function scheduleRelayout(delay) {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    cancelAnimationFrame(resizeRAF);
    resizeRAF = requestAnimationFrame(() => { applyGate(); relayout(); });
  }, delay || 0);
}

function bindResize() {
  if (window.ResizeObserver) {
    new ResizeObserver(() => scheduleRelayout(16)).observe(els.gridWrap);
  }
  window.addEventListener('resize', () => scheduleRelayout(80), { passive: true });
  // iOS reports pre-rotation dimensions for a beat after the event fires.
  window.addEventListener('orientationchange', () => scheduleRelayout(180), { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => scheduleRelayout(80), { passive: true });
  }
  if (portraitMQ.addEventListener) portraitMQ.addEventListener('change', () => scheduleRelayout(0));
  else if (portraitMQ.addListener) portraitMQ.addListener(() => scheduleRelayout(0));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleRelayout(0); });
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */

function cacheEls() {
  const id = (s) => document.getElementById(s);
  els.gate = id('rotate-gate');
  els.canvas = id('grid');
  els.gridWrap = id('grid-wrap');
  els.tray = id('tray');
  els.menu = id('tile-menu');
  els.tooltip = id('tooltip');
  els.toast = id('toast');
  els.infoStrip = id('info-strip');
  els.infoToggle = id('info-toggle');
  els.infoTitle = id('info-title');
  els.infoStars = id('info-stars');
  els.infoDecayChip = id('info-decay-chip');
  els.infoPar = id('info-par');
  els.infoFreq = id('info-freq');
  els.infoDecay = id('info-decay');
  els.infoBudget = id('info-budget');
  els.infoUsed = id('info-used');
  els.infoHint = id('info-hint');
  els.meterFill = id('meter-fill');
  els.readout = id('readout-strength');
  els.readoutDecay = id('readout-decay');
  els.readoutRange = id('readout-range');
  els.btnLevels = id('btn-levels');
  els.btnRotate = id('btn-rotate');
  els.btnFreq = id('btn-freq');
  els.freqValue = id('freq-value');
  els.btnSound = id('btn-sound');
  els.btnReset = id('btn-reset');
  els.btnRun = id('btn-run');
  els.levelScreen = id('screen-levels');
  els.levelGrid = id('level-grid');
  els.lsTotal = id('ls-total');
  els.btnCloseLevels = id('btn-close-levels');
  els.overlay = id('overlay-result');
  els.resultTitle = id('result-title');
  els.resultStars = id('result-stars');
  els.resultMsg = id('result-msg');
  els.btnResultLevels = id('btn-result-levels');
  els.btnResultRetry = id('btn-result-retry');
  els.btnResultNext = id('btn-result-next');
}

function bindUI() {
  els.infoToggle.addEventListener('click', toggleInfo);
  els.btnRun.addEventListener('click', runSimulation);
  els.btnReset.addEventListener('click', () => { Sound.remove(); resetLevel(); });
  els.btnRotate.addEventListener('click', onRotate);
  els.btnFreq.addEventListener('click', cycleFrequency);
  els.btnSound.addEventListener('click', () => { Sound.toggle(); syncSoundButton(); });
  els.btnLevels.addEventListener('click', showLevelSelect);
  els.btnCloseLevels.addEventListener('click', () => {
    if (state.level) { state.screen = 'puzzle'; els.levelScreen.hidden = true; relayout(); }
  });

  els.menu.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu]');
    if (!btn || !state.menuAt) return;
    const { x, y } = state.menuAt;
    if (btn.dataset.menu === 'rotate') rotatePiece(x, y);
    else removeComponent(x, y);
  });

  // Dismiss only: the layout stays put, and so do the per-tile strengths and
  // the failure marker, so you can see what went wrong and adjust it.
  // Clearing the board is what the bottom-bar Reset is for.
  els.btnResultRetry.addEventListener('click', hideResult);
  els.btnResultLevels.addEventListener('click', showLevelSelect);
  els.btnResultNext.addEventListener('click', () => {
    const next = LEVELS.find(l => l.id === state.level.id + 1);
    hideResult();
    if (next) showPuzzle(next); else showLevelSelect();
  });

  // Tapping outside the tile menu dismisses it — but the bottom bar's own
  // controls must not, or Rotate would lose its target before it ran.
  document.addEventListener('pointerdown', (e) => {
    if (!state.menuAt) return;
    if (els.menu.contains(e.target) || e.target === els.canvas) return;
    if (e.target.closest && e.target.closest('#controls')) return;
    closeMenu();
  }, true);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

function init() {
  cacheEls();
  ctx = els.canvas.getContext('2d');
  state.progress = loadProgress();

  bindUI();
  bindCanvas();
  bindResize();
  applyGate();
  syncSoundButton();

  // Orientation lock and audio both need a user gesture; take the first one.
  window.addEventListener('pointerdown', () => { tryLockLandscape(); Sound.unlock(); }, { once: true });

  const demo = /[?&]demo=1\b/.test(location.search);
  if (demo) {
    showPuzzle(DEMO_LEVEL);
  } else {
    loadLevel(LEVELS[0]);        // prime the canvas behind the level select
    showLevelSelect();
  }

  registerServiceWorker();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

/* Test hook: drives levels headlessly from the playtest harness. */
window.__squelch = {
  state, LEVELS, COMPONENTS, simulate, showPuzzle, resetLevel, draw,
  place(x, y, type, orientation) {
    const rots = COMPONENTS[type].rotations;
    const rot = rots.indexOf(orientation);
    if (rot < 0) throw new Error('bad orientation ' + orientation + ' for ' + type);
    if ((state.stock[type] | 0) <= 0) throw new Error('out of stock: ' + type);
    state.board.set(key(x, y), { type, rot });
    state.stock[type]--;
    syncTray();
    syncRotateButton();
    updateInfoStrip();
    return true;
  },
  setFrequency(f) {
    state.frequency = f;
    syncFreqButton();
    updateInfoStrip();
    draw();
  },
  loadById(id) { showPuzzle(LEVELS.find(l => l.id === id)); }
};
