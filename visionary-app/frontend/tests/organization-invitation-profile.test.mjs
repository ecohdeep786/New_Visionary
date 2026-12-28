import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { connectedSurfaceCopy } from '../src/lib/connectedSurfaceCopy.js';
import { organizationCopy } from '../src/lib/organizationCopy.js';
import { organizationInvitations } from '../src/services/organizationInvitations.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, ConnectedWorkspaces, OrganizationInvitations, WorkspaceInvitationReview, workspace, createQueryClient;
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
  ({ default: WorkspaceInvitationReview } = await server.ssrLoadModule('/src/components/dashboard/WorkspaceInvitationReview.jsx'));
  ({ workspace } = await server.ssrLoadModule('/src/hooks/ConnectedWorkspaceProvider.jsx'));
  ({ createQueryClient } = await server.ssrLoadModule('/src/lib/queryClientSetup.js'));
});
after(() => server.close());

async function screen(t, locale, component, invitationRequest, list) {
  const root = screenRoot(t);
  const cache = createQueryClient();
  t.after(() => cache.clear());
  const page = { items: [], hasMore: false, nextCursor: null };
  cache.setQueryData(['account', 'reader', 'workspaces', null, null], { items: [], next: null });
  const invitations = { version: 1, uid: 'reader', workspaceId: 'school', entries: [], after: null, next: null };
  cache.setQueryData(['account', 'reader', 'organization', 'school', 'invitations', null], invitations);
  workspace.data = { preferences: { interfaceLocale: locale } };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/auth/csrf') return Response.json({ token: 'csrf' });
    if (url.startsWith('/api/overview/workspaces?')) return Response.json(page);
    if (url.startsWith('/api/account/invitations?')) return list ? list(invitations, url) : Response.json(invitations);
    if (invitationRequest) return invitationRequest(url, options);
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
    tree = component({ uid: 'reader', workspaceId: 'school', locale, t: (key, values) => organizationCopy(locale, key, values) });
    return null;
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client: cache },
    createElement(MemoryRouter, { initialEntries: ['/dashboard/workspaces?invitation=1'] }, createElement(Harness)))));
  const find = predicate => findElement(tree, node => node.props && predicate(node.props, node.type))?.props;
  find.cache = cache;
  find.refresh = () => cache.invalidateQueries({ queryKey: ['account', 'reader', 'organization', 'school', 'invitations'] });
  return find;
}

async function submitInvitation(t, invitationRequest, list) {
  const find = await screen(t, 'en', OrganizationInvitations, invitationRequest, list);
  const email = find(props => props.id === 'organization-invite-email');
  await act(async () => email.onChange({ target: { value: 'member@example.invalid' } }));
  await act(async () => find(props => props.onSubmit).onSubmit({ preventDefault() {} }));
  return find;
}

// Wait for batched query notifications as well as the response.
async function settle(check) {
  for (let i = 0; i < 100 && !check(); i++) await act(async () => { await delay(5); });
  assert.ok(check());
}

test('loss of invitation access clears a confirmed code, including after a successful refresh', async t => {
  let issued = false;
  const find = await submitInvitation(t, url => {
    if (url.endsWith('/issue')) {
      issued = true;
      return Response.json({ invitationId: 'i1', token: 'T'.repeat(43), expiresAt: invitation().expiresAt });
    }
    return Response.json({ invitationId: 'i1' });
  }, page => issued ? Response.json({}, { status: 403 }) : Response.json(page));
  const code = () => find(props => props.id === 'organization-invite-code');
  await settle(() => find(props => props.children === 'Review invitation requirements'));
  assert.equal(code(), undefined);
  issued = false;
  await act(async () => { await find(props => props.children === 'Refresh invitations').onClick(); });
  await settle(() => find(props => props.id === 'organization-invite-email'));
  assert.equal(code(), undefined);
  assert.equal(find(props => props.id === 'organization-invite-email').value, '');
});

test('a denied withdrawal removes the address and dialog until invitations are checked again', async t => {
  const row = { id: 'i1', email: 'member@example.invalid', role: 'MEMBER', expiresAt: invitation().expiresAt };
  const find = await screen(t, 'en', OrganizationInvitations, () => Response.json({}, { status: 401 }),
    page => Response.json({ ...page, entries: [row] }));
  await act(async () => { await find.refresh(); });
  await settle(() => find(props => props.children === 'Withdraw invitation'));
  await act(async () => find(props => props.children === 'Withdraw invitation').onClick());
  await act(async () => find(props => props.children === 'Confirm withdrawal').onClick());
  await settle(() => find(props => props.children === 'Review invitation requirements'));
  assert.equal(find(props => props.children === 'Confirm withdrawal'), undefined);
  assert.equal(find(props => props.children === row.email), undefined);
});

