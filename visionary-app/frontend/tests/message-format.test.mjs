import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMessageFormat, buildQuotedMessageBody, calendarEventPath, collectThread, dateTimeInputValue, enrichPeopleWithDirectory,
  filterHomeConversations, internalMessageRoute, linkedMessageStep, linkPreviewFromText, meetingJoinPath, meetingSidebarItems, memberLabel,
  mentionDisplayLabel, messageShortcut, messageTime, nextHourRange, normalizeDirectoryPeople, parseDateTimeInputValue,
  parseGuestEmails, parseMeetCommand, parseMessageMarkup, sortConversations, threadReplyCount, wrapMessageSelection,
} from '../src/lib/messageFormat.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

test('conversation counts use singular, plural and localized numerals', () => {
  assert.equal(memberLabel(0, workspaceAppsCopy('en'), 'en'), '0 members');
  assert.equal(memberLabel(1, workspaceAppsCopy('en'), 'en'), '1 member');
  assert.equal(memberLabel(2, workspaceAppsCopy('en'), 'en'), '2 members');
  assert.equal(memberLabel(1, workspaceAppsCopy('hi'), 'hi'), '1 सदस्य');
  assert.equal(memberLabel(2, workspaceAppsCopy('bn'), 'bn'), '২ জন সদস্য');
});

test('message time hides redundant date parts without losing older dates', () => {
  const now = new Date(2026, 11, 21, 12);
  const date = new Date(2026, 11, 21, 9, 45);
  for (const lang of ['en', 'hi', 'bn']) {
    const format = options => new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', ...options }).format(date);
    assert.equal(messageTime(date, lang, now), format({}));
    assert.equal(messageTime(date, lang, new Date(2026, 11, 22)), format({ month: 'short', day: 'numeric' }));
    assert.equal(messageTime(date, lang, new Date(2027, 0, 1)), format({ month: 'short', day: 'numeric', year: 'numeric' }));
    assert.equal(messageTime('invalid', lang), '');
  }
});

test('message markup supports single-marker Chat syntax and legacy double-marker syntax', () => {
  assert.deepEqual(parseMessageMarkup('Hello **bold** and _italic_ with `code` and ~~old~~\nNext line'), [
    { type: 'text', text: 'Hello ' }, { type: 'bold', text: 'bold' }, { type: 'text', text: ' and ' },
    { type: 'italic', text: 'italic' }, { type: 'text', text: ' with ' }, { type: 'code', text: 'code' },
    { type: 'text', text: ' and ' }, { type: 'strike', text: 'old' }, { type: 'text', text: '\nNext line' },
  ]);
  assert.deepEqual(parseMessageMarkup('*bold* _italic_ ~old~ __under__'), [
    { type: 'bold', text: 'bold' }, { type: 'text', text: ' ' }, { type: 'italic', text: 'italic' },
    { type: 'text', text: ' ' }, { type: 'strike', text: 'old' }, { type: 'text', text: ' ' },
    { type: 'underline', text: 'under' },
  ]);
  assert.deepEqual(parseMessageMarkup('**unclosed and `open'), [{ type: 'text', text: '**unclosed and `open' }]);
  assert.deepEqual(parseMessageMarkup(''), []);
  assert.deepEqual(parseMessageMarkup(null), []);
  assert.deepEqual(parseMessageMarkup('plain text'), [{ type: 'text', text: 'plain text' }]);
  assert.deepEqual(parseMessageMarkup('**a** **b**'), [{ type: 'bold', text: 'a' }, { type: 'text', text: ' ' }, { type: 'bold', text: 'b' }]);
  assert.deepEqual(parseMessageMarkup('> **Asha:** hello\n> second line'), [
    { type: 'quote', text: '**Asha:** hello\nsecond line' },
  ]);
  assert.deepEqual(parseMessageMarkup('- one\n- two\n3. third\n4. fourth'), [
    { type: 'list', ordered: false, items: ['one', 'two'] },
    { type: 'list', ordered: true, start: 3, items: ['third', 'fourth'] },
  ]);
});

