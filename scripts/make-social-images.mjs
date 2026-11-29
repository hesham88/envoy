// Facebook profile and cover, the LinkedIn company banner and the YouTube channel banner, drawn
// from the Envoy mark.
// Usage: node scripts/make-social-images.mjs [file.png ...] (writes docs/img/social/*.png; all by default)
import './lib/scratch.mjs';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../docs/img/social', import.meta.url));
const L = {
  seal: 'M12 2.75 19.25 5.6v5.65c0 4.55-3.05 8.35-7.25 9.95-4.2-1.6-7.25-5.4-7.25-9.95V5.6Z',
  flap: 'M6.9 7.4 12 10.9l5.1-3.5',
  chevron: 'M10.4 13.3 13.4 15.75 10.4 18.2',
};
const mark = (size, color = '#3dffb0', sw = 1.9) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" style="flex:none;filter:drop-shadow(0 0 ${size / 14}px rgba(61,255,176,.55))"><path d="${L.seal}"/><path d="${L.flap}"/><path d="${L.chevron}"/></svg>`;
// A guilloche rosette (hypotrochoid), the security-print motif used across Envoy.
const rosette = (cx, cy, R, r, d, color, op, sw = 1) => {
  const pts = [];
  const k = (R - r) / r;
  for (let t = 0; t <= Math.PI * 2 * r; t += 0.02)
    pts.push(
      `${(cx + (R - r) * Math.cos(t) + d * Math.cos(k * t)).toFixed(1)},${(cy + (R - r) * Math.sin(t) - d * Math.sin(k * t)).toFixed(1)}`,
    );
  return `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-opacity="${op}" stroke-width="${sw}"/>`;
};
const wave = (w, y, amp, freq, color, op, sw = 1) => {
  const pts = [];
  for (let x = 0; x <= w; x += 4)
    pts.push(`${x},${(y + amp * Math.sin((x / w) * Math.PI * 2 * freq)).toFixed(1)}`);
  return `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-opacity="${op}" stroke-width="${sw}"/>`;
};
const tag = (t, c) => `<span class="tag" style="--c:${c}">${t}</span>`;
const base = (w, h, body) => `<!doctype html><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=IBM+Plex+Sans:wght@400;600&family=IBM+Plex+Mono:wght@500&display=block');
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:radial-gradient(${w}px ${h * 1.2}px at 62% 30%,#1c1550 0,#0b0a1c 58%,#070614 100%);font-family:'IBM Plex Sans',sans-serif;color:#ece9ff}
svg.bg{position:absolute;inset:0}
.nw{white-space:nowrap}
h1{margin:0;font-family:Fraunces,serif;font-weight:500;letter-spacing:-.012em}
.g{color:#3dffb0}
.tag{display:inline-block;font-family:'IBM Plex Mono',monospace;font-weight:500;border:1.5px solid var(--c);color:var(--c);border-radius:8px;padding:.12em .5em;background:color-mix(in srgb,var(--c) 12%,transparent)}
</style>${body}`;

