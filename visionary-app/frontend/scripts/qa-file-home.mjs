import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// The caller has created and shared an original, enrolled a learner and
// published an assignment in a disposable local realm.
export async function verifyFileHome({ teacher, student, request, room, name, id, desktop, phone, base, capture, note }) {
  const learner = student.page;
  const teacherUrl = teacher.page.url();
  const home = base + '/dashboard/home';
  const className = 'Class 9 Mathematics';
  await request(teacher, room + '/cover', { design: 'physics', tint: 'purple', expectedRevision: 0 });
  const back = async page => {
    await page.goto(home);
    await page.locator('.hw-storage [role="meter"]').waitFor();
    await page.locator('.hw-list a').first().waitFor();
  };
  await back(learner);
  await learner.locator('.sp-class-list .class-banner[data-kind="physics"][data-tint="purple"]').waitFor();
  await learner.locator('.sp-subject-card').first().waitFor();
  const links = learner.locator('.sp-subject-card');
  assert.equal(await links.count(), await learner.locator('.sp-subject-card:visible').count());
  assert.equal(await learner.locator('details .sp-subject-card').count(), 0);
  const science = new URL(await links.filter({ hasText: 'Science' }).first().getAttribute('href'), base).searchParams.get('node');
  const { personId, workspaceId } = student.identity;
  const headers = { Accept: 'application/json', 'X-Visionary-Account': personId };
  const api = learner.request;
  const library = base + '/api/account/learning/curriculum/';
  async function next(parent) {
    const result = await api.get(library + 'node?' + new URLSearchParams({ workspaceId, id: parent }), { headers });
    assert.equal(result.status(), 200);
    return (await result.json()).children[0];
  }
  const chapter = await next((await next(science)).id);
  const topic = await next(chapter.id);
  for (const [expectedRevision, node] of [chapter, topic].entries()) {
    const response = await api.post(library + 'progress', {
      headers: { ...headers, Origin: base, 'X-CSRF-Token': (await (await api.get(base + '/api/auth/csrf')).json()).token },
      data: { version: 1, workspaceId, nodeId: node.id, expectedRevision, commandId: randomUUID() },
    });
    assert.equal(response.status(), 201);
  }
  await back(learner);
  const saved = learner.locator('.sp-recent a');
  await saved.nth(1).waitFor();
  assert.ok((await saved.first().innerText()).includes(topic.title));
  const topicArt = await saved.first().locator('.course-plate').innerHTML();
  const search = page => page.getByRole('combobox', { name: 'Search your workspace' });
  await capture(learner, 'student-home.png');
  await search(learner).fill(className);
  await learner.locator('.hw-search [role="option"] .class-banner[data-kind="physics"][data-tint="purple"]').first().waitFor();
  await capture(learner, 'student-home-search.png');
  await search(learner).press('Escape');
  await saved.first().click();
  await learner.waitForURL(url => url.searchParams.get('node') === topic.id);
  await learner.locator('.course-plate').first().waitFor();
  assert.ok((await learner.locator('.course-plate').evaluateAll(items => items.map(item => item.innerHTML))).includes(topicArt));
  note('Student sees expanded subjects, a teacher-selected cover, a searchable class and the same topic illustration in Learn and Home.');
  for (const [who, actor] of [['teacher', teacher], ['student', student]]) {
    const page = actor.page;
    const title = who + ' lab journal';
    await request(actor, '/apps/notes/items', { name: title, content: null }, 201);
    await back(page);
    const noteRow = page.locator('.hw-list a').filter({ hasText: title });
    await noteRow.waitFor();
    await page.locator('.hw-filter select').selectOption('files');
    const fileLink = page.locator('.hw-list a').filter({ hasText: name });
    await fileLink.waitFor();
    assert.equal(await noteRow.count(), 0);
    assert.equal(new URL(await fileLink.getAttribute('href'), base).searchParams.get('item'), id);
    await page.locator('.hw-filter select').selectOption('');
    await noteRow.waitFor();
    await capture(page, who + '-home-desktop.png');
    for (const viewport of [phone, { width: 320, height: 740 }, { width: 768, height: 900 }]) {
      await page.setViewportSize(viewport);
      await page.locator('.hw-storage').scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await capture(page, who + '-activity-' + viewport.width + '.png');
    }
    await page.setViewportSize(desktop);
    await page.keyboard.press('/');
    await search(page).fill(name);
    const hit = page.locator('.hw-search [role="option"]').getByText(name, { exact: true });
    await hit.waitFor();
    await search(page).press('ArrowDown');
    assert.equal(await page.locator('.hw-search [aria-selected="true"] b').innerText(), name);
    await search(page).press('Enter');
    await page.locator('.files-inspector .files-preview-text').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('item'), id);
    await back(page);
    await page.getByRole('link', { name: 'Manage storage', exact: true }).click();
    await page.locator('.files-storage-hero').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'storage');
    note(who + ' checked Home, filtered File activity, reopened an original with the keyboard and reached storage at four viewport sizes.');
  }
  await teacher.page.goto(teacherUrl);
  await teacher.page.locator('.files-inspector .files-preview-text').waitFor();
}
