import assert from 'node:assert/strict';
import test from 'node:test';
import { HELP_TOPICS, findHelpArticles } from '../src/data/helpTopics.js';

test('common support phrases return a real answer with its next action', () => {
  for (const [query, path] of [
    ['  FORGOT my password?  ', '/forgot-password'], ['cancel', '/dashboard/subscription'],
    ['install', '/download'], ['delete my data', '/privacy'], ['delete my account', '/privacy'],
    ['contact support', 'mailto:hello@visionary.org.in'], ['see my learning history', '/dashboard/learn'], ['career', '/professional'],
    ['education discount', '/contact#organization-enquiries'], ['report unsafe', 'mailto:safety@visionary.org.in'],
  ]) assert.ok(findHelpArticles(query).some(article => article.to === path), query);
  assert.equal(findHelpArticles('How much does it cost?')[0].to, '/pricing');
  assert.equal(findHelpArticles('I want to delete my account')[0].to, '/privacy');
  assert.deepEqual(findHelpArticles('change my email address').map(article => article.action), ['Email the account team']);
  assert.equal(findHelpArticles('change my password')[0].to, '/forgot-password');
  assert.deepEqual(findHelpArticles('forgot my password').map(article => article.to), ['/forgot-password']);
});

test('empty and unmatched queries have no answers', () => {
  for (const query of ['', '   ', 'how do I', 'zzx-absent']) assert.deepEqual(findHelpArticles(query), []);
});

test('every topic has a distinct address and each answer has a named destination', () => {
  assert.equal(new Set(HELP_TOPICS.map(topic => topic.id)).size, HELP_TOPICS.length);
  for (const topic of HELP_TOPICS) {
    assert.ok(topic.articles.length);
    for (const { q, a, to, action } of topic.articles) {
      assert.ok(q && a && action);
      assert.match(to, /^(\/|mailto:)/);
    }
  }
});