test('composer selection wrapping adds, unwraps and inserts markers with correct caret ranges', () => {
  assert.deepEqual(wrapMessageSelection('hello world', 0, 5, '**'), { text: '**hello** world', selectionStart: 2, selectionEnd: 7 });
  assert.deepEqual(wrapMessageSelection('hi', 2, 2, '`'), { text: 'hi``', selectionStart: 3, selectionEnd: 3 });
  assert.deepEqual(wrapMessageSelection('**hello** world', 2, 7, '**'), { text: 'hello world', selectionStart: 0, selectionEnd: 5 });
  assert.deepEqual(wrapMessageSelection('**hello** world', 0, 9, '**'), { text: 'hello world', selectionStart: 0, selectionEnd: 5 });
  assert.deepEqual(wrapMessageSelection('one two', 4, 7, '_'), { text: 'one _two_', selectionStart: 5, selectionEnd: 8 });
  assert.deepEqual(wrapMessageSelection('abc', 10, 20, '~~'), { text: 'abc~~~~', selectionStart: 5, selectionEnd: 5 });
  assert.deepEqual(wrapMessageSelection('abc', -5, 2, '**'), { text: '**ab**c', selectionStart: 2, selectionEnd: 4 });
  assert.deepEqual(wrapMessageSelection('under', 0, 5, '__'), { text: '__under__', selectionStart: 2, selectionEnd: 7 });
});