for (const outcome of ['gone', 'replaced', 'partial']) {
  test('a lost withdrawal check reconciles a ' + outcome + ' list without repeating the revoke', async t => {
    const row = invitation(), calls = [];
    const find = await screen(t, 'en', OrganizationInvitations, (url, options) => {
      const action = url.split('/').at(-1);
      calls.push(action);
      if (action === 'revoke') {
        assert.equal(JSON.parse(options.body).invitationId, row.id);
        return Response.json({ invitationId: row.id, status: 'revoked', revokedAt: new Date().toISOString() });
      }
      return calls.length === 2 ? Response.json({}, { status: 503 }) : Response.json({ invitationId: null });
    }, page => {
      if (!calls.length) return Response.json({ ...page, entries: [row] });
      const entries = outcome === 'replaced' ? [{ ...row, id: 'i2' }] : [];
      return Response.json({ ...page, entries, next: outcome === 'gone' ? null : 'more' });
    });
    await act(async () => { await find.refresh(); });
    const button = label => find(props => props.children === label);
    await settle(() => button('Withdraw invitation'));
    await act(async () => button('Withdraw invitation').onClick());
    const confirm = button('Confirm withdrawal').onClick;
    await act(async () => confirm());
    assert.equal(button('Confirm withdrawal'), undefined);
    if (outcome === 'partial') {
      assert.ok(find(props => props.role === 'alert'));
      assert.equal(button('Invitation withdrawn.'), undefined);
      const retry = button('Retry confirmation').onClick;
      await act(async () => retry());
      assert.ok(button('Invitation withdrawn.'));
      await act(async () => retry());
    }
    assert.equal(button('Retry confirmation'), undefined);
    assert.equal(find(props => props.role === 'alert'), undefined);
    await act(async () => confirm());
    assert.deepEqual(calls, outcome === 'partial' ? ['revoke', 'pending', 'pending'] : ['revoke', 'pending']);
  });
}

test('a cancelled or superseded withdrawal cannot be confirmed by an old callback', async t => {
  let entries = [invitation()], writes = 0;
  const find = await screen(t, 'en', OrganizationInvitations, () => {
    writes++;
    return Response.json({}, { status: 503 });
  }, page => Response.json({ ...page, entries }));
  await act(async () => { await find.refresh(); });
  const button = label => find(props => props.children === label);
  await settle(() => button('Withdraw invitation'));
  await act(async () => button('Withdraw invitation').onClick());
  const cancelled = button('Confirm withdrawal').onClick;
  await act(async () => button('Cancel').onClick());
  await act(async () => button('Withdraw invitation').onClick());
  const superseded = button('Confirm withdrawal').onClick;
  await act(async () => cancelled());
  assert.equal(writes, 0);
  entries = [{ ...entries[0], id: 'i2' }];
  await act(async () => { await find.refresh(); });
  assert.equal(button('Confirm withdrawal'), undefined);
  await act(async () => superseded());
  assert.equal(writes, 0);
});

test('refresh on a denied second page checks the first page on the first click', async t => {
  let reads = 0;
  const find = await screen(t, 'en', OrganizationInvitations, () => Response.json({}, { status: 401 }), (page, url) => {
    reads++;
    const after = new URL(url, 'https://example.invalid').searchParams.get('after');
    const row = { id: 'i1', email: 'member@example.invalid', role: 'MEMBER', expiresAt: invitation().expiresAt };
    return Response.json({ ...page, after, entries: after ? [row] : [], next: after ? null : 'cursor' });
  });
  await act(async () => { await find.refresh(); });
  await settle(() => find(props => props.children === 'Next page'));
  await act(async () => find(props => props.children === 'Next page').onClick());
  await settle(() => find(props => props.children === 'Withdraw invitation'));
  await act(async () => find(props => props.children === 'Withdraw invitation').onClick());
  await act(async () => find(props => props.children === 'Confirm withdrawal').onClick());
  await settle(() => find(props => props.children === 'Refresh invitations'));
  const beforeRefresh = reads;
  await act(async () => { await find(props => props.children === 'Refresh invitations').onClick(); });
  await settle(() => find(props => props.id === 'organization-invite-email'));
  assert.equal(reads, beforeRefresh + 1);
});

