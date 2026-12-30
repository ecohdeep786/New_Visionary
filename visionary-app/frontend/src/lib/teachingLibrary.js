import { normalizeDigits } from './classroomCopy.js';

// The catalogue endpoint pages by release id. A board filter must include later
// pages too, without changing the current URL or sending teacher text to a new service.
export async function browseEditions(firstPage, load, signal) {
  const editions = new Map();
  const visited = new Set();
  let page = firstPage;
  while (page) {
    signal.throwIfAborted();
    for (const release of page.releases) editions.set(release.id, release);
    if (!page.nextAfter) break;
    if (visited.has(page.nextAfter)) throw new Error('Repeated curriculum page');
    visited.add(page.nextAfter);
    page = await load(page.nextAfter, signal);
  }
  return [...editions.values()];
}

export const gradeNumber = grade => /^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(grade)?.[1];

export function groupEditions(releases, filter = '') {
  const norm = value => value.toLowerCase().normalize('NFKC').replace(/[\s.-]+/gu, ' ').trim();
  const tokens = normalizeDigits(norm(filter)).replace(/(?:class|grade|कक्षा|শ্রেণি)\s*(?=\d)/gu, '').split(' ');
  const groups = new Map();
  for (const release of releases) {
    const { board, state, exam, grade, academicYear, medium, kind } = release;
    const fields = [board, state, exam, grade, medium].filter(Boolean).map(norm);
    const classNumber = gradeNumber(grade);
    const matches = tokens.every(word => {
      if (/^\d{1,2}$/.test(word)) return classNumber === word;
      return fields.some(value => value.includes(word)) || (word.length >= 4 && norm(academicYear).includes(word));
    });
    if (!matches) continue;
    const name = [...new Set([board, state, exam].filter(Boolean))].join(' · ');
    const key = JSON.stringify([kind, board, state, exam]);
    if (!groups.has(key)) groups.set(key, { key, name, volumes: [] });
    groups.get(key).volumes.push(release);
  }
  for (const { volumes } of groups.values()) {
    volumes.sort((a,b) => (a.grade || '').localeCompare(b.grade || '', 'en', { numeric: true }));
  }
  return [...groups.values()];
}

export function groupTopics(topics) {
  const groups = new Map();
  for (const item of topics) {
    const key = JSON.stringify([item.subject, item.book]);
    if (!groups.has(key)) groups.set(key, { key, subject: item.subject, book: item.book, topics: [] });
    groups.get(key).topics.push(item);
  }
  return [...groups.values()];
}

export function chapterGroups(topics) {
  const groups = [];
  for (const item of topics) {
    if (groups.at(-1)?.name !== item.chapter) groups.push({ name: item.chapter, id: item.id, topics: [] });
    groups.at(-1).topics.push(item);
  }
  return groups;
}
