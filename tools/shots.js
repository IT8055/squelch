/* Generates the README artwork straight out of the running game, so the
   pictures can never drift from what the thing actually looks like.
   Run: npm run shots */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const OUT = path.join(ROOT, 'docs', 'images');
fs.mkdirSync(OUT, { recursive: true });

const SOL = JSON.parse(fs.readFileSync(path.join(__dirname, 'playtest-solutions.json'), 'utf8'));

const build = (page, id) => page.evaluate(({ id, sol }) => {
  const S = window.__squelch;
  S.loadById(id);
  if (sol.freq !== null) S.setFrequency(sol.freq);
  sol.parts.forEach(p => S.place(p[0], p[1], p[2], p[3]));
  S.draw();
}, { id, sol: SOL[id] });

const runToRest = async (page) => {
  await page.click('#btn-run');
  await page.waitForFunction(() => window.__squelch.state.beam.done, null, { timeout: 30000 });
  await page.waitForTimeout(120);
};

const save = async (page, name, msg) => {
  await page.screenshot({ path: path.join(OUT, name) });
  console.log('  ' + name.padEnd(16) + msg);
};

(async () => {
  const browser = await chromium.launch();

  /* ---- landscape gameplay shots ---- */
  const ctx = await browser.newContext({
    viewport: { width: 960, height: 440 }, deviceScaleFactor: 2
  });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForTimeout(300);

  // Hero: the finale mid-link, split around the barrier and recombined.
  await build(page, 15);
  await runToRest(page);
  await save(page, 'hero.png', 'level 15 solved — split, combine, tap off');

  // The decay story: strength written on every tile it crossed.
  await build(page, 9);
  await runToRest(page);
  await save(page, 'gauntlet.png', 'level 9 — 100 dBu spent down to 14');

  // Failure that tells you exactly what went wrong.
  await page.evaluate(() => {
    const S = window.__squelch;
    S.loadById(12);
    S.place(6, 1, 'reflector', 'SW');
    S.place(6, 4, 'reflector', 'NE');
    S.draw();
  });
  await runToRest(page);
  await page.waitForSelector('#overlay-result:not([hidden])');
  await save(page, 'fail.png', 'a named failure, not just "no path"');

  // The parts vocabulary, all seven on one board.
  await page.goto(URL + '?demo=1');
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const S = window.__squelch;
    S.place(2, 3, 'coupler', 'E');
    S.place(4, 3, 'splitter', 'E');
    S.place(4, 1, 'reflector', 'ES');
    S.place(4, 5, 'reflector', 'NE');
    S.place(7, 5, 'amplifier', 'E');
    S.place(7, 1, 'repeater', '*');
    S.place(6, 3, 'mixer', 'up');
    S.place(9, 3, 'combiner', 'E');
    S.draw();
  });
  await page.waitForTimeout(150);
  await save(page, 'parts.png', 'all seven components on one board');

  // Level select, part way through a campaign.
  await page.goto(URL);
  await page.evaluate(() => {
    localStorage.setItem('squelch.progress.v2', JSON.stringify(
      { 1: 3, 2: 3, 3: 3, 4: 2, 5: 3, 6: 3, 7: 2, 8: 3, 9: 1 }));
  });
  await page.reload();
  await page.waitForTimeout(400);
  await save(page, 'levels.png', 'level select with stars and locks');

  await ctx.close();

  /* ---- portrait: the rotate gate ---- */
  const pctx = await browser.newContext({
    viewport: { width: 420, height: 760 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true
  });
  const ppage = await pctx.newPage();
  await ppage.goto(URL);
  await ppage.waitForTimeout(400);
  await ppage.screenshot({ path: path.join(OUT, 'rotate.png') });
  console.log('  rotate.png      portrait is blocked outright');
  await pctx.close();

  await browser.close();
  console.log('\nwrote ' + fs.readdirSync(OUT).length + ' images to docs/images/');
})();