const pages = {
  // 1080×1080, shown as a circle: the mark sits well inside it.
  'facebook-profile.png': [
    1080,
    1080,
    base(
      1080,
      1080,
      `
    <svg class="bg" width="1080" height="1080">
      <circle cx="540" cy="540" r="520" fill="none" stroke="#2a2852" stroke-width="2"/>
      ${rosette(540, 540, 430, 43, 150, '#7d95ff', 0.22, 1.4)}
      ${rosette(540, 540, 360, 30, 96, '#3dffb0', 0.16, 1.2)}
      <circle cx="540" cy="540" r="250" fill="#0b0a1c" stroke="#3dffb0" stroke-opacity=".35" stroke-width="3"/>
    </svg>
    <div style="position:absolute;inset:0;display:grid;place-items:center">${mark(400, '#3dffb0', 1.75)}</div>`,
    ),
  ],

  // 1640×624 (2× Facebook's 820×312). Mobile shows the middle ~1110px; the profile photo covers
  // the lower left on desktop, so everything that matters sits in the centre-right.
  'facebook-cover.png': [
    1640,
    624,
    base(
      1640,
      624,
      `
    <svg class="bg" width="1640" height="624">
      ${[0, 1, 2, 3, 4, 5].map((i) => wave(1640, 470 + i * 16, 22, 3.5, i % 2 ? '#7d95ff' : '#3dffb0', 0.12, 1.2)).join('')}
      ${rosette(1460, 150, 300, 30, 90, '#7d95ff', 0.18, 1.2)}
      ${rosette(220, 110, 240, 24, 70, '#3dffb0', 0.1, 1.1)}
    </svg>
    <div style="position:absolute;left:330px;right:300px;top:120px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:26px">
      <div style="display:flex;align-items:center;gap:22px">${mark(86)}<span style="font:600 64px/1 'IBM Plex Sans';letter-spacing:-.02em">Envoy</span></div>
      <h1 style="font-size:68px;line-height:1.05"><span class="nw">Ask the cloud.</span> <span class="nw g">Keep your secrets.</span></h1>
      <p style="margin:0;font-size:28px;color:#a9a6cc"><span class="nw">Your private details become tags on your device:</span> <span class="nw">${tag('[LANDLORD]', '#7d95ff')} ${tag('[RENT]', '#3dffb0')}</span></p>
    </div>`,
    ),
  ],

  // 2256×382 (2× LinkedIn's 1128×191). The company logo covers the lower left, so the text sits right.
  'linkedin-banner.png': [
    2256,
    382,
    base(
      2256,
      382,
      `
    <svg class="bg" width="2256" height="382">
      ${[0, 1, 2, 3, 4].map((i) => wave(2256, 300 + i * 14, 16, 5, i % 2 ? '#7d95ff' : '#3dffb0', 0.11, 1.2)).join('')}
      ${rosette(330, 190, 230, 23, 70, '#3dffb0', 0.14, 1.1)}
      ${rosette(2080, 120, 220, 22, 66, '#7d95ff', 0.16, 1.1)}
    </svg>
    <div style="position:absolute;left:700px;right:110px;top:0;bottom:0;display:flex;align-items:center;gap:48px">
      ${mark(140)}
      <div style="display:flex;flex-direction:column;gap:18px">
        <h1 style="font-size:76px;line-height:1"><span class="nw">Ask the cloud.</span> <span class="nw g">Keep your secrets.</span></h1>
        <p style="margin:0;font-size:29px;color:#a9a6cc" class="nw">Hybrid AI that masks your private details on your device first. Firebase AI Logic · Gemini Nano.</p>
      </div>
    </div>`,
    ),
  ],

  // 2560×1440, YouTube's channel art. TVs show all of it, desktops a 2560×423 strip through the
  // middle, phones only the central 1546×423 "safe area": the mark, name and slogan stay inside it.
  'youtube-banner.png': [
    2560,
    1440,
    base(
      2560,
      1440,
      `
    <svg class="bg" width="2560" height="1440">
      ${[0, 1, 2, 3, 4, 5, 6].map((i) => wave(2560, 990 + i * 18, 24, 4, i % 2 ? '#7d95ff' : '#3dffb0', 0.12, 1.3)).join('')}
      ${[0, 1, 2, 3, 4, 5, 6].map((i) => wave(2560, 340 + i * 18, 24, 3, i % 2 ? '#3dffb0' : '#7d95ff', 0.08, 1.2)).join('')}
      ${rosette(300, 720, 330, 33, 100, '#3dffb0', 0.13, 1.2)}
      ${rosette(2260, 720, 330, 33, 100, '#7d95ff', 0.17, 1.2)}
      ${rosette(1280, 720, 760, 38, 230, '#7d95ff', 0.05, 1.1)}
    </svg>
    <div style="position:absolute;left:507px;width:1546px;top:509px;height:423px;display:flex;align-items:center;justify-content:center;gap:56px">
      ${mark(190)}
      <div style="display:flex;flex-direction:column;gap:22px">
        <span style="font:600 58px/1 'IBM Plex Sans';letter-spacing:-.02em">Envoy</span>
        <h1 style="font-size:84px;line-height:1"><span class="nw">Ask the cloud.</span> <span class="nw g">Keep your secrets.</span></h1>
        <p style="margin:0;font-size:30px;color:#a9a6cc" class="nw">Your private details become tags on your device: ${tag('[LANDLORD]', '#7d95ff')} ${tag('[RENT]', '#3dffb0')}</p>
      </div>
    </div>`,
    ),
  ],
};

// Only the files named on the command line (all of them if none), so the others stay byte-identical.
const only = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true });
for (const [file, [w, h, html]] of Object.entries(pages)) {
  if (only.length && !only.includes(file)) continue;
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.setContent(html, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  // Fail loudly if the slogan wrapped or anything overflows the canvas.
  const bad = await p.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('h1,p,div')) {
      const r = el.getBoundingClientRect();
      if (r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
        out.push(el.tagName + ' overflows');
    }
    return out;
  });
  if (bad.length) console.warn(file, bad);
  await p.screenshot({ path: `${OUT}/${file}` });
  await p.close();
  console.log('wrote', file);
}
await b.close();
