/* Interaction + touch-target audit on a phone-sized landscape viewport. */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const SHOT = path.join(ROOT, 'tools', 'artifacts') + path.sep;
fs.mkdirSync(SHOT, { recursive: true });

let fails = 0;
const check = (name, ok, detail) => {
  if (!ok) fails++;
  console.log((ok ? 'ok    ' : 'FAIL  ') + name + (detail ? '   ' + detail : ''));
};

const cellXY = (page, cx, cy) => page.evaluate(([cx, cy]) => {
  const L = window.__squelch.state.layout;
  const r = document.getElementById('grid').getBoundingClientRect();
  return { x: r.left + L.ox + (cx + 0.5) * L.tile, y: r.top + L.oy + (cy + 0.5) * L.tile };
}, [cx, cy]);

const tapCell = async (page, cx, cy) => {
  const p = await cellXY(page, cx, cy);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(70);
};

const longPressCell = async (page, cx, cy) => {
  const p = await cellXY(page, cx, cy);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
  await page.waitForTimeout(60);
};

const rotAt = (page, k) => page.evaluate((k) => {
  const p = window.__squelch.state.board.get(k);
  return p ? p.rot : null;
}, k);

const tapTargets = (page) => page.evaluate(() => {
  const bad = [];
  document.querySelectorAll('button').forEach(b => {
    const r = b.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    if (b.offsetParent === null && b.id !== 'info-toggle') return;
    if (r.width < 44 || r.height < 44) {
      bad.push((b.id || b.className) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
  });
  return bad;
});

const scrolled = (page, w, h) => page.evaluate(([w, h]) => {
  const d = document.documentElement;
  return (d.scrollWidth > w ? 'x:' + d.scrollWidth : '') + (d.scrollHeight > h ? ' y:' + d.scrollHeight : '');
}, [w, h]);

const runAndWait = async (page) => {
  const t0 = Date.now();
  await page.click('#btn-run');
  await page.waitForSelector('#overlay-result:not([hidden])', { timeout: 20000 });
  return Date.now() - t0;
};

(async () => {
  const browser = await chromium.launch();
  const W = 740, H = 360;
  const ctx = await browser.newContext({
    viewport: { width: W, height: H }, deviceScaleFactor: 3, hasTouch: true, isMobile: true
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.waitForTimeout(300);

  /* ---- level select ---- */
  check('boots to level select', await page.isVisible('#screen-levels'));
  const locks = await page.evaluate(() =>
    [...document.querySelectorAll('.level-cell')].map(c => c.classList.contains('locked')));
  check('15 cells, only level 1 unlocked',
    locks.length === 15 && !locks[0] && locks.slice(1).every(Boolean));
  check('level select: no page scroll', !(await scrolled(page, W, H)));
  check('level select: tap targets >= 44px', (await tapTargets(page)).length === 0,
    (await tapTargets(page)).join(', '));

  const cell1 = await page.locator('.level-cell').first().boundingBox();
  await page.touchscreen.tap(cell1.x + cell1.width / 2, cell1.y + cell1.height / 2);
  await page.waitForTimeout(200);
  check('touch tap opens level 1', await page.isHidden('#screen-levels'));
  check('puzzle: no page scroll', !(await scrolled(page, W, H)));
  check('puzzle: tap targets >= 44px', (await tapTargets(page)).length === 0,
    (await tapTargets(page)).join(', '));

  /* ---- power meter ---- */
  check('meter starts full', await page.evaluate(() =>
    parseFloat(document.getElementById('meter-fill').style.width) === 100),
    await page.evaluate(() => document.getElementById('meter-fill').style.width));
  check('meter shows per-tile decay', (await page.textContent('#readout-decay')) === '−7/tile',
    await page.textContent('#readout-decay'));
  check('meter shows remaining range', /^\d+ tiles left$/.test(await page.textContent('#readout-range')),
    await page.textContent('#readout-range'));
  await page.screenshot({ path: SHOT + 'ui-meter.png' });

  /* ---- run pacing ---- */
  const elapsed = await runAndWait(page);
  check('run is paced, not instant (>1.5s for 10 tiles)', elapsed > 1500, elapsed + 'ms');
  check('level 1 wins 3 stars', (await page.textContent('#result-stars')).startsWith('★★★'),
    await page.textContent('#result-stars'));
  await page.click('#btn-result-retry');
  await page.waitForTimeout(200);

  const runAgain = await runAndWait(page);
  const drained = await page.evaluate(() => ({
    w: document.getElementById('meter-fill').style.width,
    s: document.getElementById('readout-strength').textContent,
    r: document.getElementById('readout-range').textContent
  }));
  check('meter drains during the run', parseFloat(drained.w) < 100 && parseFloat(drained.w) > 0,
    JSON.stringify(drained));
  await page.screenshot({ path: SHOT + 'ui-win.png' });

  /* ---- per-tile strength labels are drawn after a run ---- */
  check('per-tile strengths recorded', await page.evaluate(() =>
    window.__squelch.state.sim.tileStrength.size >= 10 && window.__squelch.state.beam.done));

  /* ---- next level: placement + the reported Rotate bug ---- */
  await page.click('#btn-result-next');
  await page.waitForTimeout(250);
  check('advanced to level 2', (await page.textContent('#info-title')).includes('Level 2'));
  check('MHz button hidden on wideband level', await page.isHidden('#btn-freq'));

  check('Rotate disabled with nothing selected', await page.isDisabled('#btn-rotate'));
  await page.click('.tray-item');
  await page.waitForTimeout(80);
  check('tray tap selects', await page.evaluate(() =>
    document.querySelector('.tray-item').classList.contains('selected')));
  check('Rotate enabled with a tray item selected', !(await page.isDisabled('#btn-rotate')));

  const pend0 = await page.evaluate(() => window.__squelch.state.pendingRot);
  await page.click('#btn-rotate');
  await page.waitForTimeout(80);
  const pend1 = await page.evaluate(() => window.__squelch.state.pendingRot);
  check('Rotate changes the pending orientation', pend0 !== pend1, pend0 + ' -> ' + pend1);
  await page.click('#btn-rotate');            // back to '\'
  await page.waitForTimeout(60);

  await tapCell(page, 7, 1);
  check('tap places component', await page.evaluate(() => window.__squelch.state.board.size === 1));

  check('Rotate enabled after placing (focus follows the piece)',
    !(await page.isDisabled('#btn-rotate')));
  const p0 = await rotAt(page, '7,1');
  await page.click('#btn-rotate');
  await page.waitForTimeout(80);
  const p1 = await rotAt(page, '7,1');
  check('bottom-bar Rotate turns the placed piece', p0 !== p1, p0 + ' -> ' + p1);

  /* the original bug: with the inline menu open, Rotate lost its target */
  await tapCell(page, 7, 1);
  check('tap placed piece opens menu', await page.isVisible('#tile-menu'));
  const q0 = await rotAt(page, '7,1');
  await page.click('#btn-rotate');
  await page.waitForTimeout(80);
  const q1 = await rotAt(page, '7,1');
  check('bottom-bar Rotate works while the menu is open', q0 !== q1, q0 + ' -> ' + q1);

  const menuBtns = await page.evaluate(() =>
    [...document.querySelectorAll('.menu-btn')].map(b => {
      const r = b.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height);
    }));
  check('menu buttons 44x44', menuBtns.every(s => s === '44x44'), menuBtns.join(' '));
  await page.screenshot({ path: SHOT + 'ui-menu.png' });

  // A reflector on the wrong face now blocks outright — check that message,
  // then rotate to the solving corner and finish the level.
  const want = await page.evaluate(() =>
    window.__squelch.COMPONENTS.reflector.rotations.indexOf('SW'));
  while ((await rotAt(page, '7,1')) === want) { await page.click('#btn-rotate'); await page.waitForTimeout(60); }
  await runAndWait(page);
  check('wrong reflector face is reported', /side it does not connect/.test(await page.textContent('#result-msg')),
    await page.textContent('#result-msg'));
  await page.click('#btn-result-retry');
  await page.waitForTimeout(150);
  while ((await rotAt(page, '7,1')) !== want) { await page.click('#btn-rotate'); await page.waitForTimeout(60); }
  await runAndWait(page);
  check('level 2 solved', (await page.textContent('#result-title')).includes('established'),
    await page.textContent('#result-msg'));

  /* ---- Adjust keeps your work; only Reset clears it ---- */
  await page.click('#btn-result-retry');
  await page.waitForTimeout(150);
  check('Adjust keeps the board', await page.evaluate(() => window.__squelch.state.board.size === 1));
  check('Adjust keeps the measured tile strengths on screen', await page.evaluate(() =>
    !!window.__squelch.state.sim && window.__squelch.state.beam.done));
  await page.click('#btn-reset');
  await page.waitForTimeout(150);
  check('Reset clears the board', await page.evaluate(() =>
    window.__squelch.state.board.size === 0 && window.__squelch.state.stock.reflector === 1));

  /* ---- remove restores stock ---- */
  await page.click('.tray-item');
  await tapCell(page, 4, 1);
  await tapCell(page, 4, 1);
  await page.click('[data-menu="remove"]');
  await page.waitForTimeout(100);
  check('remove restores stock', await page.evaluate(() =>
    window.__squelch.state.board.size === 0 && window.__squelch.state.stock.reflector === 1));

  /* ---- long press ---- */
  await longPressCell(page, 3, 1);
  check('long-press shows tooltip', await page.isVisible('#tooltip'),
    (await page.textContent('#tooltip')).split('\n')[0]);
  await page.screenshot({ path: SHOT + 'ui-tooltip.png' });

  /* ---- sound toggle ---- */
  const soundIcons = () => page.evaluate(() => ({
    on: getComputedStyle(document.getElementById('icon-sound-on')).display,
    off: getComputedStyle(document.getElementById('icon-sound-off')).display
  }));
  check('sound on by default', await page.evaluate(() =>
    document.getElementById('btn-sound').getAttribute('aria-pressed') === 'true'));
  check('exactly one speaker icon shows', await soundIcons().then(i => i.on !== 'none' && i.off === 'none'),
    JSON.stringify(await soundIcons()));
  await page.click('#btn-sound');
  await page.waitForTimeout(80);
  check('sound toggles to muted', await page.evaluate(() =>
    document.getElementById('btn-sound').classList.contains('muted')));
  check('icon swaps to muted', await soundIcons().then(i => i.on === 'none' && i.off !== 'none'),
    JSON.stringify(await soundIcons()));
  check('mute persisted', await page.evaluate(() => localStorage.getItem('squelch.muted.v1') === '1'));
  await page.click('#btn-sound');
  await page.waitForTimeout(80);
  check('sound toggles back on', await page.evaluate(() =>
    !document.getElementById('btn-sound').classList.contains('muted')));

  /* ---- failure reporting on a new mechanic ---- */
  await page.evaluate(() => window.__squelch.loadById(12));
  await page.waitForTimeout(200);
  check('LO shown for mixer level', (await page.textContent('#info-freq')).includes('LO 290'),
    await page.textContent('#info-freq'));
  // Route to the last gate but omit the mixer: the signal still carries
  // 145 MHz into a 430-440 filter, which is the message we want to see.
  await page.evaluate(() => {
    const S = window.__squelch;
    S.place(6, 1, 'reflector', 'SW');
    S.place(6, 4, 'reflector', 'NE');
  });
  await runAndWait(page);
  check('filter mismatch names the band and the carried frequency',
    /carried 145 MHz.*passes 430–440 MHz/.test(await page.textContent('#result-msg')),
    await page.textContent('#result-msg'));
  await page.screenshot({ path: SHOT + 'ui-fail.png' });
  await page.click('#btn-result-retry');
  await page.click('#btn-reset');            // Adjust keeps the board; clear it
  await page.waitForTimeout(120);

  // mixer pointed the wrong way should be its own message
  await page.evaluate(() => {
    const S = window.__squelch;
    S.place(6, 1, 'reflector', 'SW');
    S.place(6, 4, 'reflector', 'NE');
    S.place(7, 4, 'mixer', 'down');
  });
  await runAndWait(page);
  check('down-converting past zero is reported',
    /not a real frequency/.test(await page.textContent('#result-msg')),
    await page.textContent('#result-msg'));
  await page.click('#btn-result-retry');

  /* ---- frequency control ---- */
  await page.evaluate(() => window.__squelch.loadById(11));
  await page.waitForTimeout(200);
  check('frequency button visible on filter level', await page.isVisible('#btn-freq'));
  const f0 = await page.textContent('#freq-value');
  await page.click('#btn-freq');
  await page.waitForTimeout(80);
  const f1 = await page.textContent('#freq-value');
  check('frequency cycles', f0 !== f1, f0 + ' -> ' + f1);
  await page.screenshot({ path: SHOT + 'ui-freq.png' });

  /* ---- info strip ---- */
  await page.click('#info-toggle');
  await page.waitForTimeout(200);
  check('info strip expands', await page.isVisible('#info-hint'));
  check('info strip explains the power budget',
    /\d+ dBu · \d+ tiles unaided/.test(await page.textContent('#info-budget')),
    await page.textContent('#info-budget'));
  check('expanded: no page scroll', !(await scrolled(page, W, H)));
  await page.screenshot({ path: SHOT + 'ui-info.png' });
  await page.click('#info-toggle');

  /* ---- persistence ---- */
  const saved = await page.evaluate(() => localStorage.getItem('squelch.progress.v2'));
  check('progress written to localStorage', !!saved && JSON.parse(saved)['1'] === 3, saved);
  await page.reload();
  await page.waitForTimeout(300);
  const locks2 = await page.evaluate(() =>
    [...document.querySelectorAll('.level-cell')].map(c => c.classList.contains('locked')));
  check('level 2 unlocked after reload', !locks2[1]);
  await page.screenshot({ path: SHOT + 'ui-levels-progress.png' });

  /* ---- the busiest real level still fits the tray strip ---- */
  await page.evaluate(() => window.__squelch.loadById(15));
  await page.waitForTimeout(250);
  const tray = await page.evaluate(() => {
    const t = document.getElementById('tray');
    return { items: t.querySelectorAll('.tray-item').length, scroll: t.scrollHeight, client: t.clientHeight };
  });
  check('5-part tray fits without scrolling', tray.scroll <= tray.client + 1, JSON.stringify(tray));
  check('level 15 tap targets >= 44px', (await tapTargets(page)).length === 0,
    (await tapTargets(page)).join(', '));
  await page.screenshot({ path: SHOT + 'ui-l15.png' });

  /* ---- sandbox renders every component ---- */
  await page.goto(URL + '?demo=1');
  await page.waitForTimeout(300);
  const trayTypes = await page.evaluate(() =>
    [...document.querySelectorAll('.tray-item')].map(b => b.dataset.component));
  check('all 7 component types in the tray', trayTypes.length === 7, trayTypes.join(','));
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
  await page.screenshot({ path: SHOT + 'ui-demo-parts.png' });

  if (errs.length) { console.log('\nJS ERRORS:\n' + errs.join('\n')); fails++; }
  console.log('\n' + (fails ? fails + ' CHECK(S) FAILED' : 'ALL INTERACTION CHECKS PASSED'));
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
