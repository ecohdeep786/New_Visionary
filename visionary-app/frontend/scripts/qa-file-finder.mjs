import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const searchBox = page => page.getByRole('searchbox', { name: 'Search files and folders', exact: true });
const row = (page, name) => page.locator('.files-row').filter({ has: page.getByText(name, { exact: true }) });
const filePath = item => '/files/items/' + item.id;
const checkbox = (page, name) => page.getByRole('checkbox', { name, exact: true });
const advanced = page => page.getByRole('dialog', { name: 'Advanced search', exact: true });
const moveDialog = page => page.getByRole('dialog', { name: 'Move to', exact: true });

async function searchResponse(page, action, phrase) {
  const [response] = await Promise.all([
    page.waitForResponse(reply => reply.url().endsWith('/files/search') && reply.request().method() === 'POST'
      && reply.request().postDataJSON()?.query?.q === phrase),
    action(),
  ]);
  assert.ok(response.ok(), 'Search endpoint returned ' + response.status());
  assert.equal(response.headers()['cache-control'], 'no-store');
  const result = await response.json();
  assert.equal(result.searchVersion, 1);
  assert.ok(!decodeURIComponent(page.url()).includes('@'), 'Private addresses must not enter browser history.');
  return result.items;
}

async function fits(target) {
  const overflow = await target.evaluate(element => element.scrollWidth - element.clientWidth);
  assert.ok(overflow <= 1, 'Horizontal overflow by ' + overflow + 'px');
}

