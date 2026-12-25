import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyMessageFormat, avatarLabel, avatarTone, buildQuotedMessageBody, collectThread, conversationName, conversationPeerEmail,
  conversationPeerProfile, emailDisplayName, filterHomeConversations, formatMessageLink, highlightMessageQuery, insertMention,
  linkPreviewFromText, mentionDisplayLabel, mentionMatches, mentionQueryAt, messageAttachmentList, messageCapabilities, messagePreview,
  messageShortcut, messageTime, parseDrafts, parseMessageInline, parseMessageMarkup, parseSearchQuery, personDisplayName,
  safeAvatarUrl, safeMessageLink, sortConversations, stepConversation, threadReplyCount, threadReplyCounts, threadRootIdOf,
  topLevelMessages, wrapMessageSelection,
} from '../src/lib/messageFormat.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const NEW_COPY_KEYS = read('../artifacts/research/google-workspace-80/messages-copy-keys.txt').split(/\r?\n/).map(row => row.trim()).filter(Boolean);

test('message markup parses Chat inline syntax, legacy spans, links and display-name mention tokens', () => {
  assert.deepEqual(parseMessageMarkup('**bold** _italic_ ~~old~~ `code` [Docs](https://example.com/a) @asha@example.com'), [
    { type: 'bold', text: 'bold' },
    { type: 'text', text: ' ' },
    { type: 'italic', text: 'italic' },
    { type: 'text', text: ' ' },
    { type: 'strike', text: 'old' },
    { type: 'text', text: ' ' },
    { type: 'code', text: 'code' },
    { type: 'text', text: ' ' },
    { type: 'link', text: 'Docs', href: 'https://example.com/a' },
    { type: 'text', text: ' ' },
    { type: 'mention', text: '@asha@example.com' },
  ]);
  assert.deepEqual(parseMessageMarkup('*bold* _italic_ ~old~ __under__'), [
    { type: 'bold', text: 'bold' },
    { type: 'text', text: ' ' },
    { type: 'italic', text: 'italic' },
    { type: 'text', text: ' ' },
    { type: 'strike', text: 'old' },
    { type: 'text', text: ' ' },
    { type: 'underline', text: 'under' },
  ]);
  assert.deepEqual(parseMessageInline('See https://example.com/docs. Next'), [
    { type: 'text', text: 'See ' },
    { type: 'link', text: 'https://example.com/docs', href: 'https://example.com/docs' },
    { type: 'text', text: '. Next' },
  ]);
  assert.deepEqual(parseMessageInline('(https://example.com/a_(b))'), [
    { type: 'text', text: '(' },
    { type: 'link', text: 'https://example.com/a_(b)', href: 'https://example.com/a_(b)' },
    { type: 'text', text: ')' },
  ]);
  assert.deepEqual(parseMessageInline('mail friend@example.com now'), [{ type: 'text', text: 'mail friend@example.com now' }]);
  assert.deepEqual(parseMessageInline('hi @friend@example.com!'), [
    { type: 'text', text: 'hi ' },
    { type: 'mention', text: '@friend@example.com' },
    { type: 'text', text: '!' },
  ]);
  assert.deepEqual(parseMessageMarkup('[bad](javascript:alert(1))'), [{ type: 'text', text: '[bad](javascript:alert(1))' }]);
  assert.equal(safeMessageLink('https://example.com/docs'), 'https://example.com/docs');
  assert.equal(safeMessageLink('http://example.com'), 'http://example.com/');
  assert.equal(safeMessageLink('mailto:friend@example.com'), 'mailto:friend@example.com');
  assert.equal(safeMessageLink('javascript:alert(1)'), '');
  assert.equal(safeMessageLink('data:text/html,hi'), '');
  assert.equal(safeMessageLink('ftp://example.com/file'), '');
  assert.equal(safeMessageLink('mailto:not a link'), '');
  assert.equal(safeMessageLink('https://example.com/' + 'a'.repeat(2000)), '');
});

test('message markup parses fenced code blocks, lists and block quotes while preserving plain paragraphs', () => {
  assert.deepEqual(parseMessageMarkup('- one\n- two\n3. third\n4. fourth\n> first\n> second\n```js\nconst x = 1;\n\nconsole.log(x);\n```'), [
    { type: 'list', ordered: false, items: ['one', 'two'] },
    { type: 'list', ordered: true, start: 3, items: ['third', 'fourth'] },
    { type: 'quote', text: 'first\nsecond' },
    { type: 'codeblock', text: 'const x = 1;\n\nconsole.log(x);', language: 'js' },
  ]);
  assert.deepEqual(parseMessageMarkup('Intro\n```\nunclosed\nblock'), [
    { type: 'text', text: 'Intro' },
    { type: 'codeblock', text: 'unclosed\nblock', language: '' },
  ]);
  assert.deepEqual(parseMessageMarkup('Before\n\n**after**'), [
    { type: 'text', text: 'Before\n\n' },
    { type: 'bold', text: 'after' },
  ]);
  assert.deepEqual(parseMessageMarkup(''), []);
  assert.deepEqual(parseMessageMarkup(null), []);
});

test('format helpers wrap, toggle and insert inline marks, links, block quotes and code blocks', () => {
  assert.deepEqual(applyMessageFormat('hello world', 0, 5, 'bold'), { text: '**hello** world', selectionStart: 2, selectionEnd: 7 });
  assert.deepEqual(applyMessageFormat('**hello** world', 0, 9, 'bold'), { text: 'hello world', selectionStart: 0, selectionEnd: 5 });
  assert.equal(applyMessageFormat('old', 0, 3, 'strike').text, '~~old~~');
  assert.equal(applyMessageFormat('code', 0, 4, 'code').text, '`code`');
  assert.equal(applyMessageFormat('word', 0, 4, 'italic').text, '_word_');
  assert.equal(applyMessageFormat('word', 0, 4, 'underline').text, '__word__');
  assert.deepEqual(wrapMessageSelection('hi', 2, 2, '`'), { text: 'hi``', selectionStart: 3, selectionEnd: 3 });

  const fenced = applyMessageFormat('abc', 0, 3, 'codeblock');
  assert.equal(fenced.text, '```\nabc\n```');
  assert.equal(fenced.selectionStart, 4);
  assert.equal(fenced.selectionEnd, 7);
  assert.deepEqual(applyMessageFormat(fenced.text, 0, fenced.text.length, 'codeblock'), { text: 'abc', selectionStart: 0, selectionEnd: 3 });
  const midBlock = applyMessageFormat('before after', 7, 12, 'codeblock');
  assert.equal(midBlock.text, 'before \n```\nafter\n```');

  const bullet = applyMessageFormat('one\ntwo', 0, 7, 'bullet');
  assert.equal(bullet.text, '- one\n- two');
  assert.deepEqual(applyMessageFormat(bullet.text, 0, bullet.text.length, 'bullet'), { text: 'one\ntwo', selectionStart: 0, selectionEnd: 7 });
  assert.equal(applyMessageFormat('- one\n- two', 0, 11, 'number').text, '1. one\n2. two');
  const numbered = applyMessageFormat('one\ntwo', 0, 7, 'number');
  assert.equal(numbered.text, '1. one\n2. two');
  assert.equal(applyMessageFormat('one\ntwo', 4, 7, 'number').text, 'one\n1. two');
  assert.equal(applyMessageFormat(numbered.text, 0, numbered.text.length, 'number').text, 'one\ntwo');
  const quote = applyMessageFormat('one\ntwo', 0, 7, 'quote');
  assert.equal(quote.text, '> one\n> two');
  assert.equal(applyMessageFormat(quote.text, 0, quote.text.length, 'quote').text, 'one\ntwo');
  const emptyBullet = applyMessageFormat('', 0, 0, 'bullet');
  assert.equal(emptyBullet.text, '- ');
  assert.equal(emptyBullet.selectionEnd, 2);
  assert.deepEqual(applyMessageFormat('abc', 0, 3, 'unknown'), { text: 'abc', selectionStart: 0, selectionEnd: 3 });
});

