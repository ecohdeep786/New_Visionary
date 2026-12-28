import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { screenRoot } from './helpers/reactScreen.mjs';
import { useClassroomPages } from '../src/hooks/useClassroomPages.js';

for (const field of ['assignments', 'items']) {
  test('refreshing ' + field + ' replaces earlier pages and ignores late responses from a previous read', async t => {
    const root = screenRoot(t);
    const page = (title, nextAfter) => ({ [field]: [{ assignmentId: title, title }], nextAfter });
    const first = page('First', '1');
    const requests = [];
    const read = (id, cursor, signal) => {
      const call = { ...Promise.withResolvers(), id, cursor, signal };
      requests.push(call);
      return call.promise;
    };
    const client = field === 'assignments' ? { detail: read } : { classLibrary: read };
    let displayed;
    function Rows({ initial }) {
      displayed = useClassroomPages(initial, 'class', client, field);
      return null;
    }
    const render = initial => act(async () => root.render(h(Rows, { initial })));
    const names = () => displayed.items.map(item => item.title);
    await render(first);
    assert.deepEqual(names(), ['First']);
    await act(async () => { void displayed.more(); void displayed.more(); });
    assert.equal(requests.length, 1);
    await act(async () => requests[0].resolve(page('Now hidden', '2')));
    assert.deepEqual(names(), ['First', 'Now hidden']);
    await act(async () => { void displayed.more(); });
    await render(page('New first', 'restart'));
    assert.equal(requests[1].signal.aborted, true);
    assert.equal(requests[2].cursor, 'restart');
    assert.deepEqual(names(), ['New first']);
    await act(async () => {
      requests[2].resolve(page('Still visible', '3'));
      requests[1].resolve(page('No longer authorized', null));
    });
    assert.deepEqual(names(), ['New first', 'Still visible']);
    assert.equal(displayed.after, '3');
    await render(page('First only', '4'));
    await act(async () => requests[3].reject(Object.assign(Error('Removed'), { status: 404 })));
    assert.deepEqual(names(), ['First only']);
    assert.equal(displayed.after, '4');
    assert.ok(displayed.action.notice);
    await render(page('Only item', null));
    assert.deepEqual(names(), ['Only item']);
    assert.equal(displayed.after, null);
    assert.equal(requests.length, 4);
  });
}