test('a late confirmation cannot restore a code after a denied background read', async t => {
  const pending = Promise.withResolvers();
  let confirming, blocked = false;
  const find = await submitInvitation(t, (url, options) => {
    if (url.endsWith('/issue')) {
      return Response.json({ invitationId: 'i1', token: 'T'.repeat(43), expiresAt: invitation().expiresAt });
    }
    confirming = options.signal;
    return pending.promise;
  }, page => blocked ? Response.json({}, { status: 403 }) : Response.json(page));
  await settle(() => confirming);
  const key = workspaceId => ['account', 'reader', 'organization', workspaceId, 'invitations', 'other-page'];
  find.cache.setQueryData(key('school'), { entries: ['private'] });
  find.cache.setQueryData(key('separate'), { entries: ['other'] });
  await act(async () => {
    blocked = true;
    await find.refresh();
    blocked = false;
    pending.resolve(Response.json({ invitationId: 'i1' }));
  });
  await settle(() => confirming.aborted);
  assert.equal(find.cache.getQueryData(key('school')), null);
  assert.deepEqual(find.cache.getQueryData(key('separate')), { entries: ['other'] });
  await act(async () => { await find.refresh(); });
  await settle(() => find(props => props.id === 'organization-invite-email'));
  assert.equal(find(props => props.id === 'organization-invite-code'), undefined);
  assert.equal(find(props => props.children === 'Retry confirmation'), undefined);
  assert.equal(find(props => props.id === 'organization-invite-email').disabled, false);
});

test('only a coded conflict on issue identifies a duplicate invitation', async t => {
  const find = await submitInvitation(t, url => {
    assert.equal(url, '/api/account/invitations/issue');
    return Response.json({ code: 'conflict', message: 'Server detail' }, { status: 409 });
  });
  assert.match(find(props => props.role === 'alert').children, /already has a pending invitation/i);
  assert.equal(find(props => props.id === 'organization-invite-code'), undefined);
});

test('an account conflict while issuing prompts a check of the signed-in account', async t => {
  const find = await submitInvitation(t, () => Response.json({ statusCode: 409, message: 'Server detail' }, { status: 409 }));
  const alert = find(props => props.role === 'alert').children;
  assert.match(alert, /account/i);
  assert.doesNotMatch(alert, /already has a pending invitation|Server detail/i);
  assert.equal(find(props => props.id === 'organization-invite-code'), undefined);
});

test('a late conflict from a previous account cannot disclose its pending invitation', async () => {
  let uid = 'reader';
  const client = organizationInvitations(uid, 'school', () => uid, async () => {
    uid = 'other';
    throw Object.assign(new Error('Server detail'), { status: 409, code: 'conflict' });
  });
  await assert.rejects(client.issue('member@example.invalid', 'MEMBER'),
    error => error.status === 409 && error.code !== 'conflict' && /account changed/i.test(error.message));
});

test('switching accounts blocks a late issue receipt and the next send from the old screen', async () => {
  let uid = 'reader', requests = 0;
  const client = organizationInvitations(uid, 'school', () => uid, async () => {
    requests++;
    uid = 'other';
    return { invitationId: 'i1', token: 'T'.repeat(43), expiresAt: invitation().expiresAt };
  });
  await assert.rejects(client.issue('member@example.invalid', 'MEMBER'), /account changed/i);
  await assert.rejects(client.issue('member@example.invalid', 'MEMBER'), /account changed/i);
  assert.equal(requests, 1);
});

function invitation(validFor = 60000) {
  return { id: 'i1', email: 'member@example.invalid', role: 'MEMBER', expiresAt: new Date(Date.now() + validFor).toISOString() };
}

for (const reason of ['gone', 'replaced']) {
  test('a refreshed list retires a ' + reason + ' invitation without issuing another', async t => {
    const row = invitation();
    let entries = [row], next = null, writes = 0;
    const find = await submitInvitation(t, url => {
      if (url.endsWith('/issue')) {
        writes++;
        return Response.json({ invitationId: row.id, token: 'T'.repeat(43), expiresAt: row.expiresAt });
      }
      return Response.json({ invitationId: row.id });
    }, page => Response.json({ ...page, entries, next }));
    const code = () => find(props => props.id === 'organization-invite-code');
    await settle(code);
    entries = [];
    next = 'more';
    await act(async () => { await find.refresh(); });
    assert.ok(code(), 'absence on an incomplete page is inconclusive');
    if (reason === 'replaced') entries = [{ ...row, id: 'i2' }];
    else next = null;
    await act(async () => { await find.refresh(); });
    assert.equal(code(), undefined);
    assert.equal(find(props => props.id === 'organization-invite-email').disabled, false);
    assert.ok(find(props => props.children === 'This invitation is no longer active.'));
    assert.equal(writes, 1);
  });
}

