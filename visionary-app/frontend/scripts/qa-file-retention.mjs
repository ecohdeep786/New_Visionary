import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// This test creates its own disposable revisions. It never selects a pre-existing item.
export async function verifyFileRetention({ actor, request, uploadFromMenu, desktop, phone, capture, note }) {
  const { page } = actor;
  const local = new URL(page.url());
  const db = new URL(process.env.DATA_TEST_DATABASE_URL);
  assert.ok([local, db].every(url => ['127.0.0.1', 'localhost'].includes(url.hostname))
    && db.pathname === '/visionary_data_test_kan42', 'Requires an isolated File QA realm');
  const storage = async () => (await request(actor, '/files?view=storage')).usage;
  const baseline = await storage();
  const role = await page.locator('.visionary-workspace[data-role]').first().getAttribute('data-role');
  assert.ok(['student', 'teacher'].includes(role));
  await page.setViewportSize(desktop);
  await page.goto(new URL('/dashboard/files?view=my&sort=name', local).href);
  const first = Buffer.from(role + ' measuring distance');
  const second = Buffer.from(role + ' measuring speed and acceleration');
  const name = role + '-measurements.txt';
  const file = { name, mimeType: 'text/plain', buffer: first };
  const dialog = page.getByRole('dialog');
  const button = (within, text) => within.getByRole('button', { name: text, exact: true });
  const control = text => button(dialog, text + ' \u00b7 Version 1');
  const panel = page.locator('.files-upload-panel');
  const inspector = page.locator('.files-inspector');
  const finish = async () => {
    await panel.getByText('Uploaded', { exact: true }).first().waitFor();
    await button(panel, 'Done').click();
    await panel.waitFor({ state: 'hidden' });
  };
  // A final quota rejection destroys its private upload session. A manual
  // retry must start a new one. Leave all other calls on the real API.
  const attempts = [];
  const commits = /\/files\/uploads\/[^/]+\/complete$/;
  const quota = async route => {
    attempts.push(route.request().url());
    if (attempts.length === 1) {
      await route.fulfill({ status: 409, json: { code: 'storage_quota', message: 'Insufficient space.' } });
    } else await route.continue();
  };
  if (role === 'student') await page.route(commits, quota);
  await uploadFromMenu(page, file);
  if (role === 'student') {
    await panel.getByRole('alert').filter({ hasText: 'Free up storage' }).waitFor();
    assert.equal((await storage()).usedBytes, baseline.usedBytes);
    await button(panel, 'Try again').click();
  }
  await finish();
  if (role === 'student') {
    await page.unroute(commits, quota);
    assert.equal(attempts.length, 2);
    assert.notEqual(attempts[0], attempts[1]);
    note('A simulated quota refusal left the meter unchanged. Student retried without picking the source again and used a fresh upload session.');
  }
  await page.locator('.files-row-name').filter({ hasText: name }).click();
  await button(inspector, 'Manage versions').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(dialog, 'Upload new version').click()]);
  await chooser.setFiles({ ...file, buffer: second });
  await panel.getByText('Uploaded', { exact: true }).first().waitFor();
  await control('Delete version').waitFor();
  await button(dialog, 'Done').click();
  await finish();
  const combined = await storage();
  assert.equal(combined.historyBytes, baseline.historyBytes + first.length);
  assert.equal(combined.currentBytes, baseline.currentBytes + second.length);
  assert.equal(combined.usedBytes, baseline.usedBytes + first.length + second.length);
  await button(inspector, 'Manage versions').click();
  if (role === 'student') await page.setViewportSize(phone);
  await control('Protect version').click();
  await button(dialog, 'Protect version').click();
  await control('Remove protection').waitFor();
  await page.reload();
  await button(inspector, 'Manage versions').click();
  await control('Remove protection').waitFor();
  assert.equal(await control('Delete version').count(), 0);
  assert.equal(await button(dialog, 'Delete version \u00b7 Version 2').count(), 0);
  assert.equal((await storage()).usedBytes, combined.usedBytes);
  await capture(page, role + '-protected-version.png');
  await control('Remove protection').click();
  await button(dialog, 'Remove protection').click();
  await control('Delete version').click();
  await button(dialog, 'Cancel').click();
  assert.equal((await storage()).usedBytes, combined.usedBytes);
  await control('Delete version').click();
  await dialog.getByText(/It skips Trash/).waitFor();
  await capture(page, role + '-delete-version.png');
  await button(dialog, 'Delete forever').click();
  await control('Protect version').waitFor({ state: 'hidden' });
  await dialog.locator('.files-versions-list li[data-current]').waitFor();
  assert.equal(await dialog.locator('.files-versions-list li').count(), 1);
  const [download] = await Promise.all([page.waitForEvent('download'), button(dialog, 'Download version 2').click()]);
  assert.deepEqual(await readFile(await download.path()), second);
  const after = await storage();
  assert.equal(after.historyBytes, baseline.historyBytes);
  assert.equal(after.currentBytes, baseline.currentBytes + second.length);
  assert.equal(after.usedBytes, baseline.usedBytes + second.length);
  await button(dialog, 'Done').click();
  await page.setViewportSize(desktop);
  note(role + ' protected an earlier revision across reload, removed protection, cancelled then confirmed deletion, recovered the exact bytes of quota and downloaded the intact current version.');
}
