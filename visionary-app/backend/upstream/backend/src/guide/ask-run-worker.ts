import { Prisma, type PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { currentCareerMentoringGoal } from '../career/career-mentoring';
import { fileScope } from '../file/file-store.sql';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { askInput, type AskInput, type askResult } from './ask-adapter.contract';
import { classworkGuideContext } from './classwork-guide-source';
import { AskRetryAfter, teachingReply } from './cloud-run-intelligence-client';

type Tx = Prisma.TransactionClient;
type Identity = Parameters<typeof assertWorkspaceRuntimeIdentity>[1];
type Reply = ReturnType<typeof askResult>;
type RunRow = {
  id: string;
  conversationId: string;
  uid: string;
  workspaceId: string;
  sourceRevision: string | null;
  contextKind: string | null;
  contextId: string | null;
  archived: boolean;
  adapterVersion: string;
  requestDigest: string;
  request: unknown;
  draftRevision: number | null;
  attempt: number;
  cancelled: boolean;
  expired: boolean;
  remainingMs: number;
};
type Claim = Pick<RunRow, 'id' | 'adapterVersion' | 'conversationId' | 'draftRevision'> & {
  token: string; input: AskInput; deadline: number;
};

function verifiedRequest(row: RunRow): AskInput | null {
  let input: AskInput;
  try { input = askInput(row.request); } catch { return null; }
  if (input.runId !== row.id || input.uid !== row.uid || input.workspaceId !== row.workspaceId ||
      input.sourceRevision !== row.sourceRevision || (input.context?.kind ?? null) !== row.contextKind ||
      (input.context?.id ?? null) !== row.contextId) return null;
  const digest = createHash('sha256').update(JSON.stringify(row.draftRevision === null ? [input, 'voice'] : [input])).digest('hex');
  return digest === row.requestDigest ? input : null;
}

function verifiedCitations(input: AskInput, sources: Reply['sources']) {
  if (!Array.isArray(sources) || sources.length > input.sources.length || (input.sources.length && !sources.length)) return null;
  const available = new Map(input.sources.map(source => [source.id, source]));
  const citations: AskInput['sources'] = [];
  for (const source of sources) {
    const original = available.get(source?.id);
    if (!original || !isDeepStrictEqual(source, original)) return null;
    available.delete(original.id);
    citations.push(original);
  }
  return citations;
}

type Adapter = { capability(signal?: AbortSignal): Promise<string | null>;
  reply(input: AskInput, adapterVersion: string, signal?: AbortSignal): Promise<Reply> };
const maximumAttempts = 3;

const runFields = Prisma.sql`r.id, g.id AS "conversationId", g.uid, g."workspaceId", g."sourceRevision", g."contextKind",
  g."contextId", g."archivedAt" IS NOT NULL AS archived, r."adapterVersion", r."requestDigest",
  j.request, r."draftRevision", j.attempt, j.cancel_requested AS cancelled,
  j.enqueued_at <= clock_timestamp() - interval '10 minutes' AS expired,
  greatest(0, least(600000, floor(extract(epoch from
    (j.enqueued_at + interval '10 minutes' - clock_timestamp())) * 1000)))::int AS "remainingMs"`;

async function event(tx: Tx, id: string, state: string) {
  await tx.$executeRaw`INSERT INTO guide_run_events ("runId",sequence,state)
    SELECT ${id}, COALESCE(max(sequence),0)+1, ${state} FROM guide_run_events WHERE "runId"=${id}`;
}

type GuideWorkScope = Pick<RunRow, 'uid' | 'workspaceId' | 'archived' | 'contextKind' | 'contextId' | 'sourceRevision'>;

export async function guideWorkerScope(tx: Tx, row: GuideWorkScope, classroomEnabled: boolean, careerEnabled = false) {
  if (row.archived) return false;
  const learning = row.contextKind === 'lesson' || row.contextKind === 'curriculum';
  const [scope] = await tx.$queryRaw<{ allowed: boolean; owner: boolean; personal: boolean }[]>`SELECT
    (${fileScope(Prisma.sql`${row.uid}::text`, Prisma.sql`${row.workspaceId}::text`)}) AS allowed,
    (w.uid=m.uid AND m.role='OWNER') AS owner,
    ${learning ? Prisma.sql`w."isPersonal"` : Prisma.sql`false`} AS personal
    FROM workspace_memberships m JOIN workspaces w ON w.id=m."workspaceId"
    WHERE m.uid=${row.uid} AND m."workspaceId"=${row.workspaceId} AND m.role IN ('OWNER','ADMIN','MEMBER')`;
  if (!scope?.allowed) return false;
  // The same person can own a shared workspace as well as a personal one.
  if (learning) {
    return Boolean(scope.owner && scope.personal === true && row.contextId && row.sourceRevision);
  }
  if (row.contextKind === 'career') {
    return !!(careerEnabled && row.contextId && row.sourceRevision &&
      await currentCareerMentoringGoal(tx, row, row.contextId, row.sourceRevision));
  }
  if (row.contextKind !== 'classwork') return true;
  if (!classroomEnabled || !row.contextId || !row.sourceRevision) return false;
  const linked = await classworkGuideContext(tx, { uid: row.uid, workspaceId: row.workspaceId }, row.contextId, row.sourceRevision);
  return Boolean(linked && !linked.historical && linked.curriculum?.status !== 'unavailable');
}

export class AskRunWorker {
  constructor(private readonly db: PrismaClient, private readonly identity: Identity,
    private readonly adapter: Adapter, private readonly classroomEnabled: boolean, private readonly careerEnabled = false) {}

  private async transaction<T>(change: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('statement_timeout','3500',true)`;
      await assertWorkspaceRuntimeIdentity(tx, this.identity);
      return change(tx);
    }, { maxWait: 1000, timeout: 5000 });
  }

  async probe(signal?: AbortSignal) {
    if (signal?.aborted) return null;
    // Compare the row version across the network call, without holding a
    // transaction open. Use the database clock so overlapping workers agree.
    const [before] = await this.transaction(tx => tx.$queryRaw<{ started: string; revision: string | null }[]>`
      SELECT clock_timestamp()::text AS started,
        (SELECT xmin::text FROM guide_ask_worker_health WHERE id) AS revision`);
    if (signal?.aborted) return null;
    const version = await this.adapter.capability(signal).catch(() => null);
    if (signal?.aborted) return null;
    const published = await this.transaction(async tx => {
      if (signal?.aborted) return 0;
      // An expired row also fences a delayed success from a probe started
      // before this outage. Only a fresh check may restore availability.
      return tx.$executeRaw`INSERT INTO guide_ask_worker_health AS h (id, adapter_version, checked_at)
        VALUES (true, ${version ?? 'offline'},
          CASE WHEN ${version}::text IS NULL THEN 'epoch'::timestamptz ELSE ${before.started}::timestamptz END)
        ON CONFLICT (id) DO UPDATE SET adapter_version=EXCLUDED.adapter_version, checked_at=EXCLUDED.checked_at
        WHERE h.xmin::text = ${before.revision}::text
          OR (h.checked_at <> 'epoch'::timestamptz AND h.checked_at < ${before.started}::timestamptz)`;
    });
    return published === 1 ? version : null;
  }

  private async terminal(tx: Tx, id: string, state: 'completed' | 'failed' | 'cancelled') {
    await tx.$executeRaw`UPDATE guide_runs SET status=${state}, "updatedAt"=clock_timestamp() WHERE id=${id}`;
    await event(tx, id, state);
    await tx.$executeRaw`DELETE FROM guide_ask_jobs WHERE run_id=${id}`;
  }

  async claim(version: string | null): Promise<Claim | null> {
    const started = performance.now();
    return this.transaction(async tx => {
      const [row] = await tx.$queryRaw<RunRow[]>`SELECT ${runFields}
        FROM guide_ask_jobs j JOIN guide_runs r ON r.id=j.run_id JOIN guide_conversations g ON g.id=r."conversationId"
        WHERE r.status IN ('pending','running') AND
          (j.cancel_requested OR
            (j.enqueued_at < clock_timestamp() - interval '10 minutes' AND
              (j.lease_until IS NULL OR j.lease_until <= clock_timestamp())) OR
            (j.requested_at <= clock_timestamp() AND (j.lease_until IS NULL OR j.lease_until <= clock_timestamp()) AND
              (${version}::text IS NOT NULL AND (${version}::text = r."adapterVersion" OR j.attempt >= ${maximumAttempts}))))
        ORDER BY j.cancel_requested DESC, j.requested_at, j.run_id
        LIMIT 1 FOR UPDATE OF j, r SKIP LOCKED`;
      if (!row) return null;
      if (row.cancelled || !await guideWorkerScope(tx, row, this.classroomEnabled, this.careerEnabled)) {
        await this.terminal(tx, row.id, 'cancelled');
        return null;
      }
      if (row.expired || row.attempt >= maximumAttempts) {
        await this.terminal(tx, row.id, 'failed');
        return null;
      }
      const input = verifiedRequest(row);
      if (!input) {
        await this.terminal(tx, row.id, 'failed');
        return null;
      }
      if (row.draftRevision !== null) {
        const [draft] = await tx.$queryRaw<{ revision: number; text: string }[]>`SELECT revision,"text" FROM guide_drafts
          WHERE "conversationId"=${row.conversationId}`;
        if (draft?.revision !== row.draftRevision || draft.text !== input.question) {
          await this.terminal(tx, row.id, 'failed');
          return null;
        }
      }
      const token = randomUUID();
      await tx.$executeRaw`UPDATE guide_ask_jobs SET attempt=attempt+1,
        lease_token=${token}::uuid, lease_until=clock_timestamp() + interval '40 seconds' WHERE run_id=${row.id}`;
      await tx.$executeRaw`UPDATE guide_runs SET status='running', "updatedAt"=clock_timestamp() WHERE id=${row.id}`;
      await event(tx, row.id, 'running');
      return { id: row.id, token, input, adapterVersion: row.adapterVersion, deadline: started + row.remainingMs,
        conversationId: row.conversationId, draftRevision: row.draftRevision };
    });
  }

  async finish(claim: Claim, response: Reply | null, retryAfter: number | null = 0) {
    return this.transaction(async tx => {
      const [row] = await tx.$queryRaw<RunRow[]>`SELECT ${runFields}
        FROM guide_ask_jobs j JOIN guide_runs r ON r.id=j.run_id JOIN guide_conversations g ON g.id=r."conversationId"
        WHERE r.id=${claim.id} AND r.status='running' AND j.lease_token=${claim.token}::uuid
          AND j.lease_until > clock_timestamp() FOR UPDATE OF j, r`;
      if (!row) return false;
      // Recheck the stored request and its digest before either retrying or committing the claimed work.
      const input = verifiedRequest(row);
      if (row.cancelled || !await guideWorkerScope(tx, row, this.classroomEnabled, this.careerEnabled) ||
          row.conversationId !== claim.conversationId || row.draftRevision !== claim.draftRevision ||
          row.adapterVersion !== claim.adapterVersion || !input || !isDeepStrictEqual(input, claim.input)) {
        await this.terminal(tx, row.id, 'cancelled');
        return false;
      }
      if (!response && !row.expired && row.attempt < maximumAttempts && retryAfter !== null && retryAfter < 600) {
        const seconds = Math.max(row.attempt * 5, retryAfter);
        const scheduled = await tx.$executeRaw`UPDATE guide_ask_jobs SET lease_token=NULL, lease_until=NULL,
          requested_at=clock_timestamp() + ${seconds}::integer * interval '1 second'
          WHERE run_id=${row.id} AND clock_timestamp() + ${seconds}::integer * interval '1 second'
          < enqueued_at + interval '10 minutes'`;
        if (scheduled === 1) {
          await tx.$executeRaw`UPDATE guide_runs SET status='pending', "updatedAt"=clock_timestamp() WHERE id=${row.id}`;
          await event(tx, row.id, 'pending');
          return false;
        }
      }
      const citations = response && verifiedCitations(input, response.sources);
      if (!response || response.outcome !== 'answered' || row.expired || !citations) {
        await this.terminal(tx, row.id, 'failed');
        return false;
      }
      if (row.draftRevision !== null) {
        const updated = await tx.$executeRaw`UPDATE guide_drafts SET "text"='', revision=revision+1, "selectionStart"=0,
          "selectionEnd"=0, "scrollTop"=0, "updatedAt"=clock_timestamp()
          WHERE "conversationId"=${row.conversationId} AND revision=${row.draftRevision} AND "text"=${input.question}`;
        if (updated !== 1) {
          await this.terminal(tx, row.id, 'failed');
          return false;
        }
      }
      const [turn] = await tx.$queryRaw<{ sequence: number }[]>`SELECT COALESCE(max(sequence),0)+1 AS sequence
        FROM guide_turns WHERE "conversationId"=${row.conversationId}`;
      await tx.$executeRaw`INSERT INTO guide_turns ("conversationId",sequence,role,"text",sources,cards,"runId")
        VALUES (${row.conversationId},${turn.sequence},'user',${input.question},'[]'::jsonb,NULL,${row.id}),
          (${row.conversationId},${turn.sequence + 1},'guide',${response.answer},
            ${JSON.stringify(citations)}::jsonb,${JSON.stringify(response.cards)}::jsonb,${row.id})`;
      await tx.$executeRaw`UPDATE guide_conversations SET "updatedAt"=clock_timestamp() WHERE id=${row.conversationId}`;
      const [fence] = await tx.$queryRaw<{ active: boolean }[]>`SELECT lease_until > clock_timestamp()
        AND enqueued_at > clock_timestamp() - interval '10 minutes' AS active
        FROM guide_ask_jobs WHERE run_id=${row.id} AND lease_token=${claim.token}::uuid`;
      if (!fence?.active) throw Error('Guide run lease expired before the reply was committed.');
      await this.terminal(tx, row.id, 'completed');
      return true;
    });
  }

  private observe(claim: Claim, cancel: () => void) {
    // Check only the leased job while a provider call is pending. Never hold a
    // database connection across the call or overlap two reads on a slow pool.
    let closed = false;
    const check = async () => {
      try {
        const active = await this.transaction(async tx => {
          const [row] = await tx.$queryRaw<{ stillActive: boolean }[]>`SELECT EXISTS (
            SELECT 1 FROM guide_ask_jobs
            WHERE run_id=${claim.id} AND lease_token=${claim.token}::uuid
              AND lease_until > clock_timestamp() AND NOT cancel_requested
              AND enqueued_at > clock_timestamp() - interval '10 minutes'
          ) AS "stillActive"`;
          return row?.stillActive === true;
        });
        if (closed) return;
        if (!active) cancel();
        else timer = setTimeout(check, 1000);
      } catch {
        if (!closed) cancel();
      }
    };
    let timer = setTimeout(check, 1000);
    return () => { closed = true; clearTimeout(timer); };
  }

  async runOne(version: string | null, signal?: AbortSignal) {
    if (signal?.aborted) return false;
    const claim = await this.claim(version);
    if (!claim) return false;
    let response: Reply;
    try {
      response = await teachingReply(claim.deadline - performance.now(), signal,
        cancel => this.observe(claim, cancel),
        active => this.adapter.reply(claim.input, claim.adapterVersion, active));
    } catch (error) {
      await this.finish(claim, null, error instanceof AskRetryAfter ? error.seconds : 0);
      return true;
    }
    await this.finish(claim, response);
    return true;
  }
}
