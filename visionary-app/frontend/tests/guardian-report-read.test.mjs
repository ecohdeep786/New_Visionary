import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadGuardianPage } from '../src/services/guardianClient.js';

test('closing a link between report reads clears the earlier child details from the page', async () => {
  const linkId = 'shared-link';
  const other = { id: 'another-link', state: 'active', learnerName: 'Another learner' };
  const closed = { id: linkId, state: 'closed', learnerName: null, guardianName: null, period: null };
  const client = {
    children: async () => ({
      items: [{ id: linkId, state: 'active', learnerName: 'Previously shared learner' }, other],
      position: { linkId, snapshotId: 'previous-snapshot', questionId: 'previous-answer' },
    }),
    reports: async id => {
      assert.equal(id, linkId);
      return { link: closed, report: null, periods: [], questions: [], position: null };
    },
    question: () => assert.fail('A closed report cannot read an earlier question.'),
  };

  const result = await loadGuardianPage(client, 'reports',
    { child: linkId, period: 'previous-snapshot', question: 'previous-answer' }, { identity: 'parent' });
  assert.deepEqual(result.list.items, [closed, other]);
  assert.equal(result.list.position, null);
  assert.equal(result.report.report, null);
  assert.equal(result.question, null);
});
