import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const button = (area, name) => area.getByRole('button', { name, exact: true });
const filePath = item => '/files/items/' + item.id;

// Called only by the disposable, enrolled Teacher and Student fixture.
export async function verifyFileMoveSuggestion({ teacher, student, request, desktop, phone, base, capture, note, friendEmail }) {
  assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
  assert.ok(friendEmail.endsWith('@example.test'));
  for (const [role, actor] of [['teacher', teacher], ['student', student]]) {
    const page = actor.page;
    const previous = { url: page.url(), viewport: page.viewportSize() };
    const create = async (name, parentId = null) => (await request(actor, '/files/folders', { name, parentId }, 201)).item;
    const sandbox = await create('Lesson plans ' + randomUUID().slice(0, 8));
    const writes = [];
    const track = req => {
      if (req.method() === 'POST' && req.url().endsWith('/move')) writes.push(req.postDataJSON());
    };
    page.on('request', track);
    try {
      const folder = await create('Physics 9B', sandbox.id);
      const name = 'Physics 9B - Measuring current';
      const item = (await request(actor, '/apps/notes/items', { name, parentId: sandbox.id, content: null }, 201)).item;
      const source = filePath(item);
      const parent = async () => (await request(actor, source)).item.parentId;
      const destination = base + '/dashboard/files?view=my&folder=' + sandbox.id;
      const suggestion = page.getByRole('region', { name: 'Suggested move', exact: true });
      const keep = button(suggestion, 'Keep here'), review = button(suggestion, 'Review move');
      const dialog = page.getByRole('dialog', { name: 'Move to', exact: true });
      const submit = button(dialog, 'Move here');
      const undo = button(page.locator('.files-notice'), 'Undo');
      const activate = target => actor === student ? target.tap() : target.press('Enter');
      await page.bringToFront();
      await page.setViewportSize(actor === student ? phone : desktop);
      await page.goto(destination);
      await suggestion.getByText('The file name starts with this folder’s name.', { exact: true }).waitFor();
      assert.ok((await suggestion.innerText()).includes(name));
      for (const control of [keep, review]) assert.ok((await control.boundingBox()).height >= 44);
      assert.ok(await suggestion.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await capture(page, role + '-suggested-move.png');
      await activate(keep);
      await suggestion.waitFor({ state: 'hidden' });
      await undo.waitFor();
      assert.equal(await parent(), sandbox.id);
      await activate(undo);
      await review.waitFor();
      await activate(review);
      await dialog.getByText('Only you have access.', { exact: true }).waitFor();
      const selected = dialog.getByRole('option', { selected: true });
      assert.ok((await selected.innerText()).includes(folder.name));
      assert.ok((await dialog.locator('.file-destination-path').innerText()).includes(sandbox.name + ' / ' + folder.name));
      if (actor === teacher) await page.keyboard.press('Escape');
      else await button(dialog, 'Cancel').tap();
      await dialog.waitFor({ state: 'hidden' });
      if (actor === teacher) await page.waitForFunction(() => document.activeElement?.closest('.file-move-suggestion') != null);
      assert.equal(writes.length, 0, 'A recommendation, dismissal or cancelled review wrote a move.');
      assert.equal(await parent(), sandbox.id);

      await activate(review);
      await dialog.getByText('Only you have access.', { exact: true }).waitFor();
      if (actor === teacher) {
        // Access changes behind the open dialog. The original review must
        // fail and the new grant must wait for explicit informed consent.
        await request(teacher, filePath(folder) + '/shares', { email: friendEmail, capability: 'viewer' }, 201);
        const [stale] = await Promise.all([
          page.waitForResponse(res => res.url().endsWith(source + '/move') && res.request().method() === 'POST'),
          activate(submit),
        ]);
        assert.equal(stale.status(), 409);
        await dialog.getByText('Gains access', { exact: true }).waitFor();
        assert.equal(await submit.isDisabled(), true);
        assert.equal(await parent(), sandbox.id);
        await request(student, source, undefined, 404);
        await capture(page, 'teacher-suggested-access-change.png');
        await dialog.getByRole('checkbox', { name: 'Allow this access' }).check();
        note('Teacher reviewed a matching Notes title. A new recipient invalidated the first review. No access or move occurred before fresh consent.');
      }
      await activate(submit);
      await dialog.waitFor({ state: 'hidden' });
      await undo.waitFor();
      assert.equal(await parent(), folder.id);
      assert.equal(writes.at(-1).parentId, folder.id);
      assert.match(writes.at(-1).sourceAudience, /^[a-f0-9]{64}$/);
      if (actor === teacher) assert.equal((await request(student, source)).item.capability, 'viewer');
      await activate(undo);
      if (actor === teacher) {
        await dialog.getByText('Loses access', { exact: true }).waitFor();
        assert.equal(await submit.isDisabled(), true);
        await dialog.getByRole('checkbox', { name: 'Confirm access changes' }).check();
        await activate(submit);
        await dialog.waitFor({ state: 'hidden' });
        await request(student, source, undefined, 404);
      } else await page.locator('.files-notice').getByText('Move undone', { exact: true }).waitFor();
      assert.equal(await parent(), sandbox.id);
      assert.equal(writes.length, actor === teacher ? 3 : 2);
      note(role + ' dismissed and restored a move suggestion, cancelled review without writing, confirmed the suggested destination and undid the move.');
    } finally {
      page.off('request', track);
      await request(actor, filePath(sandbox) + '/trash', {}, 201);
      await request(actor, filePath(sandbox) + '/delete', {}, 201);
      if (previous.viewport) await page.setViewportSize(previous.viewport);
      await page.goto(previous.url);
      if (new URL(previous.url).searchParams.has('item')) await page.locator('.files-inspector .files-preview-text').waitFor();
    }
  }
}
