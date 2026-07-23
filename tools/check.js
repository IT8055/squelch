const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const SHOT = path.join(ROOT, 'tools', 'artifacts') + path.sep;
fs.mkdirSync(SHOT, { recursive: true });

const cases = [
  { name: 'phone-landscape',  w: 740,  h: 360, dpr: 3, gate: false },
  { name: 'phone-landscape-sm', w: 640, h: 300, dpr: 2, gate: false },
  { name: 'phone-portrait',   w: 360,  h: 740, dpr: 3, gate: true  },
  { name: 'tablet-portrait',  w: 820,  h: 1180, dpr: 2, gate: true },
  { name: 'tablet-landscape', w: 1180, h: 820, dpr: 2, gate: false },
  { name: 'desktop',          w: 1280, h: 800, dpr: 1, gate: false },
];

const probe = () => {
  const gate = document.getElementById('rotate-gate');
  const app = document.getElementById('app');
  const cv = document.getElementById('grid');
  const wrap = document.getElementById('grid-wrap');
  const vis = el => getComputedStyle(el).display !== 'none';
  const wr = wrap.getBoundingClientRect();
  const cr = cv.getBoundingClientRect();
  return {
    gateVisible: vis(gate),
    appVisible: vis(app),
    wrap: { w: Math.round(wr.width), h: Math.round(wr.height) },
    canvasCss: { w: Math.round(cr.width), h: Math.round(cr.height) },
    canvasBuf: { w: cv.width, h: cv.height },
    diag: (() => {
      const L = window.__squelch ? window.__squelch.state.layout : { tile: 0, dpr: 0 };
      return window.innerWidth + '×' + window.innerHeight + ' · tile ' + L.tile + 'px · dpr ' + L.dpr;
    })(),
    docScrollW: document.documentElement.scrollWidth,
    docScrollH: document.documentElement.scrollHeight,
    innerW: window.innerWidth, innerH: window.innerHeight,
    trayBtns: [...document.querySelectorAll('.tray-item')].map(b => {
      const r = b.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height);
    }),
    ctlSizes: [...document.querySelectorAll('.ctl')].map(b => {
      const r = b.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height);
    }),
  };
};

(async () => {
  const browser = await chromium.launch();
  let fail = 0;
  for (const c of cases) {
    const ctx = await browser.newContext({
      viewport: { width: c.w, height: c.h }, deviceScaleFactor: c.dpr, isMobile: false,
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    await page.goto(URL);
    await page.waitForTimeout(350);
    const r = await page.evaluate(probe);

    const ok = [];
    if (r.gateVisible !== c.gate) { ok.push('GATE expected ' + c.gate + ' got ' + r.gateVisible); }
    if (r.appVisible === c.gate) { ok.push('APP visibility wrong: ' + r.appVisible); }
    if (!c.gate) {
      if (Math.abs(r.canvasCss.w - r.wrap.w) > 1 || Math.abs(r.canvasCss.h - r.wrap.h) > 1) ok.push('canvas != wrap');
      const tile = parseInt((r.diag.match(/tile (\d+)px/) || [])[1], 10);
      if (!(tile > 0)) ok.push('no tile size');
      // 360px is the stated design floor for viewport height.
      if (c.h >= 360 && tile < 44) ok.push('tile ' + tile + 'px below 44px touch floor');
      if (r.canvasBuf.w !== Math.round(r.canvasCss.w * Math.min(c.dpr,3))) ok.push('buffer/dpr mismatch');
      if (r.docScrollW > c.w) ok.push('horizontal scroll ' + r.docScrollW);
      if (r.docScrollH > c.h) ok.push('vertical scroll ' + r.docScrollH);
    }
    if (errs.length) ok.push('JS ERRORS: ' + errs.join(' | '));
    if (ok.length) fail++;
    console.log('\n== ' + c.name + ' ' + c.w + 'x' + c.h + ' @' + c.dpr + 'x ' + (ok.length ? 'FAIL' : 'pass'));
    console.log('   ' + JSON.stringify(r));
    if (ok.length) console.log('   -> ' + ok.join('; '));
    await page.screenshot({ path: SHOT + 'shot-' + c.name + '.png' });
    await ctx.close();
  }

  // --- interaction: expand info strip forces a re-fit; rotate live ---
  const ctx = await browser.newContext({ viewport: { width: 740, height: 360 }, deviceScaleFactor: 3 });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForTimeout(300);
  await page.locator('.level-cell').first().click();     // leave the level select
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => String(window.__squelch.state.layout.tile));
  await page.click('#info-toggle');
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => String(window.__squelch.state.layout.tile));
  // The expanded body overlays the stage, so the grid must NOT rescale.
  console.log('\n== info strip expand (grid must hold its size)\n   before: ' + before +
    '\n   after:  ' + after + (before === after ? '  -> pass' : '  -> FAIL (grid rescaled)'));
  if (before !== after) fail++;
  await page.screenshot({ path: SHOT + 'shot-info-expanded.png' });

  // live rotate landscape -> portrait -> landscape
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(300);
  const rot = await page.evaluate(probe);
  console.log('\n== live rotate to portrait: gate=' + rot.gateVisible + ' app=' + rot.appVisible +
    (rot.gateVisible && !rot.appVisible ? ' -> pass' : ' -> FAIL'));
  if (!(rot.gateVisible && !rot.appVisible)) fail++;
  await page.setViewportSize({ width: 800, height: 380 });
  await page.waitForTimeout(400);
  const back = await page.evaluate(probe);
  const fits = Math.abs(back.canvasCss.w - back.wrap.w) <= 1 &&
               Math.abs(back.canvasCss.h - back.wrap.h) <= 1 && back.wrap.w > 0;
  console.log('== live rotate back to landscape: ' + JSON.stringify(back.canvasCss) + ' vs wrap ' +
    JSON.stringify(back.wrap) + (fits ? ' -> pass' : ' -> FAIL'));
  if (!fits) fail++;
  await page.screenshot({ path: SHOT + 'shot-rotate-back.png' });

  // demo level, all renderer paths
  await page.goto(URL + '?demo=1');
  await page.waitForTimeout(300);
  const demo = await page.evaluate(probe);
  console.log('\n== demo level: tray=' + JSON.stringify(demo.trayBtns) + ' ctl=' + JSON.stringify(demo.ctlSizes) + ' ' + demo.diag);
  await page.screenshot({ path: SHOT + 'shot-demo.png' });
  await ctx.close();

  await browser.close();
  console.log('\n' + (fail ? fail + ' FAILING CASE(S)' : 'ALL CHECKS PASSED'));
})();
