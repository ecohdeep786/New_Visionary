import { readPracticeRecords, savePracticeRecords } from '../services/continuityCache.ts';

// This device keeps assessment outcomes, never raw writing, recordings or
// transcripts. A server assignment has its own independent evidence stream.
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_:.~-]{1,600}$/.test(id);
const text = value => typeof value === 'string' && value.length > 0 && value.length <= 2000;
const timestamp = value => Number.isFinite(value) && value > 0 && value < 8640000000000000;
const validAnswer = answer => answer && validId(answer.id) && text(answer.concept)
  && typeof answer.first === 'boolean' && typeof answer.passed === 'boolean'
  && Number.isSafeInteger(answer.tries) && answer.tries >= 1 && Number.isInteger(answer.frame)
    && (answer.choice === undefined || (Number.isInteger(answer.choice) && answer.choice >= 0 && answer.choice <= 8))
    && answer.frame >= 0 && answer.frame <= 5 && timestamp(answer.at);

function validAttempt(row) {
  return row && validId(row.id) && validId(row.nodeId) && text(row.topic) && text(row.subject)
    && validId(row.edition) && validId(row.model) && ['en','hi','bn'].includes(row.locale)
    && timestamp(row.startedAt) && timestamp(row.updatedAt) && (row.completedAt === null || timestamp(row.completedAt))
    && Number.isSafeInteger(row.revision) && row.revision > 0
    && Array.isArray(row.order) && row.order.length > 0 && row.order.length <= 10 && row.order.every(validId)
    && new Set(row.order).size === row.order.length
    && Number.isInteger(row.cursor) && row.cursor >= 0 && row.cursor <= row.order.length
    && Boolean(row.completedAt) === (row.cursor === row.order.length)
    && Array.isArray(row.answers) && row.answers.length >= row.cursor && row.answers.length <= row.cursor + 1
    && row.answers.every((a,i) => validAnswer(a) && a.id === row.order[i]);
}

export function topicAttempts(accountId, workspaceId) {
  return readPracticeRecords(accountId, workspaceId).filter(validAttempt).sort((a,b) => b.updatedAt - a.updatedAt);
}

export function sameTopic(row, context) {
  return row.nodeId === context.nodeId && row.model === context.model && row.edition === context.edition;
}

// Keep the spoken continuation and the first visible action in agreement.
// A completed attempt is a record, not a reason to hide another open task.
export function practiceStart(rows, current, due, saved) {
  const unfinished = rows.find(row => !row.completedAt);
  if (unfinished) return { kind:'resume', item:unfinished };
  if (current) return { kind:'session', item:current };
  if (due.length) return { kind:'due', item:due[0] };
  if (saved && !rows.some(row => row.nodeId === saved.nodeId)) return { kind:'chapter', item:saved };
  return rows.length ? { kind:'results', item:rows[0] } : null;
}

export function reviewTarget(row) {
  return row.answers.find(answer => !answer.passed) ?? row.answers.find(answer => !answer.first);
}

export function groupAttempts(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.edition, row.nodeId, row.model]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()];
}

export function beginPractice(context, questions, previous, now = Date.now()) {
  if (previous && sameTopic(previous, context) && !previous.completedAt) return previous;
  const { nodeId, model, edition, subject, topic, locale } = context;
  // Repeat attempts lead with a concept that needed help, retaining the
  // question order on reload even if later lesson evidence changes.
  const missed = new Set(previous?.answers.filter(a => !a.first).map(a => a.id));
  const order = questions.map(q => q.id).sort((a,b) => Number(missed.has(b)) - Number(missed.has(a)));
  return { nodeId, model, edition, subject, topic, locale, order, id: crypto.randomUUID(), cursor: 0,
    startedAt: now, updatedAt: now, completedAt: null, revision: 0, answers: [] };
}

export function answerPractice(row, question, passed, now = Date.now(), choice) {
  if (row.completedAt || row.order[row.cursor] !== question.id || typeof passed !== 'boolean') return row;
  const prior = row.answers[row.cursor];
  if (prior?.passed) return row;
  const answer = { id: question.id, concept: question.concept, frame: question.frame,
    ...(question.options && Number.isInteger(choice) && { choice }),
    first: prior?.first ?? passed, passed, tries: (prior?.tries ?? 0) + 1, at: now };
  return { ...row, revision: row.revision + 1, updatedAt: now,
    answers: [...row.answers.slice(0,row.cursor), answer] };
}

export function nextQuestion(row, id, now = Date.now()) {
  if (row.completedAt || row.answers[row.cursor]?.id !== id) return row;
  const cursor = row.cursor + 1;
  return { ...row, cursor, updatedAt: now, revision: row.revision + 1,
    completedAt: cursor === row.order.length ? now : null };
}

export function attemptSummary(row) {
  const first = row.answers.filter(a => a.first).length;
  const attempted = row.answers.length;
  const demonstrated = row.answers.filter(a => a.passed).map(a => a.concept);
  const missed = row.answers.filter(a => !a.first);
  return { first, attempted, total: row.order.length, completed: row.cursor, demonstrated, missed,
    accuracy: attempted ? Math.round(first * 100 / attempted) : null };
}

export function topicSummary(attempts) {
  const [current, previous] = attempts.filter(row => row.completedAt);
  const improvement = previous ? attemptSummary(current).accuracy - attemptSummary(previous).accuracy : null;
  const misses = new Map();
  for (const row of attempts) {
    for (const {id,concept} of attemptSummary(row).missed) {
      const prior = misses.get(id);
      misses.set(id, { concept: prior?.concept || concept, count: (prior?.count ?? 0) + 1 });
    }
  }
  return { improvement, recurring: [...misses.values()].filter(m => m.count > 1) };
}

// Acquire the latest snapshot before committing, so a stale tab cannot step
// backwards, overwrite a retry, or fork a second unfinished attempt.
export function commitPractice(accountId, workspaceId, next, before) {
  const rows = topicAttempts(accountId, workspaceId);
  const latest = rows.find(row => sameTopic(row, next));
  if (latest?.id !== before?.id || latest?.revision !== before?.revision) return { status: 'changed', rows };
  if (!validAttempt(next)) return { status: 'failed', rows };
  const updated = [next, ...rows.filter(row => row.id !== next.id)];
  if (!savePracticeRecords(accountId, workspaceId, updated)) return { status: 'failed', rows };
  return { status: 'saved', rows: updated };
}
