/* Local self-check evidence for authored Explore examples.
 * Ungraded by design: an attempt records what the learner chose and whether the
 * authored answer matched. It survives reload and tab close on this device, and
 * feeds Practice and the weekly Progress story without inventing a grade. */
import { cacheExploreCheckRecords, readExploreCheckRecords } from '../services/continuityCache.ts';

const LIMIT = 60;
const DAY = 86400000;
const VALID_ID = /^[A-Za-z0-9_:.~-]{1,600}$/;

function validAttempt(row) {
  return row && typeof row === 'object' && typeof row.nodeId === 'string' && VALID_ID.test(row.nodeId) &&
    typeof row.example === 'string' && /^[a-z0-9-]{1,80}$/.test(row.example) &&
    Number.isInteger(row.choice) && row.choice >= 0 && row.choice <= 8 &&
    typeof row.correct === 'boolean' && typeof row.checkedAt === 'string' && Number.isFinite(Date.parse(row.checkedAt)) &&
    typeof row.title === 'string' && row.title.length > 0 && row.title.length <= 240;
}

export function readExploreChecks(accountId, workspaceId) {
  if (!accountId || !workspaceId) return [];
  return readExploreCheckRecords(accountId, workspaceId)
    .filter(validAttempt)
    .slice(0, LIMIT)
    .sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt));
}

export function recordExploreCheck(accountId, workspaceId, attempt) {
  if (!accountId || !workspaceId) return null;
  const row = {
    id: typeof attempt.id === 'string' && /^[a-f0-9-]{8,64}$/i.test(attempt.id) ? attempt.id : crypto.randomUUID(),
    nodeId: attempt.nodeId,
    example: attempt.example,
    title: typeof attempt.title === 'string' ? attempt.title.slice(0, 240) : '',
    subject: typeof attempt.subject === 'string' ? attempt.subject.slice(0, 120) : '',
    choice: attempt.choice,
    correct: Boolean(attempt.correct),
    checkedAt: new Date().toISOString(),
  };
  if (!validAttempt(row)) return null;
  const current = readExploreChecks(accountId, workspaceId);
  const next = [row, ...current.filter(item => item.id !== row.id)].slice(0, LIMIT);
  if (!cacheExploreCheckRecords(accountId, workspaceId, next)) return null;
  try {
    window.dispatchEvent(new CustomEvent('visionary:explore-check', { detail: { accountId, workspaceId, check: row } }));
  } catch { /* subscribers are best effort */ }
  return next;
}

export function summarizeExploreChecks(items, now = Date.now()) {
  const list = Array.isArray(items) ? items : [];
  const latest = new Map();
  for (const item of list) {
    const id = `${item.nodeId}::${item.example}`;
    const current = latest.get(id);
    if (!current || Date.parse(item.checkedAt) > Date.parse(current.checkedAt)) latest.set(id, item);
  }
  const attempts = [...latest.values()];
  const due = attempts
    .filter(item => !item.correct || now - Date.parse(item.checkedAt) >= DAY)
    .sort((a, b) => Number(a.correct) - Number(b.correct) || Date.parse(a.checkedAt) - Date.parse(b.checkedAt));
  const weekStart = now - 7 * DAY;
  const thisWeek = list.filter(item => Date.parse(item.checkedAt) >= weekStart);
  return {
    attempts,
    due,
    recent: attempts.slice(0, 4),
    total: list.length,
    weekCount: thisWeek.length,
    weekCorrect: thisWeek.filter(item => item.correct).length,
    lastAt: list[0]?.checkedAt ?? null,
  };
}

export function exploreCheckLink(nodeId) {
  return '/dashboard/learn?' + new URLSearchParams({ node: nodeId, explore: '1', check: '1' });
}
