// Independent synthetic File checks in Edge. Never point at a hosted database.
// From visionary-app, install frontend and backend dependencies and build backend/upstream/backend.
// Set DATA_TEST_DATABASE_URL for the local visionary_data_test_kan42 PostgreSQL database,
// then run node frontend/scripts/qa-file-independent.mjs. FILES_QA_OFFLINE_ONLY=1
// runs the reconnect checks with a new fixture. Results are local ignored evidence.
// Requires Edge and the Firebase emulators used by curriculum-realm.mjs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { loginViaUi } from './qa-session.mjs';
import { fileSessions } from './file-sessions.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && new URL(databaseUrl).hostname === '127.0.0.1' && new URL(databaseUrl).pathname === '/visionary_data_test_kan42');
const git = (...args) => execFileSync('git', args, {
  cwd: root,
  encoding: 'utf8'
}).trim();
const commit = git('rev-parse', 'HEAD');
assert.equal(git('status', '--porcelain', '--', 'frontend/src', 'backend/upstream/backend/src'), '');
const evidence = join(root, 'artifacts/research/visionary-file/independent', commit.slice(0, 9) + '-' + Date.now());
const workDir = await mkdtemp(join(tmpdir(), 'visionary-file-independent-'));
await mkdir(evidence, {
  recursive: true
});
const report = {
  commit,
  started: new Date(),
  environment: 'Local PostgreSQL, Firebase emulators, private local storage, Edge headless with touch',
  screenshots: [],
  viewports: [],
  checks: [],
  findings: [],
  browserErrors: [],
  failures: []
};
const flush = () => writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2));
const log = (...m) => console.log(new Date().toISOString(), ...m);
const note = m => {
  report.checks.push(m);
  log(m);
};
const finding = m => {
  report.findings.push(m);
  log('Finding', m);
};
const password = 'Independent-' + randomBytes(16).toString('hex');
const offset = Number(process.env.FILES_QA_PORT_OFFSET ?? 260);
assert.ok(Number.isInteger(offset) && offset > 0 && offset < 5000);
const base = 'http://127.0.0.1:' + (4320 + offset);
const home = base + '/dashboard/files';
const desktop = {
    width: 1440,
    height: 900
  },
  phone = {
    width: 390,
    height: 844
  };