// This helper runs only inside qa-file-journey's isolated local test realm.
// The published worksheet and all its sharing settings are read-only here.
export async function verifyFileFinder({ teacher, student, request, name, id, desktop, phone, base, capture, note, ownerEmail, friendEmail }) {
  assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
  const home = new URL('/dashboard/files', base).href;
  const original = [teacher, student].map(({ page }) => ({ page, url: page.url(), viewport: page.viewportSize() }));
  const page = teacher.page, learner = student.page;
  const originalFile = await request(teacher, '/files/items/' + id);
  const parent = (await request(teacher, filePath({ id: originalFile.item.parentId }))).item;
  const course = (await request(teacher, filePath({ id: parent.parentId }))).item;
  const phrase = 'Explain each step';
  const created = [];
  const urlLeaks = [];
  const checkUrl = req => {
    if (/\/(files|apps\/activity)(?:[/?]|$)/.test(req.url()) && decodeURIComponent(req.url()).includes('@')) urlLeaks.push(req.method());
  };
  page.on('request', checkUrl);
  learner.on('request', checkUrl);
  try {
    await page.setViewportSize(desktop);
    await page.goto(home + '?view=home');
    await button(page, 'Advanced search').click();
    const form = advanced(page);
    await form.getByLabel('Contains the words', { exact: true }).fill(phrase);
    await form.getByLabel('Item name', { exact: true }).fill(name.slice(0, 7));
    await form.getByRole('combobox', { name: 'Location', exact: true }).selectOption('pick');
    const pick = page.getByRole('dialog', { name: 'Choose a folder', exact: true });
    await pick.getByRole('searchbox').fill(course.name);
    await pick.locator('.file-search-folders button').filter({ has: page.getByText(course.name, { exact: true }) }).click();
    assert.ok(await checkbox(form, 'Include subfolders').isChecked());
    await checkbox(form, 'Starred').check();
    await button(form, 'Creator and sharing').click();
    await form.getByLabel('Created by', { exact: true }).fill('me');
    await form.getByLabel('Shared with', { exact: true }).fill(friendEmail);
    await fits(form);
    await capture(page, 'teacher-search-within-folder.png');
    const teacherResults = await searchResponse(page, () => button(form, 'Search').click(), phrase);
    assert.deepEqual(teacherResults.map(item => item.id), [id]);
    await row(page, name).waitFor();
    const direct = await searchResponse(page, () => page.locator('.files-active-filters .files-filter-tag')
      .filter({ hasText: 'Include subfolders' }).click(), phrase);
    assert.deepEqual(direct, []);
    await page.locator('.files-empty').waitFor();
    await page.locator('.files-active-filters .files-clear-filters').click();
    await searchBox(page).fill('after:2026-06-01 before:2026-05-01');
    await searchBox(page).press('Enter');
    await page.locator('#files-operator-error').waitFor();
    await searchBox(page).press('Escape');
    note('Teacher combined text, title, creator, recipient, star and recursive folder filters. A direct-only search excluded the nested worksheet. Reversed dates displayed a validation error.');

    await learner.setViewportSize(phone);
    await learner.goto(home + '?view=home');
    await button(learner, 'Advanced search').click();
    await fits(advanced(learner));
    await capture(learner, 'student-search-mobile.png');
    await button(advanced(learner), 'Cancel').click();
    await searchBox(learner).fill('type:text in:shared owner:' + ownerEmail + ' from:' + ownerEmail + ' to:me "' + phrase + '"');
    const results = await searchResponse(learner, () => searchBox(learner).press('Enter'), phrase);
    assert.deepEqual(results.map(item => item.id), [id]);
    assert.equal(results[0].parentId, null, 'Directly shared worksheet exposed its private parent.');
    await row(learner, name).waitFor();
    await fits(learner.locator('.files-active-filters'));
    await capture(learner, 'student-filtered-results.png');
    await learner.reload();
    await learner.getByText('Re-enter your private search', { exact: true }).waitFor();
    assert.equal(await learner.locator('.files-row').count(), 0);
    assert.equal(await learner.locator('.files-active-filters button:visible').count(), 0);
    await learner.goto(base + '/dashboard/home');
    await learner.locator('#dashboard-navigation .home-storage [role=meter]').waitFor({ state: 'attached' });
    const finder = learner.getByRole('combobox', { name: 'Search your workspace' });
    await finder.fill('from:' + ownerEmail + ' type:text Explain');
    await searchResponse(learner, () => learner.getByRole('option', { name: /Search in File/ }).click(), 'Explain');
    await row(learner, name).waitFor();
    assert.deepEqual(urlLeaks, []);
    note('Student searched by teacher, sharing source, recipient, type and body on a phone. The private folder was hidden. Reload required re-entry and addresses never entered File URLs.');

    for (const [actor, role] of [[teacher, 'teacher'], [student, 'student']]) {
      const current = actor.page;
      const folder = async (label, parentId = null) =>
        (await request(actor, '/files/folders', { name: label, parentId }, 201)).item;
      const sandbox = await folder('Move lab ' + randomUUID().slice(0, 8));
      created.push([actor, sandbox]);
      const first = await folder('Reflection notes', sandbox.id);
      const second = await folder('Reading list', sandbox.id);
      const target = await folder('Study group', sandbox.id);
      if (actor === teacher) await request(actor, filePath(target) + '/shares', { email: friendEmail, capability: 'viewer' }, 201);
      const moves = [];
      const trackMove = req => {
        if (req.method() === 'POST' && req.url().endsWith('/move')) moves.push(req.postDataJSON());
      };
      current.on('request', trackMove);
      try {
        await current.goto(home + '?view=my&folder=' + sandbox.id);
        await checkbox(current, 'Select ' + first.name).check();
        await checkbox(current, 'Select ' + second.name).check();
        const source = row(current, first.name).locator('.files-row-main');
        const dialog = moveDialog(current);
        if (actor === teacher) {
          for (const view of ['Grid view', 'List view']) {
            await button(current, view).click();
            await current.locator('.files-list[data-display="' + (view === 'Grid view' ? 'grid' : 'list') + '"]').first().waitFor();
            for (const folder of [first, second]) assert.equal(await checkbox(current, 'Select ' + folder.name).isChecked(), true);
            assert.equal(await checkbox(current, 'Select ' + target.name).isChecked(), false);
          }
          note('Teacher kept both selected folders and the unselected destination through list, grid and list again.');
          assert.equal(await source.getAttribute('draggable'), 'true');
          await source.dragTo(row(current, second.name).locator('.files-row-main'));
          assert.equal(await dialog.count(), 0, 'A selected target cannot receive itself.');
          await source.dragTo(row(current, target.name).locator('.files-row-main'));
          await dialog.getByText('2 to move', { exact: true }).waitFor();
          const consent = checkbox(dialog, 'Allow this access');
          await consent.waitFor();
          assert.ok(await button(dialog, 'Move here').isDisabled());
          assert.equal(await dialog.getByText('Gains access', { exact: true }).count(), 2);
          await consent.check();
        } else {
          await button(current, 'Move selected items').tap();
          await button(dialog, 'Cancel').click();
          await source.press('m');
          await dialog.getByRole('tab', { name: 'All locations' }).click();
          const destination = dialog.getByRole('option').filter({ hasText: target.name });
          await destination.press('Enter');
          await dialog.getByText('2 to move', { exact: true }).waitFor();
          await dialog.getByText('Only you have access.', { exact: true }).last().waitFor();
        }
        assert.equal(moves.length, 0, 'Items moved before explicit review.');
        await fits(dialog);
        await capture(current, role + '-review-selected-move.png');
        await button(dialog, 'Move here').click();
        const summary = current.getByRole('region', { name: 'Batch results', exact: true });
        await summary.getByText('2 of 2 complete', { exact: true }).waitFor();
        assert.equal(moves.length, 2);
        assert.equal(new Set(moves.map(move => move.commandId)).size, 2);
        for (const move of moves) {
          assert.equal(move.parentId, target.id);
          assert.match(move.sourceAudience, /^[a-f0-9]{64}$/);
          assert.ok(Number.isFinite(Date.parse(move.expectedUpdatedAt)));
        }
        for (const item of [first, second]) {
          assert.equal((await request(actor, filePath(item))).item.parentId, target.id);
          if (actor === teacher) assert.equal((await request(student, filePath(item))).item.capability, 'viewer');
        }
        note(role + ' confirmed a two-item move with distinct commands and current access checks. ' +
          (actor === teacher ? 'Invalid self-drop was ignored. Both grants required consent and inherited access was verified.'
            : 'The phone toolbar, cancellation and keyboard shortcut opened the same review.'));
      } finally {
        current.off('request', trackMove);
      }
    }
    const after = (await request(teacher, '/files/items/' + id)).item;
    assert.equal(after.parentId, originalFile.item.parentId);
    assert.equal(after.revision, originalFile.item.revision);
    assert.equal((await request(student, '/files/items/' + id)).item.capability, 'viewer');
  } finally {
    page.off('request', checkUrl);
    learner.off('request', checkUrl);
    for (const [actor, folder] of created) {
      await request(actor, filePath(folder) + '/trash', {}, 201);
      await request(actor, filePath(folder) + '/delete', {}, 201);
    }
    for (const state of original) {
      if (state.viewport) await state.page.setViewportSize(state.viewport);
      await state.page.goto(state.url);
    }
    if (new URL(original[0].url).searchParams.get('item') === id) await page.locator('.files-inspector .files-preview-text').waitFor();
  }
}
