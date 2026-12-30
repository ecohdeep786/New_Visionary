// Private development relay only. Record admission before any provider work.
// A timeout still consumes its slot: a remote reply may already have been made.
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const limits = {
  free: { daily: 10, minute: 2, maxTokens: 512, maxChars: 600 },
  paid: { daily: 100, minute: 6, maxTokens: 1024, maxChars: 1600 },
};
const account = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const hash = (scope, value) => createHash('sha256').update(scope + '\0' + value).digest('hex');
const denied = () => ({ allowed: false, remaining: 0, maxTokens: 0, maxChars: 0, retryAfter: 60 });

// Only call with a response read directly from the private account service.
// A pending payment, test subscription or marketing plan never raises a cap.
export function tierFor(accountId, billing, now = Date.now()) {
  const entitlement = billing?.entitlement;
  if (!account(accountId) || billing?.uid !== accountId || billing.mode !== 'live'
      || entitlement?.state !== 'active' || !['personal', 'family'].includes(entitlement.plan)
      || billing.plan !== entitlement.plan || !Number.isSafeInteger(entitlement.revision) || entitlement.revision < 0
      || !(entitlement.source === 'subscription' || entitlement.plan === 'family' && entitlement.source === 'family-membership')
      || typeof entitlement.validUntil !== 'string' || !Number.isSafeInteger(now) || now < 0) return 'free';
  const expiry = Date.parse(entitlement.validUntil);
  return expiry > now && new Date(expiry).toISOString() === entitlement.validUntil ? 'paid' : 'free';
}

function within(parent, child) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

function localLedger() {
  const windows = process.platform === 'win32';
  const root = windows ? process.env.LOCALAPPDATA : process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  if (!root || !isAbsolute(root) || process.env.NODE_ENV === 'production') throw Error();
  const base = realpathSync.native(root);
  if (windows && !within(realpathSync.native(homedir()), base)) throw Error();
  const directory = join(base, 'VisionaryReplyDevelopment');
  const repo = fileURLToPath(new URL('../../../', import.meta.url));
  if (within(repo, directory)) throw Error();

  // Inherit the user's private Local AppData permissions on Windows. Refuse
  // redirected folders, links and shared files rather than reset the ledger.
  try { mkdirSync(directory, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const folder = lstatSync(directory);
  if (!folder.isDirectory() || folder.isSymbolicLink() || realpathSync.native(directory) !== directory
      || !windows && (folder.uid !== process.getuid() || (folder.mode & 0o077))) throw Error();
  const file = join(directory, 'replies.sqlite');
  try { closeSync(openSync(file, 'wx', 0o600)); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const info = lstatSync(file);
  if (!info.isFile() || info.nlink !== 1 || realpathSync.native(file) !== file
      || !windows && (info.uid !== process.getuid() || (info.mode & 0o077))) throw Error();
  return file;
}

function admit(db, owner, receipt, policy) {
  // Both role servers and all teaching features use this same file. Take
  // the write lock before reading either counter, including on first use.
  db.exec('PRAGMA busy_timeout = 1000; PRAGMA trusted_schema = OFF; BEGIN IMMEDIATE');
  db.exec('CREATE TABLE IF NOT EXISTS replies (owner TEXT NOT NULL, receipt TEXT NOT NULL, minute INTEGER NOT NULL, ' +
    'PRIMARY KEY(owner, receipt)) WITHOUT ROWID; CREATE INDEX IF NOT EXISTS by_time ON replies(owner, minute)');
  const now = Date.now();
  const minute = Math.floor(now / 60000);
  const day = Math.floor(minute / 1440) * 1440;
  // Keep yesterday's opaque receipts through the midnight retry boundary.
  db.prepare('DELETE FROM replies WHERE minute < ?').run(day - 1440);
  const used = db.prepare('SELECT count(*) AS today, count(*) FILTER (WHERE minute >= ?) AS recent ' +
    'FROM replies WHERE owner = ? AND minute >= ?').get(minute, owner, day);
  const { daily, minute: perMinute, maxTokens, maxChars } = policy;
  const remaining = Math.max(0, daily - used.today);
  let result;
  if (!remaining || used.recent >= perMinute) {
    const reset = remaining ? minute + 1 : day + 1440;
    result = { ...denied(), remaining, retryAfter: Math.ceil((reset * 60000 - now) / 1000) };
  } else {
    const saved = db.prepare('INSERT INTO replies(owner, receipt, minute) VALUES (?, ?, ?) ' +
      'ON CONFLICT(owner, receipt) DO NOTHING').run(owner, receipt, minute);
    result = saved.changes === 1
      ? { allowed: true, remaining: remaining - 1, maxTokens, maxChars, retryAfter: 0 }
      : { ...denied(), remaining };
  }
  db.exec('COMMIT');
  return result;
}

// The relay owns run IDs. A duplicate must neither debit again nor allow a
// second provider call. No user input, prompt, response or tier is stored.
export async function reserveReply(accountId, tier, runId = randomUUID()) {
  if (!account(accountId) || !['free', 'paid'].includes(tier)
      || typeof runId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(runId)) return denied();
  try {
    const db = new DatabaseSync(localLedger());
    try {
      return admit(db, hash('account', accountId), hash('run', runId), limits[tier]);
    } finally {
      // SQLite rolls back any unfinished transaction when the connection closes.
      db.close();
    }
  } catch {
    return denied();
  }
}
