import assert from 'node:assert/strict';

// Called by the disposable File journey with the original selected and Share open.
export async function verifyFileExpiry({ page, id, friendEmail, capture, note }) {
  const location = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', 'teacher.localhost'].includes(location.hostname));
  assert.equal(location.searchParams.get('item'), id);
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog', { name: 'Share', exact: true });
  const opener = button(page.locator('.files-inspector'), 'Share');
  const label = 'Expiration for ' + friendEmail;
  const row = dialog.locator('.files-share-list li').filter({ has: button(page, label) });
  const role = row.getByLabel('Access for ' + friendEmail, { exact: true });
  const field = row.getByLabel('Direct access expires', { exact: true });
  const editor = row.locator('.file-grant-editor');
  async function close() {
    await dialog.locator('.files-dialog-actions').getByRole('button', { name: 'Close', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  }
  async function save() {
    const [response] = await Promise.all([
      page.waitForResponse(result => result.request().method() === 'POST'
        && new URL(result.url()).pathname.endsWith('/files/items/' + id + '/shares')),
      button(editor, 'Save').click(),
    ]);
    assert.ok(response.ok(), 'Updating the named grant returned ' + response.status());
    const data = await response.json();
    assert.equal(data.itemId, id);
    const permission = data.shares.find(grant => grant.recipientEmail === friendEmail
      && !grant.inherited && !grant.viaLink && grant.sourceItemId === id);
    assert.equal(permission?.active, true);
    assert.equal(permission.capability, 'viewer');
    await editor.waitFor({ state: 'hidden' });
    return permission;
  }

  await dialog.waitFor();
  assert.equal(await role.inputValue(), 'viewer');
  assert.equal(await row.locator('time').count(), 0);
  await button(row, label).click();
  const suggested = await field.inputValue();
  const localTime = suggested.slice(0, 11) + (suggested.endsWith('13:30') ? '12:15' : '13:30');
  await field.fill(localTime);
  const timed = await save();
  assert.ok(Date.parse(timed.expiresAt) > Date.now());
  assert.equal(await row.locator('time').getAttribute('datetime'), timed.expiresAt);
  await capture(page, 'teacher-direct-expiry.png');
  await close();

  await opener.click();
  assert.equal(await row.locator('time').getAttribute('datetime'), timed.expiresAt);
  await button(row, label).click();
  assert.equal(await field.inputValue(), localTime);
  await button(editor, 'Remove expiration').click();
  await editor.getByText('Never expires', { exact: true }).waitFor();
  const permanent = await save();
  assert.equal(permanent.id, timed.id);
  assert.equal(permanent.expiresAt, null);
  await row.locator('time').waitFor({ state: 'detached' });
  assert.equal(await role.inputValue(), 'viewer');
  await close();
  note('Teacher set a future expiration on the student’s direct grant, reopened Share, then removed the deadline. Viewer access and the grant ID were preserved.');
}
