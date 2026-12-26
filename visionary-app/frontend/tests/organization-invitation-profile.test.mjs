import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { organizationCopy } from '../src/lib/organizationCopy.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, ConnectedWorkspaces, OrganizationInvitations, workspace;
before(async () => {
  server = await screenServer({
    'lib/AuthContext.jsx': `export const useAuth = () => ({ account: { id: 'reader', identity: 'professional' },
      serverSession: { invitationEntry: { state: 'available' } } });`,
    'api/firebase/authAdapter.js': "export const firebaseAuth = { currentProfile: () => ({ id: 'reader' }) };",
    'hooks/ConnectedWorkspaceProvider.jsx': `export const workspace = { workspaces: [], refresh: async () => true };
      export const useConnectedWorkspace = () => workspace;`,
  });
  ({ default: ConnectedWorkspaces } = await server.ssrLoadModule('/src/components/dashboard/ConnectedWorkspaces.jsx'));
  ({ default: OrganizationInvitations } = await server.ssrLoadModule('/src/components/dashboard/OrganizationInvitations.jsx'));
  ({ workspace } = await server.ssrLoadModule('/src/hooks/ConnectedWorkspaceProvider.jsx'));
});
after(() => server.close());

async function screen(t, locale, component) {
  const root = screenRoot(t);
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  t.after(() => cache.clear());
  const page = { items: [], hasMore: false, nextCursor: null };
  cache.setQueryData(['account', 'reader', 'workspaces', null, null], { items: [], next: null });
  const invitations = { version: 1, uid: 'reader', workspaceId: 'school', entries: [], after: null, next: null };
  cache.setQueryData(['account', 'reader', 'organization', 'school', 'invitations', null], invitations);
  workspace.data = { preferences: { interfaceLocale: locale } };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/auth/csrf') return Response.json({ token: 'csrf' });
    if (url.startsWith('/api/overview/workspaces?')) return Response.json(page);
    if (url.startsWith('/api/account/invitations?')) return Response.json(invitations);
    assert.equal(url, '/api/account/invitations/accept');
    const { token } = JSON.parse(options.body);
    if (token === 'C'.repeat(43)) {
      page.items = [{ id: 'school', name: 'School', isPersonal: false, role: 'MEMBER' }];
      return Response.json({ workspaceId: 'school', invitationId: 'invite', role: 'MEMBER', replay: false });
    }
    const code = token === 'A'.repeat(43) ? 'organization_profile_required' : 'unauthorized';
    return Response.json({ code, message: 'Server detail' }, { status: 403 });
  });
  let tree;
  function Harness() {
    tree = component({ uid: 'reader', workspaceId: 'school', locale, t: key => organizationCopy(locale, key) });
    return null;
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client: cache },
    createElement(MemoryRouter, { initialEntries: ['/dashboard/workspaces?invitation=1'] }, createElement(Harness)))));
  return predicate => findElement(tree, node => node.props && predicate(node.props, node.type))?.props;
}

for (const [locale, profile, member] of [
  ['en', /organization profile/i, /member invitation/i],
  ['hi', /संगठन प्रोफ़ाइल/, /सदस्य/],
  ['bn', /প্রতিষ্ঠানের প্রোফাইল/, /সদস্য/],
]) {
  test(locale + ' explains profile eligibility and lets the recipient use a replacement member code', async t => {
    const find = await screen(t, locale, ConnectedWorkspaces);
    const input = () => find(props => props.id === 'workspace-invitation');
    const submit = async value => {
      await act(async () => input().onChange({ target: { value: value.repeat(43) } }));
      await act(async () => find(props => props.onSubmit).onSubmit({ preventDefault() {} }));
    };
    const alert = () => find(props => props.role === 'alert')?.children;
    await submit('A');
    assert.match(alert(), profile);
    assert.match(alert(), member);
    assert.doesNotMatch(alert(), /Server detail/);
    assert.equal(input().readOnly, false);
    await submit('B');
    assert.doesNotMatch(alert(), profile);
    await submit('C');
    assert.equal(alert(), undefined);
    assert.equal(input().value, '');
    assert.ok(find(props => props.role === 'status')?.children);
  });

  test(locale + ' shows the profile requirement when an administrator invitation is selected', async t => {
    const find = await screen(t, locale, OrganizationInvitations);
    const role = () => find(props => props.id === 'organization-invite-role');
    assert.equal(role().value, 'MEMBER');
    await act(async () => role().onChange({ target: { value: 'ADMIN' } }));
    const description = role()['aria-describedby'];
    assert.ok(description);
    assert.match(find(props => props.id === description).children, profile);
    await act(async () => role().onChange({ target: { value: 'MEMBER' } }));
    assert.equal(find(props => props.id === description), undefined);
  });
}
