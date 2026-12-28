import { createHash } from 'node:crypto';
import { requireBackend } from './local-files.database.mjs';

const { ForbiddenException, ConflictException, HttpException } = requireBackend('@nestjs/common');
const { workspaceId, email } = requireBackend('./dist/src/workspace-files/workspace-files.contract.js');
const { assertWorkspaceRuntimeIdentity } = requireBackend('./dist/src/workspaces/workspace-runtime-identity.js');
const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]', 'student.localhost', 'teacher.localhost']);
const localSockets = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const unavailable = () => new ForbiddenException('Local File requires a verified personal workspace.');
const accountChanged = () => new ConflictException('Reload the current account to continue.');

// The host's server-side verifier supplies the principal as an argument. No
// account role, address, age or workspace ownership is taken from request data.
export function verifiedActor(req, principal, workspace, write) {
  if (!localSockets.has(req.socket?.remoteAddress) || !localSockets.has(req.socket?.localAddress)) throw unavailable();
  const host = req.headers.host?.toLowerCase();
  const expected = (req.socket.encrypted ? 'https://' : 'http://') + host;
  let origin;
  try { origin = new URL(expected); } catch { throw unavailable(); }
  if (origin.origin !== expected || !localHosts.has(origin.hostname)
    || req.headers['sec-fetch-site'] === 'cross-site'
    || ((write || req.headers.origin) && req.headers.origin !== expected)) throw unavailable();
  if (!principal || principal.isPersonal !== true ||
    !['teacher', 'student'].includes(principal.role) || !/^[a-zA-Z0-9_:@.\x7e-]{1,160}$/.test(principal.uid)
    || typeof principal.uid !== 'string' || workspace !== principal.workspaceId) throw unavailable();
  if (principal.uid !== req.headers['x-visionary-account']) throw accountChanged();
  if (write && principal.csrfVerified !== true) throw new ForbiddenException('Reload the page before saving.');
  let address = null;
  if (principal.ageBand === 'adult' && principal.emailVerified === true && typeof principal.email === 'string') {
    try { address = email(principal.email); } catch { /* Personal storage does not require sharing. */ }
  }
  return Object.freeze({
    uid: principal.uid, workspaceId: workspaceId(workspace), adult: principal.ageBand === 'adult',
    email: address, canShare: principal.ageBand === 'adult' && address !== null,
  });
}

export function fileRequestBudget() {
  const limits = new Map();
  return (actor, write) => {
    const now = Date.now();
    const key = (write ? 'w:' : 'r:') + actor.uid;
    if (limits.size > 1024) for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
    let state = limits.get(key);
    if (!state || state.until <= now) {
      state = { until: now + 60000, count: 0 };
      limits.set(key, state);
    }
    if (++state.count > (write ? 180 : 300)) throw new HttpException('Too many File requests. Try again shortly.', 429);
  };
}

export async function ensureWorkspace({ client, identity }, actor) {
  const { uid, workspaceId: workspace, adult, email: address } = actor;
  const slug = 'local-' + createHash('sha256').update(workspace).digest('hex');
  await client.$transaction(async tx => {
    await assertWorkspaceRuntimeIdentity(tx, identity);
    // Serialize provisioning on a person, never overwrite an existing binding.
    await tx.$executeRaw`INSERT INTO persons(uid, "updatedAt") VALUES (${uid}, CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING`;
    await tx.$queryRaw`SELECT uid FROM persons WHERE uid = ${uid} FOR UPDATE`;
    await tx.$executeRaw`
      INSERT INTO workspaces(id, uid, name, slug, "isPersonal", "updatedAt")
      VALUES (${workspace}, ${uid}, 'Personal', ${slug}, TRUE, CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING`;
    const [owned] = await tx.$queryRaw`
      SELECT id FROM workspaces WHERE id = ${workspace} AND uid = ${uid} AND "isPersonal"`;
    if (!owned) throw accountChanged();
    const [account] = await tx.$queryRaw`
      SELECT workspace_id, email, adult FROM local_file_accounts WHERE uid = ${uid}`;
    if (account && account.workspace_id !== workspace) throw accountChanged();
    if (account && account.email === address && account.adult === adult) return;
    await tx.$executeRaw`
      INSERT INTO local_file_accounts(uid,workspace_id,email,adult) VALUES (${uid}, ${workspace}, ${address}, ${adult})
      ON CONFLICT (uid) DO UPDATE SET email = EXCLUDED.email, adult = EXCLUDED.adult, checked_at = clock_timestamp()`;
  });
}

// WorkspaceFilesService only needs these exact recipient lookups. The local
// directory contains no session cookies, passwords, access tokens or profiles.
export function localDirectory(client) {
  const identity = row => ({ uid: row.uid, email: row.email, emailVerified: true, disabled: false });
  const unique = rows => {
    if (rows.length !== 1) throw Error('Recipient unavailable.');
    return identity(rows[0]);
  };
  async function getUser(uid) {
    return unique(await client.$queryRaw`
      SELECT uid, email FROM local_file_accounts WHERE uid = ${uid} AND adult AND email IS NOT NULL`);
  }
  async function getUserByEmail(address) {
    return unique(await client.$queryRaw`
      SELECT uid, email FROM local_file_accounts WHERE email = ${address} AND adult LIMIT 2`);
  }
  async function getUsers(lookup) {
    if (!Array.isArray(lookup) || lookup.length > 20) throw Error('Invalid local lookup.');
    const addresses = lookup.map(row => email(row.email));
    const rows = await client.$queryRaw`
      SELECT min(uid) AS uid, email FROM local_file_accounts WHERE adult AND email = ANY(${addresses}::text[])
      GROUP BY email HAVING count(*) = 1`;
    const users = rows.map(identity);
    return { users, notFound: lookup.filter(a => !users.some(u => u.email === a.email)) };
  }
  return { getAuth: () => ({ getUser, getUserByEmail, getUsers }) };
}