test('link insertion validates schemes, labels and caret placement', () => {
  const linked = formatMessageLink('see docs', 4, 8, 'https://example.com/docs', 'Docs');
  assert.equal(linked.text, 'see [Docs](https://example.com/docs)');
  assert.equal(linked.error, '');
  assert.equal(linked.selectionStart, linked.text.length);
  assert.equal(linked.selectionEnd, linked.text.length);
  assert.equal(formatMessageLink('see docs', 4, 8, 'https://example.com/docs').text, 'see [docs](https://example.com/docs)');
  assert.equal(formatMessageLink('', 0, 0, 'https://example.com/docs').text, '[https://example.com/docs](https://example.com/docs)');
  assert.equal(formatMessageLink('', 0, 0, 'mailto:friend@example.com', 'Mail').text, '[Mail](mailto:friend@example.com)');
  const invalid = formatMessageLink('abc', 1, 2, 'javascript:alert(1)', 'Bad');
  assert.deepEqual(invalid, { text: 'abc', selectionStart: 1, selectionEnd: 2, error: 'invalid_link' });
  assert.equal(formatMessageLink('abc', 0, 0, '', 'Empty').error, 'invalid_link');
  assert.equal(formatMessageLink('abc', 0, 0, 'https://example.com', '[x]\ny').text, '[x y](https://example.com/)abc');
});

test('identity, previews, mentions, quotes and recency ordering derive from real conversation data', () => {
  assert.equal(emailDisplayName('asha.rao@example.com'), 'Asha Rao');
  assert.equal(emailDisplayName('me+lab@example.com'), 'Me Lab');
  assert.equal(emailDisplayName('', 'Member'), 'Member');
  assert.equal(avatarLabel('Asha Rao'), 'AR');
  assert.equal(avatarLabel('teacher'), 'TE');
  assert.equal(avatarLabel('  '), '?');
  const tone = avatarTone('asha.rao@example.com');
  assert.ok(Number.isInteger(tone) && tone >= 0 && tone < 6);
  assert.equal(tone, avatarTone('asha.rao@example.com'));

  const direct = { kind: 'direct', title: 'asha.rao@example.com', members: [{ uid: 'me', email: 'me@example.com' }, { uid: 'u2', email: 'asha.rao@example.com' }] };
  assert.equal(conversationPeerEmail(direct, 'me'), 'asha.rao@example.com');
  assert.equal(conversationName(direct, 'me', 'Conversation'), 'Asha Rao');
  assert.equal(conversationName({ kind: 'group', title: 'Lab team', members: [] }, 'me', 'Conversation'), 'Lab team');
  assert.equal(conversationName({ kind: 'direct', title: 'friend@example.com' }, 'me', 'Conversation'), 'Friend');
  assert.equal(conversationName(null, 'me', 'Conversation'), 'Conversation');
  assert.equal(conversationPeerEmail({ kind: 'group', title: 'Lab' }, 'me'), '');

  assert.equal(messagePreview('**Hello** [docs](https://example.com) ```code``` world', 60), 'Hello docs [code] world');
  assert.equal(messagePreview('__under__ *bold* ~old~', 60), 'under bold old');
  assert.equal(messagePreview('> **You:** quoted note\n\nreply', 80), 'You: quoted note reply');
  assert.equal(messagePreview('plain\n\n text', 60), 'plain text');
  assert.equal(messagePreview('', 60), '');
  const truncated = messagePreview('a'.repeat(50), 20);
  assert.equal(truncated.length, 20);
  assert.ok(truncated.endsWith('…'));

  assert.equal(mentionDisplayLabel('@asha.rao@example.com', direct.members), '@Asha Rao');
  assert.equal(mentionDisplayLabel('@unknown@example.com', direct.members), '@unknown@example.com');
  assert.equal(buildQuotedMessageBody({ authorName: 'Asha Rao', body: 'A **quoted** note' }, 'Reply'), '> **Asha Rao:** A quoted note\n\nReply');

  const rows = [
    { id: 'a', kind: 'direct', unreadCount: 2, starred: false, updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'b', kind: 'group', unreadCount: 0, starred: true, updatedAt: '2026-12-03T10:00:00Z' },
    { id: 'c', kind: 'direct', unreadCount: 0, starred: true, updatedAt: '2026-12-02T10:00:00Z' },
  ];
  assert.deepEqual(sortConversations(rows).map(row => row.id), ['b', 'c', 'a']);
  assert.deepEqual(filterHomeConversations(rows, { unreadOnly: true }).map(row => row.id), ['a']);
  assert.deepEqual(filterHomeConversations(rows, { threadsOnly: true, threadIds: new Set(['b']) }).map(row => row.id), ['b']);
  assert.equal(stepConversation(rows, 'a', 1), 'b');
  assert.equal(stepConversation(rows, 'c', 1), 'a');
  assert.equal(stepConversation(rows, 'a', -1), 'c');
  assert.equal(stepConversation(rows, 'missing', 1), 'a');
  assert.equal(stepConversation([], 'a', 1), null);
  assert.equal(messageTime('invalid'), '');
});

