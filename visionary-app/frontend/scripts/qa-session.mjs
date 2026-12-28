/* FAP-67 shared QA session: the product's auth is Firebase-backed
 * (VITE_AUTH_MODE=firebase), so QA scripts sign in through the real login UI
 * in their own browser context. No localStorage seeding — a pre-seeded
 * workspace conflicts with the app's own bootstrap and stalls the post-login
 * navigation. The Firebase session persists across the script's navigations.
 * The QA account (qa.designer@example.test) must exist in Firebase Auth with
 * a verified email and a completed onboarding; see the FAP-67 receipts.
 * F-02: the synthetic .test identities stay as documented defaults so the
 * harnesses remain reproducible, but the real values can be supplied through
 * the QA_EMAIL / QA_PASSWORD / QA_ONBOARDING_EMAIL environment variables
 * without storing any additional credential in Git (see frontend/ENVIRONMENT.md). */
export const QA_EMAIL = process.env.QA_EMAIL || 'qa.designer@example.test';
export const QA_PASSWORD = process.env.QA_PASSWORD || 'Visionary#2026';
/* A verified but un-onboarded account for surfaces that must render the
 * onboarding gate (the firebase profile carries onboarding_complete). */
export const QA_ONBOARDING_EMAIL = process.env.QA_ONBOARDING_EMAIL || 'qa.onboarding@example.test';

/* The production composition derives its workspace from server records
 * (ConnectedWorkspaceProvider), not from visionary_workspace_v2. Wait for the
 * mounted shell instead of a legacy browser store. */
async function waitForProduct(page) {
  await page.waitForFunction(() => location.pathname === '/onboarding' || location.pathname.startsWith('/dashboard'), { timeout: 45000 });
  if (new URL(page.url()).pathname === '/onboarding') return 'onboarding';
  await page.locator('.workspace-shell').first().waitFor({ timeout: 45000 });
  await page.waitForTimeout(1200);
  return 'dashboard';
}

export async function loginViaUi(page, base, { debug = false, email = QA_EMAIL, password = QA_PASSWORD } = {}) {
 for (let attempt = 0; attempt < 2; attempt++) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000); // let the SPA hydrate before the first click
  /* An already-established session (or the un-onboarded account's redirect)
   * may land past the methods view — the login is then already done. */
  const early = await page.evaluate(() => location.pathname).catch(() => '/login');
  if (early === '/onboarding' || early.startsWith('/dashboard')) {
   await waitForProduct(page);
   return;
  }
  /* A retry can land on the password-only step with the previous email
   * remembered. Return to the email step so the QA account is authoritative. */
  const changeEmail = page.getByRole('button', { name: /change email/i }).or(page.getByRole('link', { name: /change email/i })).first();
  if (await changeEmail.isVisible().catch(() => false)) {
   await changeEmail.click();
   await page.waitForTimeout(300);
  }
  const emailInput = page.locator('input[type="email"]').first();
  if (!(await emailInput.isVisible().catch(() => false))) {
   try { await page.getByRole('button', { name: 'Continue with Email' }).first().click({ timeout: 15000 }); }
   catch (failure) {
    const state = await page.evaluate(() => ({ url: location.pathname, h1: document.querySelector('h1')?.textContent.trim().slice(0, 60) ?? null, body: document.body.textContent.trim().slice(0, 140) })).catch(() => 'page unreachable');
    console.log('LOGIN STALL:', JSON.stringify(state));
    throw failure;
   }
  }
  await emailInput.fill(email);
  await page.getByRole('button', { name: /continue|next/i }).last().click();
  await page.locator('input[type="password"]').first().fill(password, { timeout: 20000 });
  await page.getByRole('button', { name: /sign in/i }).last().click();
  try {
   await waitForProduct(page);
   if (debug) {
    const dbg = await page.evaluate(() => ({ url: location.pathname, h1: document.querySelector('h1')?.textContent.trim().slice(0, 50) ?? null }));
    console.log('LOGIN STATE:', JSON.stringify(dbg));
   }
   return;
  } catch { /* one clean retry */ }
 }
 throw new Error('The QA login could not complete in two attempts.');
}

/* The live session identity, read from the same server records the connected
 * workspace uses. No browser-local workspace store participates. */
export async function liveIdentity(page) {
 return page.evaluate(async () => {
  const meResponse = await fetch('/api/auth/me?passive=1', { credentials: 'include', headers: { Accept: 'application/json' } });
  const me = meResponse.ok ? await meResponse.json() : null;
  if (!me?.id) return null;
  const listResponse = await fetch('/api/overview/workspaces?limit=20', {
   credentials: 'include', headers: { Accept: 'application/json', 'X-Visionary-Account': me.id },
  });
  const list = listResponse.ok ? await listResponse.json() : null;
  const personal = list?.items?.find(row => row.isPersonal) || list?.items?.[0] || null;
  return {
   personId: me.id,
   workspaceId: personal?.id || null,
   workspaceName: personal?.name || '',
   role: me.identity || 'student',
   name: me.full_name || '',
   email: me.email || '',
  };
 }).catch(error => {
  // Onboarding can replace the document while the passive reads are in flight.
  if (error.message.includes('Execution context was destroyed')) return null;
  throw error;
 });
}
