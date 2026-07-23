/* Renders the Squelch icon set to assets/ via a headless canvas. */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const SHOT = path.join(ROOT, 'tools', 'artifacts') + path.sep;
fs.mkdirSync(SHOT, { recursive: true });

const PAGE = `<!doctype html><meta charset=utf-8><body style="margin:0">
<canvas id=c></canvas><script>
function render(size, maskable){
  const c = document.getElementById('c');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const S = size;

  // Background: full bleed, so maskable crops are always safe.
  const g = x.createLinearGradient(0,0,S,S);
  g.addColorStop(0,'#0d141c'); g.addColorStop(1,'#070a0e');
  x.fillStyle = g; x.fillRect(0,0,S,S);
  if (!maskable) {                       // rounded plate for the "any" icons
    x.globalCompositeOperation = 'destination-in';
    const r = S*0.22;
    x.beginPath();
    x.moveTo(r,0); x.arcTo(S,0,S,S,r); x.arcTo(S,S,0,S,r);
    x.arcTo(0,S,0,0,r); x.arcTo(0,0,S,0,r); x.closePath(); x.fill();
    x.globalCompositeOperation = 'source-over';
  }

  // Content scaled into the maskable safe zone (centre 80%).
  const k = maskable ? 0.72 : 0.92;
  x.save();
  x.translate(S/2, S/2); x.scale(k, k); x.translate(-S/2, -S/2);

  // Faint grid
  x.strokeStyle = 'rgba(53,224,208,0.09)';
  x.lineWidth = Math.max(1, S*0.006);
  for (let i=1;i<5;i++){
    x.beginPath(); x.moveTo(S*i/5, S*0.16); x.lineTo(S*i/5, S*0.84); x.stroke();
    x.beginPath(); x.moveTo(S*0.16, S*i/5); x.lineTo(S*0.84, S*i/5); x.stroke();
  }

  // Routed signal path: east, mirror, north, east.
  const pts = [[0.18,0.74],[0.50,0.74],[0.50,0.34],[0.80,0.34]];
  x.lineWidth = S*0.085; x.lineCap='round'; x.lineJoin='round';
  x.strokeStyle = 'rgba(53,224,208,0.22)';
  x.beginPath(); pts.forEach((p,i)=> i?x.lineTo(p[0]*S,p[1]*S):x.moveTo(p[0]*S,p[1]*S)); x.stroke();
  x.lineWidth = S*0.045;
  x.strokeStyle = '#35e0d0';
  x.beginPath(); pts.forEach((p,i)=> i?x.lineTo(p[0]*S,p[1]*S):x.moveTo(p[0]*S,p[1]*S)); x.stroke();

  // Mirror at the corner
  x.strokeStyle = '#7fd4ff'; x.lineWidth = S*0.038;
  x.beginPath(); x.moveTo(0.42*S,0.42*S); x.lineTo(0.58*S,0.66*S); x.stroke();

  // Receiver ring
  x.strokeStyle = '#ffb648'; x.lineWidth = S*0.035;
  x.beginPath(); x.arc(0.80*S,0.34*S,S*0.075,0,Math.PI*2); x.stroke();
  x.fillStyle = '#ffb648';
  x.beginPath(); x.arc(0.80*S,0.34*S,S*0.028,0,Math.PI*2); x.fill();

  // Transmitter node
  x.fillStyle = '#35e0d0';
  x.beginPath(); x.arc(0.18*S,0.74*S,S*0.052,0,Math.PI*2); x.fill();

  x.restore();
  return c.toDataURL('image/png');
}
</script></body>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setContent(PAGE);
  const jobs = [
    ['icon-32.png', 32, false],
    ['icon-180.png', 180, false],
    ['icon-192.png', 192, false],
    ['icon-512.png', 512, false],
    ['icon-maskable-512.png', 512, true],
  ];
  for (const [name, size, mask] of jobs) {
    const url = await p.evaluate(([s, m]) => render(s, m), [size, mask]);
    fs.writeFileSync(path.join(ROOT, 'assets', name), Buffer.from(url.split(',')[1], 'base64'));
    console.log('wrote ' + name + '  ' + fs.statSync(path.join(ROOT, 'assets', name)).size + ' bytes');
  }
  await b.close();
})();