test('thread reply counts follow nested replies without double counting unrelated messages', () => {
  const messages = [
    { id: 'root', body: 'Root' },
    { id: 'other', body: 'Other', replyToId: null },
    { id: 'r1', body: 'First reply', replyToId: 'root' },
    { id: 'nested', body: 'Nested reply', replyToId: 'r1' },
    { id: 'r2', body: 'Second reply', replyToId: 'root' },
    { id: 'orphan', body: 'Orphan', replyToId: 'missing' },
  ];
  assert.equal(threadReplyCount(messages, 'root'), 3);
  assert.deepEqual(collectThread(messages, 'root').replies.map(row => row.id), ['r1', 'nested', 'r2']);
  const counts = threadReplyCounts(messages);
  assert.equal(counts.get('root'), 3);
  assert.equal(counts.get('r1'), 1);
  assert.equal(counts.get('other'), undefined);
  assert.equal(counts.get('orphan'), undefined);
  assert.equal(threadReplyCounts(null).size, 0);
});

test('capabilities hide newer controls on older staged message responses', () => {
  const oldCaps = messageCapabilities([{ id: '1', kind: 'group', title: 'Old', members: [{ uid: 'me' }] }], [{ id: 'm1', body: 'hi' }], null);
  assert.deepEqual(oldCaps, {
    conversationDetails: false, stars: false, members: true, threads: false, reactions: false, attachments: false, edits: false,
    people: false, messageStars: false, messagePins: false, forward: false, mentionsInbox: false, threadEndpoint: false,
    threadFollow: false, multiAttachments: false, conversationPrefs: false, conversationNotifications: false, markUnread: false,
    searchFilters: false, pinnedMessages: false,
  });
  const newCaps = messageCapabilities(
    [{ id: '1', kind: 'group', title: 'New', description: 'Weekly', starred: true, members: [], lastMessage: null }],
    [{ id: 'm1', body: 'hi', replyToId: null, replyTo: null, reactions: [], attachment: null, editedAt: null }],
    null,
  );
  assert.deepEqual(newCaps, {
    conversationDetails: true, stars: true, members: true, threads: true, reactions: true, attachments: true, edits: true,
    people: false, messageStars: false, messagePins: false, forward: false, mentionsInbox: false, threadEndpoint: false,
    threadFollow: false, multiAttachments: false, conversationPrefs: false, conversationNotifications: false, markUnread: false,
    searchFilters: false, pinnedMessages: false,
  });
  const pagedEmpty = messageCapabilities(
    [{ id: '1', kind: 'group', title: 'New', description: '', starred: false, members: [], lastMessage: null }],
    [],
    { hasMore: false, nextCursor: null },
  );
  assert.equal(pagedEmpty.threads, true);
  assert.equal(pagedEmpty.reactions, true);
  assert.equal(pagedEmpty.attachments, true);
  assert.equal(pagedEmpty.edits, true);
  assert.equal(pagedEmpty.stars, true);
  const flagged = messageCapabilities(
    [{ id: '1', kind: 'direct', members: [{ uid: 'me', email: 'me@example.com' }, { uid: 'u2', email: 'asha@example.com', displayName: 'Asha Rao', photoURL: 'https://cdn.example.com/a.png' }] }],
    [{ id: 'm1', body: 'hi', starred: true, pinned: true, attachments: [] }],
    { hasMore: false, nextCursor: null, features: {
      people: true, messageStars: true, messagePins: true, forward: true, mentionsInbox: true, threadEndpoint: true,
      threadFollow: true, multiAttachments: true, conversationPrefs: true, conversationNotifications: true, markUnread: true,
      searchFilters: true, pinnedMessages: true,
    } },
  );
  for (const key of ['people', 'messageStars', 'messagePins', 'forward', 'mentionsInbox', 'threadEndpoint', 'threadFollow', 'multiAttachments', 'conversationPrefs', 'conversationNotifications', 'markUnread', 'searchFilters', 'pinnedMessages']) {
    assert.equal(flagged[key], true, `capability ${key}`);
  }
  const enriched = messageCapabilities(
    [{ id: '1', kind: 'direct', members: [{ uid: 'me' }, { uid: 'u2', displayName: 'Asha Rao', photoURL: '' }] }],
    [{ id: 'm1', body: 'hi', authorName: 'Asha Rao', authorPhotoURL: '' }],
    null,
  );
  assert.equal(enriched.people, true);
});

