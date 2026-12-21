import test from 'node:test';
import assert from 'node:assert/strict';
import { collectThread, parseMessageMarkup, sortConversations, threadReplyCount, wrapMessageSelection } from '../src/lib/messageFormat.js';

test('message markup parses bold, italic, code and strike tokens while preserving plain text and newlines', () => {
  const tokens = parseMessageMarkup('Hello **bold** and _italic_ with `code` and ~~old~~\nNext line');
  assert.deepEqual(tokens, [
    { type: 'text', text: 'Hello ' }, { type: 'bold', text: 'bold' }, { type: 'text', text: ' and ' },
    { type: 'italic', text: 'italic' }, { type: 'text', text: ' with ' }, { type: 'code', text: 'code' },
    { type: 'text', text: ' and ' }, { type: 'strike', text: 'old' }, { type: 'text', text: '\nNext line' },
  ]);
  assert.deepEqual(parseMessageMarkup('**unclosed and `open'), [{ type: 'text', text: '**unclosed and `open' }]);
  assert.deepEqual(parseMessageMarkup(''), []);
  assert.deepEqual(parseMessageMarkup(null), []);
  assert.deepEqual(parseMessageMarkup('plain text'), [{ type: 'text', text: 'plain text' }]);
  assert.deepEqual(parseMessageMarkup('**a** **b**'), [{ type: 'bold', text: 'a' }, { type: 'text', text: ' ' }, { type: 'bold', text: 'b' }]);
});

test('composer selection wrapping adds, unwraps and inserts markers with correct caret ranges', () => {
  assert.deepEqual(wrapMessageSelection('hello world', 0, 5, '**'), { text: '**hello** world', selectionStart: 2, selectionEnd: 7 });
  assert.deepEqual(wrapMessageSelection('hi', 2, 2, '`'), { text: 'hi``', selectionStart: 3, selectionEnd: 3 });
  assert.deepEqual(wrapMessageSelection('**hello** world', 2, 7, '**'), { text: 'hello world', selectionStart: 0, selectionEnd: 5 });
  assert.deepEqual(wrapMessageSelection('**hello** world', 0, 9, '**'), { text: 'hello world', selectionStart: 0, selectionEnd: 5 });
  assert.deepEqual(wrapMessageSelection('one two', 4, 7, '_'), { text: 'one _two_', selectionStart: 5, selectionEnd: 8 });
  assert.deepEqual(wrapMessageSelection('abc', 10, 20, '~~'), { text: 'abc~~~~', selectionStart: 5, selectionEnd: 5 });
  assert.deepEqual(wrapMessageSelection('abc', -5, 2, '**'), { text: '**ab**c', selectionStart: 2, selectionEnd: 4 });
});

test('threads collect the root plus nested replies in order and ignore unrelated messages', () => {
  const messages = [
    { id: 'root', body: 'Root' },
    { id: 'other', body: 'Other', replyToId: null },
    { id: 'r1', body: 'First reply', replyToId: 'root' },
    { id: 'nested', body: 'Nested reply', replyToId: 'r1' },
    { id: 'r2', body: 'Second reply', replyToId: 'root' },
    { id: 'orphan', body: 'Orphan', replyToId: 'missing' },
  ];
  const thread = collectThread(messages, 'root');
  assert.equal(thread.root.id, 'root');
  assert.deepEqual(thread.replies.map(row => row.id), ['r1', 'nested', 'r2']);
  assert.equal(threadReplyCount(messages, 'root'), 3);
  assert.deepEqual(collectThread(messages, 'missing'), { root: null, replies: [] });
  assert.equal(threadReplyCount([], 'root'), 0);
});

test('starred conversations sort first without disturbing relative order', () => {
  const sorted = sortConversations([{ id: 'a' }, { id: 'b', starred: true }, { id: 'c' }, { id: 'd', starred: true }]);
  assert.deepEqual(sorted.map(row => row.id), ['b', 'd', 'a', 'c']);
  assert.deepEqual(sortConversations(null), []);
});
