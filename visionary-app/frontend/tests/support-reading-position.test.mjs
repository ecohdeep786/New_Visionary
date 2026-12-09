import assert from 'node:assert/strict';
import test from 'node:test';
import { casesSelection, loadSupportPage } from '../src/services/accountUpdatesClient.js';

const caseId = 'eede52a2-aca0-4f30-885a-25689fc7e10a';
const anchor = { sequence: 5, through: 20, offsetRatio: 0.4 };
const workspaceId = 'personal';

function supportThread(savedAnchor = anchor) {
  const calls = [];
  return {
    calls,
    async cases() {
      return { selected: caseId, after: null,
        saved: { revision: 1, position: { caseId, after: null, before: null, scrollTop: 1200, ...(savedAnchor && { anchor: savedAnchor }) } } };
    },
    async thread(selected, before) {
      assert.equal(selected, caseId);
      calls.push(before);
      const first = before === 21 ? 1 : 9;
      return { before, items: Array.from({ length: 20 }, (_, index) => ({ sequence: first + index })) };
    },
  };
}

test('Support reopens the saved message page when replies move it out of the latest page', async () => {
  const client = supportThread();
  const page = await loadSupportPage(client, workspaceId, casesSelection(new URLSearchParams()));
  assert.deepEqual(client.calls, [null, 21]);
  assert.equal(page.thread.before, 21);
  assert.deepEqual(page.anchor, anchor);
  const reopened = await loadSupportPage(client, workspaceId, casesSelection(new URLSearchParams({ case: caseId, before: 21 })));
  assert.deepEqual(reopened.anchor, anchor);
});

test('Explicit latest and old pixel-only records retain their existing pages', async () => {
  const client = supportThread();
  const latest = await loadSupportPage(client, workspaceId, casesSelection(new URLSearchParams({ case: caseId, before: 'latest' })));
  assert.deepEqual(client.calls, [null]);
  assert.equal(latest.anchor, undefined);
  const oldClient = supportThread(null);
  const old = await loadSupportPage(oldClient, workspaceId, casesSelection(new URLSearchParams()));
  assert.deepEqual(oldClient.calls, [null]);
  assert.equal(old.cases.saved.position.scrollTop, 1200);
});
