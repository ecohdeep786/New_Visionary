import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionLanguage, sessionMessage, sessionText } from '../src/lib/sessionRecovery.js';
import { safeReturnTo } from '../src/lib/authReturnTo.js';
import { workspaceText } from '../src/lib/workspaceStrings.js';
import { recoveryText } from '../src/lib/readRecovery.js';

const login = (target, path = '/login') => new URL('https://visionary.org.in' + path + '?' + new URLSearchParams({ returnTo: target }));
const down = { status: 503, message: 'private provider response' };

test('session recovery uses supported browser languages before any account has been verified', () => {
  assert.equal(sessionLanguage(['ta-IN', 'hi-IN', 'en']), 'hi');
  assert.equal(sessionLanguage(['bn-BD']), 'bn');
  assert.equal(sessionLanguage(['en-US', 'bn']), 'en');
  assert.equal(sessionLanguage(['fr', 'de']), 'en');
  assert.equal(sessionLanguage(), 'en');
});

for (const locale of ['en', 'hi', 'bn']) {
  test('session recovery in ' + locale + ' identifies only known sections while preserving the validated destination', () => {
    for (const section of ['learn', 'classes', 'practice']) {
      const target = '/dashboard/' + section + '?view=history&node=private-note';
      const route = login(target + '&access_token=remove-this');
      const first = sessionMessage(locale, route, down);
      const retry = sessionMessage(locale, route, down, { retried: true });
      assert.notEqual(first.title, retry.title);
      assert.ok(first.detail.includes(workspaceText(locale, section)));
      assert.doesNotMatch(JSON.stringify([first, retry]), /private|remove-this|history|https|\{page\}/);
      assert.equal(safeReturnTo(route), target);
    }
    const route = login('/dashboard/learn');
    assert.equal(sessionMessage(locale, route, { status: 429 }).title, recoveryText(locale, 'limited'));
    assert.equal(sessionMessage(locale, route, down, { offline: true }).title, recoveryText(locale, 'offline'));
    assert.equal(sessionMessage(locale, route, { status: 403 }).detail, recoveryText(locale, 'blocked'));
    assert.equal(sessionMessage(locale, login('/dashboard/learn', '/register'), down).detail, sessionText(locale, 'registration'));
  });
}

test('return links outside the permitted workspace do not supply recovery copy', () => {
  for (const destination of ['/login', '//other.example/dashboard/learn', 'https://other.example/dashboard/classes', '/dashboard/unknown?note=private']) {
    assert.equal(sessionMessage('en', login(destination), down).detail, sessionText('en', 'generic'));
  }
});