test('format helpers support underline, block quote and link labels', () => {
  assert.deepEqual(applyMessageFormat('under', 0, 5, 'underline'), { text: '__under__', selectionStart: 2, selectionEnd: 7 });
  assert.deepEqual(applyMessageFormat('__under__', 0, 9, 'underline'), { text: 'under', selectionStart: 0, selectionEnd: 5 });
  assert.equal(applyMessageFormat('line', 0, 4, 'quote').text, '> line');
  assert.equal(applyMessageFormat('> line', 0, 6, 'quote').text, 'line');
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

test('conversation ordering follows recency and ignores conversation stars', () => {
  const sorted = sortConversations([
    { id: 'a', updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'b', updatedAt: '2026-12-03T10:00:00Z', starred: true },
    { id: 'c', updatedAt: '2026-12-02T10:00:00Z' },
    { id: 'd', updatedAt: '2026-12-04T10:00:00Z', starred: true },
  ]);
  assert.deepEqual(sorted.map(row => row.id), ['d', 'b', 'c', 'a']);
  assert.deepEqual(sortConversations(null), []);
});

test('Home Unread and Thread switches filter real conversation fields and loaded thread ids', () => {
  const rows = [
    { id: 'a', unreadCount: 2, lastMessage: { replyToId: null } },
    { id: 'b', unreadCount: 0, lastMessage: { replyToId: null } },
    { id: 'c', unreadCount: 0, lastMessage: { replyToId: 'root' } },
    { id: 'd', unreadCount: 1, lastMessage: null },
  ];
  assert.deepEqual(filterHomeConversations(rows, { unreadOnly: true }).map(row => row.id), ['a', 'd']);
  assert.deepEqual(filterHomeConversations(rows, { threadsOnly: true }).map(row => row.id), ['c']);
  assert.deepEqual(filterHomeConversations(rows, { threadsOnly: true, threadIds: new Set(['b', 'd']) }).map(row => row.id), ['b', 'c', 'd']);
  assert.deepEqual(filterHomeConversations(rows, { unreadOnly: true, threadsOnly: true, threadIds: new Set(['d']) }).map(row => row.id), ['d']);
  assert.deepEqual(filterHomeConversations(null, { unreadOnly: true }), []);
});

test('mentions render display-name chips while message bodies keep the email token', () => {
  const members = [{ uid: 'u2', email: 'asha.rao@example.com' }, { uid: 'u3', email: 'ben@example.com', displayName: 'Ben Thomas' }];
  assert.equal(mentionDisplayLabel('@asha.rao@example.com', members), '@Asha Rao');
  assert.equal(mentionDisplayLabel('@ben@example.com', members), '@Ben Thomas');
  assert.equal(mentionDisplayLabel('@unknown@example.com', members), '@unknown@example.com');
  assert.equal(mentionDisplayLabel('plain', members), 'plain');
});

test('quote in reply renders a block quote without changing thread relationship', () => {
  const body = buildQuotedMessageBody({ authorName: 'Asha Rao', body: 'Original **note**' }, 'My reply');
  assert.equal(body, '> **Asha Rao:** Original note\n\nMy reply');
  assert.deepEqual(parseMessageMarkup(body), [
    { type: 'quote', text: '**Asha Rao:** Original note' },
    { type: 'text', text: '\nMy reply' },
  ]);
  assert.equal(buildQuotedMessageBody(null, 'Plain'), 'Plain');
});

test('keyboard shortcuts follow Chat defaults and require enabling navigation shortcuts', () => {
  assert.equal(messageShortcut('?', { enabled: false }), 'help');
  assert.equal(messageShortcut('/', { enabled: false }), null);
  assert.equal(messageShortcut('/', { enabled: true }), 'search');
  assert.equal(messageShortcut('/', { typing: true, enabled: true }), null);
  assert.equal(messageShortcut('q', { enabled: true }), 'new-chat');
  assert.equal(messageShortcut('k', { ctrlKey: true, shiftKey: true, enabled: true }), 'new-chat');
  assert.equal(messageShortcut('c', { enabled: true, prefix: 'h' }), 'focus-dms');
  assert.equal(messageShortcut('r', { enabled: true, prefix: 'h' }), 'focus-home');
  assert.equal(messageShortcut('h', { enabled: true }), 'prefix-h');
  assert.equal(messageShortcut('o', { ctrlKey: true, enabled: true }), 'browse-spaces');
  assert.equal(messageShortcut('i', { ctrlKey: true, enabled: true }), 'create-space');
  assert.equal(messageShortcut('s', { ctrlKey: true, enabled: true }), 'focus-reply');
  assert.equal(messageShortcut('r', { enabled: true }), 'focus-reply');
  assert.equal(messageShortcut('g', { ctrlKey: true, enabled: true }), 'open-menu');
  assert.equal(messageShortcut('j', { ctrlKey: true, enabled: true }), 'focus-last');
  assert.equal(messageShortcut('ArrowDown', { enabled: true }), 'next-conversation');
  assert.equal(messageShortcut('ArrowUp', { enabled: true }), 'previous-conversation');
  assert.equal(messageShortcut('c', { enabled: true }), null);
  assert.equal(messageShortcut('k', { enabled: true }), null);
  assert.equal(messageShortcut('?', { enabled: true, dialogOpen: true }), null);
});

test('same-origin Meeting and Calendar links become in-app route previews without opening new tabs', () => {
  const origin = 'https://app.visionary.test';
  const meetingId = '11111111-1111-4111-8111-111111111111';
  const meet = `https://app.visionary.test/dashboard/meetings?meeting=${meetingId}&code=ABC123`;
  assert.equal(internalMessageRoute(meet, origin), `/dashboard/meetings?meeting=${meetingId}&code=ABC123`);
  assert.equal(internalMessageRoute('https://evil.example/dashboard/meetings?meeting=x', origin), '');
  assert.equal(internalMessageRoute('https://app.visionary.test/dashboard/unknown', origin), '');
  assert.equal(internalMessageRoute('/dashboard/meetings', origin), '');
  assert.equal(internalMessageRoute('javascript:alert(1)', origin), '');
  assert.equal(internalMessageRoute(meet, ''), '');
  assert.deepEqual(linkPreviewFromText(`Join ${meet}`, origin), {
    href: meet, label: meet, host: 'Meet', route: `/dashboard/meetings?meeting=${meetingId}&code=ABC123`, app: 'meetings',
  });
  assert.deepEqual(linkPreviewFromText('Open [Weekly sync](https://app.visionary.test/dashboard/calendar?event=abc&view=day)', origin), {
    href: 'https://app.visionary.test/dashboard/calendar?event=abc&view=day',
    label: 'Weekly sync', host: 'Calendar', route: '/dashboard/calendar?event=abc&view=day', app: 'calendar',
  });
  assert.deepEqual(linkPreviewFromText('Read [Docs](https://www.example.com/a?b=1) today', origin), {
    href: 'https://www.example.com/a?b=1', label: 'Docs', host: 'example.com',
  });
  assert.deepEqual(linkPreviewFromText('Go https://example.org/path now', origin), {
    href: 'https://example.org/path', label: 'https://example.org/path', host: 'example.org',
  });
  assert.equal(linkPreviewFromText('[bad](javascript:alert(1))', origin), null);
});

test('workspace directory normalization and enrichment keep people consistent and member-scoped', () => {
  const people = normalizeDirectoryPeople({ people: [
    { uid: 'me', email: 'me@example.com', displayName: 'Me' },
    { uid: 'u2', email: 'asha@example.com', displayName: 'Asha Rao', photoURL: 'https://cdn.example.com/a.png', role: 'member' },
    { uid: 'u2', email: 'asha@example.com' },
    { uid: 'u3', email: 'ben@example.com', photoURL: 'javascript:alert(1)' },
    null,
  ] }, { selfUid: 'me', selfEmail: 'me@example.com' });
  assert.deepEqual(people.map(person => [person.uid, Boolean(person.self)]), [['me', true], ['u2', false], ['u3', false]]);
  assert.equal(people[1].displayName, 'Asha Rao');
  assert.equal(people[1].photoURL, 'https://cdn.example.com/a.png');
  assert.equal(people[1].role, 'member');
  assert.equal(people[2].displayName, 'Ben');
  assert.equal(people[2].photoURL, '');
  const contacts = normalizeDirectoryPeople({ contacts: [{ email: 'self@example.com', self: true }, { id: 'x', email: 'x@example.com', name: 'Xavier' }] });
  assert.deepEqual(contacts.map(person => [person.uid, person.email, person.displayName, Boolean(person.self)]), [
    ['self@example.com', 'self@example.com', 'Self', true],
    ['x', 'x@example.com', 'Xavier', false],
  ]);
  assert.deepEqual(normalizeDirectoryPeople(null), []);
  const members = [
    { uid: 'u2', email: 'asha@example.com' },
    { uid: 'u9', email: 'other@example.com', displayName: 'Other', photoURL: 'https://cdn.example.com/o.png' },
  ];
  const enriched = enrichPeopleWithDirectory(members, people);
  assert.equal(enriched.length, 2);
  assert.equal(enriched[0].displayName, 'Asha Rao');
  assert.equal(enriched[0].photoURL, 'https://cdn.example.com/a.png');
  assert.equal(enriched[1].displayName, 'Other');
  assert.equal(enriched[1].photoURL, 'https://cdn.example.com/o.png');
  assert.deepEqual(enrichPeopleWithDirectory(members, []), members);
});

test('meeting, calendar and slash-command helpers default safely and never leak participants', () => {
  assert.equal(parseMeetCommand('/meet'), true);
  assert.equal(parseMeetCommand('  /meet  '), true);
  assert.equal(parseMeetCommand('/MEET'), true);
  assert.equal(parseMeetCommand('/meeting'), false);
  assert.equal(parseMeetCommand('/meet now'), false);
  assert.equal(parseMeetCommand(''), false);
  assert.equal(parseMeetCommand(null), false);
  const meetingId = '11111111-1111-4111-8111-111111111111';
  assert.equal(meetingJoinPath({ id: meetingId, joinCode: 'ABC123' }), `/dashboard/meetings?meeting=${meetingId}&code=ABC123`);
  assert.equal(meetingJoinPath(meetingId), `/dashboard/meetings?meeting=${meetingId}`);
  assert.equal(meetingJoinPath(null), '/dashboard/meetings');
  const sidebar = meetingSidebarItems([
    { id: 'm1', title: 'Later', status: 'scheduled', scheduledAt: '2026-12-24T12:00:00.000Z', participants: [{ email: 'secret@example.com' }] },
    { id: 'm2', title: 'Live', status: 'active', joinCode: 'LIVE', participants: [{ email: 'hidden@example.com' }] },
    { id: 'm3', title: 'Ended', status: 'ended' },
    { id: 'm4', title: 'Earlier', status: 'scheduled', scheduledAt: '2026-12-24T09:00:00.000Z' },
    { id: '', title: 'Invalid' },
  ], { limit: 5 });
  assert.deepEqual(sidebar.map(row => row.id), ['m2', 'm4', 'm1']);
  assert.ok(sidebar.every(row => !Object.prototype.hasOwnProperty.call(row, 'participants')));
  assert.ok(!JSON.stringify(sidebar).includes('secret') && !JSON.stringify(sidebar).includes('hidden'));
  assert.equal(meetingSidebarItems(Array.from({ length: 8 }, (_, index) => ({ id: `m${index}`, status: 'scheduled' })), { limit: 3 }).length, 3);
  assert.deepEqual(meetingSidebarItems(null), []);

  const range = nextHourRange(new Date(2026, 11, 24, 10, 15, 30));
  assert.equal(dateTimeInputValue(range.start), '2026-12-24T11:00');
  assert.equal(dateTimeInputValue(range.end), '2026-12-24T12:00');
  assert.equal(range.end.getTime() - range.start.getTime(), 3600000);
  assert.equal(dateTimeInputValue(nextHourRange(new Date(2026, 11, 24, 10, 0, 0, 0)).start), '2026-12-24T11:00');
  const parsed = parseDateTimeInputValue('2026-12-24T11:30');
  assert.ok(parsed instanceof Date);
  assert.equal(dateTimeInputValue(parsed), '2026-12-24T11:30');
  assert.equal(parseDateTimeInputValue('2026-02-31T10:00'), null);
  assert.equal(parseDateTimeInputValue('2026-12-24'), null);
  assert.equal(parseDateTimeInputValue('bad'), null);
  assert.deepEqual(parseGuestEmails('Asha@Example.com, ben@example.com; asha@example.com bad'), {
    emails: ['asha@example.com', 'ben@example.com'], invalid: ['bad'],
  });
  assert.deepEqual(parseGuestEmails(''), { emails: [], invalid: [] });

  const eventId = '22222222-2222-4222-8222-222222222222';
  assert.equal(calendarEventPath({ id: eventId, startsAt: '2026-12-24T11:00:00.000Z' }),
    `/dashboard/calendar?event=${eventId}&date=2026-12-24T11%3A00%3A00.000Z&view=day`);
  assert.equal(calendarEventPath({ id: 'bad', startsAt: '2026-12-24T11:00:00.000Z' }), '/dashboard/calendar');
  assert.equal(calendarEventPath({ id: eventId }, '2026-12-24T11:00:00.000Z'),
    `/dashboard/calendar?event=${eventId}&date=2026-12-24T11%3A00%3A00.000Z&view=day`);
  assert.equal(calendarEventPath({}, 'bad'), '/dashboard/calendar');
});

test('a link to an older message advances each cursor once and stops after five additional pages', () => {
  const messageId = 'aaaaaaaa-bbbb-4ccc-addd-000000000001';
  const requested = new Set();
  const next = (cursor, patch = {}) => linkedMessageStep({
    messageId, messages: [], requested, lastPage: { hasMore: true, nextCursor: cursor }, ...patch,
  });
  assert.equal(next('page', { waiting: true }).action, 'wait');
  assert.equal(next('page', { failed: true }).action, 'error');
  assert.equal(next('page', { messageId: 'invalid' }).action, 'missing');
  assert.equal(next('page', { lastPage: { hasMore: false } }).action, 'missing');
  for (let i = 1; i <= 5; i++) {
    const cursor = 'page-' + i;
    assert.deepEqual(next(cursor), { action: 'fetch', cursor });
    requested.add(cursor);
    assert.equal(next(cursor).action, 'error');
  }
  assert.equal(next('page-6').action, 'limit');
});

test('a reply reached through an older message link opens its loaded root, never a guessed thread', () => {
  const messageId = 'aaaaaaaa-bbbb-4ccc-addd-000000000002';
  const rows = [{ id: messageId, replyToId: 'parent' }, { id: 'parent', replyToId: 'root' }];
  const plan = messages => linkedMessageStep({ messageId, messages, requested: new Set(), lastPage: { hasMore: true, nextCursor: 'before' } });
  assert.equal(plan(rows).action, 'fetch');
  assert.deepEqual(plan([...rows, { id: 'root' }]), { action: 'thread', rootId: 'root' });
});
