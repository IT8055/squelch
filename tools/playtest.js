/* Playtest harness: drives every level's intended solution through the real
   simulator in the browser and checks win / stars / load-bearing components. */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const SHOT = path.join(ROOT, 'tools', 'artifacts') + path.sep;
fs.mkdirSync(SHOT, { recursive: true });

// [x, y, type, orientation]
// Reflectors are corners: E->S is SW, S->E is NE, E->N is WN, N->E is ES.
const SOLUTIONS = {
  1:  { freq: null, parts: [] },
  2:  { freq: null, parts: [[7,1,'reflector','SW']] },
  3:  { freq: null, parts: [[4,2,'reflector','SW'], [4,4,'reflector','NE'],
                            [10,4,'reflector','WN']] },
  4:  { freq: null, parts: [[4,0,'reflector','SW'], [4,4,'reflector','NE'],
                            [5,4,'amplifier','E'],  [8,4,'amplifier','E']] },
  5:  { freq: null, parts: [[9,4,'reflector','WN'], [9,0,'reflector','ES']] },
  6:  { freq: null, parts: [[3,0,'reflector','SW'], [3,3,'reflector','NE'],
                            [7,3,'reflector','WN'], [7,2,'reflector','ES'],
                            [12,2,'reflector','SW'],[12,3,'amplifier','S']] },
  7:  { freq: null, parts: [[2,2,'reflector','WN'], [2,0,'reflector','ES'],
                            [12,0,'reflector','SW']] },
  8:  { freq: null, parts: [[3,3,'reflector','WN'], [3,0,'reflector','ES'],
                            [12,0,'reflector','SW'],[12,2,'amplifier','S']] },
  9:  { freq: null, parts: [[4,0,'reflector','SW'], [4,3,'reflector','NE'],
                            [10,3,'amplifier','E'], [12,3,'reflector','SW']] },
  10: { freq: 435, parts: [[4,2,'reflector','SW'], [4,3,'reflector','NE'],
                           [6,3,'reflector','WN'], [6,0,'reflector','ES'],
                           [11,0,'reflector','SW']] },
  11: { freq: 145, parts: [[3,2,'reflector','WN'], [3,1,'reflector','ES'],
                           [7,1,'reflector','SW'], [7,2,'reflector','NE']] },
  12: { freq: 145, parts: [[6,1,'reflector','SW'], [6,4,'reflector','NE'],
                           [7,4,'mixer','up']] },
  13: { freq: null, parts: [[11,2,'splitter','E'], [11,0,'reflector','ES'],
                            [11,3,'amplifier','S'],[11,5,'reflector','NE']] },
  14: { freq: null, parts: [[6,2,'coupler','E'],
                            [8,2,'reflector','SW'], [8,3,'reflector','NE'],
                            [11,3,'reflector','WN'],[11,2,'reflector','ES']] },
  15: { freq: 435, parts: [[4,2,'splitter','E'],
                           [4,1,'reflector','ES'], [8,1,'reflector','SW'],
                           [4,4,'reflector','NE'], [5,4,'amplifier','E'],
                           [8,4,'reflector','WN'],
                           [8,2,'combiner','E'],   [10,2,'coupler','E']] }
};

const runIn = (page, id, sol, drop) => page.evaluate(({ id, sol, drop }) => {
  const S = window.__squelch;
  S.loadById(id);
  if (sol.freq !== null) S.setFrequency(sol.freq);
  sol.parts.forEach((p, i) => { if (i !== drop) S.place(p[0], p[1], p[2], p[3]); });
  const r = S.simulate();
  return {
    win: r.win, stars: r.stars, used: r.used,
    arrival: Math.round(r.minArrival),
    fail: r.fail ? r.fail.code : null,
    par: { c: S.state.level.par.components, s: S.state.level.par.strength },
    inv: Object.assign({}, S.state.level.inventory),
    name: S.state.level.name
  };
}, { id, sol, drop });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 900, height: 420 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.waitForTimeout(250);

  let fails = 0;
  for (const id of Object.keys(SOLUTIONS).map(Number).sort((a, b) => a - b)) {
    const sol = SOLUTIONS[id];
    const r = await runIn(page, id, sol, -1);
    const problems = [];

    if (!r.win) problems.push('SOLUTION FAILS (' + r.fail + ')');
    if (r.stars !== 3) problems.push('got ' + r.stars + ' stars, want 3 (used ' + r.used +
      '/par ' + r.par.c + ', arrived ' + r.arrival + '/par ' + r.par.s + ')');

    // Inventory must actually cover the solution.
    const need = {};
    sol.parts.forEach(p => need[p[2]] = (need[p[2]] || 0) + 1);
    for (const t of Object.keys(need)) {
      if ((r.inv[t] | 0) < need[t]) problems.push('inventory short on ' + t);
    }

    // Empty board must not already solve it (level 1 is the deliberate exception).
    const empty = await runIn(page, id, { freq: sol.freq, parts: [] }, -1);
    if (id !== 1 && empty.win) problems.push('solvable with zero components');

    // Every placed part must be load-bearing: dropping it must cost the 3-star
    // (either the link fails outright, or the signal arrives too weak).
    for (let i = 0; i < sol.parts.length; i++) {
      const without = await runIn(page, id, sol, i);
      if (without.stars === 3) problems.push('part ' + sol.parts[i].slice(0, 3).join(',') + ' is redundant');
    }

    if (problems.length) fails++;
    console.log(
      (problems.length ? 'FAIL' : 'ok  ') + '  L' + String(id).padStart(2) +
      ' ' + r.name.padEnd(18) +
      ' parts ' + r.used + '/' + r.par.c +
      '  arrive ' + String(r.arrival).padStart(3) + '/' + r.par.s +
      '  ' + '★'.repeat(r.stars) +
      (problems.length ? '\n        -> ' + problems.join('\n        -> ') : '')
    );
  }

  if (errs.length) { console.log('\nJS ERRORS:\n' + errs.join('\n')); fails++; }
  console.log('\n' + (fails ? fails + ' LEVEL(S) NEED WORK' : 'ALL 15 LEVELS VERIFIED'));
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