test('people profiles, avatars, attachments, drafts, link previews and search filters are safe pure helpers', () => {
  assert.equal(personDisplayName({ displayName: ' Asha Rao ', email: 'x@example.com' }), 'Asha Rao');
  assert.equal(personDisplayName({ email: 'asha.rao@example.com' }), 'Asha Rao');
  assert.equal(personDisplayName({}, 'Member'), 'Member');
  assert.equal(safeAvatarUrl('https://cdn.example.com/a.png'), 'https://cdn.example.com/a.png');
  assert.equal(safeAvatarUrl('http://cdn.example.com/a.png'), 'http://cdn.example.com/a.png');
  assert.equal(safeAvatarUrl('javascript:alert(1)'), '');
  assert.equal(safeAvatarUrl('data:image/png;base64,aaa'), '');
  assert.equal(safeAvatarUrl(''), '');
  const direct = { kind: 'direct', title: 'peer@example.com', members: [
    { uid: 'me', email: 'me@example.com' },
    { uid: 'u2', email: 'peer@example.com', displayName: 'Peer Person', photoURL: 'https://cdn.example.com/peer.png' },
  ] };
  assert.deepEqual(conversationPeerProfile(direct, 'me'), { uid: 'u2', email: 'peer@example.com', displayName: 'Peer Person', photoURL: 'https://cdn.example.com/peer.png' });
  assert.equal(conversationName(direct, 'me', 'Conversation'), 'Peer Person');
  assert.equal(conversationPeerEmail(direct, 'me'), 'peer@example.com');
  assert.deepEqual(conversationPeerProfile({ kind: 'direct', title: 'friend@example.com' }, 'me'), { uid: '', email: 'friend@example.com', displayName: 'Friend', photoURL: '' });
  assert.deepEqual(conversationPeerProfile({ kind: 'group', title: 'Lab' }, 'me'), { uid: '', email: '', displayName: '', photoURL: '' });

  const legacy = { id: 'm1', attachment: { id: 'a1', name: 'one.txt' } };
  const multi = { id: 'm2', attachment: { id: 'a1' }, attachments: [{ id: 'a1' }, { id: 'a2' }] };
  assert.deepEqual(messageAttachmentList(legacy).map(row => row.id), ['a1']);
  assert.deepEqual(messageAttachmentList(multi).map(row => row.id), ['a1', 'a2']);
  assert.deepEqual(messageAttachmentList({ id: 'm3', attachment: null }), []);
  assert.deepEqual(messageAttachmentList(null), []);

  const flat = [{ id: 'root', body: 'Root' }, { id: 'reply', body: 'Reply', replyToId: 'root' }, { id: 'nested', body: 'Nested', replyToId: 'reply' }, { id: 'other', body: 'Other' }];
  assert.deepEqual(topLevelMessages(flat).map(row => row.id), ['root', 'other']);
  assert.equal(threadRootIdOf(flat, 'nested'), 'root');
  assert.equal(threadRootIdOf(flat, 'reply'), 'root');
  assert.equal(threadRootIdOf(flat, 'root'), 'root');
  assert.equal(threadRootIdOf(flat, 'missing'), null);

  assert.deepEqual(parseDrafts('{"c1":"hello","c2":"  ","c3":5}'), { c1: 'hello' });
  assert.deepEqual(parseDrafts('not json'), {});
  assert.deepEqual(parseDrafts('[1,2]'), {});
  assert.deepEqual(parseDrafts(null), {});

  assert.deepEqual(linkPreviewFromText('Read [Docs](https://www.example.com/a?b=1) today'), {
    href: 'https://www.example.com/a?b=1', label: 'Docs', host: 'example.com',
  });
  assert.deepEqual(linkPreviewFromText('Go https://example.org/path now'), {
    href: 'https://example.org/path', label: 'https://example.org/path', host: 'example.org',
  });
  assert.equal(linkPreviewFromText('[bad](javascript:alert(1))'), null);
  assert.equal(linkPreviewFromText('mailto:friend@example.com'), null);
  assert.equal(linkPreviewFromText('plain text'), null);

  assert.deepEqual(parseSearchQuery('hello from:asha@example.com in:"Lab team" has:attachment before:2026-12-20 after:2026-12-01'), {
    text: 'hello from:asha@example.com in:"Lab team" has:attachment before:2026-12-20 after:2026-12-01',
    terms: 'hello', keywords: ['hello'], from: ['asha@example.com'], in: ['Lab team'], hasAttachment: true, before: '2026-12-20', after: '2026-12-01', invalid: '',
  });
  const invalidHas = parseSearchQuery('hello has:link');
  assert.equal(invalidHas.hasAttachment, false);
  assert.equal(invalidHas.invalid, 'Use has:attachment.');
  const invalidDate = parseSearchQuery('hello before:2026-13-99');
  assert.equal(invalidDate.invalid, 'Use YYYY-MM-DD for date filters.');
  assert.equal(parseSearchQuery('from:asha').terms, '');

  const pinned = sortConversations([
    { id: 'new', updatedAt: '2026-12-04T10:00:00Z' },
    { id: 'pinned', updatedAt: '2026-12-01T10:00:00Z', pinned: true },
    { id: 'older', updatedAt: '2026-12-02T10:00:00Z' },
  ]);
  assert.deepEqual(pinned.map(row => row.id), ['pinned', 'new', 'older']);

  const members = [{ uid: 'me', email: 'me@example.com' }, { uid: 'u2', email: 'u2@example.com', displayName: 'Asha Rao', photoURL: 'https://cdn.example.com/a.png' }];
  const matched = mentionMatches(members, 'asha', 'me');
  assert.equal(matched.length, 1);
  assert.equal(matched[0].displayName, 'Asha Rao');
  assert.equal(matched[0].photoURL, 'https://cdn.example.com/a.png');
  const unsafeAvatar = mentionMatches([{ uid: 'u3', email: 'ben@example.com', displayName: 'Ben', photoURL: 'javascript:alert(1)' }], '', 'me');
  assert.equal(unsafeAvatar[0].photoURL, '');
});

test('mention completion finds active @ tokens and excludes the signed-in member', () => {
  assert.deepEqual(mentionQueryAt('hello @as', 9), { start: 6, end: 9, query: 'as' });
  assert.deepEqual(mentionQueryAt('hello @', 7), { start: 6, end: 7, query: '' });
  assert.deepEqual(mentionQueryAt('line\n@as', 8), { start: 5, end: 8, query: 'as' });
  assert.equal(mentionQueryAt('email friend@example.com', 23), null);
  assert.equal(mentionQueryAt('', 0), null);
  const members = [
    { uid: 'me', email: 'me@example.com' },
    { uid: 'u2', email: 'asha.rao@example.com' },
    { uid: 'u3', email: 'ben@example.com' },
    { uid: 'u4', email: 'asha@example.org' },
    { uid: 'u2', email: 'asha.rao@example.com' },
  ];
  assert.deepEqual(mentionMatches(members, 'asha', 'me').map(member => member.email), ['asha.rao@example.com', 'asha@example.org']);
  assert.deepEqual(mentionMatches(members, 'rao', 'me').map(member => member.displayName), ['Asha Rao']);
  assert.equal(mentionMatches(members, '', 'me').length, 3);
  assert.equal(mentionMatches(members, 'nobody', 'me').length, 0);
  assert.ok(mentionMatches(Array.from({ length: 12 }, (_, index) => ({ uid: `u${index}`, email: `user${index}@example.com` })), '', 'me').length <= 8);
  assert.deepEqual(insertMention('hello @as', { start: 6, end: 9 }, '@asha@example.com'), { text: 'hello @asha@example.com ', caret: 24 });
  assert.deepEqual(insertMention('hi', { start: 2, end: 2 }, 'ben@example.com'), { text: 'hi@ben@example.com ', caret: 19 });
  assert.deepEqual(insertMention('unchanged', { start: 0, end: 2 }, ''), { text: 'unchanged', caret: 2 });
});

