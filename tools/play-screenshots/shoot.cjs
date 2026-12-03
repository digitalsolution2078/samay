// Drives the React Native Web build of the SAMAY app; saves phone-size screenshots (412x915 CSS px @2.625 ≈ 1080x2400).
const { chromium } = require('playwright');
const out = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, geolocation: { latitude: 27.71722, longitude: 85.32405, accuracy: 9 }, permissions: ['geolocation'], locale: 'en-US', timezoneId: 'Asia/Kathmandu' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 300)));
  const shot = async (n, wait = 2000) => { await p.waitForTimeout(wait); await p.screenshot({ path: `${out}/${n}.png` }); console.log('shot', n, p.url()); };
  const tap = async (text) => { await p.getByText(text, { exact: true }).last().click(); await p.waitForTimeout(1500); };
  const visible = async () => (await p.locator('body').innerText()).slice(0, 600);

  await p.goto('http://localhost:8099/', { waitUntil: 'networkidle' });
  await tap('Continue');
  await p.getByText('Email', { exact: true }).first().click();
  const inputs = p.locator('input');
  await inputs.nth(0).fill('sita.sharma@example.com');
  await inputs.nth(1).fill('samay-screens-2026');
  await p.getByText(/^Sign in$/).last().click();
  await p.waitForTimeout(4000);
  await shot('en-home');

  await tap('Attendance'); await shot('en-attendance');
  await tap('Leave'); await shot('en-leave');
  await tap('Profile'); await shot('en-profile');
  await tap('Employee ID card'); await shot('en-idcard', 3000);
  console.log(await visible());
  await p.goBack(); await p.waitForTimeout(1500);

  await tap('Settings');
  console.log(await visible());
  await tap('नेपाली');
  await p.goBack(); await p.waitForTimeout(1500);
  await p.locator('text=/^गृह|होम$/').last().click().catch(async () => { await p.goto('http://localhost:8099/', { waitUntil: 'networkidle' }); });
  await shot('ne-home', 2500);
  await tap('हाजिरी'); await shot('ne-attendance');
  await tap('बिदा'); await shot('ne-leave');
  await b.close();
})();
