// Frames raw device screenshots into 1080x1920 Play Store images: brand background, caption (EN + NE), phone frame.
// Usage: node frame-shots.cjs <manifest.json> <outDir>
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const [manifestPath, outDir] = process.argv.slice(2);
const items = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });

const html = (img, title, sub) => `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@600;800&family=Noto+Sans+Devanagari:wght@600;700&display=swap" rel="stylesheet">
<style>
html,body{margin:0;width:1080px;height:1920px;overflow:hidden}
body{background:linear-gradient(180deg,#5B2CA0 0%,#45217C 100%);font-family:Inter,'Noto Sans Devanagari',sans-serif;color:#fff;display:flex;flex-direction:column;align-items:center}
.cap{padding:96px 80px 0;text-align:center}
h1{font-size:74px;line-height:1.08;margin:0;font-weight:800;letter-spacing:-1px}
h2{font-size:42px;margin:22px 0 0;font-weight:700;color:#FFE7D1}
.phone{margin-top:64px;width:700px;height:1510px;border-radius:72px;background:#111;padding:18px;box-sizing:border-box;box-shadow:0 30px 80px rgba(0,0,0,.35)}
.phone img{width:100%;height:100%;object-fit:cover;object-position:top;border-radius:56px;display:block}
.dot{position:absolute;bottom:0}
</style></head><body>
<div class="cap"><h1>${title}</h1><h2>${sub}</h2></div>
<div class="phone"><img src="${img}"></div>
</body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  for (const [i, it] of items.entries()) {
    const data = 'data:image/png;base64,' + fs.readFileSync(it.file).toString('base64');
    await page.setContent(html(data, it.title, it.sub), { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(500);
    const out = path.join(outDir, `${String(i + 1).padStart(2, '0')}-${it.name}.png`);
    await page.screenshot({ path: out });
    console.log('wrote', out);
  }
  await browser.close();
})();
