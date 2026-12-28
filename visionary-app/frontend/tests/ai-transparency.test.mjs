import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiTransparencyCopy } from '../src/lib/aiTransparencyCopy.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('AI transparency and reply-feedback labels ship in English, Hindi and Bengali', () => {
  const keys = [
    'AI-generated',
    'AI can make mistakes. Check important facts before relying on a reply.',
    'Ask uses your question and any lesson you attach. AI replies can be wrong. Check important facts.',
    'Copilot is an AI assistant and can make mistakes. Review the plan and file changes before applying them.',
    'Was this reply helpful?', 'Was this plan helpful?', 'Rate this reply', 'Rate this plan',
    'Helpful', 'Not helpful', 'Thanks for the feedback.', 'Feedback could not be saved.',
    'Feedback limit reached. Try again later.', 'Your account changed. Reopen this page to rate this again.',
    'Try again',
  ];
  for (const key of keys) {
    assert.equal(aiTransparencyCopy('en')(key), key);
    for (const locale of ['hi', 'bn']) {
      const value = aiTransparencyCopy(locale)(key);
      assert.ok(value.trim(), `${key} has ${locale} copy`);
      assert.notEqual(value, key, `${key} is translated for ${locale}`);
    }
  }
});

test('Ask and Build label AI output, state limits and inputs, and keep the human apply/retry controls', () => {
  const landing = read('src/components/dashboard/GuideLanding.jsx');
  const composer = read('src/components/dashboard/GuideDraftComposer.jsx');
  const conversations = read('src/components/dashboard/GuideConversations.jsx');
  const copilot = read('src/components/dashboard/ProjectCopilotPanel.jsx');
  assert.match(landing, /Ask uses your question and any lesson you attach\. AI replies can be wrong\. Check important facts\./);
  assert.match(composer, /AI can make mistakes\. Check important facts before relying on a reply\./);
  assert.match(conversations, /guide-turn-badge/);
  assert.match(conversations, /<ReplyFeedback accountId=\{uid\} locale=\{locale\} surface="ask" kind="reply" \/>/);
  assert.match(copilot, /Copilot is an AI assistant and can make mistakes\. Review the plan and file changes before applying them\./);
  assert.match(copilot, /<ReplyFeedback key=\{run\.runId\} accountId=\{accountId\} locale=\{locale\} surface="build" kind="plan" \/>/);
  assert.match(copilot, /Apply to source draft/);
});

test('Reply feedback reuses the account feedback command without sending transcript or private context', () => {
  const feedback = read('src/components/dashboard/ReplyFeedback.jsx');
  assert.match(feedback, /createFeedbackClient/);
  assert.match(feedback, /version: 1, commandId: crypto\.randomUUID\(\), surface, rating, comment: ''/);
  assert.match(feedback, /mounted\.current/);
  assert.match(feedback, /role="status"/);
  assert.match(feedback, /role="alert"/);
  const command = feedback.match(/attempt\.current \|\|= (\{[\s\S]*?\});/)?.[1] ?? '';
  assert.ok(command, 'feedback command is present');
  assert.doesNotMatch(command, /turn|transcript|replyText|messageId|conversationId/);
});

test('Personalization and Profile share the same canvas, width and geometry for every role', () => {
  const css = read('src/styles/account-workflows.css');
  assert.match(css, /\.visionary-workspace\[data-role\] #main:has\(\.workspace-surface > \.settings-page\),[\s\S]*?\.visionary-workspace\[data-role\] \.workspace-surface:has\(> \.settings-page\)[\s\S]*?background: var\(--v-canvas\) !important/);
  assert.match(css, /\.settings-page:has\(\.settings-jump\) \{[^}]*max-width: var\(--page-frame, 74rem\)/);
  assert.match(css, /#main > \.workspace-surface:has\(> \.settings-page\) \{\s*overflow: clip;/);
  assert.match(css, /grid-template-columns: minmax\(0, 16rem\) minmax\(0,1fr\)/);
  assert.match(css, /@container preferences \(width < 51rem\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
});
