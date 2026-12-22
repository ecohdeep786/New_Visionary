import { fileRecipients } from './fileRecipients.js';

export const typeOptions = [
  ['all', 'All types'], ['folder', 'Folders'], ['file', 'Files'], ['shortcut', 'Shortcuts'], ['document', 'Documents'],
  ['sheet', 'Spreadsheets'], ['slide', 'Presentations'], ['form', 'Forms'], ['canvas', 'Canvases'], ['project', 'Projects'],
  ['pdf', 'PDFs'], ['image', 'Images'], ['text', 'Text files'],
  ['audio', 'Audio'], ['video', 'Videos'], ['archive', 'Archives'], ['other', 'Other files'],
];

export const searchPeople = { owner: 'Owner', creator: 'Created by', from: 'Shared by', to: 'Shared with' };
export const personIssue = 'Enter one complete email address or “me”.';

export function fileSearchPerson(value) {
  const text = value.trim().toLowerCase();
  if (text === 'me') return text;
  if (/[\x00-\x1f\x7f,;:<>()\u005b\u005d\\"]/u.test(text)) return null;
  return fileRecipients(text).emails?.[0] || null;
}

const invalid = 'Check the search operator or put the whole term in quotes.';
const repeat = 'Use one value per filter.';
const badDate = 'Use a valid date in YYYY-MM-DD format.';
const calendar = text => /^\d{4}-\d\d-\d\d$/u.test(text) && !text.startsWith('0000')
  && Number.isFinite(Date.parse(text)) && new Date(text).toISOString().startsWith(text);

// Strict on known operators. Unknown and quoted tokens stay literal, so
// "owner:me.txt" and other filenames containing colons are searchable.
export function parseFileSearch(value, supportedTypes) {
  const filters = {}, people = {}, dates = {}, terms = [];
  const source = value.trim();
  const seen = new Set();
  const tokens = source.match(/(?:[^\s"]+|"[^"]*")+/gu) || [];
  if ((source.match(/"/gu) || []).length % 2) return { issue: 'Close the quotation marks to search a phrase.' };
  const unquote = text => text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;
  for (const token of tokens) {
    const match = /^(type|owner|creator|from|to|sharedwith|title|is|in|after|before):(.*)$/iu.exec(token);
    if (!match) {
      terms.push(unquote(token));
      continue;
    }
    let key = match[1].toLowerCase();
    const text = unquote(match[2]);
    const arg = text.toLowerCase();
    if (key === 'sharedwith') key = 'to';
    if (key === 'is' && ['trashed', 'trash'].includes(arg)) key = 'in';
    if (seen.has(key)) return { issue: repeat };
    seen.add(key);
    if (key === 'type' && supportedTypes.includes(arg)) filters.type = arg;
    else if (key === 'owner' && ['me', 'others'].includes(arg)) filters.owner = arg;
    else if (Object.hasOwn(searchPeople, key)) {
      const person = fileSearchPerson(arg);
      if (!person) return { issue: personIssue };
      people[key] = person;
      if (key === 'owner') filters.owner = null;
    } else if (key === 'title' && text.trim()) {
      if (text.length > 100) return { issue: 'Use up to 100 characters per text field.' };
      filters.title = text.trim();
    } else if (key === 'is' && arg === 'starred') filters.star = '1';
    else if (key === 'in' && ['trash', 'trashed', 'shared', 'my', 'home'].includes(arg)) {
      filters.view = arg === 'trashed' ? 'trash' : arg;
      filters.folder = null;
    } else if (key === 'after' || key === 'before') {
      if (!calendar(arg)) return { issue: badDate };
      if (key === 'after') dates.from = arg;
      else {
        dates.to = new Date(Date.parse(arg) - 86400000).toISOString().slice(0, 10);
        if (!calendar(dates.to)) return { issue: badDate };
      }
    } else return { issue: invalid };
  }
  if (dates.from || dates.to) {
    if (dates.from && dates.to && dates.from > dates.to) return { issue: 'The end date must be on or after the start date.' };
    Object.assign(filters, { date: 'custom', from: dates.from || null, to: dates.to || null });
  }
  const q = terms.join(' ').trim();
  if (q.length > 100) return { issue: 'Use up to 100 characters per text field.' };
  if (people.from === 'me' && people.to === 'me') return { issue: 'Choose a different sender or recipient.' };
  return { filters: { ...filters, q: q || null }, people };
}

export function fileSearch(value, supportedTypes) {
  const { filters, issue, people } = parseFileSearch(value, supportedTypes);
  if (issue) return { q: value.trim() || null };
  if (filters.star && !filters.view) {
    delete filters.star;
    Object.assign(filters, { view: 'starred', folder: null });
  }
  return Object.keys(people).length ? { ...filters, people } : filters;
}

// An opaque browser history token keeps addresses out of URLs, caches and
// recent searches. Tokens expire on a workspace change or page reload.
export function fileSearchHistory() {
  const entries = new Map();
  return {
    save(people, q, title) {
      const privateText = [q, title].some(term => term?.includes('@'));
      const item = { people, ...(privateText ? { q, title } : {}) };
      if (!Object.keys(people).length && !privateText) return { people: null, q, title };
      const key = crypto.randomUUID();
      entries.set(key, item);
      if (entries.size > 20) entries.delete(entries.keys().next().value);
      return { people: key, q: privateText ? null : q, title: privateText ? null : title };
    },
    read(key) { return entries.get(key); },
  };
}

// Hold addresses in the current browser session, outside the URL, persisted
// query cache and history state. A different identity invalidates prior keys.
const searches = new WeakMap();
export function scopedFileSearch(session, scope) {
  let value = searches.get(session);
  if (!value || value.scope !== scope) {
    value = { scope, history: fileSearchHistory() };
    searches.set(session, value);
  }
  return value.history;
}

export function homeFileDestination(text, history) {
  const parsed = parseFileSearch(text, typeOptions.map(([key]) => key));
  if (parsed.issue) return { issue: parsed.issue };
  const { filters, people } = parsed;
  const fields = {
    view: 'home', ...filters,
    ...history.save(people, filters.q, filters.title),
    ...(['shared', 'my'].includes(filters.view) ? { depth: 'tree' } : {}),
    ...(filters.q ? { sort: 'relevance', direction: 'desc' } : {}),
  };
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) if (value) params.set(key, value);
  return { to: '/dashboard/files?' + params };
}