for (const delayed of [false, true]) {
  test('expiry retires the invitation ' + (delayed ? 'before delayed confirmation' : 'without a refresh'), async t => {
    const read = Promise.withResolvers();
    const row = invitation();
    const find = await submitInvitation(t, url => {
      if (url.endsWith('/issue')) return Response.json({ invitationId: row.id, token: 'T'.repeat(43), expiresAt: row.expiresAt });
      return delayed ? read.promise : Response.json({ invitationId: row.id });
    }, page => Response.json({ ...page, entries: [row] }));
    if (!delayed) await settle(() => find(props => props.id === 'organization-invite-code'));
    try {
      t.mock.method(Date, 'now', () => Date.parse(row.expiresAt));
      await act(async () => { window.dispatchEvent(new Event('focus')); });
      await settle(() => find(props => props.children === 'This invitation is no longer active.'));
    } finally {
      await act(async () => read.resolve(Response.json({ invitationId: row.id })));
    }
    assert.equal(find(props => props.id === 'organization-invite-code'), undefined);
    assert.equal(find(props => props.id === 'organization-invite-email').disabled, false);
    assert.equal(find(props => props.children === row.email), undefined);
  });
}

test('a conflict during confirmation keeps the code hidden and retries only the pending read', async t => {
  const row = invitation();
  const calls = [];
  const token = 'T'.repeat(43);
  const find = await submitInvitation(t, url => {
    calls.push(url);
    if (url === '/api/account/invitations/issue') {
      return Response.json({ invitationId: 'i1', token, expiresAt: row.expiresAt }, { status: 201 });
    }
    return calls.length === 2 ? Response.json({ code: 'conflict' }, { status: 409 }) : Response.json({ invitationId: 'i1' });
  }, page => Response.json({ ...page, entries: [row] }));
  assert.match(find(props => props.role === 'alert').children, /could not be confirmed/i);
  assert.equal(find(props => props.id === 'organization-invite-code'), undefined);
  await act(async () => find(props => props.children === 'Retry confirmation').onClick());
  assert.equal(find(props => props.role === 'alert'), undefined);
  assert.equal(find(props => props.id === 'organization-invite-code').value, token);
  assert.deepEqual(calls, ['/api/account/invitations/issue', '/api/account/invitations/pending', '/api/account/invitations/pending']);
});

for (const [locale, script] of [['hi', /\p{Script=Devanagari}/u], ['bn', /\p{Script=Bengali}/u]]) {
  test(locale + ' localizes invitation recovery and acknowledgement messages', () => {
    assert.match(organizationCopy(locale, 'Review invitation requirements'), script);
    assert.match(organizationCopy(locale, 'This invitation is no longer active.'), script);
    assert.match(organizationCopy(locale, 'Check your signed-in account and reload the page before trying again.'), script);
    for (const key of [
      'Your verification request could not be confirmed. Check again.',
      'Privacy acknowledgement saved to your account.',
      'Invitation requirements changed. Review the current requirements.',
      'Privacy acknowledgement could not be confirmed. Try again to check.',
    ]) assert.match(connectedSurfaceCopy(locale)(key), script, key);
  });

  test(locale + ' translates invitation review controls and preserves the supplied policy details', () => {
    const translate = connectedSurfaceCopy(locale);
    const t = (key, values) => {
      const text = translate(key, values);
      assert.match(text, script, key);
      return text;
    };
    const render = access => renderToStaticMarkup(createElement(WorkspaceInvitationReview, { access, t }));
    render({ state: 'verify_email' });
    render({ state: 'age_review_required' });
    assert.match(render({ state: 'age_review_required', reference: 'check-123' }), /check-123/);
    const dataClasses = ['auth_device', 'learning_text', 'source_files', 'billing_audit', 'model_artifacts',
      'admission_proof', 'voice_transcript', 'offline_pack', 'pilot_feedback'];
    const retention = [{ mode: 'owner_controlled' }, { mode: 'ephemeral', days: 0 },
      { mode: 'bounded_days', days: 37 }, { mode: 'legal_hold', authorityRef: 'hold-ref' }];
    const classes = dataClasses.map((dataClass, index) => ({
      dataClass, access: ['owner', 'operator', 'service'][index % 3], purpose: 'Provided purpose',
      permittedFields: ['fieldName'], retention: { ...retention[index % 4], rationale: 'Provided rationale' },
    }));
    const markup = render({ state: 'policy_review_required', policy: {
      policyVersion: 'policy-v4', admission: { minimumSelfServeAge: 18 }, classes,
    } });
    for (const value of ['policy-v4', '18', '37', 'hold-ref', 'Provided purpose', 'Provided rationale', 'fieldName']) {
      assert.ok(markup.includes(value), value);
    }
  });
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
