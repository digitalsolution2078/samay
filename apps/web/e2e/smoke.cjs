// End-to-end smoke test against API + `next start`:
// register → onboarding → create org → web check-in → live board, then visit every page.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const BASE = process.env.BASE ?? 'http://localhost:3000';
const OUT = process.env.OUT ?? require('node:os').tmpdir();
const KTM = { latitude: 27.7172, longitude: 85.324, accuracy: 15 };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, geolocation: KTM, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 500 || (r.url().includes('/api/') && r.status() >= 400 && r.status() !== 401)) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  let failed = 0;
  const step = async (name, fn) => {
    const t0 = Date.now();
    try { await fn(); console.log(`ok   ${name} (${Date.now() - t0}ms)`); }
    catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); await page.screenshot({ path: `${OUT}/fail-${name.replace(/\W+/g, '_')}.png`, fullPage: true }).catch(() => {}); }
  };
  const email = `smoke${Date.now()}@example.test`;
  await step('landing EN + pricing from API', async () => {
    await page.goto(BASE + '/');
    await page.getByRole('heading', { level: 1, name: 'अब हाजिरी डिजिटल बनाउनुहोस्।' }).waitFor();
    await page.getByText('Manage employee attendance, working hours, leaves and office locations with SAMAY.').waitFor();
    await page.getByText('१० जनासम्म कर्मचारी भएका संस्थाका लागि निःशुल्क।').first().waitFor();
    await page.getByText('NPR 999').first().waitFor();
    await page.screenshot({ path: `${OUT}/landing-desktop-en.png` });
  });
  await step('landing enterprise inquiry', async () => {
    await page.locator('#enterprise input[name=name]').fill('Smoke Tester');
    await page.locator('#enterprise input[name=company]').fill('Smoke Co');
    await page.locator('#enterprise input[name=email]').fill('sales-smoke@example.test');
    await page.getByRole('button', { name: 'Send inquiry' }).click();
    await page.getByText('Thank you. Our team will contact you soon.').waitFor();
  });
  await step('register', async () => {
    await page.goto(BASE + '/register');
    await page.getByLabel('Full name').fill('Smoke Owner');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill('correct horse battery');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
  });
  await step('onboarding prefs', async () => {
    await page.getByText('Bikram Sambat (BS)').click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByText('Create a new organization').click();
  });
  await step('create org with geofence', async () => {
    await page.getByLabel('Organization name').fill('Smoke Test Pvt Ltd');
    await page.getByLabel('Office name').fill('Kathmandu HQ');
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await page.locator('input[value="27.7172"]').waitFor();
    await page.getByRole('button', { name: 'Create organization' }).click();
    await page.waitForURL('**/app/overview', { timeout: 20000 });
    await page.getByRole('heading', { name: 'Overview' }).waitFor();
  });
  await step('web check-in', async () => {
    await page.goto(BASE + '/app/me');
    await page.getByText('Browser location can be less accurate than the mobile app').waitFor();
    await page.getByRole('button', { name: 'Check in' }).click();
    await page.getByText(/Checked in successfully|sent to your manager/).waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'Check out' }).waitFor();
    await page.screenshot({ path: `${OUT}/today-desktop-en.png`, fullPage: true });
  });
  await step('live board shows check-in', async () => {
    await page.goto(BASE + '/app/live');
    await page.locator('table').getByText('Smoke Owner').waitFor();
    await page.locator('table').getByText('Working now').waitFor();
    await page.locator('table').getByText('Verified').waitFor();
    await page.screenshot({ path: `${OUT}/live-desktop-en.png`, fullPage: true });
  });
  await step('add employee + invite', async () => {
    await page.goto(BASE + '/app/employees/new');
    await page.getByLabel('Full name').fill('Gita Karki');
    await page.getByLabel('Employee code').fill('EMP-002');
    await page.getByRole('button', { name: 'Create employee' }).click();
    await page.waitForURL(/\/app\/employees\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: 'Invite to app' }).click();
    await page.getByRole('button', { name: 'Create invitation link' }).click();
    await page.locator('input[readonly][value*="/join?invite="]').waitFor();
    await page.getByRole('img', { name: /join\?invite=/ }).locator('svg').waitFor();
  });
  await step('CSV import preview shows row errors', async () => {
    await page.goto(BASE + '/app/employees/import');
    await page.getByLabel('…or paste CSV text').fill('employee_code,full_name,email\nEMP-010,Hari Thapa,hari@example.test\nEMP-002,Duplicate,bad-email\n');
    await page.getByRole('button', { name: 'Check file' }).click();
    await page.getByText('2 rows · 1 ready · 1 with errors').waitFor();
    await page.getByText(/Duplicate employee_code EMP-002/).waitFor();
  });
  await step('QR display renders a code', async () => {
    await page.goto(BASE + '/app/branches');
    const href = await page.getByRole('link', { name: 'Open QR display' }).getAttribute('href');
    await page.goto(BASE + href);
    await page.getByRole('img', { name: 'Scan to check in' }).locator('svg').waitFor();
    await page.getByText(/New code in \d+s/).waitFor();
  });
  await step('reports BS month + CSV', async () => {
    await page.goto(BASE + '/app/reports');
    await page.locator('table').getByText('Smoke Owner').waitFor();
    await page.getByText('attendance % = attended days').waitFor();
    const href = await page.getByRole('link', { name: 'Download CSV' }).getAttribute('href');
    const r = await page.request.get(BASE + href);
    if (r.status() !== 200 || !(await r.text()).replace(/^\uFEFF/, '').startsWith('employee_code')) throw new Error('csv ' + r.status());
  });
  await step('billing shows no-provider notice', async () => {
    await page.goto(BASE + '/app/billing');
    await page.getByText(/Online payment is not yet available/).waitFor();
  });
  await step('CSRF: proxy rejects POST without header', async () => {
    const r = await page.request.post(BASE + '/api/proxy/v1/departments', { data: { name: 'x' } });
    if (r.status() !== 403) throw new Error('status ' + r.status());
  });
  await step('verify page unknown token', async () => {
    await page.goto(BASE + '/verify/id/AAAAAAAAAAAAAAAAAAAAAAAA');
    await page.getByText(/No record matches this code/).waitFor();
  });
  // Visit every page and check nothing shows an error alert.
  const pages = ['overview', 'live', 'employees', 'branches', 'departments', 'teams', 'shifts', 'attendance', 'leave', 'corrections', 'holidays', 'reports', 'id-cards', 'certificates', 'devices', 'integrations', 'billing', 'settings', 'help', 'me', 'me/history', 'me/leave', 'me/corrections', 'me/id-card', 'me/certificates', 'me/sos'];
  for (const p of pages) {
    await step(`page /app/${p}`, async () => {
      await page.goto(`${BASE}/app/${p}`);
      await page.locator('main h1').first().waitFor();
      await page.waitForLoadState('networkidle');
      const alerts = (await page.locator('main [role=alert]').allTextContents()).filter((x) => x.trim());
      if (alerts.length) throw new Error('alert: ' + alerts.join(' | '));
    });
  }
  await step('Nepali toggle + phone screenshots', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, storageState: await ctx.storageState(), geolocation: KTM, permissions: ['geolocation'] });
    const p = await m.newPage();
    await p.goto(BASE + '/');
    await p.screenshot({ path: `${OUT}/landing-phone-en.png`, fullPage: true });
    await p.goto(BASE + '/ne');
    await p.getByText('समयसँग कर्मचारीको हाजिरी').waitFor();
    await p.screenshot({ path: `${OUT}/landing-phone-ne.png`, fullPage: true });
    await p.goto(BASE + '/app/me');
    await p.getByRole('button', { name: 'Check out' }).waitFor();
    await p.screenshot({ path: `${OUT}/today-phone-en.png`, fullPage: true });
    await p.getByRole('button', { name: 'Menu' }).click();
    await p.screenshot({ path: `${OUT}/menu-phone-en.png` });
    await p.locator('#mobile-nav').getByRole('button', { name: 'ने', exact: true }).click();
    await p.locator('#mobile-nav').getByRole('button', { name: 'मेनु बन्द गर्नुहोस्' }).last().click();
    await p.getByRole('button', { name: 'चेक आउट' }).waitFor();
    await p.screenshot({ path: `${OUT}/today-phone-ne.png`, fullPage: true });
    await p.goto(BASE + '/app/overview');
    await p.getByRole('heading', { name: 'सारांश' }).waitFor();
    await p.screenshot({ path: `${OUT}/overview-phone-ne.png`, fullPage: true });
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (overflow) throw new Error('horizontal overflow at 390px');
    await m.close();
  });
  await step('check out (NE)', async () => {
    await page.goto(BASE + '/app/me');
    await page.getByRole('button', { name: 'चेक आउट' }).click();
    await page.getByText(/सफलतापूर्वक|Checked out/).waitFor({ timeout: 20000 });
  });
  if (errors.length) console.log('network/page errors:\n' + [...new Set(errors)].slice(0, 30).join('\n'));
  console.log(failed ? `${failed} step(s) failed` : 'ALL STEPS PASSED');
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
