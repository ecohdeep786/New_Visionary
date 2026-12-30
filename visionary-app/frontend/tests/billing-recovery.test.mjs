import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement as h } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { screenRoot, screenServer, findElement } from './helpers/reactScreen.mjs';
import { createBillingClient, openRazorpay } from '../src/services/billingClient.js';

test('a disabled catalog preserves the confirmed plan and payer receipts without enabling checkout', async t => {
  const server = await screenServer({
    'lib/AuthContext.jsx': 'const checkUserAuth=()=>{};export const useAuth=()=>({account:{id:"qa"},checkUserAuth});',
    'hooks/ConnectedWorkspaceProvider.jsx': 'export const useConnectedWorkspace=()=>({});',
    'api/firebase/authAdapter.js': 'export const firebaseAuth={currentProfile:()=>({id:"qa"})};',
    'services/billingClient.js': 'export const createBillingClient=()=>window.billing;export const loadRazorpay=null,openRazorpay=null;',
    'components/dashboard/ReadRecovery.jsx': 'export default ()=>null;',
    'components/dashboard/BillingInvoice.jsx': 'export default ()=>null;',
    'components/dashboard/SavedSectionNavigation.jsx': 'export default ()=>null;',
  });
  t.after(() => server.close());
  const { default: Billing } = await server.ssrLoadModule('/src/components/dashboard/ConnectedBilling.jsx');
  const { default: Badge } = await server.ssrLoadModule('/src/components/dashboard/ConnectedPlanBadge.jsx');
  const root = screenRoot(t);
  globalThis.document = new EventTarget();
  t.after(() => { delete globalThis.document; });
  const saved = { uid: 'qa', plan: 'start', revision: 1, mode: 'test', family: {}, invoices: [] };
  const down = async () => { throw Object.assign(Error('Test billing is not configured. Please retry later.'), { status: 503 }); };
  let tree, badge, n = 0;
  function Capture() {
    tree = Billing({ profile: { id: 'qa' } });
    badge = Badge({});
    return null;
  }
  async function load(account, catalog = down) {
    window.billing = { account, catalog };
    await act(async () => root.render(h(MemoryRouter, { key: ++n, initialEntries: ['/?plan=family'] }, h(Capture))));
    assert.ok(!findElement(tree, el => el?.props?.open || el?.props?.id === 'plan-compare'));
    return findElement(tree, el => el?.props?.id === 'plan-current');
  }
  const current = await load(async () => saved);
  assert.ok(current);
  assert.ok(findElement(current, el => el?.props?.children === 'Start (Free)'));
  assert.ok(!findElement(current, el => el?.type === 'button'));
  const invoice = { id: 'inv_QA109', uid: 'qa', mode: 'test', billingAccountId: 'qa', number: 'TEST-QA-109',
    paidAt: '2026-12-01T12:00:00Z', status: 'paid', amount: 100, plan: 'personal' };
  const payer = async () => ({ ...saved, invoices: [invoice] });
  const view = () => findElement(tree, el => el?.type === 'button' && el.props.children === 'View invoice');
  const dialog = () => findElement(tree, el => el?.props?.receipt);
  const open = () => act(async () => { await view().props.onClick({ currentTarget: {} }); });
  const undated = { ...invoice, issuedAt: invoice.paidAt, paidAt: null };
  for (const catalog of [down, async () => ({ mode: 'test', plans: [] })]) {
    window.billing = { account: async () => ({ ...saved, invoices: [undated] }), catalog, invoice: async () => undated };
    await act(async () => root.render(h(MemoryRouter, { key: ++n }, h(Capture))));
    assert.ok(view());
    await open();
    assert.equal(dialog().props.receipt, undated);
    await act(async () => dialog().props.onClose());
  }
  await load(async () => ({ ...saved, invoices: [{ ...invoice, paidAt: 'invalid' }] }));
  assert.ok(!view());
  await load(payer);
  assert.ok(view());
  const pending = Promise.withResolvers();
  window.billing.invoice = async id => { assert.equal(id, invoice.id); return pending.promise; };
  await act(async () => { void view().props.onClick({ currentTarget: {} }); });
  assert.ok(view().props.disabled);
  assert.ok(findElement(tree, el => el?.props?.id === 'plan-current'));
  assert.ok(!findElement(tree, el => el?.props?.id === 'plan-compare'));
  await act(async () => { pending.resolve(invoice); });
  assert.equal(dialog().props.receipt, invoice);
  await act(async () => dialog().props.onClose());
  for (const bad of [{ uid: 'other' }, { billingAccountId: 'other' }, { id: 'inv_other' }, { mode: 'live' }]) {
    await load(payer);
    window.billing.invoice = async () => ({ ...invoice, ...bad });
    await open();
    assert.ok(!dialog() && !view());
    await load(async () => ({ ...saved, invoices: [{ ...invoice, ...bad }] }));
    if (!bad.id) assert.ok(!view());
  }
  await load(payer, async () => { throw Object.assign(Error('Temporary outage'), { status: 503 }); });
  assert.ok(!view());
  await load(payer);
  window.billing.invoice = async () => { throw Object.assign(Error(), { status: 403 }); };
  await open();
  assert.ok(!view() && !dialog());
  await load(async () => saved);
  document.visibilityState = 'visible';
  window.billing.account = async () => { throw Object.assign(Error(), { status: 403 }); };
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  assert.ok(!findElement(tree, el => el?.props?.id === 'plan-current'));
  let uid = saved.uid;
  const client = createBillingClient({ getAccountId: () => saved.uid, request: async () => ({ ...saved, uid }) });
  assert.ok(await load(client.account));
  uid = 'another';
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  assert.ok(!findElement(tree, el => el?.props?.id === 'plan-current'), 'stale plan after identity mismatch');
  for (const bad of [{ uid: 'other' }, { mode: 'live' }, { mode: null }, { plan: 'toString' }]) {
    assert.ok(!await load(async () => ({ ...saved, ...bad })));
  }
  assert.ok(!await load(async () => { throw Object.assign(Error(), { status: 401 }); }));
  assert.ok(!await load(async () => saved, async () => ({ mode: 'live', plans: [] })));
  await load(async () => ({ ...saved, plan: 'personal', mode: 'live' }));
  assert.equal(badge.props.children, 'Personal');
  await load(async () => ({ ...saved, plan: 'personal' }));
  assert.match(badge.props.children, /Personal.*Test billing/);
  window.billing = { account: async () => saved, catalog: async () => ({ mode: 'test', plans: [] }) };
  await act(async () => root.render(h(MemoryRouter, { key: ++n }, h(Capture))));
  assert.ok(findElement(tree, el => el?.props?.id === 'plan-compare'));
  assert.ok(findElement(tree, el => el?.props?.id === 'plan-current'));
});

test('provider checkout requires the reviewed mode and matching key before opening', async t => {
  let shown;
  globalThis.window = { Razorpay: class {
    constructor(options) { this.options = options; }
    on() {}
    open() { shown = this.options.description; this.options.modal.ondismiss(); }
  } };
  t.after(() => { delete globalThis.window; });
  const open = (mode, expected, keyMode) => openRazorpay({
    mode, keyId: 'rzp_' + keyMode + '_sample', offer: { name: 'Family', interval: 'annual' },
  }, { profile: {}, mode: expected, beforeOpen() {}, onReady() {} });
  await open('live', 'live', 'live');
  assert.equal(shown, 'Family · Yearly');
  await open('test', 'test', 'test');
  assert.match(shown, /Test mode/);
  shown = null;
  for (const modes of [['test', 'live', 'test'], ['live', 'test', 'live'], ['live', 'live', 'test'], ['invalid', 'invalid', 'invalid']]) {
    await assert.rejects(open(...modes));
    assert.equal(shown, null);
  }
});
