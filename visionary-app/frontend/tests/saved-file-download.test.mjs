import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { privateProjects } from '../src/services/privateProjects.js';
import { projectCopy } from '../src/lib/projectCopy.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Download;
before(async () => {
  server = await screenServer({ 'lib/downloadText.js': 'export const downloadBlob = name => window.saved.push(name);' });
  ({ default: Download } = await server.ssrLoadModule('/src/components/dashboard/SavedFileDownload.jsx'));
});
after(() => server?.close());

const projectId = 'prj_01234567-0123-4567-89ab-0123456789ab';
const file = { uploadId: 'file_01234567-0123-4567-89ab-0123456789ab', name: 'report.txt', digest: 'a'.repeat(64) };
const flags = { private_projects: true, private_project_uploads: true, private_project_downloads: true,
  private_project_download_policy: 'project:2026.3' };
const success = { blob: new Blob(['test']), name: file.name };

async function setup(t, reply = async () => success, locale = 'en') {
  const root = screenRoot(t);
  window.saved = [];
  const sends = [];
  const clientFor = (workspaceId = 'school') => privateProjects({ personId: 'owner', workspaceId }, () => 'owner', () => true,
    async (path, options) => {
      sends.push({ path, ...options });
      return reply();
    }, flags);
  let tree;
  let props = { projectId, file, version: 8, client: clientFor(), t: projectCopy(locale) };
  function Capture() {
    tree = Download(props);
    return null;
  }
  const render = async changes => {
    props = { ...props, ...changes };
    await act(async () => { root.render(createElement(Capture)); });
  };
  await render();
  const button = label => findElement(tree, el => el.type === 'button' &&
    (el.props.children === label || el.props['aria-label'] === label))?.props;
  return {
    html: () => renderToStaticMarkup(tree), sends, render, clientFor, button,
    click: label => act(async () => { await button(label).onClick(); }),
    unmount: () => act(async () => { root.render(null); }),
  };
}

test('saved file review names the exact version and policy, cancellation and double clicks send at most one request', async t => {
  const view = await setup(t);
  await view.click('Download report.txt');
  assert.equal(view.sends.length, 0);
  assert.match(view.html(), /report\.txt/);
  assert.match(view.html(), /Saved version 8/);
  assert.match(view.html(), /project:2026\.3/);
  assert.match(view.html(), /once.*5 minutes/);
  const stale = view.button('Confirm download');
  await view.click('Cancel');
  await act(async () => { await stale.onClick(); });
  assert.equal(view.sends.length, 0);
  await view.click('Download report.txt');
  const confirm = view.button('Confirm download');
  await act(async () => { await Promise.all([confirm.onClick(), confirm.onClick()]); });
  assert.equal(view.sends.length, 1);
  assert.deepEqual(window.saved, [file.name]);
  assert.ok(!view.button('Confirm download'));
});

test('expired or changed reviews cannot download through an earlier confirmation', async t => {
  const view = await setup(t);
  await view.click('Download report.txt');
  const expired = view.button('Confirm download');
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 300_000);
  await act(async () => { await expired.onClick(); });
  assert.equal(view.sends.length, 0);
  assert.ok(!view.button('Confirm download'));
  for (const change of [{ version: 9 }, { client: view.clientFor('other') },
    { projectId: projectId.replace('0123', 'abcd') }, { file: { ...file, uploadId: file.uploadId.replace('0123', 'abcd') } }]) {
    await view.click('Download report.txt');
    const old = view.button('Confirm download');
    await view.render(change);
    assert.ok(!view.button('Confirm download'));
    await act(async () => { await old.onClick(); });
  }
  assert.equal(view.sends.length, 0);
});

for (const failure of [{ status: 403, code: 'download_permission' }, { status: 503 }]) {
  test('download ' + failure.status + ' consumes permission and requires a fresh review', async t => {
    let attempt = 0;
    const view = await setup(t, async () => {
      if (!attempt++) throw failure;
      return success;
    });
    await view.click('Download report.txt');
    const old = view.button('Confirm download');
    await view.click('Confirm download');
    assert.ok(!view.button('Confirm download'));
    assert.match(view.html(), failure.status === 403 ? /permission is inactive/ : /Couldn’t download/);
    await act(async () => { await old.onClick(); });
    await view.click('Download report.txt');
    assert.equal(view.sends.length, 1);
    assert.deepEqual(window.saved, []);
    await view.click('Confirm download');
    assert.notEqual(view.sends[0].body.confirmationId, view.sends[1].body.confirmationId);
    assert.deepEqual(window.saved, [file.name]);
  });
}

for (const action of ['switch version', 'unmount']) {
  test('a late file cannot reach the browser after ' + action, async t => {
    const result = Promise.withResolvers();
    const view = await setup(t, () => result.promise);
    await view.click('Download report.txt');
    let sending;
    await act(async () => { sending = view.button('Confirm download').onClick(); });
    if (action === 'unmount') await view.unmount();
    else await view.render({ version: 9 });
    assert.ok(view.sends[0].signal.aborted);
    await act(async () => { result.resolve(success); await sending; });
    assert.deepEqual(window.saved, []);
  });
}

for (const [locale, script] of [['hi', /\p{Script=Devanagari}/u], ['bn', /\p{Script=Bengali}/u]]) {
  test(locale + ' localizes download review and actions', async t => {
    const view = await setup(t, undefined, locale);
    await view.click(projectCopy(locale)('Download {name}', { name: file.name }));
    assert.match(view.html(), script);
    assert.match(view.html(), /project:2026\.3/);
    assert.doesNotMatch(view.html(), /Saved version|Policy|Confirm download|Cancel|minutes/);
    assert.equal(view.sends.length, 0);
  });
}
