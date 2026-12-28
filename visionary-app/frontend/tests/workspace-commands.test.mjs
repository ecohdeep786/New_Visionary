import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldOpenWorkspaceSearch } from '../src/lib/workspaceCommands.js';

const rootWithoutOverlay = { querySelectorAll: () => [] };
const shortcut = (overrides = {}) => ({ key: 'k', ctrlKey: true, ...overrides });
const overlay = ({ role = 'dialog', state = 'open', modal = false, hidden = false, ariaHidden = false, inert = false, display = 'block', visibility = 'visible' } = {}) => {
  const attributes = new Map([
    ['role', role],
    ['data-state', state],
    ...(modal ? [['aria-modal', 'true']] : []),
    ...(ariaHidden ? [['aria-hidden', 'true']] : []),
    ...(inert ? [['inert', '']] : []),
  ]);
  return {
    hidden,
    getAttribute: name => attributes.get(name) ?? null,
    hasAttribute: name => attributes.has(name),
    ownerDocument: { defaultView: { getComputedStyle: () => ({ display, visibility }) } },
  };
};
const rootWith = (element, inspect = () => {}) => ({ querySelectorAll: selector => { inspect(selector); return [element]; } });

test('the workspace search command accepts only an unmodified primary shortcut', () => {
  assert.equal(shouldOpenWorkspaceSearch(shortcut(), rootWithoutOverlay), true);
  assert.equal(shouldOpenWorkspaceSearch(shortcut({ ctrlKey: false, metaKey: true }), rootWithoutOverlay), true);
  for (const event of [
    shortcut({ key: 'j' }), shortcut({ ctrlKey: false }), shortcut({ altKey: true }),
    shortcut({ shiftKey: true }), shortcut({ isComposing: true }), shortcut({ defaultPrevented: true }),
  ]) assert.equal(shouldOpenWorkspaceSearch(event, rootWithoutOverlay), false);
});

test('the page finder yields to the native example browser and confirmation dialogs', () => {
  const dialog = overlay({ state: null });
  dialog.hasAttribute = name => name === 'open';
  const root = rootWith(dialog, selector => assert.match(selector, /dialog\[open\]/));
  assert.equal(shouldOpenWorkspaceSearch(shortcut(), root), false);
});

test('the workspace search command yields to every visible open keyboard-owning overlay', () => {
  for (const role of ['dialog', 'alertdialog', 'menu', 'listbox']) {
    let inspected = '';
    const root = rootWith(overlay({ role }), selector => { inspected = selector; });
    assert.equal(shouldOpenWorkspaceSearch(shortcut(), root), false, role);
    assert.match(inspected, /role="dialog"/);
    assert.match(inspected, /role="listbox"/);
  }
  assert.equal(shouldOpenWorkspaceSearch(shortcut(), rootWith(overlay({ state: null, modal: true }))), false);
});

test('closed, hidden, inert or aria-hidden overlays do not suppress the shortcut', () => {
  for (const [index, element] of [
    overlay({ state: 'closed', modal: true }),
    overlay({ hidden: true, modal: true }),
    overlay({ ariaHidden: true, modal: true }),
    overlay({ inert: true, modal: true }),
    overlay({ display: 'none', modal: true }),
    overlay({ visibility: 'hidden', modal: true }),
    overlay({ state: null }),
  ].entries()) assert.equal(shouldOpenWorkspaceSearch(shortcut(), rootWith(element)), true, `closed-overlay case ${index}`);
});

test('the custom workspace listbox exposes its open state to the shortcut guard', () => {
  const view = readFileSync(new URL('../src/components/dashboard/WorkspaceListbox.jsx', import.meta.url), 'utf8');
  assert.match(view, /role="listbox"\s+data-state="open"/);
});