const exact = (p, role, name) => p.getByRole(role, {
  name,
  exact: true
});
const button = (p, name) => exact(p, 'button', name);
const row = (p, name) => p.locator('.files-row').filter({
  has: p.getByText(name, {
    exact: true
  })
});
const menu = async (p, name, action) => {
  await row(p, name).getByRole('button', {
    name: /More actions/
  }).click();
  await exact(p, 'menuitem', action).click();
};
const textFile = (name, text) => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(text)
});
const fileCall = async ({
  page,
  identity
}, path, data, expectedStatus = data ? 201 : 200) => {
  const headers = {
    Accept: 'application/json',
    'X-Visionary-Account': identity.personId
  };
  const endpoint = base + '/api/workspaces/' + identity.workspaceId + '/files' + path;
  const response = data ? await page.request.post(endpoint, {
    headers: {
      ...headers,
      Origin: base,
      'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token
    },
    data: {
      version: 1,
      commandId: randomUUID(),
      ...data
    }
  }) : await page.request.get(endpoint, {
    headers
  });
  const brief = path.split('?')[0].replace(/[0-9a-f-]{36}/ig, 'id');
  assert.equal(response.status(), expectedStatus, 'HTTP ' + response.status() + ' at ' + brief);
  return /application\/json/.test(response.headers()['content-type']) ? response.json() : response.text();
};
const fileFetch = (actor, path, status) => fileCall(actor, path, null, status);
const pageErrors = p => p.on('pageerror', error => {
  report.browserErrors.push(error.message.slice(0, 160));
});
const text = 'Study team • Add 8 ml water to the tray, then measure the change.';
const name = 'Water cycle.txt';
let realm, browser, teacher, student, other, tp, sp, op, sessions;
let file, folder, path, fp;
const run = async (label, fn) => {
  log('Checking', label);
  const started = performance.now();
  try {
    await fn();
    note('Scenario duration ' + label + ' ' + Math.round(performance.now() - started) + ' ms');
  } catch (error) {
    const detail = error.message.replace(/[0-9a-f-]{36}/ig, '[id]').slice(0, 450);
    report.failures.push([label, detail, error.stack.split('\n').filter(line => line.includes('qa-file-independent')).slice(0, 2)]);
    log('Interrupted', label, detail, report.failures.at(-1)[2]);
    for (const [i, p] of [tp, sp, op].entries()) if (p) await sessions.capture(p, 'paused-' + report.failures.length + '-' + i + '.png').catch(() => {});
  }
  await flush();
};
const open = async (p, route = '') => {
  await p.goto(home + route);
  await p.locator('.files-heading').waitFor();
};
const uploadComplete = async p => {
  const pane = p.locator('.files-upload-panel');
  await pane.getByText('Uploaded', {
    exact: true
  }).first().waitFor();
  await button(pane, 'Done').click();
  await pane.waitFor({
    state: 'hidden'
  });
};
const geometry = async (p, state, width, height) => {
  await p.setViewportSize({
    width,
    height
  });
  await p.waitForTimeout(160);
  const metrics = await sessions.measureViewport(p);
  const details = await p.evaluate(() => {
    const area = document.querySelector('.files-inspector') || document.querySelector('.files-dialog');
    const clipped = Array.from(document.querySelectorAll('.v-files-page button, .files-dialog button, .files-dialog select, .files-dialog input')).filter(el => el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"]') && window.getComputedStyle(el).visibility !== 'hidden').filter(el => {
      const r = el.getBoundingClientRect();
      return r.left < -1 || r.right > innerWidth + 1;
    }).map(el => (el.getAttribute('aria-label') || el.textContent).slice(0, 30));
    return {
      panelOverflow: area && area.scrollWidth - area.clientWidth,
      clipped
    };
  });
  const result = {
    state,
    width,
    ...metrics,
    ...details
  };
  report.viewports.push(result);
  if (metrics.overflow || details.panelOverflow > 2 || metrics.undersized.length || details.clipped.length) finding('Layout review needed for ' + state + ' at ' + width + ' by ' + height + '. See viewport metrics.');
};
const widths = [320, 375, 390, 430, 768, 820, 1024, 1099, 1100, 1280, 1330, 1366, 1440, 1621, 1728, 1920];
const matrix = async (p, label) => {
  for (const width of widths) {
    await geometry(p, label, width, width < 450 ? Math.min(850, Math.round(width * 2.1)) : width < 1000 ? 1024 : 880);
    if ([320, 390, 820, 1024, 1100, 1440, 1621].includes(width)) await sessions.capture(p, label + '-' + width + '.png');
  }
};
try {
  log('Local evidence', evidence);
  process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
  process.env.DATA_CLASSROOM_ENABLED = 'true';
  realm = await startCurriculumRealm({
    root,
    databaseUrl,
    workDir,
    note,
    config: {
      base,
      apiPort: 3120 + offset,
      authHost: '127.0.0.1:' + (59320 + offset),
      firestoreHost: '127.0.0.1:' + (58320 + offset),
      hubPort: 44320 + offset,
      isolatedFrontendBuild: true,
      syntheticFiles: true,
      productionDocumentsCommit: commit
    }
  });
  log('Starting Edge');
  browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--no-proxy-server']
  });
  report.browser = browser.version();
  sessions = fileSessions({
    realm,
    browser,
    password,
    report,
    evidence
  });
  const emails = ['file.lab.teacher', 'file.lab.student', 'file.lab.other'].map(x => x + '@example.test');
  for (const email of emails) await realm.admin.createUser({
    email,
    password,
    emailVerified: true
  });
  [teacher, student, other] = await Promise.all([sessions.signInRole(desktop, emails[0], 'Meera Rao', 'I am a Teacher'), sessions.signIn(phone, emails[1], 'Asha Sen'), sessions.signIn(desktop, emails[2], 'Arun Das')]);
  [tp, sp, op] = [teacher.page, student.page, other.page];
  for (const p of [tp, sp, op]) {
    pageErrors(p);
    p.setDefaultTimeout(14000);
  }
  await tp.waitForTimeout(1300);
  for (const p of [tp, sp, op]) if (await button(p, "Close introduction").isVisible()) await sessions.dismissIntro(p);
  await tp.waitForTimeout(800);
  for (const p of [tp, sp, op]) await p.addInitScript({
    path: join(root, 'frontend/node_modules/axe-core/axe.min.js')
  });
  report.accessibility = [];
  const axe = async (p, label) => {
    const result = await p.evaluate(async () => {
      if (!window.axe) return {
        unavailable: true
      };
      const result = await window.axe.run(document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
        }
      });
      return {
        passed: result.passes.length,
        manual: result.incomplete.map(r => r.id),
        violations: result.violations.map(r => ({
          key: r.id,
          count: r.nodes.length,
          detail: r.nodes.slice(0, 3).map(n => [n.target, n.failureSummary.slice(0, 320)]),
          severity: r.impact
        }))
      };
    });
    assert.ok(!result.unavailable, 'Accessibility engine unavailable');
    report.accessibility.push({
      label,
      ...result
    });
    if (result.violations?.length) log('Axe ' + label, JSON.stringify(result.violations));
  };
  note('UI sign-in and onboarding in 3 contexts. Roles ' + [teacher, student, other].map(a => a.identity.role).join(', '));
  await run('Teacher creates a private folder and uploads via Connect', async () => {
    await tp.locator('.workspace-apps-trigger').click();
    await exact(tp, 'menuitem', 'File').click();
    await tp.getByText('No files yet', {
      exact: true
    }).waitFor();
    await sessions.capture(tp, '00-teacher-empty.png');
    await tp.locator('.files-new-button').click();
    await exact(tp, 'menuitem', 'New folder').click();
    const dialog = tp.getByRole('dialog');
    await dialog.getByLabel('Folder name').fill('Lab group');
    await button(dialog, 'Create').click();
    await dialog.waitFor({
      state: 'hidden'
    });
    await row(tp, 'Lab group').locator('.files-row-main').click();
    await tp.waitForURL(/folder=/);
    await tp.locator('.files-new-button:enabled').waitFor();
    await sessions.uploadFromMenu(tp, textFile(name, text));
    await uploadComplete(tp);
    await row(tp, name).waitFor();
    [folder] = (await fileFetch(teacher, '?view=my')).items;
    fp = '/items/' + folder.id;
    [file] = (await fileFetch(teacher, fp + '/children')).items;
    path = '/items/' + file.id;
    assert.equal(await fileFetch(teacher, path + '/content'), text);
    assert.equal(file.name, name);
    await fileFetch(student, path, 404);
    await fileFetch(other, path + '/content', 404);
    await sessions.capture(tp, '01-private.png');
    note('Teacher uploaded through Connect into Lab group. Owner bytes match, two other accounts denied.');
  });
  if (process.env.FILES_QA_OFFLINE_ONLY !== '1') {
    await run('Access requests, mobile and inherited revocation', async () => {
      const inspector = sp.locator('.files-inspector');
      await sp.locator('.workspace-apps-trigger').tap();
      await exact(sp, 'menuitem', 'File').tap();
      await sp.getByText('No files yet', {
        exact: true
      }).waitFor();
      await sessions.capture(sp, '01-student-empty.png');
      await open(sp, '?item=' + file.id);
      await button(inspector, 'Request access').waitFor();
      assert.equal((await sp.locator('body').innerText()).includes(name), false);
      await sessions.capture(sp, '02-no-access.png');
      await axe(sp, 'mobile access denied');
      await inspector.getByLabel('Requested access').selectOption('viewer');
      await button(inspector, 'Request access').click();
      await inspector.getByText(/Request received/).waitFor();
      await menu(tp, name, 'Share');
      const dialog = tp.getByRole('dialog');
      await button(dialog, 'Approve').waitFor();
      await sessions.capture(tp, '03-request.png');
      report.shareWidth = Math.round((await dialog.boundingBox()).width);
      await button(dialog, 'Approve').click();
      await dialog.getByText('Direct access', {
        exact: true
      }).waitFor();
      await tp.locator('.files-dialog:not([aria-busy="true"])').waitFor();
      await tp.keyboard.press('Escape');
      await dialog.waitFor({
        state: 'hidden'
      });
      await sp.reload();
      await inspector.locator('.files-preview-text').waitFor();
      assert.equal(await inspector.locator('.files-preview-text').textContent(), text);
      assert.equal(await button(inspector, 'Manage versions').count(), 0);
      assert.equal(await button(inspector, 'Edit description').count(), 0);
      await fileFetch(student, fp, 404);
      await fileFetch(other, path + '/content', 404);
      await sessions.capture(sp, '04-viewer.png');
      await axe(sp, 'mobile viewer');
      note('Phone user requested access with no file name or preview. Teacher explicitly approved this item. Parent folder and outsider blocked.');
      const {
        shares
      } = await fileCall(teacher, fp + '/shares', {
        email: emails[1],
        capability: 'editor'
      });
      const inherited = shares.find(s => s.recipientEmail === emails[1]);
      await button(inspector, 'Edit description').waitFor({
        timeout: 11000
      });
      await button(inspector, 'Edit description').click();
      await inspector.getByLabel('Description', {
        exact: true
      }).fill('Measure change after 15 minutes.');
      await button(inspector, 'Save').click();
      await inspector.locator('textarea').waitFor({
        state: 'hidden'
      });
      await inspector.getByText('Measure change after 15 minutes.').waitFor();
      await sessions.capture(sp, '05-mobile-editor.png');
      await fileCall(teacher, fp + '/shares/' + inherited.id + '/revoke', {});
      await button(inspector, 'Edit description').waitFor({
        state: 'hidden',
        timeout: 11000
      });
      assert.equal((await fileFetch(student, path)).item.capability, 'viewer');
      await menu(tp, name, 'Share');
      await button(dialog, 'Remove access').click();
      await button(inspector, 'Request access').waitFor({
        timeout: 11000
      });
      assert.equal((await sp.locator('body').innerText()).includes(text), false);
      await fileFetch(student, path + '/content', 404);
      await sessions.capture(sp, '06-revoked.png');
      await tp.locator('.files-dialog:not([aria-busy="true"])').waitFor();
      await tp.keyboard.press('Escape');
      note('Live phone editor saved a description. Revoking folder editor returned user to direct viewer. Revoking viewer removed preview and blocked content.');
    });
    await run('Private work moving into a shared folder', async () => {
      await open(tp, '?view=my');
      const dest = 'Lab group',
        name = 'Private exercise.txt',
        content = 'Teacher draft answer not for distribution';
      await tp.locator('.files-new-button:enabled').waitFor();
      await sessions.uploadFromMenu(tp, textFile(name, content));
      await uploadComplete(tp);
      const source = (await fileFetch(teacher, '?view=my')).items.find(i => i.name === name);
      const moved = '/items/' + source.id;
      const oldShares = await fileFetch(teacher, fp + '/shares');
      for (const grant of oldShares.shares.filter(s => s.recipientEmail === emails[1] && !s.inherited)) await fileCall(teacher, fp + '/shares/' + grant.id + '/revoke', {});
      const {
        shares
      } = await fileCall(teacher, fp + '/shares', {
        email: emails[1],
        capability: 'viewer'
      });
      const grant = shares.find(s => s.recipientEmail === emails[1]);
      await fileFetch(student, moved, 404);
      await menu(tp, name, 'Move');
      const dialog = tp.getByRole('dialog');
      await dialog.getByRole('option').filter({
        hasText: dest
      }).click();
      const allow = dialog.getByRole('checkbox', {
        name: 'Allow this access'
      });
      await allow.waitFor();
      await sessions.capture(tp, '10-shared-move.png');
      const text = await dialog.innerText();
      if (await allow.isVisible()) {
        assert.equal(await button(dialog, 'Move here').isEnabled(), false);
        await fileFetch(student, moved, 404);
        await allow.check();
        await fileCall(teacher, fp + '/shares', {
          email: emails[1],
          capability: 'commenter'
        });
        await button(dialog, 'Move here').click();
        await dialog.getByText(/Folder access changed/).waitFor();
        await fileFetch(student, moved, 404);
        await allow.waitFor();
        await tp.locator('.files-dialog:not([aria-busy="true"])').waitFor();
        assert.equal(await allow.isChecked(), false);
        await sessions.capture(tp, '10b-guarded-move.png');
        await allow.check();
        note('Shared destination needed express review. A concurrent audience change blocked movement and cleared acceptance. Student denied while pending.');
      }
      await button(dialog, 'Move here').click();
      await tp.waitForTimeout(900);
      if (await dialog.isVisible()) {
        await sessions.capture(tp, '10b-confirm.png');
        note('Moving private file into shared folder needs review step. ' + (await dialog.innerText()).slice(0, 280));
        await tp.keyboard.press('Escape');
      } else {
        assert.equal(await fileFetch(student, moved + '/content'), content);
        await open(sp, '?item=' + source.id);
        await sp.locator('.files-preview-text').waitFor();
        await sessions.capture(sp, '11-shared-move-student.png');
        if (!/share|access|view|recipient/i.test(text)) finding('Teacher moves private item into a shared folder with no audience cue or warning. Student gains immediate preview and download access.');
        const { expectedUpdatedAt, audience, sourceAudience } = await fileFetch(teacher, moved + '/move-review');
        await fileCall(teacher, moved + '/move', {
          parentId: null, expectedUpdatedAt, audience, sourceAudience
        });
        await fileFetch(student, moved, 404);
      }
      await fileCall(teacher, fp + '/shares/' + grant.id + '/revoke', {});
      note('Checked student post-move access.');
    });
    await run('Keyboard copy into a shared folder and cut back to private files', async () => {
      const source = 'Keyboard exercise.txt',
        duplicate = 'Copy of ' + source,
        content = 'Find the mean daily temperature.';
      const grant = capability => fileCall(teacher, fp + '/shares', {
        email: emails[1],
        capability
      });
      const {
        shares
      } = await grant('viewer');
      const recipient = shares.find(s => s.recipientEmail === emails[1]);
      try {
        await open(tp, '?view=my');
        await tp.locator('.files-new-button:enabled').waitFor();
        await sessions.uploadFromMenu(tp, textFile(source, content));
        await uploadComplete(tp);
        const original = (await fileFetch(teacher, '?view=my')).items.find(item => item.name === source);
        const sourcePath = '/items/' + original.id;
        await row(tp, source).locator('.files-row-main').focus();
        await tp.keyboard.press('Control+c');
        await tp.getByText(/Ready to copy/).first().waitFor();
        await row(tp, 'Lab group').locator('.files-row-main').focus();
        await tp.keyboard.press('Enter');
        await tp.waitForURL(url => url.searchParams.get('folder') === folder.id);
        await row(tp, name).waitFor();
        await tp.keyboard.press('Control+v');
        const dialog = tp.getByRole('dialog');
        const allow = dialog.getByRole('checkbox', {
          name: 'Allow this access'
        });
        const copy = button(dialog, 'Copy here');
        await allow.waitFor();
        assert.equal(await copy.isEnabled(), false);
        await fileFetch(student, sourcePath, 404);
        await allow.check();
        await grant('commenter');
        await copy.click();
        await dialog.getByText(/Folder access changed/).waitFor();
        await tp.locator('.files-dialog:not([aria-busy="true"])').waitFor();
        await allow.waitFor();
        assert.equal(await allow.isChecked(), false);
        assert.equal((await fileFetch(teacher, fp + '/children')).items.filter(item => item.name === duplicate).length, 0);
        await sessions.capture(tp, '12-keyboard-copy-race.png');
        await allow.check();
        await copy.click();
        await dialog.waitFor({
          state: 'hidden'
        });
        await row(tp, duplicate).waitFor();
        const copies = (await fileFetch(teacher, fp + '/children')).items.filter(item => item.name === duplicate);
        assert.equal(copies.length, 1);
        const copyPath = '/items/' + copies[0].id;
        assert.equal(await fileFetch(student, copyPath + '/content'), content);
        await fileFetch(student, sourcePath, 404);
        await fileFetch(other, copyPath, 404);
        await row(tp, duplicate).locator('.files-row-main').focus();
        await tp.keyboard.press('Control+x');
        await tp.getByText(/Ready to move/).first().waitFor();
        await button(tp.locator('.files-breadcrumbs'), 'My files').click();
        await row(tp, source).waitFor();
        await tp.keyboard.press('Control+v');
        await dialog.getByRole('checkbox', { name: 'Confirm access changes' }).check();
        await button(dialog, 'Move here').click();
        await dialog.waitFor({
          state: 'hidden'
        });
        await row(tp, duplicate).waitFor();
        await fileFetch(student, copyPath, 404);
        assert.equal(await fileFetch(teacher, copyPath + '/content'), content);
        assert.equal(await fileFetch(teacher, sourcePath + '/content'), content);
        await sessions.capture(tp, '13-keyboard-cut-private.png');
        note('Ctrl+C and Ctrl+V required fresh approval after a concurrent folder audience change. Exactly one copy was shared, original stayed private. Ctrl+X and Ctrl+V to My files removed inherited access.');
      } finally {
        await fileCall(teacher, fp + '/shares/' + recipient.id + '/revoke', {});
      }
    });
    await run('Teacher inspector and keyboard', async () => {
      await open(tp, '?view=my&folder=' + folder.id);
      const first = row(tp, name).locator('.files-row-main');
      await first.focus();
      await tp.keyboard.press('Enter');
      const pane = tp.locator('.files-inspector');
      await pane.locator('.files-preview-text').waitFor();
      const tab = exact(pane, 'tab', 'Details');
      await tab.focus();
      await tp.keyboard.press('ArrowRight');
      if ((await exact(pane, 'tab', 'Activity').getAttribute('aria-selected')) !== 'true') finding('Details tab does not switch to Activity on Right arrow.');
      await tab.click();
      await matrix(tp, 'teacher-inspector');
      await tp.setViewportSize(phone);
      await button(pane, 'Close').click();
      await row(tp, name).locator('.files-row-main').click();
      await pane.locator('.files-preview-text').waitFor();
      await tp.keyboard.press('Tab');
      const focus = await tp.evaluate(() => ({
        inside: !!document.activeElement.closest('.files-inspector'),
        name: document.activeElement.getAttribute('aria-label') || document.activeElement.tagName
      }));
      if (!focus.inside) finding('Tab from mobile item moves to obscured ' + focus.name + ', outside the inspector.');
      await sessions.capture(tp, '07-phone-keyboard.png');
      await tp.keyboard.press('Escape');
      await tp.setViewportSize(desktop);
      await menu(tp, name, 'Preview');
      await tp.locator('.files-viewer-text').waitFor();
      await tp.keyboard.press('Escape');
      await tp.locator('.files-viewer').waitFor({
        state: 'hidden'
      });
      const returnFocus = await tp.evaluate(() => document.activeElement?.tagName);
      if (returnFocus === 'BODY') finding('Closing full preview with Escape drops keyboard focus on body.');
      note('Opened by keyboard and reviewed inspector and preview.');
    });
    await run('Recover upload after lost acknowledgement', async () => {
      await open(tp);
      await tp.locator('.files-new-button:enabled').waitFor();
      const name = 'Lab report.txt';
      const bytes = 'Number of samples: 1332\n'.repeat(27000);
      let lost = 0;
      const route = '**/files/uploads/*/complete';
      const handler = async r => {
        if (lost) return r.continue();
        const res = await r.fetch();
        if (res.ok()) lost++;
        await r.abort();
      };
      await tp.route(route, handler);
      await sessions.uploadFromMenu(tp, textFile(name, bytes));
      const pane = tp.locator('.files-upload-panel');
      await button(pane, 'Try again').or(pane.getByText('Uploaded', {
        exact: true
      })).waitFor({
        timeout: 20000
      });
      assert.equal(lost, 1);
      await tp.unroute(route, handler);
      if (await button(pane, 'Try again').isVisible()) {
        await sessions.capture(tp, '08-retry.png');
        await button(pane, 'Try again').click();
      }
      await uploadComplete(tp);
      const found = (await fileFetch(teacher, '?view=my')).items.filter(i => i.name === name);
      assert.equal(found.length, 1);
      assert.equal(await fileFetch(teacher, '/items/' + found[0].id + '/content'), bytes);
      note('Multipart submission with dropped successful completion response recovered exactly one byte-identical item.');
      await sessions.uploadFromMenu(tp, textFile(name, 'another value'));
      await button(pane, 'Keep both').click();
      await uploadComplete(tp);
      assert.equal((await fileFetch(teacher, '?view=my')).items.filter(i => i.name === name).length, 2);
      await sessions.uploadFromMenu(tp, textFile(name, 'Third file'));
      await button(pane, 'Keep both').waitFor();
      await sessions.capture(tp, '09-duplicate.png');
      log('Duplicate UX', await pane.innerText());
      if (await button(pane, 'Upload new version').isVisible()) finding('After Keep both, a third same-name upload still offers one ambiguous Upload new version target without disambiguation.');else {
        assert.match(await pane.innerText(), /Manage versions/);
        note('Three identical names gave no ambiguous overwrite action and directed to Manage versions.');
      }
      await button(pane, 'Cancel upload').click();
      await button(pane, 'Done').click();
      await matrix(tp, 'teacher-root');
    });
    await run('Required cross-role classroom and recovery journey', async () => {
      const roomCall = async ({
        page,
        identity
      }, path, data, expectedStatus = 200) => {
        const headers = {
          Accept: 'application/json',
          'X-Visionary-Account': identity.personId
        };
        const endpoint = base + '/api/workspaces/' + identity.workspaceId + path;
        const response = data ? await page.request.post(endpoint, {
          headers: {
            ...headers,
            Origin: base,
            'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token
          },
          data: {
            version: 1,
            commandId: randomUUID(),
            ...data
          }
        }) : await page.request.get(endpoint, {
          headers
        });
        assert.equal(response.status(), expectedStatus, 'Classroom ' + path.split('/')[1]);
        return response.json();
      };
      const className = 'Class 9 Mathematics',
        lesson = 'Linear Equations';
      const room = (await roomCall(teacher, '/classes', {
        name: className,
        subject: 'Mathematics'
      })).id;
      const cls = '/classes/' + room;
      const {
        classroom
      } = await roomCall(teacher, cls);
      await roomCall(student, '/classes/join', {
        code: classroom.joinCode
      });
      const pending = await roomCall(teacher, cls + '/join-requests');
      assert.equal(pending.items.length, 1);
      assert.equal((await roomCall(teacher, cls + '/join-requests', { enrollmentIds: [pending.items[0].enrollmentId] })).approved, 1);
      const task = (await roomCall(teacher, cls + '/assignments', {
        title: lesson,
        instructions: 'Complete the worksheet before class.',
        maxPoints: 10
      })).id;
      const taskUrl = base + '/dashboard/class/' + room + '?tab=assignments&assignment=' + task;
      await roomCall(other, '/assignments/' + task, undefined, 404);
      note('Teacher and enrolled student with independent outsider. Class, enrolment and draft created using the local API.');
      await tp.setViewportSize(desktop);
      await tp.goto(base + '/dashboard/home');
      await tp.locator('.workspace-apps-trigger').click();
      await exact(tp, 'menuitem', 'File').click();
      const dlg = tp.getByRole('dialog');
      const inspector = tp.locator('.files-inspector');
      for (const folder of [className, lesson]) {
        await tp.locator('.files-new-button:enabled').click();
        await exact(tp, 'menuitem', 'New folder').click();
        await dlg.getByLabel('Folder name').fill(folder);
        await button(dlg, 'Create').click();
        await dlg.waitFor({
          state: 'hidden'
        });
        const path = tp.url();
        await row(tp, folder).locator('.files-row-main').click();
        await tp.waitForURL(url => url.href !== path && url.searchParams.has('folder'));
        await tp.getByText('This folder is empty.', {
          exact: true
        }).waitFor();
      }
      const workName = 'Quiz ' + randomUUID().slice(0, 5) + '.txt',
        edited = 'Practice ' + workName;
      const text = 'Linear equations practice: solve 21x + 8 = 92.';
      await sessions.uploadFromMenu(tp, textFile(workName, text));
      await uploadComplete(tp);
      await row(tp, workName).locator('.files-row-main').click();
      await inspector.locator('.files-preview-text').waitFor();
      await button(inspector, 'Rename').click();
      await dlg.getByLabel('Name').fill(edited);
      await button(dlg, 'Save').click();
      await dlg.waitFor({
        state: 'hidden'
      });
      await button(inspector, 'Star').click();
      await button(inspector, 'Remove star').waitFor();
      await tp.reload();
      await button(inspector, 'Remove star').waitFor();
      assert.equal(await inspector.locator('.files-preview-text').textContent(), text);
      const id = new URL(tp.url()).searchParams.get('item');
      const ref = '/items/' + id;
      const fresh = await fileFetch(teacher, ref);
      assert.equal(fresh.item.name, edited);
      assert.equal(fresh.item.starred, true);
      assert.deepEqual(fresh.breadcrumbs.map(x => x.name), [className, lesson]);
      await sessions.capture(tp, '20-nested-practice.png');
      note('Two nested folders, preview, rename, star and reload persisted in API with exact path and original content.');
      await button(inspector, 'Share').click();
      await dlg.locator('#files-share-email').fill(emails[1]);
      await dlg.locator('.files-share-form').getByRole('button', {
        name: 'Share',
        exact: true
      }).click();
      await dlg.getByText('Direct access', {
        exact: true
      }).waitFor();
      await button(dlg, 'Copy restricted link').click();
      const address = await tp.evaluate(() => navigator.clipboard.readText());
      assert.equal(address, home + '?item=' + id);
      await tp.keyboard.press('Escape');
      await open(op, '?q=' + encodeURIComponent(edited));
      await op.getByText('No results', {
        exact: true
      }).waitFor();
      await op.goto(address);
      await button(op.locator('.files-inspector'), 'Request access').waitFor();
      await fileFetch(other, ref + '/content', 404);
      assert.equal((await fileFetch(other, '?view=home&q=practice')).items.length, 0);
      await fileCall(student, ref + '/rename', {
        name: 'Not allowed.txt'
      }, 404);
      await open(sp, '?view=shared');
      await row(sp, edited).locator('.files-row-main').tap();
      await sp.locator('.files-preview-text').waitFor();
      assert.equal(await sp.locator('.files-preview-text').textContent(), text);
      await sessions.capture(sp, '21-enrolled-view.png');
      note('Enrolled student found the viewer-only worksheet and could not rename. Unrelated account denied in search, restricted link and content API.');
      await tp.goto(taskUrl);
      await button(tp, 'From File').click();
      const picker = tp.locator('dialog.v-material-sheet[open]');
      await picker.getByText(edited, {
        exact: true
      }).click();
      await picker.getByText('Students with access · 1 of 1').waitFor();
      await picker.getByLabel('Label for students').fill('Class worksheet');
      await sessions.capture(tp, '22-class-attach.png');
      await button(picker, 'Attach original').click();
      await picker.waitFor({
        state: 'hidden'
      });
      await tp.getByText('Saved to your account', {
        exact: true
      }).waitFor();
      await button(tp, 'Publish version').click();
      const publish = tp.getByRole('dialog', {
        name: 'Publish assignment version?'
      });
      await publish.getByText('Students with access · 1 of 1').waitFor();
      await button(publish, 'Publish').click();
      await tp.getByText('Published version 1', {
        exact: true
      }).first().waitFor();
      await sp.goto(taskUrl);
      const attachment = sp.getByRole('link', {
        name: /Class worksheet.*Open original/
      });
      await attachment.tap();
      await sp.locator('.files-preview-text').waitFor();
      await sp.reload();
      assert.equal(await sp.locator('.files-preview-text').textContent(), text);
      await sp.locator('.workspace-apps-trigger').tap();
      await exact(sp, 'menuitem', 'Back to Classes').tap();
      await sp.waitForURL(taskUrl);
      await attachment.waitFor();
      await sp.locator('.workspace-apps-trigger').tap();
      await exact(sp, 'menuitem', 'File').tap();
      await sp.locator('.files-preview-text').waitFor();
      assert.equal(new URL(sp.url()).searchParams.get('item'), id);
      note('Teacher attached original in class. Student opened, reloaded, returned to same assignment and resumed same file via Connect.');
      await tp.goto(address);
      await inspector.locator('.files-preview-text').waitFor();
      const back = inspector.locator('.file-assignments a').first();
      if (await back.waitFor({
        timeout: 10000
      }).then(() => true, () => false)) {
        const href = await back.getAttribute('href');
        assert.equal(new URL(href, base).href, taskUrl);
        await back.scrollIntoViewIfNeeded();
        await sessions.capture(tp, '22b-reverse-link.png');
        note('Teacher File inspector points to the exact class assignment.');
      } else finding('No reverse assignment link observed in teacher inspector within 10 seconds after preview.');
      await button(inspector, 'Share').click();
      const role = dlg.getByLabel('Access for ' + emails[1], {
        exact: true
      });
      await role.selectOption('commenter');
      await button(sp.locator('.files-inspector'), 'Preview').click();
      await sp.locator('.files-viewer-comment-form textarea').waitFor({
        timeout: 13000
      });
      await run('Student feedback and teacher reply, resolve and reopen', async () => {
        const feedback = 'Can I solve this using subtraction?',
          reply = 'Yes, explain both steps.';
        const form = sp.locator('.files-viewer-comment-form');
        await form.locator('textarea').fill(feedback);
        await button(form, 'Comment').tap();
        await sp.locator('.files-viewer-comment').getByText(feedback, {
          exact: true
        }).waitFor();
        const critic = await teacher.context.newPage();
        pageErrors(critic);
        critic.setDefaultTimeout(20000);
        try {
          const start = performance.now();
          await open(critic, '?item=' + id);
          await button(critic.locator('.files-inspector'), 'Preview').click();
          note('Teacher second tab opened preview in ' + Math.round(performance.now() - start) + ' ms.');
          await button(critic, 'Reply').click();
          await critic.locator('.files-viewer-comment-form textarea').fill(reply);
          await button(critic.locator('.files-viewer-comment-form'), 'Comment').click();
          await critic.locator('.file-reply').getByText(reply, {
            exact: true
          }).waitFor();
          await sessions.capture(critic, '22c-reply.png');
          await button(critic, 'Resolve').click();
          await button(critic, 'Reopen').waitFor();
          await sp.locator('.file-reply').getByText(reply, {
            exact: true
          }).waitFor({
            timeout: 14000
          });
          await sp.locator('.file-discussion-actions').getByText('Resolved', {
            exact: true
          }).waitFor({
            timeout: 14000
          });
          await sp.locator('.file-discussion-actions').getByText('Resolved', {
            exact: true
          }).scrollIntoViewIfNeeded();
          await sessions.capture(sp, '22d-resolved-phone.png');
          await button(critic, 'Reopen').click();
          await button(critic, 'Resolve').waitFor();
          const {
            comments
          } = await fileFetch(student, ref + '/comments');
          assert.equal(comments.length, 2);
          assert.equal(comments.find(c => c.body === reply).parentId, comments.find(c => c.body === feedback).id);
          assert.equal(comments.find(c => c.body === feedback).resolvedBy, null);
          note('Student posted via touch, teacher replied and resolved, live phone reflected resolution and re-open preserved thread links.');
        } catch (error) {
          await sessions.capture(critic, 'paused-teacher-discussion.png').catch(() => {});
          throw error;
        } finally {
          await critic.close();
        }
      });
      await button(dlg, 'Remove access').click();
      await button(sp.locator('.files-inspector'), 'Request access').waitFor({
        timeout: 13000
      });
      await fileFetch(student, ref, 404);
      await tp.keyboard.press('Escape');
      await tp.goto(home + '?view=starred');
      await menu(tp, edited, 'Move');
      await dlg.getByRole('option').filter({
        hasText: className
      }).first().click();
      await button(dlg, 'Move here').click();
      await dlg.waitFor({
        state: 'hidden'
      });
      await open(tp);
      const search = tp.getByRole('searchbox', {
        name: 'Search files and folders'
      });
      await search.fill(edited);
      await search.press('Enter');
      await tp.waitForURL(url => url.searchParams.has('q'));
      await menu(tp, edited, 'Move to trash');
      await button(dlg, 'Move to trash').click();
      await dlg.waitFor({
        state: 'hidden'
      });
      await tp.getByText('Moved to trash', {
        exact: true
      }).waitFor();
      await button(tp.locator('.files-nav'), 'Trash').click();
      await menu(tp, edited, 'Restore');
      await tp.getByText('Restored', {
        exact: true
      }).waitFor();
      await tp.locator('.workspace-account-trigger').click();
      await tp.getByRole('menuitem', {
        name: /Sign out|Log out/i
      }).click();
      await tp.waitForURL(/\/login/);
      await loginViaUi(tp, base, {
        email: emails[0],
        password
      });
      await tp.locator('.workspace-apps-trigger').click();
      await exact(tp, 'menuitem', 'File').click();
      await row(tp, edited).locator('.files-row-main').click();
      const dest = await fileFetch(teacher, ref);
      assert.deepEqual(dest.breadcrumbs.map(x => x.name), [className]);
      assert.equal(dest.item.starred, true);
      assert.equal(dest.item.trashedAt, null);
      const [download] = await Promise.all([tp.waitForEvent('download'), button(inspector, 'Download').click()]);
      assert.equal(await readFile(await download.path(), 'utf8'), text);
      await sessions.capture(tp, '23-reauth-recover.png');
      note('Comment upgrade, live revocation, move, search, trash, restore, sign out/in and byte-identical download from recovered location passed.');
    });
  }
  await run('Shared description conflict and revocation on reconnect', async () => {
    const grant = async capability => await fileCall(teacher, path + '/shares', {
      email: emails[1],
      capability
    });
    const {
      shares
    } = await grant('editor');
    const share = shares.find(s => s.recipientEmail === emails[1]);
    const pane = sp.locator('.files-inspector');
    await open(sp, '?item=' + file.id);
    await button(pane, 'Edit description').tap();
    const typed = 'Marked for measurement at noon.';
    const changed = 'Updated by teacher while student offline.';
    await pane.locator('textarea').fill(typed);
    await sp.context().setOffline(true);
    try {
      await pane.getByText(/Reconnect/).waitFor();
      await pane.getByText(/unsaved description/i).waitFor();
      assert.equal((await pane.innerText()).includes(typed), false);
      assert.equal(await pane.locator('.files-preview-text').count(), 0);
      await sessions.capture(sp, '31-shared-editor-offline.png');
      const previous = (await fileFetch(teacher, path)).item.description || '';
      await fileCall(teacher, path + '/description', {
        description: changed,
        expectedDescription: previous
      });
    } finally {
      await sp.context().setOffline(false);
    }
    const keep = button(pane, 'Keep my draft');
    await keep.waitFor();
    await pane.getByText(changed, {
      exact: true
    }).waitFor();
    assert.equal(await pane.locator('textarea').inputValue(), typed);
    assert.equal(await button(pane, 'Save').isEnabled(), false);
    await sessions.capture(sp, '32-conflicting-edits.png');
    await keep.tap();
    assert.equal((await fileFetch(teacher, path)).item.description, changed);
    await button(pane, 'Save').tap();
    await pane.locator('textarea').waitFor({
      state: 'hidden'
    });
    assert.equal((await fileFetch(teacher, path)).item.description, typed);
    note('Concurrent owner change and the student draft were shown separately. Keep my draft left server unchanged. Explicit Save stored the reviewed edit.');
    await button(pane, 'Edit description').tap();
    await pane.locator('textarea').fill('Temporary student draft');
    await sp.context().setOffline(true);
    try {
      await pane.getByText(/Reconnect/).waitFor();
      await grant('viewer');
    } finally {
      await sp.context().setOffline(false);
    }
    await pane.locator('.files-preview-text').waitFor();
    await pane.getByText('Can view', {
      exact: true
    }).waitFor();
    assert.equal(await pane.locator('textarea').count(), 0);
    assert.equal(await button(pane, 'Edit description').count(), 0);
    await fileCall(student, path + '/description', {
      description: 'Disallowed test change',
      expectedDescription: typed
    }, 404);
    await sessions.capture(sp, '33-reconnected-viewer.png');
    await grant('editor');
    await button(pane, 'Edit description').waitFor({
      timeout: 13000
    });
    await button(pane, 'Edit description').tap();
    assert.equal(await pane.locator('textarea').inputValue(), typed);
    await pane.locator('textarea').fill('Never disclose this temporary content.');
    await sp.context().setOffline(true);
    try {
      await pane.getByText(/Reconnect/).waitFor();
      await fileCall(teacher, path + '/shares/' + share.id + '/revoke', {});
    } finally {
      await sp.context().setOffline(false);
    }
    await button(pane, 'Request access').waitFor();
    assert.equal((await pane.innerText()).includes(typed), false);
    assert.equal((await pane.innerText()).includes(name), false);
    assert.equal(await pane.locator('.files-preview-text,textarea').count(), 0);
    assert.equal((await fileFetch(teacher, path)).item.description, typed);
    await fileFetch(student, path + '/content', 404);
    await sessions.capture(sp, '34-reconnect-revoked.png');
    note('Downgrade while offline restored only viewer access, draft cleared on reauthorization. Complete revocation while offline denied metadata, draft, preview and content.');
  });
  await run('Teacher preview unsent feedback and focused keyboard navigation', async () => {
    await open(tp, '?item=' + file.id);
    const pane = tp.locator('.files-inspector');
    await pane.locator('.files-preview-text').waitFor();
    const tab = exact(pane, 'tab', 'Details');
    await tab.focus();
    await tp.keyboard.press('ArrowRight');
    assert.equal(await exact(pane, 'tab', 'Activity').getAttribute('aria-selected'), 'true');
    await tp.keyboard.press('ArrowLeft');
    assert.equal(await tab.getAttribute('aria-selected'), 'true');
    await geometry(tp, 'teacher-inspector', 1440, 900);
    await sessions.capture(tp, '35-teacher-inspector.png');
    await button(pane, 'Preview').click();
    const comment = tp.locator('.files-viewer-comment-form textarea');
    const typed = 'Check your measurement at noon and add a graph.';
    await comment.fill(typed);
    await sessions.capture(tp, '36-before-feedback.png');
    await tp.context().setOffline(true);
    try {
      await tp.waitForTimeout(600);
      await pane.getByText(/Reopen Preview/).waitFor();
      assert.equal(await pane.locator('.files-inspector-title strong').innerText(), 'Details');
      await sessions.capture(tp, '37-feedback-offline.png');
    } finally {
      await tp.context().setOffline(false);
    }
    await tp.waitForTimeout(1000);
    if (!(await comment.isVisible())) await button(pane, 'Preview').click();
    await comment.waitFor();
    await sessions.capture(tp, '38-recovered-feedback.png');
    if ((await comment.inputValue()) !== typed) finding('Teacher unsent File feedback disappeared after temporary network interruption, reconnect and reopening the same preview.');else note('Unsent feedback preserved through disconnection.');
    assert.equal((await fileFetch(teacher, path + '/comments')).comments.length, 0);
    await tp.keyboard.press('Escape');
    await pane.waitFor();
    await button(pane, 'Close').click();
    const search = tp.getByRole('searchbox', {
      name: 'Search files and folders'
    });
    await search.fill('Water cycle');
    await tp.locator('.file-suggestion-name').filter({
      hasText: name
    }).click();
    await pane.locator('.files-preview-text').waitFor();
    assert.equal(new URL(tp.url()).searchParams.get('item'), file.id);
    await sessions.capture(tp, '39-suggestion-target.png');
    note('Inspector tab keyboard navigation and matching-name search both landed on the intended item.');
  });
  await run('Mobile unsent reply, thread resolution, explicit post and withdrawal of access', async () => {
    const grant = async capability => await fileCall(teacher, path + '/shares', {
      email: emails[1],
      capability
    });
    const {
      shares
    } = await grant('commenter');
    const share = shares.find(s => s.recipientEmail === emails[1]);
    const text = 'What was the endpoint of your observation?';
    const reply = 'I measured it at high noon.';
    const {
      comment
    } = await fileCall(teacher, path + '/comments', {
      body: text
    });
    await open(sp, '?item=' + file.id);
    const pane = sp.locator('.files-inspector');
    const form = sp.locator('.files-viewer-comment-form');
    const editor = form.locator('textarea');
    const post = button(form, 'Comment');
    const context = form.locator('.file-reply-context');
    const preview = async () => {
      await pane.locator('.files-preview-text').waitFor();
      await button(pane, 'Preview').click();
      await sp.locator('.files-viewer-comment').getByText(text, {
        exact: true
      }).waitFor();
    };
    const offline = async action => {
      await sp.context().setOffline(true);
      try {
        await pane.getByText(/Reconnect/).waitFor();
        assert.equal(await editor.count(), 0);
        assert.equal(await sp.locator('.files-viewer-comment').count(), 0);
        await action();
      } finally {
        await sp.context().setOffline(false);
      }
    };
    const comments = async () => (await fileFetch(teacher, path + '/comments')).comments;
    await preview();
    await button(sp, 'Reply').click();
    await editor.fill(reply);
    await context.getByText(text, {
      exact: false
    }).waitFor();
    await sessions.capture(sp, '40-reply-before.png');
    await offline(async () => {
      await pane.getByText(/Reopen Preview/).waitFor();
      assert.equal(await pane.locator('.files-inspector-title strong').innerText(), 'Details');
      await sessions.capture(sp, '41-reply-offline.png');
    });
    await preview();
    await context.getByText(text, {
      exact: false
    }).waitFor();
    assert.equal(await editor.inputValue(), reply);
    assert.equal(await post.isEnabled(), true);
    assert.equal((await comments()).length, 1);
    await editor.scrollIntoViewIfNeeded();
    await sessions.capture(sp, '42-reply-restored.png');
    await axe(sp, 'student reply draft');
    report.discussionLayouts = [];
    for (const viewport of [{
      width: 320,
      height: 568
    }, {
      width: 568,
      height: 320
    }, phone]) {
      await sp.setViewportSize(viewport);
      const postVisible = await post.click({
        trial: true,
        timeout: 1300
      }).then(() => true, () => false);
      const layout = await sp.evaluate(() => {
        const list = document.querySelector('.files-viewer-comment-list');
        const box = list.getBoundingClientRect();
        const stage = document.querySelector('.files-viewer-stage').getBoundingClientRect();
        const submit = document.querySelector('.files-viewer-comment-form button[type="submit"]').getBoundingClientRect();
        const visibleSubmitHeight = Math.min(submit.bottom, innerHeight) - Math.max(0, submit.top);
        return {
          listHeight: box.height,
          stageHeight: stage.height,
          visibleSubmitHeight,
          overflow: document.documentElement.scrollWidth - innerWidth
        };
      });
      report.discussionLayouts.push({
        ...viewport,
        postVisible,
        ...layout
      });
      await sessions.capture(sp, '42b-reply-' + viewport.width + '.png');
      if (!postVisible || layout.visibleSubmitHeight < 40 || layout.listHeight < 30 || layout.stageHeight < 10 || layout.overflow > 1) finding('Inspect mobile reply controls at ' + viewport.width + ' by ' + viewport.height + '. See discussionLayouts.');
    }
    note('Commenter on a phone recovered the original reply and parent thread after a disconnect. Nothing was posted automatically.');
    await offline(async () => {
      await fileCall(teacher, path + '/comments/' + comment.id + '/resolution', {
        resolved: true
      });
    });
    await preview();
    await context.getByText(/Resolved/).waitFor();
    assert.equal(await editor.inputValue(), reply);
    assert.equal(await post.isEnabled(), false);
    await editor.scrollIntoViewIfNeeded();
    await sessions.capture(sp, '43-reply-resolved.png');
    await offline(async () => {
      await fileCall(teacher, path + '/comments/' + comment.id + '/resolution', {
        resolved: false
      });
    });
    await preview();
    await context.getByText(/Reply/).waitFor();
    assert.equal(await editor.inputValue(), reply);
    await post.click();
    await sp.locator('.file-reply').getByText(reply, {
      exact: true
    }).waitFor();
    await context.waitFor({
      state: 'hidden'
    });
    assert.equal(await editor.inputValue(), '');
    const saved = await comments();
    assert.equal(saved.length, 2);
    assert.equal(saved.find(c => c.parentId === comment.id).body, reply);
    await offline(async () => {});
    await preview();
    assert.equal(await editor.inputValue(), '');
    assert.equal(await context.count(), 0);
    await sessions.capture(sp, '44-reply-posted.png');
    note('Resolved thread retained the reply and blocked posting until owner reopened it. Student posted exactly once to the parent thread. Subsequent reconnect showed an empty composer.');
    await button(sp, 'Reply').click();
    await editor.fill('A reply that must not reappear.');
    await offline(async () => {
      await grant('viewer');
    });
    await pane.getByText('Can view', {
      exact: true
    }).waitFor();
    await preview();
    assert.equal(await editor.count(), 0);
    assert.equal(await button(sp, 'Reply').count(), 0);
    await fileCall(student, path + '/comments', {
      body: 'Blocked reply',
      parentId: comment.id
    }, 404);
    await sessions.capture(sp, '45-downgraded-viewer.png');
    await grant('commenter');
    await editor.waitFor({
      timeout: 15500
    });
    assert.equal(await editor.inputValue(), '');
    assert.equal(await context.count(), 0);
    await editor.fill('A comment that must not reappear.');
    await offline(async () => {
      await fileCall(teacher, path + '/shares/' + share.id + '/revoke', {});
    });
    await button(pane, 'Request access').waitFor();
    assert.equal(await editor.count(), 0);
    assert.equal(await sp.locator('.files-viewer-comment').count(), 0);
    assert.equal((await pane.innerText()).includes(name), false);
    await fileFetch(student, path + '/comments', 404);
    await fileCall(student, path + '/comments', {
      body: 'Blocked comment'
    }, 404);
    await sessions.capture(sp, '46-revoked-commenter.png');
    await grant('commenter');
    if (await button(pane, 'Try again').isVisible()) await button(pane, 'Try again').click();
    await pane.locator('.files-preview-text').waitFor({
      timeout: 16000
    });
    await preview();
    await editor.waitFor();
    assert.equal(await editor.inputValue(), '');
    assert.equal(await context.count(), 0);
    assert.equal((await comments()).length, 2);
    await editor.scrollIntoViewIfNeeded();
    await sessions.capture(sp, '47-reauthorized-commenter.png');
    note('Downgrade while offline removed reply and blocked server posting. Revocation while offline hid the item, denied comment reads and writes, and cleared the unsent comment even on reauthorization.');
  });
  await run('Student owns Hindi work, teacher reads, interrupted editor recovery', async () => {
    const own = 'पानी का चक्र.txt',
      original = 'वाष्पीकरण और संघनन।',
      draft = 'अभी अधूरा विवरण';
    await sp.setViewportSize(phone);
    await open(sp, '?view=my');
    await sp.locator('.files-new-button:enabled').waitFor();
    await sessions.uploadFromMenu(sp, textFile(own, original));
    await uploadComplete(sp);
    await row(sp, own).locator('.files-row-main').tap();
    const pane = sp.locator('.files-inspector');
    assert.equal(await pane.locator('.files-preview-text').textContent(), original);
    const id = new URL(sp.url()).searchParams.get('item');
    const path = '/items/' + id;
    await button(pane, 'Share').tap();
    const dialog = sp.getByRole('dialog');
    await dialog.locator('#files-share-email').fill(emails[0]);
    await button(dialog.locator('.files-share-form'), 'Share').tap();
    await dialog.getByText('Direct access', {
      exact: true
    }).waitFor();
    await sessions.capture(sp, '24-student-owner.png');
    await axe(sp, 'mobile share');
    await sp.locator('.files-dialog:not([aria-busy="true"])').waitFor();
    await sp.keyboard.press('Escape');
    await open(tp, '?view=shared');
    await row(tp, own).locator('.files-row-main').click();
    assert.equal(await tp.locator('.files-preview-text').textContent(), original);
    await fileFetch(other, path, 404);
    await fileCall(teacher, path + '/rename', {
      name: 'blocked.txt'
    }, 404);
    note('Student-owned bilingual work opened by teacher with read-only access. Other student denied.');
    await button(pane, 'Edit description').tap();
    await pane.locator('textarea').fill(draft);
    await sessions.capture(sp, '24b-description-draft.png');
    await sp.context().setOffline(true);
    await sp.waitForTimeout(600);
    try {
      await sessions.capture(sp, '25-offline.png');
      assert.equal(await pane.locator('.files-inspector-title strong').innerText(), 'Details');
      if (!/offline|reconnect|connect/i.test(await pane.innerText())) finding('390px inspector hides reconnect notice and shows empty Details while offline.');
    } finally {
      await sp.context().setOffline(false);
    }
    await pane.locator('.files-preview-text').waitFor();
    if (!(await pane.locator('textarea').count()) || (await pane.locator('textarea').inputValue()) !== draft) finding('A temporary offline transition silently erased an unsaved description on student mobile.');else note('Student mobile description preserved through offline transition.');
    await sessions.capture(sp, '26-recovered.png');
    if (await pane.locator('textarea').count()) {
      await button(pane, 'Save').tap();
      await pane.locator('textarea').waitFor({
        state: 'detached'
      });
      await pane.getByText(draft, {
        exact: true
      }).waitFor();
      assert.equal((await fileFetch(student, path)).item.description, draft);
      note('Recovered draft saved and reread through live File API.');
    }
    await open(sp, '?view=my');
    await sp.locator('.files-header-settings').tap();
    await dialog.locator('input[name="files-theme"][value="dark"]').click();
    await sp.locator('.visionary-workspace[data-dark=true]').waitFor();
    await dialog.locator('input[name="files-language"][value="hi"]').click();
    await sp.locator('.visionary-workspace[lang=hi]').waitFor();
    await dialog.locator('input[name="files-language"][value="hi"]:enabled').waitFor();
    await sp.keyboard.press('Escape');
    await sp.reload();
    await sp.locator('.visionary-workspace[lang=hi][data-dark=true]').waitFor();
    await row(sp, own).waitFor();
    for (const [width, height] of [[320, 640], [390, 844], [568, 320], [844, 390]]) {
      await geometry(sp, 'student-Hindi', width, height);
      await sessions.capture(sp, '27-hi-dark-' + width + '.png');
      if (width === 568) {
        await row(sp, own).scrollIntoViewIfNeeded();
        await sessions.capture(sp, '27b-hi-dark-landscape.png');
      }
    }
    await sp.setViewportSize(phone);
    await row(sp, own).locator('.files-row-main').tap();
    assert.equal(await pane.locator('.files-preview-text').textContent(), original);
    await sessions.capture(sp, '28-hi-attachment.png');
    await axe(sp, 'mobile Hindi dark student file');
    note('Hindi and dark theme survived reload, re-opened owned Hindi text after four touch viewport checks.');
  });
  report.finished = new Date();
} finally {
  await flush();
  if (browser) await browser.close();
  if (realm) await realm.close();
  await rm(workDir, {
    recursive: true,
    force: true,
    maxRetries: 8,
    retryDelay: 300
  }).catch(error => log('Temporary cleanup pending', error.code));
  log('Completed', report.findings.length, 'findings,', report.failures.length, 'harness errors');
}
if (report.failures.length || report.browserErrors.length || report.findings.length || report.accessibility?.some(check => check.violations.length)) process.exitCode = 1;
