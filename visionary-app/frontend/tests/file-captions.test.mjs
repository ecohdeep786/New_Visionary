import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { captionLimit, cueTime, nativeCueText, parseWebVtt, readLocalCaptions } from '../src/lib/fileCaptions.js';

const sample = '\uFEFFWEBVTT Lesson\r\nLanguage: en\r\n\r\n' +
  'NOTE Ignore local production notes\r\nprivate\r\n\r\n' +
  'STYLE\r\n::cue { color: red }\r\n\r\n' +
  '1\r\n00:01.020 --> 00:03.045 align:start\r\n<v Mira><b>Light</b> &amp; reflection\r\nদেখুন\r\n\r\n' +
  '00:02.200 --> 00:04.400\r\n<i>देखें</i>\r\n\r\n' +
  '01:02:03.004 --> 01:02:05.005\r\nx &lt; y';
const file = (body, name = 'lesson.vtt', type = 'text/vtt') => new File([body], name, { type });

test('local WebVTT supports Unicode, overlapping speakers, identifiers, cue settings and hour timestamps', async () => {
  const cues = await readLocalCaptions(file(sample, 'Lesson.VTT'));
  assert.deepEqual(cues, [
    { start: 1.02, end: 3.045, text: 'Mira · Light & reflection\nদেখুন' },
    { start: 2.2, end: 4.4, text: 'देखें' },
    { start: 3723.004, end: 3725.005, text: 'x < y' },
  ]);
  assert.equal(cueTime(cues[0].start), '00:01');
  assert.equal(cueTime(cues[2].start), '01:02:03');
  assert.equal(cueTime(.75, true), '00:00.75');
  assert.equal(nativeCueText('<tag> & text'), '&lt;tag&gt; &amp; text');
});

test('caption source must be a bounded local UTF-8 .vtt file', async () => {
  for (const value of ['https://example.invalid/lesson.vtt', file(sample, 'lesson.html'),
    file(sample, 'lesson.vtt', 'text/html'), file(new Uint8Array([0xff, 0x80])), file(''), file('x'.repeat(captionLimit + 1))]) {
    await assert.rejects(readLocalCaptions(value));
  }
  const untrusted = 'WEBVTT\n\n00:00.000 --> 00:01.000\n<img src="https://example.invalid/image">Welcome';
  assert.deepEqual(parseWebVtt(untrusted), [{ start: 0, end: 1, text: 'Welcome' }]);
});

test('malformed cue timing and excessive cue counts or overlap fail closed', () => {
  const cue = '00:00.000 --> 00:01.000\nText\n\n';
  for (const source of ['WEBVTT', cue, 'WEBVTT\n' + cue, 'WEBVTT\n\n00:95.000 --> 00:96.000\nText',
    'WEBVTT\n\n00:04.000 --> 00:03.500\nText', 'WEBVTT\n\n00:00.001 --> 00:01.000\nText\n' + cue,
    'WEBVTT\n\n00:00.000 --> 00:01.000\n' + 'x'.repeat(4097), 'WEBVTT\n\n' + cue.repeat(9),
    'WEBVTT\n\n00:00.000 --> 00:01.000\ntext\u0000',
    'WEBVTT\n\n' + Array.from({ length: 2001 }, (_, n) => cueTime(n) + '.000 --> ' + cueTime(n + 1) + '.000\nCue').join('\n\n')]) {
    assert.throws(() => parseWebVtt(source));
  }
});

test('only the preview session owns caption state, media URLs and scope-specific player keys', () => {
  const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const viewer = read('pages/dashboard/WorkspaceFiles.jsx');
  const player = read('components/dashboard/FileMedia.jsx');
  assert.equal(viewer.match(/FileMedia key=\{preview\.key \+ item\.capability\}/g)?.length, 2);
  assert.match(viewer, /JSON.stringify\(\[accountId, workspaceId, selectedId, detail\?\.revision/);
  assert.match(player, /node\.pause\(\)/);
  assert.match(player, /node\.removeAttribute\('src'\)/);
  assert.match(player, /URL\.revokeObjectURL\(url\)/);
  assert.match(player, /request !== sequence\.current/);
  assert.doesNotMatch(player + read('lib/fileCaptions.js'), /localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|dangerouslySetInnerHTML|innerHTML|\.upload\(/);
});
