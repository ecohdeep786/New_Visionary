import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const button = (area, name) => area.getByRole('button', { name, exact: true });
const named = (page, role, name) => page.getByRole(role, { name, exact: true });
const focused = (page, control) => control.and(page.locator(':focus')).waitFor();

async function checkCancellation(page, touch) {
  const trigger = button(page, 'New');
  const create = named(page, 'menuitem', 'New folder');
  const dialog = named(page, 'dialog', 'New folder');
  const input = dialog.getByRole('textbox', { name: 'Folder name' });
  const start = async () => {
    if (touch) { await trigger.tap(); await create.tap(); }
    else { await trigger.press('Enter'); await create.press('Enter'); }
    await focused(page, input);
  };
  await start();
  await input.press('Enter');
  await dialog.getByText('Enter a name.', { exact: true }).waitFor();
  assert.equal(await input.getAttribute('aria-invalid'), 'true');
  assert.ok(await button(dialog, 'Create').isDisabled());
  await input.fill('Invalid/Name');
  await input.press('Enter');
  await dialog.getByText('Remove slashes and control characters from the name.', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await focused(page, trigger);
  await start();
  assert.equal(await input.inputValue(), '');
  await input.fill('Unsubmitted lesson');
  if (touch) await button(dialog, 'Cancel').tap();
  else await button(dialog, 'Cancel').press('Enter');
  await focused(page, trigger);
}

async function checkMenus(page, lesson) {
  const row = page.locator('.files-row').filter({ has: page.getByText(lesson.name, { exact: true }) });
  const main = row.locator('.files-row-main');
  const more = button(row, 'More actions — ' + lesson.name);
  const color = named(page, 'menuitem', 'Folder color');
  await main.click({ button: 'right' });
  await color.waitFor();
  await page.keyboard.press('Escape');
  await focused(page, main);
  await main.press('Shift+F10');
  await color.press('ArrowRight');
  const palette = page.locator('.files-color-menu');
  await palette.waitFor();
  await page.keyboard.press('Escape');
  await palette.waitFor({ state: 'hidden' });
  await focused(page, color);
  await page.keyboard.press('Escape');
  await focused(page, main);
  await more.press('Enter');
  await color.waitFor();
  await page.keyboard.press('Escape');
  await focused(page, more);
}

// Only the disposable File journey owns these temporary folders.
export async function verifyFileNavigation({ teacher, student, request, desktop, phone, base, capture, note }) {
  assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
  for (const [role, actor] of [['teacher', teacher], ['student', student]]) {
    const page = actor.page, touch = actor === student;
    const original = { url: page.url(), viewport: page.viewportSize() };
    const folder = async (name, parentId = null) => (await request(actor, '/files/folders', { name, parentId }, 201)).item;
    const root = await folder('Physics term ' + randomUUID().slice(0, 6));
    const writes = [];
    const track = req => {
      if (req.method() === 'POST' && /\/files\/(folders|items\/[^/]+\/(open|color|move|rename|trash))$/.test(req.url())) writes.push(req.url());
    };
    page.on('request', track);
    try {
      const course = await folder('Field work', root.id);
      const unit = await folder('Magnetism', course.id);
      const leaf = await folder('Zeeman effect', unit.id);
      await folder('Review notes', root.id);
      await page.setViewportSize(touch ? phone : desktop);
      await page.bringToFront();
      await page.goto(base + '/dashboard/files?view=my&folder=' + root.id);
      await named(page, 'heading', root.name).waitFor();
      await checkCancellation(page, touch);
      if (!touch) await checkMenus(page, course);
      const tree = page.getByRole('tree', { name: 'Folders' });
      const node = folder => named(tree, 'treeitem', folder.name);
      const locations = button(page, 'All locations');
      const header = button(page.locator('.file-tree'), 'Folders');
      const openTree = async () => {
        if (touch) { await locations.tap(); await named(page, 'menuitem', 'Folders').tap(); }
        else await header.press('Enter');
        await tree.waitFor();
      };
      await openTree();
      const disclose = async folder => {
        if (touch) await node(folder).locator('[data-disclosure]').tap();
        else await node(folder).press('ArrowRight');
      };
      assert.equal(await node(course).count(), 0);
      for (const branch of [root, course, unit]) await disclose(branch);
      await node(leaf).waitFor();
      assert.equal(await node(leaf).getAttribute('aria-level'), '4');
      assert.equal(await tree.locator('[role="treeitem"][tabindex="0"]').count(), 1);
      if (touch) {
        await disclose(course);
        assert.equal(await node(leaf).count(), 0);
        await disclose(course);
      } else {
        await node(unit).press('ArrowRight');
        await focused(page, node(leaf));
        await page.keyboard.press('ArrowLeft');
        await focused(page, node(unit));
        await page.keyboard.press('ArrowLeft');
        assert.equal(await node(leaf).count(), 0);
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Home');
        await focused(page, tree.getByRole('treeitem').first());
        await page.keyboard.press('End');
        await focused(page, tree.getByRole('treeitem').last());
        await node(root).press('z');
        await focused(page, node(leaf));
      }
      await capture(page, role + '-nested-navigation.png');
      assert.deepEqual(writes, []);
      if (touch) await node(leaf).locator('.file-folder-label').tap();
      else await node(leaf).press('Enter');
      await named(page, 'heading', leaf.name).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('folder'), leaf.id);
      if (touch) await openTree();
      await node(leaf).waitFor();
      assert.equal(await node(leaf).getAttribute('aria-current'), 'location');
      await node(leaf).press('Escape');
      await focused(page, touch ? locations : header);
      await openTree();
      await node(leaf).waitFor();
      assert.equal(await node(leaf).getAttribute('aria-selected'), 'true');
      assert.ok(await tree.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert.equal(writes.length, 1);
      assert.ok(writes[0].endsWith('/items/' + leaf.id + '/open'));
      note(role + ' cancelled invalid and valid folder drafts with focus restored, navigated four levels and reopened the active branch. Only the chosen folder recorded an open.');
      if (!touch) note('Teacher closed the context menu, color submenu and overflow menu one layer at a time and returned to the original control.');
    } finally {
      page.off('request', track);
      if (original.viewport) await page.setViewportSize(original.viewport);
      await page.goto(original.url);
      await request(actor, '/files/items/' + root.id + '/trash', {}, 201);
      await request(actor, '/files/items/' + root.id + '/delete', {}, 201);
      if (new URL(original.url).searchParams.has('item')) await page.locator('.files-inspector .files-preview-text').waitFor();
    }
  }
}
