// This preview accepts text cues from a local file. Only the three values a
// player needs survive parsing. No stylesheet, region, markup or URL is used.
export const captionLimit = 512 * 1024;
const maximumCues = 2000;
const entities = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };
const invalid = () => new Error('Invalid caption file.');
const stamp = /^(?:(\d{2}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;

function seconds(value) {
  const parts = stamp.exec(value);
  if (!parts) throw invalid();
  return Number(parts[1] || 0) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) + Number(parts[4]) / 1000;
}

function plainText(lines) {
  const raw = lines.join('\n');
  if (raw.length > 4096 || raw.includes('-->')) throw invalid();
  return raw.replace(/<v(?:\.[^<>\s]+)?[ \t]+([^<>\n]+)>/gi, '$1 · ')
    .replace(/<\/?[a-z][^<>\n]*>|<[\d:.]+>/gi, '')
    .replace(/&(lt|gt|nbsp|amp|lrm|rlm);/g, (_, key) => entities[key]).trim();
}

export function parseWebVtt(source) {
  if (typeof source !== 'string' || source.length > captionLimit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(source)) throw invalid();
  const parts = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n(?:[ \t]*\n)+/);
  const header = parts.shift();
  if (!/^WEBVTT(?:[ \t][^\n]*)?(?:\n|$)/.test(header) || header.includes('-->')) throw invalid();
  const cues = [];
  let ends = [];
  for (const block of parts) {
    if (!block.trim() || /^(?:NOTE|STYLE|REGION)(?:[ \t\n]|$)/.test(block)) continue;
    const lines = block.split('\n');
    if (!lines[0].includes('-->')) lines.shift(); // Optional cue identifier.
    const timing = /^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t]+.*)?$/.exec(lines.shift()?.trim());
    if (!timing || cues.length >= maximumCues) throw invalid();
    const start = seconds(timing[1]), end = seconds(timing[2]);
    if (end <= start || start < (cues.at(-1)?.start || 0)) throw invalid();
    const text = plainText(lines);
    if (!text) throw invalid();
    ends = ends.filter(value => value > start);
    if (ends.push(end) > 8) throw invalid();
    cues.push({ start, end, text });
  }
  if (!cues.length) throw invalid();
  return cues;
}

export async function readLocalCaptions(file) {
  if (!(file instanceof Blob) || !/\.vtt$/i.test(file.name) || !file.size || file.size > captionLimit ||
      !['', 'text/vtt', 'text/plain', 'application/octet-stream'].includes(file.type.split(';')[0])) throw invalid();
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  return parseWebVtt(text);
}

export function cueTime(value, precise = false) {
  const seconds = Math.floor(value);
  const pad = number => String(number).padStart(2, '0');
  const fraction = precise ? value.toFixed(3).slice(-4).replace(/0+$/, '').replace(/^\.$/, '') : '';
  return (seconds >= 3600 ? pad(Math.floor(seconds / 3600)) + ':' : '') +
    pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60) + fraction;
}

export function nativeCueText(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
