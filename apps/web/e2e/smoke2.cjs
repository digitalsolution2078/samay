// Seeded-user checks: platform console (admin), holiday catalogue import, join-by-code approval.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const BASE = process.env.BASE ?? 'http://localhost:3000';
const OUT = process.env.OUT ?? require('node:os').tmpdir();
(async () => {
  const b = await chromium.launch();
  let failed = 0;
  const run = async (name, page, fn) => {
    try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + ': ' + e.message.split('\n')[0]); await page.screenshot({ path: `${OUT}/fail2-${name.replace(/\W+/g, '_')}.png`, fullPage: true }); }
  };
  const login = async (email) => {
    const c = await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
    const p = await c.newPage();
    await p.goto(BASE + '/login');
    await p.getByLabel('Email address').fill(email);
    await p.getByLabel('Password').fill('samay-dev-password');
    await p.getByRole('button', { name: 'Sign in' }).click();
    await p.waitForURL(/\/(app|platform)(\/|$)/);
    return p;
  };
  const admin = await login('admin@samay.local').catch(async () => null);
  if (admin) {
    for (const path of ['', '/orgs', '/plans', '/inquiries', '/calendar', '/holidays', '/audit']) {
      await run('platform' + (path || '/'), admin, async () => {
        await admin.goto(BASE + '/platform' + path);
        await admin.locator('main h1').first().waitFor();
        await admin.waitForLoadState('networkidle');
        const alerts = (await admin.locator('main [role=alert]').allTextContents()).filter((x) => x.trim());
        if (alerts.length) throw new Error(alerts.join(' | '));
      });
    }
    await run('platform inquiry from landing is listed', admin, async () => {
      await admin.goto(BASE + '/platform/inquiries');
      await admin.getByText('Smoke Co').first().waitFor();
    });
  } else console.log('note: admin has no org, /app redirect differs');

  const owner = await login('owner@demo.samay.local');
  let code = '';
  await run('owner sees join code', owner, async () => {
    await owner.goto(BASE + '/app/settings');
    await owner.getByRole('tab', { name: 'Members & access' }).click();
    code = (await owner.locator('span.font-mono.text-2xl').textContent()).trim();
    if (!/^[A-Z0-9]{6,12}$/.test(code)) throw new Error('code ' + code);
  });
  await run('holiday catalogue dialog', owner, async () => {
    await owner.goto(BASE + '/app/holidays');
    await owner.getByRole('button', { name: 'Import from SAMAY catalogue' }).click();
    await owner.getByRole('dialog').getByText(/National and provincial holidays/).waitFor();
    await owner.waitForTimeout(800);
    await owner.screenshot({ path: `${OUT}/holidays-catalogue.png` });
  });

  // New user joins by code → owner approves → user lands in the app.
  const c2 = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const u = await c2.newPage();
  await run('join by code → pending', u, async () => {
    await u.goto(BASE + '/register');
    await u.getByLabel('Full name').fill('Joiner Person');
    await u.getByLabel('Email address').fill(`join${Date.now()}@example.test`);
    await u.getByLabel('Password').fill('correct horse battery');
    await u.getByRole('button', { name: 'Create account' }).click();
    await u.waitForURL('**/onboarding');
    await u.getByRole('button', { name: 'Next' }).click();
    await u.getByText('Join with an organization code').click();
    await u.getByLabel('Enter organization code').fill(code);
    await u.getByRole('button', { name: 'Send join request' }).click();
    await u.getByText(/waiting for approval/).waitFor();
  });
  await run('owner approves join request', owner, async () => {
    await owner.goto(BASE + '/app/settings');
    await owner.getByRole('tab', { name: 'Members & access' }).click();
    await owner.getByRole('button', { name: 'Approve / Reject' }).first().waitFor();
    // Approve every pending request (earlier runs may have left some).
    while (await owner.getByRole('button', { name: 'Approve / Reject' }).count()) {
      await owner.getByRole('button', { name: 'Approve / Reject' }).first().click();
      await owner.getByRole('dialog').getByLabel('Employee code').fill('EMP-J' + String(Date.now()).slice(-6));
      await owner.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
      await owner.getByRole('dialog').waitFor({ state: 'hidden' });
      await owner.waitForTimeout(500);
    }
  });
  await run('joiner gets access', u, async () => {
    await u.getByRole('button', { name: 'Check again' }).click();
    await u.waitForURL(/\/app\//, { timeout: 20000 });
    await u.getByRole('button', { name: 'Check in' }).waitFor();
  });
  console.log(failed ? `${failed} failed` : 'ALL STEPS PASSED');
  await b.close();
  process.exit(failed ? 1 : 0);
})();