test('search highlighting and the documented Chat keymap stay bounded and respect enable/typing states', () => {
  assert.deepEqual(highlightMessageQuery('Hello lab team lab', 'LAB'), [
    { text: 'Hello ', match: false }, { text: 'lab', match: true }, { text: ' team ', match: false }, { text: 'lab', match: true },
  ]);
  assert.deepEqual(highlightMessageQuery('Hello', ''), [{ text: 'Hello', match: false }]);
  assert.deepEqual(highlightMessageQuery('', 'lab'), []);
  assert.deepEqual(highlightMessageQuery('No match', 'zzz'), [{ text: 'No match', match: false }]);

  assert.equal(messageShortcut('?', { enabled: false }), 'help');
  assert.equal(messageShortcut('/', { enabled: false }), null);
  assert.equal(messageShortcut('/', { enabled: true }), 'search');
  assert.equal(messageShortcut('q', { enabled: true }), 'new-chat');
  assert.equal(messageShortcut('C', { enabled: true }), null);
  assert.equal(messageShortcut('k', { ctrlKey: true, shiftKey: true, enabled: true }), 'new-chat');
  assert.equal(messageShortcut('h', { enabled: true }), 'prefix-h');
  assert.equal(messageShortcut('c', { enabled: true, prefix: 'h' }), 'focus-dms');
  assert.equal(messageShortcut('r', { enabled: true, prefix: 'h' }), 'focus-home');
  assert.equal(messageShortcut('o', { ctrlKey: true, enabled: true }), 'browse-spaces');
  assert.equal(messageShortcut('i', { ctrlKey: true, enabled: true }), 'create-space');
  assert.equal(messageShortcut('r', { enabled: true }), 'focus-reply');
  assert.equal(messageShortcut('s', { ctrlKey: true, enabled: true }), 'focus-reply');
  assert.equal(messageShortcut('g', { ctrlKey: true, enabled: true }), 'open-menu');
  assert.equal(messageShortcut('j', { ctrlKey: true, enabled: true }), 'focus-last');
  assert.equal(messageShortcut('ArrowDown', { enabled: true }), 'next-conversation');
  assert.equal(messageShortcut('ArrowUp', { enabled: true }), 'previous-conversation');
  assert.equal(messageShortcut('/', { typing: true, enabled: true }), null);
  assert.equal(messageShortcut('?', { dialogOpen: true, enabled: true }), null);
  assert.equal(messageShortcut('x', { enabled: true }), null);
});

