import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const forms = () => read('src/pages/dashboard/WorkspaceForms.jsx');
const format = () => read('src/lib/formFormat.js');
const css = () => read('src/styles/forms-google-material3.css');

test('responder links prefer the server responder-link endpoint and keep honest signed-in fallbacks', () => {
  const source = forms();
  for (const token of [
    "typeof client.formResponderLink === 'function'",
    'await client.formResponderLink(itemId)',
    'copyTextWithFallback',
    'navigator.clipboard.writeText',
    "document.execCommand('copy')",
    'setLinkDialogUrl(url)',
    'forms-link-dialog',
    "t('Publish this form before copying a response link.')",
    "t('Response link copied.')",
    "t('Workspace response link copied.')",
    "t('Select and copy the link below.')",
    "t('Copy responder link')",
    "t('Responder link')",
    "t('Response links require responders to sign in with a Visionary account. Anonymous public links are not available.')",
    "filesClient.createLink(itemId, 'viewer', null)",
    "direct.searchParams.set('fill', '1')",
  ]) assert.ok(source.includes(token), `WorkspaceForms responder link flow exposes ${token}`);
  const responderLinkAt = source.indexOf('await client.formResponderLink(itemId)');
  const filesLinkAt = source.indexOf("filesClient.createLink(itemId, 'viewer', null)");
  assert.ok(responderLinkAt > 0 && filesLinkAt > responderLinkAt, 'server responder link is attempted before the legacy Files link fallback');
  assert.ok(source.includes("const unavailable = !cause?.status || [404, 501, 503].includes(cause.status);"), 'only missing-server failures fall back from the responder-link route');
  assert.equal(/https?:\/\/[^\s'"]*forms\.gle/i.test(source), false, 'no fake public Google Forms link');
});

test('Link to Sheets uses server-authoritative sync when capability is advertised and merges safely on old servers', () => {
  const source = forms();
  const helper = format();
  for (const token of [
    'query.data?.capabilities?.sheetSync === true',
    'sheetSyncCapable',
    'if (sheetSyncCapable || tab !== \'responses\' || !content?.linkedSheetId',
    'void syncSheetFallback()',
    'mergeResponseSheet(detail.content, generated)',
    "buildResponseSheet(title, contentRef.current.questions || [], responsesList, { id: itemId, title })",
    'client.save(current.linkedSheetId',
    "typeof client.syncFormSheet === 'function'",
    "t('Sync now')",
    "t('Syncing…')",
    "t('Linked spreadsheet is unavailable')",
    'sheetDetailQuery',
    'client.detail(content.linkedSheetId, signal)',
    'sheetUnavailable',
    'void unlinkSheet()',
    'await commitSheetLink(sheetId)',
    'isResponseDestination(detail, current.linkedSheetId, itemId)',
    'const saved = await saveNow(next);',
    "await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'item', itemId] })",
    'function sheetSyncErrorFrom(result)',
    "result?.sheetSync?.error",
    "error === 'sheet_unavailable' || error === 'invalid_link'",
    "t('Spreadsheet could not be synced.')",
  ]) assert.ok(source.includes(token), `WorkspaceForms Link to Sheets flow exposes ${token}`);
  assert.ok(helper.includes('export function mergeResponseSheet'), 'formFormat exports the legacy merge helper');
  assert.equal(source.includes('const workbook = buildResponseSheet(formTitle, questions, responsesList);'), false, 'legacy effect no longer overwrites the whole workbook without merging');
  assert.ok(helper.includes('linkedFormId') && helper.includes('linkedFormTitle'), 'new response sheets carry linked form metadata');
  assert.doesNotMatch(source, /deleteItemForever\(sheetId\)/, "a failed form save must never permanently delete a response workbook");
  // When capabilities.sheetSync is true the fallback effect must exit before any client save call.
  const effectStart = source.indexOf('// Legacy-server fallback only');
  const effectEnd = source.indexOf('async function saveNow', effectStart);
  const effect = source.slice(effectStart, effectEnd);
  assert.ok(effect.includes('sheetSyncCapable'), 'fallback effect is gated by the server capability');
  assert.equal(effect.includes('client.save('), false, 'fallback effect body no longer contains the writer (moved into guarded helper)');
  const helperStart = source.indexOf('async function syncSheetFallback()');
  assert.ok(helperStart > 0 && source.indexOf('mergeResponseSheet(detail.content, generated)', helperStart) > helperStart);
});

test('file upload answers expose owner download actions with honest 403/503 handling', () => {
  const source = forms();
  for (const token of [
    'async function openUploadedFile(file)',
    'const { blob } = await filesClient.content(file.itemId);',
    "downloadBlob(blob, file.name || t('File'))",
    "cause?.status === 403",
    "t('You do not have access to this file.')",
    "cause?.status === 503",
    "t('Files storage is unavailable. Try again later.')",
    "cause?.status === 404",
    "t('This file is no longer available.')",
    'function renderResponseFiles(files)',
    'forms-file-link',
    "t('Download {name}', { name })",
    'renderResponseFiles(files)',
    'renderResponseFiles(item.fileAnswers)',
    'renderResponseFiles(entry.files)',
    'forms-response-file-error',
    "await filesClient.upload(file, { parentId: null })",
    "t('File upload failed. Files storage may be unavailable.')",
  ]) assert.ok(source.includes(token), `WorkspaceForms uploaded-file response flow exposes ${token}`);
  const individual = source.slice(source.indexOf('className="forms-individual"'), source.indexOf('{tab === \'settings\' && <div className="forms-settings-page">'));
  assert.ok(individual.includes('renderResponseFiles(files)'), 'Individual response view renders file download actions');
  assert.ok(individual.includes('files.length > 0'), 'Individual view detects uploaded file answers before falling back to text formatting');
  const summary = source.slice(source.indexOf('function renderSummaryCard'), source.indexOf('return <div className="v-page v-apps-page v-forms-editor"'));
  assert.ok(summary.includes('renderResponseFiles(item.fileAnswers)'), 'Summary view renders file download actions');
});

test('embedded form images try the form-scoped embedded media route before Files content fallback', () => {
  const source = forms();
  for (const token of [
    "typeof client?.embeddedMedia === 'function'",
    'await client.embeddedMedia(formItemId, itemId)',
    'const { blob } = await filesClient.content(itemId);',
    'if (media?.url)',
    'if (media?.blob)',
  ]) assert.ok(source.includes(token), `FormFileImage exposes ${token}`);
  for (const token of ['formItemId', 'client={client}', 'filesClient={filesClient}']) assert.ok(source.includes(token), `FormFileImage props thread ${token}`);
  const invocations = source.match(/<FormFileImage\b[^>]*>/g) || [];
  assert.ok(invocations.length >= 12, `all form image surfaces use FormFileImage (${invocations.length})`);
  for (const tag of invocations) {
    assert.ok(tag.includes('formItemId={itemId}'), `FormFileImage invocation threads the form item id: ${tag}`);
    assert.ok(tag.includes('client={client}'), `FormFileImage invocation threads the apps client: ${tag}`);
    assert.ok(tag.includes('filesClient={filesClient}'), `FormFileImage invocation threads the Files client: ${tag}`);
  }
});

test('Forms can share a published or unpublished form into Chat through existing conversations and messages APIs', () => {
  const source = forms();
  for (const token of [
    'const canSendToChat = typeof client.conversations === \'function\' && typeof client.sendMessage === \'function\'',
    'chatConversationsQuery',
    'queryFn: ({ signal }) => client.conversations(signal)',
    'async function sendFormToChat()',
    'await client.sendMessage(chatTarget, { body, replyToId: null, attachmentItemId: itemId })',
    "t('Send to Chat')",
    'openChatDialog',
    'forms-chat-dialog',
    'conversationName(conversation, account?.id',
    "t('Form sent to Chat.')",
  ]) assert.ok(source.includes(token), `WorkspaceForms Chat share flow exposes ${token}`);
  assert.ok(source.includes("{canSendToChat && <button type=\"button\" role=\"menuitem\" onClick={() => { close(); openChatDialog(); }}>{t('Send to Chat')}</button>}"));
});

test('Forms interconnection styles cover spreadsheet warnings, file links and Chat dialog', () => {
  const styles = css();
  for (const token of [
    '.forms-sheet-warning', '.forms-response-file-error', '.forms-response-files', '.forms-file-link',
    '.forms-question-files', '.forms-chat-dialog', '.forms-chat-field', '.forms-link-dialog',
  ]) assert.ok(styles.includes(token), `Forms stylesheet defines ${token}`);
  assert.equal(/https?:\/\//.test(styles), false, 'no remote assets in Forms stylesheet');
});
