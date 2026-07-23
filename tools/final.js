const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const SHOT = path.join(ROOT, 'tools', 'artifacts') + path.sep;
fs.mkdirSync(SHOT, { recursive: true });

let fails = 0;
const check = (n, ok, d) => { if (!ok) fails++; console.log((ok ? 'ok    ' : 'FAIL  ') + n + (d ? '   ' + d : '')); };

(async () => {
  /* ---- PWA assets ---- */
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  check('manifest parses', !!man.name);
  check('manifest orientation landscape', man.orientation === 'landscape', man.orientation);
  check('manifest display standalone', man.display === 'standalone');
  for (const i of man.icons) {
    check('icon exists: ' + i.src, fs.existsSync(path.join(ROOT, i.src)));
  }
  check('maskable icon declared', man.icons.some(i => i.purpose === 'maskable'));
  for (const f of ['index.html', 'game.js', 'levels.js', 'style.css', 'manifest.json', 'sw.js',
                   'assets/icon-32.png', 'assets/icon-180.png']) {
    check('file present: ' + f, fs.existsSync(path.join(ROOT, f)));
  }

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 740, height: 360 }, deviceScaleFactor: 3, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });

  /* ---- play the whole campaign through the real Run button ---- */
  const SOL = JSON.parse(fs.readFileSync(path.join(__dirname, 'playtest-solutions.json'), 'utf8'));
  await page.goto(URL);
  await page.waitForTimeout(250);
  for (const id of Object.keys(SOL).map(Number).sort((a, b) => a - b)) {
    await page.evaluate(({ id, sol }) => {
      const S = window.__squelch;
      S.loadById(id);
      if (sol.freq !== null) S.setFrequency(sol.freq);
      sol.parts.forEach(p => S.place(p[0], p[1], p[2], p[3]));
      S.draw();
    }, { id, sol: SOL[id] });
    await page.click('#btn-run');
    // Catch the board with the beam finished but before the overlay covers it.
    await page.waitForFunction(() => window.__squelch.state.beam.done, null, { timeout: 20000 });
    if (id === 9 || id === 15) await page.screenshot({ path: SHOT + 'final-board-L' + id + '.png' });
    await page.waitForSelector('#overlay-result:not([hidden])', { timeout: 20000 });
    const title = await page.textContent('#result-title');
    const stars = await page.textContent('#result-stars');
    check('L' + String(id).padStart(2) + ' solved via UI', title.includes('established') && stars === '★★★', stars);
    if (id === 15) await page.screenshot({ path: SHOT + 'final-L15.png' });
    if (await page.isVisible('#btn-result-retry')) await page.click('#btn-result-retry');
    await page.waitForTimeout(100);
  }

  const prog = await page.evaluate(() => JSON.parse(localStorage.getItem('squelch.progress.v2')));
  check('all 15 levels recorded at 3 stars',
    Object.keys(prog).length === 15 && Object.values(prog).every(v => v === 3),
    JSON.stringify(prog));

  await page.evaluate(() => window.__squelch.state) && await page.click('#btn-levels');
  await page.waitForTimeout(200);
  check('star total 45/45', (await page.textContent('#ls-total')).startsWith('45 / 45'),
    await page.textContent('#ls-total'));
  await page.screenshot({ path: SHOT + 'final-levels.png' });

  if (errs.length) { console.log('\nJS ERRORS:\n' + errs.join('\n')); fails++; }
  console.log('\n' + (fails ? fails + ' FAILED' : 'FINAL VERIFICATION PASSED'));
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