test('Messages wires the full-bleed Chat surface to real APIs, people, actions, threads, search, attachments and settings', () => {
  const page = read('src/pages/dashboard/WorkspaceMessages.jsx');
  const css = read('src/styles/messages-google-material3.css');
  const format = read('src/lib/messageFormat.js');
  assert.ok(page.indexOf("import '@/styles/workspace-messages.css';") >= 0);
  assert.ok(page.indexOf("import '@/styles/messages-google-material3.css';") > page.indexOf("import '@/styles/workspace-messages.css';"));
  assert.match(page, /from '@\/lib\/messageFormat'/);
  for (const token of [
    'chat-topbar', 'chat-sidebar', 'chat-home-grid', 'chat-list-card', 'chat-split-pane', 'chat-empty-pane',
    'messages-thread-panel', 'messages-thread-composer', 'chat-format-popover', 'messages-format-bar', 'messages-edit-dialog',
    'messages-confirm-dialog', 'chat-settings-dialog', 'chat-new-chat-dialog', 'messages-shortcuts-dialog', 'messages-forward-dialog',
    'messages-link-dialog', 'messages-attach-menu', 'messages-composer-preview', 'messages-link-preview', 'messages-search-avatar',
    'sendThreadReply', 'saveConversation', 'applyFormat', 'MessageBody', 'restoreMenuFocus', 'useInfiniteQuery',
    'client.messages(activeId, pageParam ? { before: pageParam } : {}, signal)', 'nextCursor', 'hasMore',
    'messageCapabilities', 'capabilities.threads', 'capabilities.reactions', 'capabilities.attachments', 'capabilities.edits',
    'mentionQueryAt', 'mentionMatches', 'insertMention', 'Mention a member', 'messages-link-form', 'formatMessageLink',
    'Insert link', 'Link URL', 'Link label', 'Only http, https and mailto links are allowed.', 'messages-thread-link',
    'messages-history-more', 'Load earlier messages', 'messages-bubble-avatar', 'messages-search-snippet',
    'Keyboard shortcuts', 'copyLink', 'navigator.clipboard.writeText',
    'Quote in reply', 'Reply in thread', 'Forward', 'Copy link to message', 'Copy link to this conversation', 'Update', 'Copy link',
    'Mute conversation', 'Unmute conversation', 'Edit conversation', 'Hide conversation', 'Delete conversation', 'Delete message',
    'Report message', 'Report reason', 'Additional details', 'Add details (optional)', 'Mark as read', 'Mark as unread',
    'Search in this chat', 'Threads', 'Shared', 'Pinned messages', 'Pinned conversation', 'Pin conversation', 'Unpin conversation',
    'Pause notifications', 'Resume notifications', 'Notifications', 'For mentions', 'Star', 'Unstar', 'Pin', 'Unpin', 'Forwarded',
    'Forward message', 'Search conversations', 'No conversations found.', 'Follow thread', 'Unfollow thread', 'Format',
    'Strikethrough', 'Bold', 'Italic', 'Underline', 'Bulleted list', 'Numbered list', 'Block quote', 'Code', 'Code block',
    'Start chat', 'Create a space', 'Create', 'Search or ask a question', 'New chat', 'Shortcuts', 'Home', 'Mentions', 'Starred',
    'Spaces', 'No spaces yet.', 'Direct messages', 'Toggle unread filter', 'Click to show all', 'Show all', 'Earlier', 'Unread', 'Thread',
    'Select a conversation to view', 'Go to settings to change split pane mode', 'Settings', 'Appearance', 'Mode', 'System',
    'Light', 'Dark', 'Density', 'Comfortable', 'Compact', 'Message & Media', 'Live Markdown', 'Show link previews',
    'Desktop notifications', 'Allow chat notifications', 'Turn on', 'Do not disturb', 'Enable keyboard shortcuts',
    'Search results', 'Search filters', 'Has attachment', 'Before', 'After', 'From', 'In', 'No threads yet.', 'No shared files.',
    'No pinned messages yet.', 'No matching messages.', 'Preview', 'Formatting preview', 'Upload from computer', 'Choose from Files',
    'Attach a file or Workspace item', 'Open in a pop-up', 'Close window', 'Pop-up was blocked by your browser.',
    'Select and copy the link below.', 'Conversation hidden', 'Marked as unread', 'Marked as read', 'Draft', 'Close thread',
  ]) {
    assert.ok(page.includes(token) || format.includes(token), `Messages exposes ${token}`);
  }
  for (const forbidden of [
    'CONVERSATION_FILTERS', 'conversationFilter', 'messages-rail', 'messages-conversation-star', 'toggleStar', 'Star conversation',
    'Unstar conversation', 'New conversation', 'Conversation details', 'Safe conversations with people in your workspace.',
    'Shift+Enter for a new line', 'messages-thread-dialog', 'autoSelected', 'Ask Gemini', 'Google Drive', 'Google Calendar',
    'Google Keep', 'Google Tasks', 'Google Contacts',
  ]) {
    assert.ok(!page.includes(forbidden), `Messages does not expose ${forbidden}`);
  }
  assert.doesNotMatch(page, /\bt\('Active'\)/);
  assert.doesNotMatch(page, /messages-details-dialog|messages-conversation-star|toggleStar/);
  for (const call of [
    'client.conversations(signal)', 'client.messageContacts(signal)', 'client.messageSearch(searchTerm, signal)',
    "client.messageSearch('@' + account.email, signal)", 'client.createConversation(payload)',
    'const payload = { body, replyToId: null, attachmentItemId: attachmentIds[0] || null };',
    'if (attachmentIds.length > 1) payload.attachmentItemIds = attachmentIds;', 'await client.sendMessage(activeId, payload)',
    'client.sendMessage(activeId, { body: threadDraft.trim(), replyToId: threadRootId, attachmentItemId: null })',
    'client.editMessage(message.id, editBody.trim())', 'client.deleteMessage(message.id)', 'client.toggleReaction(message.id, emoji)',
    'client.reportMessage(message.id, reportReason, reportNote.trim())', 'client.muteConversation(conversation.id, !conversation.muted)',
    'client.markConversationRead(conversation.id)', 'client.markConversationUnread(conversation.id, messageId)',
    'client.leaveConversation(conversation.id)',
    'client.updateConversation(activeConversation.id, { title: editTitle.trim(), description: editDescription.trim() })',
    'client.updateConversation(conversation.id, fields)', 'client.starMessage(message.id, !message.starred)',
    'client.pinMessage(message.id, !message.pinned)', 'client.forwardMessage(forwarding.id, target.id)',
    'client.messageThread(threadRootId, signal)', 'client.followMessageThread(threadRootId, !thread.following)',
    'client.markMessageThreadRead(threadRootId)', 'client.messageMentions(signal)', 'client.starredMessages(signal)',
    'client.pinnedMessages(activeId, signal)', 'filesClient.upload(file, {})', 'filesClient.content(attachment.id, { download: true })',
    'const nativeRoutes = ', 'async function openAttachment(message, attachment = messageAttachmentList(message)[0] || message.attachment)',
    "navigate(route + '?item=' + encodeURIComponent(attachment.id))",
    "kinds={['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project']}", 'Attach a file or Workspace item',
    'window.open(url.toString()', "new Notification(t('Chat'),", 'parseSearchQuery(searchTerm)',
  ]) {
    assert.ok(page.includes(call), `Messages keeps ${call}`);
  }
  assert.doesNotMatch(page, /\bfetch\s*\(|window\.prompt|window\.confirm|window\.alert|href="#"/);
  assert.doesNotMatch(page, /site:|research:|'site'|'research'/);
  assert.match(page, /const capabilities = useMemo\(\(\) => messageCapabilities\(/);
  assert.match(page, /capabilities\.threads &&/);
  assert.match(page, /capabilities\.reactions &&/);
  assert.match(page, /capabilities\.attachments &&/);
  assert.match(page, /mine && capabilities\.edits &&/);
  for (const gate of ['clientFeatures.messageStars', 'clientFeatures.messagePins', 'clientFeatures.forward', 'clientFeatures.mentionsInbox',
    'clientFeatures.threadEndpoint', 'clientFeatures.threadFollow', 'clientFeatures.multiAttachments', 'clientFeatures.conversationPrefs',
    'clientFeatures.conversationNotifications', 'clientFeatures.markUnread', 'clientFeatures.pinnedMessages']) {
    assert.ok(page.includes(gate) || page.includes(gate.replace('clientFeatures.', '')), `Messages gates ${gate}`);
  }
  assert.match(page, /data-chat-theme=\{chatMode\}/);
  assert.match(page, /data-chat-density=\{density\}/);
  assert.match(page, /data-live-markdown=/);
  assert.match(page, /data-link-previews=/);
  assert.match(page, /data-popout=/);
  assert.doesNotMatch(page + css + format, /Google Chat|Google Workspace|Google Calendar|Google Drive|google\.com|googleapis|gstatic|fonts\.google/i);
});

test('Chat stylesheet covers the full-bleed top bar, sidebar, cards, composer popover, settings, people, actions, pop-out, density and accessibility modes', () => {
  const css = read('src/styles/messages-google-material3.css');
  for (const token of [
    '.v-messages-page', '--msg-primary: #1a73e8', '--msg-primary-container: #d3e3fd', '--msg-surface-container: #f0f4f9',
    '--msg-shape-xl: 28px', '--msg-bubble-mine', '--msg-bubble-other', '@supports (color: light-dark(white, black))',
    '--msg-primary: light-dark(#1a73e8, #a8c7fa)', '@supports not (color: light-dark(white, black))',
    '.v-messages-page[data-chat-theme="dark"]', 'body:has(.v-messages-page) :is(.messages-action-menu',
    '.chat-topbar', '.chat-sidebar', '.chat-home-grid', '.chat-list-card', '.chat-split-pane', '.chat-empty-pane',
    '.chat-format-popover', '.chat-composer-row textarea.v-field', '.chat-format-trigger',
    'body:has(.v-messages-page) .files-dialog.chat-settings-dialog', 'body:has(.v-messages-page) .chat-new-chat-dialog',
    '.messages-bubble-row:not([data-mine])', '.messages-bubble-row[data-mine] .messages-bubble',
    '.messages-code-block', '.messages-list', '.messages-quote',
    '.messages-mention', '.messages-thread-panel', '.messages-mentions',
    'body:has(.v-messages-page) .messages-action-menu', '.messages-shortcuts-dialog',
    '.messages-shortcut-list kbd', '.v-messages-page[data-chat-density="compact"]',
    '.messages-avatar-photo', '.messages-avatar-initials', '.chat-row-hover-actions', '.chat-section-filter',
    '.chat-section-switch-track', '.chat-nav-count', '.chat-unread-count', '.chat-pinned-indicator', '.messages-badges',
    '.messages-badge', '.messages-link-preview', '.messages-link-preview-host', '.messages-composer-attachments',
    '.messages-composer-preview', '.messages-preview-label', '.messages-attach-menu', '.chat-search-filters',
    '.chat-search-filter-chips', '.messages-search-avatar', '.messages-search-copy', '.messages-thread-avatar',
    '.messages-thread-follow', '.messages-thread-unread', '.chat-forward-body', '.chat-forward-preview', '.chat-settings-row',
    '.chat-popout', '.v-messages-page.chat-popout .chat-shell',
    '@media (max-width: 1180px)', '@media (max-width: 820px)', '@media (max-width: 520px)',
    '@media (prefers-reduced-motion: reduce)', '@media (forced-colors: active)', 'forced-color-adjust: none',
    'CanvasText', 'Highlight',
  ]) {
    assert.ok(css.includes(token), `Chat stylesheet covers ${token}`);
  }
  assert.doesNotMatch(css, /cubic-bezier\(|animation:[^;]*!important|url\(/);
  assert.doesNotMatch(css, /messages-rail|messages-conversation-star|messages-thread-dialog/);
});

test('new Chat copy keys route through t() and are reported for trilingual rows', () => {
  const page = read('src/pages/dashboard/WorkspaceMessages.jsx');
  const format = read('src/lib/messageFormat.js');
  const artifact = read('../artifacts/research/google-workspace-80/messages-copy-keys.txt').split(/\r?\n/).map(row => row.trim()).filter(Boolean);
  assert.ok(NEW_COPY_KEYS.length >= 60);
  assert.equal(new Set(NEW_COPY_KEYS).size, NEW_COPY_KEYS.length, 'copy key requests contain no duplicates');
  assert.deepEqual(artifact, NEW_COPY_KEYS);
  const en = workspaceAppsCopy('en');
  for (const key of NEW_COPY_KEYS) {
    assert.equal(en(key), key);
    assert.ok(page.includes(key) || format.includes(key), `Messages uses ${key}`);
  }
  const keysInPage = new Set();
  for (const match of page.matchAll(/\bt\(([^()]*)\)/g)) {
    for (const literal of match[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)) keysInPage.add(literal[1]);
  }
  for (const match of page.matchAll(/label:\s*'([^']+)'/g)) keysInPage.add(match[1]);
  assert.ok(keysInPage.size > 150, 'every visible string is routed through the page copy helper');
  for (const key of ['Hide conversation', 'Delete conversation', 'Pause notifications', 'Notifications', 'Forward message',
    'Search filters', 'Show link previews', 'Click to show all', 'Toggle unread filter', 'Spaces', 'Pinned conversation']) {
    assert.ok(keysInPage.has(key), `${key} is referenced through translated copy`);
  }
  assert.match(page, /NOTIFICATION_OPTIONS\.map\(\(\[value, label\]\) => .*\{t\(label\)\}/);
  assert.match(page, /PAUSE_OPTIONS\.map\(\(\[label, minutes\]\) => .*\{t\(label\)\}/);
  assert.match(page, /t\(searchParsed\.invalid\)/);
  assert.match(format, /export function messageCapabilities/);
  assert.match(format, /export function formatMessageLink/);
  assert.match(format, /export function mentionQueryAt/);
  assert.match(format, /export function highlightMessageQuery/);
  assert.match(format, /export function messageShortcut/);
  assert.match(format, /export function threadReplyCounts/);
  assert.match(format, /export function applyMessageFormat/);
  assert.match(format, /export function buildQuotedMessageBody/);
  assert.match(format, /export function mentionDisplayLabel/);
  assert.match(format, /export function sortConversations/);
  assert.match(format, /export function filterHomeConversations/);
  for (const helper of ['personDisplayName', 'safeAvatarUrl', 'conversationPeerProfile', 'messageAttachmentList', 'topLevelMessages',
    'threadRootIdOf', 'parseDrafts', 'linkPreviewFromText', 'parseSearchQuery']) {
    assert.match(format, new RegExp(`export function ${helper}`), `${helper} helper exists`);
  }
});

test('Chat visual parity locks the measured live canvas, navigation, list, split cards, bubbles, composer, thread and overlay geometry', () => {
  const page = read('src/pages/dashboard/WorkspaceMessages.jsx');
  const css = read('src/styles/messages-google-material3.css');
  for (const token of [
    '--msg-chat-bg: #f8fafd', '--msg-split-bg: #f0f4f9', '--msg-bubble-other: #f2f2f2',
    'height: 64px !important', 'width: 300px', 'width: 722px', 'height: 48px !important', 'border-radius: 28px !important',
    'width: 250px !important', 'height: 56px !important', 'border-radius: 16px !important', 'height: 28px !important',
    'min-height: 60px !important', 'grid-template-columns: 40px minmax(0, 1fr) 8px !important',
    'max-width: 640px', 'padding: 8px 12px !important', 'border-radius: 20px 20px 20px 4px !important',
    'padding: 16px 24px 24px !important', 'min-height: 64px', 'width: 360px', 'font-size: 1.375rem !important',
  ]) assert.ok(css.includes(token), `Chat layout locks ${token}`);
  for (const token of ['.messages-bubble-stack', '.messages-bubble-meta', '.messages-bubble-avatar', '.chat-view-page', '.messages-forward-dialog']) {
    assert.ok(css.includes(token), `Chat layout styles ${token}`);
  }
  assert.ok(page.includes('messages-bubble-stack'));
  assert.ok(page.includes('messages-bubble-meta'));
  assert.ok(page.includes('data-kind={conversation.kind}'));
  assert.ok(page.includes('data-kind={activeConversation.kind}'));
});

test('Messages interconnects Chat with Visionary Meet, Calendar events, shared directory and safe in-app link previews', () => {
  const page = read('src/pages/dashboard/WorkspaceMessages.jsx');
  const css = read('src/styles/messages-google-material3.css');
  const format = read('src/lib/messageFormat.js');
  assert.ok(page.includes("import { Link, useNavigate, useSearchParams } from 'react-router-dom';"));
  assert.ok(page.includes("from '@/lib/meetingFormat'"));
  for (const token of [
    'Add video meeting', 'Create event', 'Open in Calendar', '/meet', 'parseMeetCommand(draft)',
    'client.createMeeting({', 'meetingInviteLink(origin, created)', 'meetingInviteText(created, link',
    'await client.sendMessage(activeId, { body, replyToId: null, attachmentItemId: null })', 'meetingJoinPath(created)',
    'Meeting could not be created.', 'Message could not be sent.', 'Meeting created', 'Join meeting',
    'client.createEvent({', 'meetingTimeZone(locale)', 'calendarEvent: {',
    'calendarEventPath(calendarTarget, startsAt.toISOString())',
    'Event created', 'Event could not be saved.', 'Add a meeting title.', 'Choose a valid start and end time.',
    'Enter valid email addresses.', 'parseGuestEmails(eventGuests)', 'parseDateTimeInputValue(eventStart)',
    'nextHourRange(new Date())', 'dateTimeInputValue(range.start)',
    "typeof client.workspaceDirectory === 'function'", 'client.workspaceDirectory(directoryTermForQuery, signal)',
    'enabled: Boolean(account?.id && ctx?.workspaceId && dialogOpen && !directorySupported)',
    'client.messageContacts(signal)', 'normalizeDirectoryPeople(directoryQuery.data', 'enrichPeopleWithDirectory(members, directoryPeople)',
    'typeof client.meetings ===', 'client.meetings(signal)', 'meetingSidebarItems(meetingsQuery.data?.meetings',
    'chat-meetings-section', 'chat-meeting-item', 'navigate(meetingJoinPath(meeting))',
    'messages-integration-banner', 'messages-event-dialog', 'eventAddMeeting', 'integrationBanner',
    'linkPreviewFromText(message.body, linkOrigin)', 'linkPreviewFromText(draft, linkOrigin)',
    'internalMessageRoute(token.href', 'data-internal="true"', 'LinkPreviewCard',
    'workspaceDirectory', 'messageContacts', 'createMeeting', 'createEvent',
  ]) {
    assert.ok(page.includes(token), `Messages interconnection exposes ${token}`);
  }
  for (const token of [
    'internalMessageRoute', 'normalizeDirectoryPeople', 'enrichPeopleWithDirectory', 'parseMeetCommand', 'meetingJoinPath',
    'meetingSidebarItems', 'nextHourRange', 'dateTimeInputValue', 'parseDateTimeInputValue', 'parseGuestEmails', 'calendarEventPath',
  ]) {
    assert.match(format, new RegExp(`export function ${token}`), `Messages helper ${token} exists`);
  }
  for (const token of [
    '.messages-link-preview[data-internal="true"]', '.messages-integration-banner', '.chat-meeting-item',
    '.chat-meeting-copy', '.messages-event-dialog', '.messages-event-form', '.messages-event-times',
  ]) {
    assert.ok(css.includes(token), `Chat stylesheet covers ${token}`);
  }
  // Directory calls are mutually exclusive so the new chat dialog never fetches contacts twice.
  assert.match(page, /enabled: Boolean\(account\?\.id && ctx\?\.workspaceId && dialogOpen && !directorySupported\)/);
  // Meet creation posts the invite text with the link and surfaces an honest error on failure.
  assert.match(page, /setIntegrationBanner\(\{ tone: 'error', message: cause\?\.message \|\| t\('Meeting could not be created\.'\) \}\);/);
  assert.match(page, /meetingInviteText\(created, link, \{ title: t\('Meeting link'\), codeLabel: t\('Code'\) \}\)/);
  // Sidebar meeting rows render only projection fields (no participant or email data).
  const sidebarStart = page.indexOf('chat-meetings-section');
  const sidebarEnd = page.indexOf('chat-side-section', sidebarStart);
  const sidebarBlock = page.slice(sidebarStart, sidebarEnd > sidebarStart ? sidebarEnd : sidebarStart + 1800);
  assert.ok(sidebarBlock.includes('sidebarMeetings.map(meeting =>'));
  assert.ok(!sidebarBlock.includes('participants') && !sidebarBlock.includes('member.email') && !sidebarBlock.includes('joinCode'));
});

test('backend message service and shared requests cover people, actions, conversation prefs, threads, search and attachments', () => {
  const service = read('../backend/upstream/backend/src/workspace-apps/workspace-messages.service.ts');
  const controller = read('../backend/upstream/backend/src/workspace-apps/workspace-apps.controller.ts');
  const migration = read('../backend/upstream/backend/prisma/migrations/20261221000097_message_flows/migration.sql');
  const requests = read('../artifacts/research/google-workspace-80/messages-shared-requests.md');
  assert.match(service, /async updateConversation/);
  assert.match(service, /ORDER BY m\.pinned DESC, c\.updated_at DESC/);
  assert.match(service, /hasMore/);
  assert.match(service, /nextCursor/);
  assert.match(service, /async search\(actor/);
  assert.match(service, /async mentions\(actor/);
  assert.match(service, /async starred\(actor/);
  assert.match(service, /async pinnedMessages\(actor/);
  assert.match(service, /async muteConversation/);
  assert.match(service, /async markRead/);
  assert.match(service, /async markUnread/);
  assert.match(service, /async leaveConversation/);
  assert.match(service, /async toggleReaction/);
  assert.match(service, /async toggleMessageStar/);
  assert.match(service, /async toggleMessagePin/);
  assert.match(service, /async forwardMessage/);
  assert.match(service, /async reportMessage/);
  assert.match(service, /async editMessage/);
  assert.match(service, /async deleteMessage/);
  assert.match(service, /async thread\(actor/);
  assert.match(service, /async setThreadFollow/);
  assert.match(service, /async markThreadRead/);
  assert.match(service, /replyToId/);
  assert.match(service, /attachmentItemId/);
  assert.match(service, /attachmentItemIds/);
  assert.match(service, /displayName/);
  assert.match(service, /photoURL/);
  assert.match(service, /getUsers/);
  assert.match(service, /workspace_message_stars/);
  assert.match(service, /workspace_message_pins/);
  assert.match(service, /workspace_message_attachments/);
  assert.match(service, /workspace_thread_follows/);
  assert.match(service, /forwarded_from_id/);
  assert.match(service, /hidden_at/);
  assert.match(service, /notification_level/);
  assert.match(service, /pinned/);
  assert.match(service, /parseSearchQuery/);
  assert.match(controller, /@Patch\('messages\/conversations\/:conversationId'\)/);
  assert.match(controller, /@Post\('messages\/conversations\/:conversationId\/messages'\)/);
  assert.match(controller, /@Get\('messages\/search'\)/);
  assert.match(controller, /@Post\('messages\/messages\/:messageId\/reactions'\)/);
  assert.match(migration, /ADD COLUMN "description" TEXT/);
  assert.match(migration, /ADD COLUMN "starred" BOOLEAN/);
  for (const token of [
    '20261224000104_message_depth', 'workspace_message_attachments', 'workspace_message_stars', 'workspace_message_pins',
    'workspace_thread_follows', 'forwarded_from_id', 'notification_level', 'hidden_at', 'marked_unread_at', 'muted_until',
    "@Get('messages/mentions')", "@Get('messages/starred')", "@Get('messages/conversations/:conversationId/pinned')",
    "@Post('messages/conversations/:conversationId/unread')", "@Get('messages/messages/:messageId/thread')",
    "@Post('messages/messages/:messageId/thread/read')", "@Post('messages/messages/:messageId/follow')",
    "@Post('messages/messages/:messageId/star')", "@Post('messages/messages/:messageId/pin')",
    "@Post('messages/messages/:messageId/forward')", 'markConversationUnread', 'messageThread', 'followMessageThread',
    'markMessageThreadRead', 'starMessage', 'pinMessage', 'forwardMessage', 'messageMentions', 'starredMessages', 'pinnedMessages',
    'attachmentItemIds', 'features', 'messages-copy-keys.txt',
  ]) {
    assert.ok(requests.includes(token), `messages-shared-requests includes ${token}`);
  }
});
