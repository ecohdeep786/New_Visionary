import assert from 'node:assert/strict';
import test from 'node:test';
import { screenServer } from './helpers/reactScreen.mjs';

const template = '<html><div id="root"></div><script type="module" src="/src/main.jsx"></script></html>';

test('an anonymous paired login can mount the client without waiting for a cold server module', async t => {
  const server = await screenServer({
    'App.jsx': `export const productRoutes = [{ path: '/login' }, { path: '/register' }];
      export default function ColdRoute() { throw Error('The render was aborted by the server without a reason.'); }`,
  });
  t.after(() => server.close());
  const { renderPage } = await server.ssrLoadModule('/src/entry-server.jsx');
  const denied = status => async path => {
    assert.equal(path, '/auth/me?passive=1');
    throw Object.assign(Error('Unavailable'), { status });
  };
  for (const host of ['student.localhost:5197', 'teacher.localhost:5198']) {
    const url = new URL('http://' + host + '/login?returnTo=%2Fdashboard%2Fclasses');
    const result = await renderPage(template, url, denied(401));
    assert.deepEqual(result, { status: 200, html: template });
    const authorized = await renderPage(template, url, async () => ({ id: 'account', onboarding_complete: true }));
    assert.equal(authorized.status, 302);
    await assert.rejects(renderPage(template, url, denied(503)), /render was aborted/);
    await assert.rejects(renderPage(template, new URL('/register', url), denied(401)), /render was aborted/);
  }
  await assert.rejects(renderPage(template, new URL('https://example.invalid/login'), denied(401)), /render was aborted/);
});
