import assert from 'node:assert/strict';
import test from 'node:test';
import { screenServer } from './helpers/reactScreen.mjs';

const template = '<html><div id="root"></div><script type="module" src="/src/main.jsx"></script></html>';
const url = new URL('http://teacher.localhost:5198/dashboard/prepare?draft=example');
const teacher = { id: 'teacher-account', identity: 'teacher', onboarding_complete: true };

test('Teacher Prepare starts the client only on the paired dev route after sign-in and route checks', async t => {
  const server = await screenServer({
    'App.jsx': `export const productRoutes = [
      { path: '/dashboard/prepare', loader: ({ request }) =>
        new URL(request.url).searchParams.has('redirect')
          ? new Response(null, { status: 302, headers: { Location: '/dashboard/classes' } }) : null },
      { path: '/dashboard/classes' }
    ];
    export default function ColdRoute({ initialSession }) {
      if (initialSession.unavailable) return <div>Account unavailable</div>;
      throw Error('The render was aborted by the server without a reason.');
    }`,
  });
  t.after(() => server.close());
  const { renderPage } = await server.ssrLoadModule('/src/entry-server.jsx');
  const reads = [];
  const signedIn = async path => {
    reads.push(path);
    return teacher;
  };
  for (const address of [url, new URL('/dashboard/prepare', url)]) {
    reads.length = 0;
    const result = await renderPage(template, address, signedIn);
    // An empty root without server state selects createRoot, never hydrateRoot.
    assert.deepEqual(result, { status: 200, html: template });
    assert.deepEqual(reads, ['/auth/me?passive=1']);
  }
  const existingRedirect = await renderPage(template, new URL('?redirect=1', url), signedIn);
  assert.deepEqual(existingRedirect, { status: 302, location: '/dashboard/classes' });

  const denied = status => async () => { throw Object.assign(Error('Unavailable'), { status }); };
  for (const [read, destination] of [
    [denied(401), '/login'], [async () => ({ ...teacher, onboarding_complete: false }), '/onboarding'],
  ]) {
    const result = await renderPage(template, url, read);
    assert.equal(result.status, 302);
    const target = new URL(result.location, url);
    assert.equal(target.pathname, destination);
    assert.equal(target.searchParams.get('returnTo'), url.pathname + url.search);
  }
  for (const read of [denied(503), async () => ({ identity: 'teacher', onboarding_complete: true })]) {
    const result = await renderPage(template, url, read);
    assert.equal(result.status, 503);
    assert.match(result.html, /Account unavailable/);
  }

  for (const other of [
    new URL('/dashboard/classes', url), new URL('/dashboard/prepare/', url),
    new URL('http://student.localhost:5197/dashboard/prepare'),
    new URL('http://teacher.localhost:5197/dashboard/prepare'),
    new URL('https://example.invalid/dashboard/prepare'),
  ]) {
    await assert.rejects(renderPage(template, other, signedIn), /render was aborted/);
  }
  await assert.rejects(renderPage(template, url, async () => ({ ...teacher, identity: 'student' })), /render was aborted/);
});
