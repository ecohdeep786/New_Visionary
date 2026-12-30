import { activeDocumentTab, contentWithActiveBlocks, newBlock } from './documentFormat.js';

export const sourceTypes = ['Book', 'Book section', 'Website', 'Journal article', 'Newspaper article', 'Film', 'TV series', 'TV episode', 'Miscellaneous'];
export const sourceStyles = ['MLA', 'APA', 'Chicago'];
export const fieldLimits = { title: 250, author: 140, given: 100, container: 180, publisher: 140, year: 4, pages: 40, url: 1024 };
export const referenceTitle = { MLA: 'Works cited', APA: 'References', Chicago: 'Bibliography' };

export function validSource(row) {
  if (!row || !sourceTypes.includes(row.kind) || typeof row.title !== 'string' || !row.title.trim() || (row.year && !/^\d{4}$/.test(row.year))) return false;
  if (!Object.entries(fieldLimits).every(([key, limit]) => row[key] == null || (typeof row[key] === 'string' && row[key].length <= limit))) return false;
  if (!row.url) return true;
  try {
    const url = new URL(row.url);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

export function documentFields(content) {
  const data = content?.docFields;
  const records = (list, valid) => {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).filter(row => {
      if (typeof row?.id !== 'string' || !/^[\w-]{1,80}$/.test(row.id) || seen.has(row.id) || !valid(row)) return false;
      seen.add(row.id);
      return true;
    }).slice(0, 100);
  };
  return {
    style: sourceStyles.includes(data?.style) ? data.style : 'MLA',
    sources: records(data?.sources, validSource),
    variables: records(data?.variables, row => typeof row.name === 'string' && row.name.trim() && row.name.length <= 64 &&
      typeof row.value === 'string' && row.value.trim() && row.value.length <= 240),
  };
}

const join = (parts, separator = ' ') => parts.filter(Boolean).join(separator);
const period = value => value && !/[.!?]$/.test(value) ? value + '.' : value;
const pages = page => page && (/[–,\-]/.test(page) ? 'pp. ' : 'p. ') + page;
export function inTextCitation(row, style, page = '') {
  const name = row.author || '“' + row.title + '”';
  const year = row.year || 'n.d.';
  if (style === 'APA') return '(' + join([name, year, pages(page)], ', ') + ')';
  if (style === 'Chicago') return '(' + join([name + ' ' + year, page], ', ') + ')';
  return '(' + join([name, page]) + ')';
}

export function referenceText(row, style) {
  const { given, author, title, container, publisher, year, url } = row;
  const byline = join([author, given], ', ');
  if (style === 'APA') {
    const initials = given?.split(/\s+/).filter(Boolean).map(word => Array.from(word)[0].toUpperCase() + '.').join(' ');
    const name = join([author, initials], ', ');
    return join([period(name || title), '(' + (year || 'n.d.') + ').', name && period(title),
      period(join([container, row.pages], ', ')), period(publisher), url]);
  }
  const entry = ['Book', 'Film', 'TV series'].includes(row.kind) ? period(title) : '“' + period(title) + '”';
  return style === 'Chicago'
    ? join([period(byline), period(year || 'n.d.'), entry, period(join([container, row.pages], ', ')), period(publisher), url])
    : join([period(byline), entry, period(join([container, publisher, year, pages(row.pages)], ', ')), url]);
}

// Detach a deleted field while keeping the writer's visible words. All tabs
// change in one undo step. Text with no field marker is never searched or replaced.
export function updateDocumentFields(content, data) {
  const sources = new Map(data.sources.map(row => [row.id, row]));
  const variables = new Map(data.variables.map(row => [row.id, row]));
  function refresh(run) {
    if (typeof run.fieldKey !== 'string') return run;
    const [kind, id, locator] = run.fieldKey.split(':');
    const source = sources.get(id);
    const text = kind === 'v' ? variables.get(id)?.value : source && inTextCitation(source, data.style, locator);
    if (text) return { ...run, text };
    const plain = { ...run };
    delete plain.fieldKey;
    return plain;
  }
  const tabs = content.tabs.map(tab => ({ ...tab, blocks: tab.blocks.map(block =>
    block.runs?.some(run => run.fieldKey) ? { ...block, runs: block.runs.map(refresh) } : block) }));
  return { ...content, docFields: data, tabs, blocks: activeDocumentTab({ ...content, tabs }).blocks };
}

// Keep one generated list per tab. Edited paragraphs become the writer's own
// text and are never deleted on refresh.
export function withReferences(content, heading, locale) {
  const data = documentFields(content);
  if (!data.sources.length) return content;
  const blocks = activeDocumentTab(content).blocks;
  const generated = block => block.generatedReference && block.runs?.length === 1 &&
    block.runs[0].text === block.generatedReference && Object.keys(block.runs[0]).length === 1;
  const at = blocks.findIndex(generated);
  const retained = blocks.filter(block => !generated(block));
  const entries = data.sources.slice().sort((a,b) => (a.author || a.title).localeCompare(b.author || b.title, locale));
  const rows = [heading, ...entries.map(source => referenceText(source, data.style))].map((text, i) => ({
    ...newBlock(i ? 'paragraph' : 'heading2', text), generatedReference: text,
  }));
  retained.splice(at < 0 ? retained.length : at, 0, ...rows);
  return contentWithActiveBlocks(content, retained);
}
