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
    // Fixtures can leave a full-screen File preview open. Start those
    // checks at Home, then follow the actual Home link out of each editor.
    const from = new URL(page.url()).pathname;
    if (from === '/dashboard/notes' || from === '/dashboard/classes') {
      await page.getByRole('link', { name: 'Home', exact: true }).first().click();
    } else await page.goto(home);
    await page.locator('#dashboard-navigation .home-storage [role="meter"]').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#main .hw-storage, #main .home-storage, #main [role="meter"]').count(), 0);
    await page.locator('.hw-columns a').first().waitFor();
  };
  await back(learner);
  await learner.locator('.sp-class-list .class-banner[data-kind="physics"][data-tint="purple"]').waitFor();
  await learner.locator('.sp-subject-card').first().waitFor();
  const links = learner.locator('.sp-subject-card:visible');
  const homeIds = await links.evaluateAll(rows => rows.map(row => new URL(row.href).searchParams.get('node')));
  assert.ok(homeIds.length > 0 && homeIds.length <= 4 && homeIds.every(Boolean));
  assert.equal(new Set(homeIds).size, homeIds.length);
  assert.equal(await links.locator('.course-progress').count(), homeIds.length);
  const openAll = learner.getByRole('link', { name: /^All [0-9]+ subjects$/ });
  const total = Number((await openAll.innerText()).match(/[0-9]+/)[0]);
  await openAll.press('Enter');
  const subjects = learner.locator('.pc-subject-card');
  await subjects.first().waitFor();
  const learnIds = await subjects.evaluateAll(rows => rows.map(row => new URL(row.href).searchParams.get('node')));
  assert.equal(learnIds.length, total);
  assert.deepEqual(learnIds.slice(0, 4), homeIds);
  assert.equal(await subjects.locator('.course-progress').count(), total);
  await learner.getByRole('link', { name: 'Home', exact: true }).first().click();
  await links.first().waitFor();
  assert.equal(await links.count(), Math.min(total, 4));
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
  await links.filter({ hasText: 'Science' }).first().press('Enter');
  await learner.waitForURL(url => url.searchParams.get('node') === science);
  await learner.locator('.pc-header .course-progress').waitFor();
  const chapters = learner.locator('.pc-rows a');
  await chapters.first().waitFor();
  if (new URL(await chapters.first().getAttribute('href'), base).searchParams.get('node') !== chapter.id) {
    await chapters.first().click();
    await learner.waitForURL(url => url.searchParams.get('node') !== science);
  }
  await learner.locator('.pc-rows a').filter({ hasText: chapter.title }).first().click();
  await learner.waitForURL(url => url.searchParams.get('node') === chapter.id);
  const topics = learner.locator('.pc-rows a').filter({ has: learner.locator('.course-progress') });
  await topics.first().waitFor();
  await learner.locator('.pc-header progress').waitFor();
  const checkRows = async () => assert.ok(await topics.evaluateAll(rows => rows.every(row => {
    const rect = child => row.querySelector(child).getBoundingClientRect();
    return rect('.pc-item-copy').right <= rect('.pc-row-chevron').left + 1 &&
      row.scrollWidth <= row.clientWidth + 1 && rect('.course-progress').width > 50;
  })));
  await checkRows();
  await capture(learner, 'student-chapter-topics.png');
  await learner.setViewportSize(phone);
  await topics.first().scrollIntoViewIfNeeded();
  await checkRows();
  await capture(learner, 'student-topics-phone.png');
  await learner.setViewportSize(desktop);
  await topics.first().click();
  await learner.waitForURL(url => url.searchParams.get('node') === topic.id);
  await learner.locator('#published-study-position .course-progress').waitFor();
  await capture(learner, 'student-topic.png');
  note('The Home preview opens the full Learn collection with the correct count. Keyboard navigation opened Science, its published chapter, the topic rows and its study progress.');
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
  assert.equal(new URL(await links.first().getAttribute('href'), base).searchParams.get('node'), science);
  assert.ok((await saved.first().innerText()).includes(topic.title));
  const topicArt = await saved.first().locator('.course-plate').innerHTML();
  const search = page => page.getByRole('combobox', { name: 'Search your workspace' });
  await capture(learner, 'student-home.png');
  await search(learner).fill(className);
  await learner.locator('.hw-search [role="option"] .class-banner[data-kind="physics"][data-tint="purple"]').first().waitFor();
  await learner.locator('.hw-search-summary').filter({ hasText: 'Search results' }).waitFor();
  const classIcon = learner.locator('.hw-search [role="option"] .class-banner').first();
  assert.ok(await classIcon.evaluate(icon => icon.querySelector('svg').getBoundingClientRect().width >= icon.offsetWidth * 0.9));
  await capture(learner, 'student-home-search.png');
  await search(learner).press('Escape');
  await saved.first().click();
  await learner.waitForURL(url => url.searchParams.get('node') === topic.id);
  await learner.locator('.course-plate').first().waitFor();
  assert.ok((await learner.locator('.course-plate').evaluateAll(items => items.map(item => item.innerHTML))).includes(topicArt));
  note('Student sees the last subject first, a teacher-selected cover, a searchable class and the same topic illustration in Learn and Home.');
  for (const [who, actor] of [['teacher', teacher], ['student', student]]) {
    const page = actor.page;
    page.on('response', response => {
      if (response.status() === 429 && new URL(response.url()).origin === new URL(home).origin) {
        console.warn(who + ' received a request limit during Home checks');
      }
    });
    const teaching = who === 'teacher';
    const title = teaching ? 'Lab journal · teaching notes' : 'My lab journal';
    const prior = 'Earlier lab journal';
    for (const [app, label] of [
      ['notes', prior],
      ['sheets', teaching ? 'Experiment results' : 'My observations'],
      ['documents', teaching ? 'Cell structure · lesson plan' : 'Cell structure'],
      ['notes', title],
    ]) await request(actor, '/apps/' + app + '/items', { name: label, content: null }, 201);
    await back(page);
    const shelf = page.locator(teaching ? '.teaching-subjects' : '.sp-subjects');
    await shelf.locator('.course-progress').first().waitFor();
    if (teaching) {
      await shelf.locator('a').filter({ hasText: 'Mathematics' }).locator('progress[value="1"]').waitFor();
    }
    const updates = page.getByRole('region', { name: 'Recent updates', exact: true });
    const cards = updates.getByRole('link');
    const noteRow = cards.filter({ hasText: title });
    await noteRow.waitFor();
    const fileLink = cards.filter({ hasText: name });
    await fileLink.waitFor();
    assert.equal(await page.getByRole('heading', { name: /Recent activity|Recently updated/ }).count(), 0);
    assert.equal(await page.getByLabel('Filter by app').count(), 0);
    assert.equal(await updates.locator('ul, ol, select, button').count(), 0);
    assert.equal(await cards.count(), 4);
    assert.equal(await cards.filter({ hasText: prior }).count(), 0);
    assert.deepEqual(await updates.locator('.hw-app').allTextContents(), ['Notes', 'Documents', 'Sheets', 'File']);
    assert.equal(new URL(await fileLink.getAttribute('href'), base).searchParams.get('item'), id);
    assert.ok(await cards.evaluateAll(links => links.every(link => link.querySelector('time')?.dateTime)));
    const visibleStorage = page.locator('.home-storage-link:visible');
    const checkPosition = async () => {
      await visibleStorage.locator('[role="meter"]').waitFor();
      const box = await visibleStorage.evaluate(link => {
        const side = link.closest('aside, dialog').getBoundingClientRect();
        const scroll = link.closest('dialog')?.querySelector('.workspace-mobile-scroll');
        const clear = !scroll || scroll.getBoundingClientRect().bottom <= link.getBoundingClientRect().top;
        const rect = link.getBoundingClientRect();
        return { gap: Math.min(side.bottom, innerHeight) - rect.bottom, height: rect.height, overflow: link.scrollWidth - link.clientWidth,
          active: clear && rect.top > 0 && rect.bottom <= innerHeight + 1 && link.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)), href: link.getAttribute('href') };
      });
      assert.equal(box.href, '/dashboard/files?view=storage');
      assert.ok(box.active && box.gap >= -1 && box.gap <= 32 && box.height >= 44 && box.height <= 100 && box.overflow <= 1, JSON.stringify(box));
    };
    await checkPosition();
    const ask = page.locator('#main header').getByRole('link', { name: 'Ask Visionary', exact: true });
    await ask.locator('img').evaluate(img => img.decode());
    assert.equal(await ask.getAttribute('href'), '/dashboard/ask');
    assert.equal(await visibleStorage.getAttribute('aria-label'), 'Your Storage');
    assert.match(await noteRow.innerText(), /Created/);
    const cover = page.locator(who === 'teacher' ? '.teaching-classes .class-banner' : '.sp-class-list .class-banner').first();
    await cover.waitFor();
    const checkHome = async () => {
      const metrics = await search(page).evaluate(input => {
        const field = input.parentElement.getBoundingClientRect();
        const bar = input.closest('.workspace-topbar');
        const button = document.querySelector('#main .home-ask');
        const art = button.querySelector('img');
        const main = document.getElementById('main');
        const collision = [...bar.children].some(el => {
          const rect = el.getBoundingClientRect();
          return !el.contains(input) && rect.width && rect.height &&
            rect.right > field.left && rect.left < field.right && rect.bottom > field.top && rect.top < field.bottom;
        });
        const rect = button.getBoundingClientRect();
        return { width: innerWidth, centered: Math.abs((field.left + field.right - innerWidth) / 2) <= 3,
          collision, bot: art.naturalWidth > 0 && art.clientWidth >= 32 && rect.height >= 44 && rect.right <= innerWidth,
          overflow: Math.max(main.scrollWidth - main.clientWidth, bar.scrollWidth - bar.clientWidth) };
      });
      assert.ok(metrics.centered && metrics.bot && !metrics.collision && metrics.overflow <= 1, JSON.stringify(metrics));
      const feature = page.locator('main [data-feature]');
      await feature.waitFor();
      const geometry = await feature.evaluate(panel => {
        const title = panel.querySelector('h2').getBoundingClientRect();
        const cover = panel.querySelector('.home-book').getBoundingClientRect();
        const action = panel.querySelector('.v-product-action-primary').getBoundingClientRect();
        const bounds = panel.getBoundingClientRect();
        return { separated: title.right <= cover.left || title.top >= cover.bottom,
          inside: action.right <= bounds.right + 1 && action.left >= bounds.left - 1 && action.bottom <= bounds.bottom + 1,
          usable: action.height >= 44 && action.y >= title.bottom && cover.height > 44 };
      });
      assert.ok(geometry.separated && geometry.inside && geometry.usable, JSON.stringify({ geometry, metrics }));
      assert.equal(await shelf.count(), 1);
      const visible = shelf.locator('li > a:visible');
      const count = await visible.count();
      if (!teaching && metrics.width <= 390) assert.equal(count, 2);
      assert.ok(count > 0 && count <= (teaching ? 2 : 4));
      assert.ok(await visible.evaluateAll(rows => rows.every(row =>
        row.getBoundingClientRect().height >= 44 && row.scrollWidth <= row.clientWidth + 1 &&
        row.querySelector('.course-progress')?.getBoundingClientRect().width >= 90 && row.querySelector('.course-plate'))));
      const columns = await cards.evaluateAll(links => {
        const rects = links.map(el => el.getBoundingClientRect());
        return {
          count: rects.filter(r => Math.abs(r.top - rects[0].top) < 1).length,
          fit: links.every(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().height >= 44),
          wholeTimes: links.every(link => {
            const time = link.querySelector('time');
            return time.getBoundingClientRect().height <= parseFloat(getComputedStyle(time).lineHeight) + 1;
          }),
        };
      });
      assert.ok(columns.fit && columns.wholeTimes && columns.count >= 2 && (metrics.width < 1280 || columns.count === 4),
        JSON.stringify({ width: metrics.width, columns }));
      const sectionHeading = page.getByRole('heading', { name: 'Your classes', exact: true });
      const headingSize = el => getComputedStyle(el).fontSize;
      assert.equal(await updates.getByRole('heading').evaluate(headingSize), await sectionHeading.evaluate(headingSize));
      if (metrics.width >= 1200) assert.ok((await cover.boundingBox()).width <= 401);
    };
    assert.equal(await shelf.count(), 1);
    assert.ok((await shelf.boundingBox()).y < (await updates.boundingBox()).y);
    await checkHome();
    if (who === 'teacher') {
      const assignments = page.locator('[aria-labelledby="teacher-classwork-title"] .v-class-work-list');
      await assignments.waitFor();
      const cards = page.locator('.teaching-day .teaching-classes');
      assert.ok(Math.abs((await cards.boundingBox()).y - (await assignments.boundingBox()).y) < 1);
    }
    await capture(page, who + '-home-desktop.png');
    await updates.scrollIntoViewIfNeeded();
    await capture(page, who + '-updates-desktop.png');
    for (const width of [1280, 1100, 1024, 820, 600, 375]) {
      await page.setViewportSize({ width, height: 870 });
      await checkHome();
    }
    for (const viewport of [phone, { width: 320, height: 740 }, { width: 768, height: 900 }]) {
      await page.setViewportSize(viewport);
      await checkHome();
      await page.locator('#main').evaluate(main => main.scrollTop = 0);
      await capture(page, who + '-home-' + viewport.width + '.png');
      await shelf.locator('li > a').first().scrollIntoViewIfNeeded();
      await capture(page, who + '-subjects-' + viewport.width + '.png');
      await updates.scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await capture(page, who + '-updates-' + viewport.width + '.png');
      if (viewport.width < 768) {
        const more = page.locator('button[aria-controls="mobile-workspace-navigation"]');
        await more.click();
        await page.locator('#mobile-workspace-navigation[open]').waitFor();
        await checkPosition();
        await capture(page, who + '-sidebar-' + viewport.width + '.png');
        const account = page.locator('#mobile-workspace-navigation .workspace-mobile-account-item').last();
        await account.focus();
        await checkPosition();
        assert.ok(await account.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }), 'The storage link may not cover a focused account action.');
        await page.locator('#mobile-workspace-navigation .workspace-sidebar-brand').focus();
        await page.keyboard.press('Escape');
        await page.locator('#mobile-workspace-navigation').waitFor({ state: 'hidden' });
      } else await checkPosition();
    }
    await page.setViewportSize(desktop);
    await page.locator('#main').getByRole('link', { name: 'All classes', exact: true }).first().click();
    await page.waitForURL(url => url.pathname === '/dashboard/classes');
    const tile = page.locator('.v-class-memberships .v-class-tasks .class-banner').first();
    await tile.waitFor();
    assert.ok((await tile.boundingBox()).width <= 401);
    await capture(page, who + '-classes.png');
    await back(page);
    const noteHref = new URL(await noteRow.getAttribute('href'), base);
    await noteRow.press('Enter');
    await page.getByRole('textbox', { name: 'Note title', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/dashboard/notes');
    assert.equal(new URL(page.url()).searchParams.get('item'), noteHref.searchParams.get('item'));
    await back(page);
    await fileLink.press('Enter');
    await page.locator('.files-inspector .files-preview-text').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('item'), id);
    await back(page);
    await fileLink.waitFor();
    assert.match(await cards.first().innerText(), /File/);
    await search(page).fill(prior);
    await page.locator('.hw-search [role="option"] b').filter({ hasText: prior }).waitFor();
    await search(page).press('Escape');
    note(who + ' opened the exact note and file from the update columns, saw File move first, and found an older note with search.');
    await page.keyboard.press('/');
    await search(page).fill(name);
    const hit = page.locator('.hw-search [role="option"] b').filter({ hasText: name });
    await hit.waitFor();
    await search(page).press('ArrowDown');
    assert.equal(await page.locator('.hw-search [aria-selected="true"] b').innerText(), name);
    await search(page).press('Enter');
    await page.locator('.files-inspector .files-preview-text').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('item'), id);
    await back(page);
    await ask.click();
    await page.waitForURL(url => url.pathname === '/dashboard/ask');
    for (const path of ['/dashboard', '/dashboard/home/']) {
      await page.goto(base + path);
      await search(page).waitFor();
      await page.locator('#dashboard-navigation .home-storage [role="meter"]').waitFor({ state: 'attached' });
      await page.keyboard.press('/');
      assert.equal(await search(page).getAttribute('aria-expanded'), 'true');
      await search(page).press('Escape');
    }
    // The last alias is already Home. Read its meter without reloading the workspace.
    note(who + ' checked centered search, class widths and the original Ask image at ten widths, then opened Ask and Classes and exercised search on both Home routes.');
    const homeMeter = page.locator('#dashboard-navigation .home-storage [role="meter"]');
    await homeMeter.waitFor({ state: 'attached' });
    const homeValues = await homeMeter.evaluate(el => [el.ariaValueNow, el.ariaValueMax, el.ariaValueText]);
    if (who === 'student') {
      await page.setViewportSize(phone);
      await page.locator('button[aria-controls="mobile-workspace-navigation"]').tap();
      await checkPosition();
      await visibleStorage.tap();
    } else await visibleStorage.press('Enter');
    await page.locator('.files-storage-hero').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'storage');
    const details = page.locator('.files-storage-hero');
    const detailValues = await details.getByRole('meter').evaluate(el => [el.ariaValueNow, el.ariaValueMax, el.ariaValueText]);
    assert.deepEqual(detailValues, homeValues);
    assert.ok(Number(homeValues[1]) > 0 && homeValues[2]);
    assert.equal(await page.locator('.files-storage').count(), 0, 'Do not repeat capacity beside its breakdown.');
    assert.equal(await details.locator('.files-storage-hero-percent').innerText(), Number(homeValues[0]) ? '<1%' : '0%');
    assert.match(await details.locator('.file-space-remaining').innerText(), /available/);
    assert.equal(await details.evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    await capture(page, who + '-storage-details.png');
    await page.setViewportSize(desktop);
    note(who + ' saw one update per app in columns with no history controls or main storage card, checked bottom-aligned storage on desktop, tablet and two phone widths, and opened its breakdown in File.');
  }
  // Attach an actual publication after the file and class assertions so
  // this additional draft does not change the activity fixture.
  const teacherPage = teacher.page;
  const libraryPath = '/classroom/library';
  const release = (await request(teacher, libraryPath)).releases[0];
  const selected = libraryPath + '?' + new URLSearchParams({ release: release.id });
  const source = (await request(teacher, selected)).topics[0];
  const material = (await request(teacher, selected + '&' + new URLSearchParams({ topic: source.id }))).material;
  const lessonTitle = 'Discussion plan';
  const lesson = await request(teacher, '/classroom/preparations', {
    title: lessonTitle, instructions: 'Start with a question.', curriculum: material.reference, editorPosition: null,
  });
  for (const subject of ['Art', 'History']) {
    await request(teacher, '/classes', { name: 'Class 9 ' + subject, subject });
  }
  await teacherPage.goto(home);
  const linked = teacherPage.locator('.teaching-subject-card[href*="release="]').filter({ hasText: source.subject });
  await linked.waitFor();
  assert.equal(await linked.locator('progress').getAttribute('value'), '1');
  assert.equal(await linked.locator('progress').getAttribute('max'), '2');
  const teachingShelf = teacherPage.getByRole('region', { name: 'Your teaching subjects' });
  const expand = teachingShelf.getByRole('button', { name: /^All [0-9]+ subjects$/ });
  const available = Number((await expand.innerText()).match(/[0-9]+/)[0]);
  const subjectCards = teachingShelf.locator('.teaching-subject-card:visible');
  assert.ok(available >= 3);
  assert.equal(await subjectCards.count(), 2);
  assert.equal(await subjectCards.first().getAttribute('href'), await linked.getAttribute('href'));
  const resume = teacherPage.locator('.v-home-task').filter({ hasText: lessonTitle });
  const edit = resume.getByRole('link', { name: 'Edit lesson' });
  await edit.waitFor();
  const titleBox = await resume.getByRole('heading').boundingBox();
  const editBox = await edit.boundingBox();
  assert.ok(Math.abs(editBox.x - titleBox.x) < 2 && editBox.y >= titleBox.y + titleBox.height &&
    editBox.height >= 44, 'The lesson action should align beneath the title and retain its touch target');
  await resume.getByRole('link', { name: 'Prepare a lesson' }).waitFor();
  await expand.press('Enter');
  const collapse = teachingShelf.getByRole('button', { name: 'Show fewer', exact: true });
  await collapse.waitFor();
  assert.equal(await collapse.getAttribute('aria-expanded'), 'true');
  assert.equal(await subjectCards.count(), available);
  await teachingShelf.getByRole('link', { name: 'Teaching library' }).waitFor();
  await capture(teacherPage, 'teacher-all-subjects.png');
  await collapse.press('Space');
  await expand.waitFor();
  assert.equal(await expand.getAttribute('aria-expanded'), 'false');
  assert.equal(await subjectCards.count(), 2);
  note('Teacher expanded the two-subject preview by keyboard, saw every available subject and collapsed it again.');
  await linked.click();
  await teacherPage.waitForURL(url => url.searchParams.get('release') === release.id);
  const drafted = teacherPage.locator('.teacher-topic-list a').filter({ hasText: 'Lesson drafted' });
  await drafted.waitFor();
  assert.equal(await drafted.locator('progress').getAttribute('value'), '1');
  await capture(teacherPage, 'teacher-subject-topics.png');
  await drafted.click();
  await teacherPage.waitForURL(url => url.searchParams.get('topic') === source.id);
  await teacherPage.locator('.lesson-plan-action a').filter({ hasText: 'Edit lesson' }).click();
  await teacherPage.waitForURL(url => url.searchParams.get('lesson') === lesson.id);
  await teacherPage.getByRole('region', { name: 'Lesson draft', exact: true }).waitFor();
  note('Teacher opened the published subject, checked the matching topic and returned to its exact existing draft.');
  await teacher.page.goto(teacherUrl);
  await teacher.page.locator('.files-inspector .files-preview-text').waitFor();
}
