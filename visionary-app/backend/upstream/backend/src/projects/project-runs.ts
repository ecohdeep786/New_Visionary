import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { contentDigest } from './project-lookups';
import { maximumSourceRevision } from './project-source-contract';
import { interactiveManifest } from './project-app.contract';
import type { ProjectSources } from './project-sources';
import { ProjectError, type ProjectOwner } from './project-types';

type Tx = Prisma.TransactionClient;
type Scope = ProjectOwner & { projectId: string };
type State = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
type RunRow = {
  run_id: string;
  revision_no: number;
  source_digest: string;
  content_digest: string;
  status: State;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  result_code: string | null;
  event_no: number;
  has_preview: boolean;
  preview_html?: string | null;
};
type EventRow = { seq: number; kind: 'status' | 'stdout' | 'stderr'; message: string; created_at: Date };
type StartRun = { runId: string; projectRevision: number; sourceDigest: string };
const columns = Prisma.sql`run_id, revision_no, source_digest, content_digest, status, created_at, started_at,
  finished_at, result_code, event_no, preview_html IS NOT NULL AS has_preview`;
const invalid = () => new BadRequestException('Invalid Build run request.');
const closed = () => new ServiceUnavailableException({ code: 'runner_unavailable', message: 'The Build runner is temporarily unavailable.' });

export function buildRunId(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)) throw invalid();
  return value;
}

export function startBuildRun(input: unknown): StartRun {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 4) throw invalid();
  const { version, runId, projectRevision, sourceDigest } = input as Record<string, unknown>;
  if (version !== 1 || typeof projectRevision !== 'number' || !Number.isSafeInteger(projectRevision) ||
      projectRevision < 1 || projectRevision > maximumSourceRevision ||
      typeof sourceDigest !== 'string' || !/^[a-f0-9]{64}$/.test(sourceDigest)) throw invalid();
  return { runId: buildRunId(runId), projectRevision, sourceDigest };
}

export function buildRunCursor(query: Record<string, unknown>): number {
  const { after } = query;
  if (Object.keys(query).some(key => key !== 'after') ||
      (after !== undefined && (typeof after !== 'string' || !/^(0|[1-9]\d?)$/.test(after) || Number(after) > 64))) throw invalid();
  return after === undefined ? 0 : Number(after);
}

function runView(row: RunRow) {
  return {
    runId: row.run_id, projectRevision: row.revision_no, sourceDigest: row.source_digest,
    contentDigest: row.content_digest, status: row.status, createdAt: row.created_at.toISOString(),
    startedAt: row.started_at?.toISOString() ?? null, finishedAt: row.finished_at?.toISOString() ?? null,
    resultCode: row.result_code, eventCursor: row.event_no, hasPreview: row.has_preview,
  };
}

const envelope = (scope: Scope) => ({ version: 1, uid: scope.uid, workspaceId: scope.workspaceId, projectId: scope.projectId });
const active = (status: State) => status === 'queued' || status === 'running';

export async function buildRunWorkerReady(tx: Tx, profile = 'isolated-v1') {
  const [row] = await tx.$queryRaw<{ ready: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM build_runner_health
      WHERE profile=${profile} AND seen_at BETWEEN clock_timestamp() - INTERVAL '75 seconds'
        AND clock_timestamp() + INTERVAL '5 seconds') AS ready`;
  return row.ready;
}

async function findRun(tx: Tx, scope: Scope, runId: string, detail = false) {
  const [row] = await tx.$queryRaw<RunRow[]>`SELECT ${columns}
    ${detail ? Prisma.sql`, preview_html` : Prisma.empty}
    FROM build_runs WHERE project_id=${scope.projectId} AND run_id=${runId}::uuid`;
  if (!row) throw new NotFoundException('Build run unavailable.');
  return row;
}

/** Every call receives an already authorized and workspace-locked private project. */
export class ProjectRuns {
  constructor(private readonly interactive = false) {}

  async list(tx: Tx, scope: Scope) {
    const rows = await tx.$queryRaw<RunRow[]>`SELECT ${columns} FROM build_runs WHERE project_id=${scope.projectId}
      ORDER BY created_at DESC, run_id DESC LIMIT 10`;
    return { ...envelope(scope), ready: await buildRunWorkerReady(tx), items: rows.map(runView) };
  }

  async start(tx: Tx, scope: Scope, sources: ProjectSources, input: StartRun) {
    const { projectId, uid } = scope;
    const { runId, projectRevision, sourceDigest } = input;
    const [found] = await tx.$queryRaw<RunRow[]>`SELECT ${columns} FROM build_runs
      WHERE project_id=${projectId} AND run_id=${runId}::uuid`;
    if (found) {
      if (found.revision_no !== projectRevision || found.source_digest !== sourceDigest) throw new ProjectError('command_conflict');
      return { ...envelope(scope), run: runView(found) };
    }
    const [revision] = await tx.$queryRaw<{ payload_text: string; content_digest: string; files_digest: string | null }[]>`
      SELECT payload_text, content_digest, files_digest FROM build_revisions
      WHERE project_id=${projectId} AND revision_no=${projectRevision}`;
    if (!revision) throw new ProjectError('unknown_revision');
    if (contentDigest(revision.payload_text) !== revision.content_digest) throw new ProjectError('integrity');
    const manifest = await sources.atRevision(tx, projectId, projectRevision);
    if (manifest.digest !== sourceDigest) throw new ConflictException({
      code: 'run_revision_changed', message: 'Refresh the saved revision before running it.',
    });
    const app = manifest.files.some(file => file.path === interactiveManifest);
    if (app && !this.interactive)
      throw new ConflictException({ code: 'app_runner_unavailable', message: 'Interactive Build is not active in this workspace.' });
    if (revision.files_digest || (!app && !manifest.files.some(file => file.path === 'index.js' || file.path === 'index.html')))
      throw new ConflictException({
        code: 'unsupported_run_input', message: 'Save an index.html, index.js, or interactive app manifest before running. Only source files are supported.',
      });
    if (!await buildRunWorkerReady(tx, app ? 'interactive-v1' : 'isolated-v1')) throw closed();
    // Serialize backlog admission across accounts. The caller already holds the account lock
    // used for the per-account limit and same-project idempotency.
    await tx.$queryRaw`SELECT true FROM pg_advisory_xact_lock(893452607)`;
    const [limits] = await tx.$queryRaw<{ busy: string | null; account_busy: boolean; queue_full: boolean }[]>`
      SELECT (SELECT run_id::text FROM build_runs WHERE project_id=${projectId} AND status IN ('queued','running')) AS busy,
        (SELECT count(*) >= 2 FROM build_runs r JOIN build_projects p ON r.project_id=p.id
          WHERE p.owner_uid=${uid} AND r.status IN ('queued','running')) AS account_busy,
        (SELECT count(*) >= 40 FROM build_runs WHERE status IN ('queued','running')) AS queue_full`;
    if (limits.busy) throw new ConflictException({
      code: 'run_in_progress', message: 'This project already has an active run.', runId: limits.busy,
    });
    if (limits.account_busy || limits.queue_full)
      throw new ServiceUnavailableException({ code: 'run_queue_busy', message: 'Wait for active Build runs before starting another.' });
    const [row] = await tx.$queryRaw<RunRow[]>`
      INSERT INTO build_runs(project_id,run_id,revision_no,source_digest,content_digest)
      VALUES (${projectId},${runId}::uuid,${projectRevision},${sourceDigest},${revision.content_digest})
      RETURNING ${columns}`;
    await tx.$executeRaw`INSERT INTO build_run_events(project_id,run_id,seq,kind,message)
      VALUES (${projectId},${runId}::uuid,1,'status','Queued')`;
    return { ...envelope(scope), run: runView(row) };
  }

  async detail(tx: Tx, scope: Scope, runId: string) {
    const row = await findRun(tx, scope, runId, true);
    return { ...envelope(scope), run: runView(row), previewHtml: row.preview_html ?? null };
  }

  async events(tx: Tx, scope: Scope, runId: string, after: number) {
    const state = await this.detail(tx, scope, runId);
    const last = state.run.eventCursor;
    if (after > last) throw new ConflictException({
      code: 'run_cursor_reset', message: 'Reload the run logs from the beginning.', restartAfter: 0,
    });
    const rows = await tx.$queryRaw<EventRow[]>`SELECT seq, kind, message, created_at FROM build_run_events
      WHERE project_id=${scope.projectId} AND run_id=${runId}::uuid AND seq > ${after} AND seq <= ${last}
      ORDER BY seq LIMIT 16`;
    // The cursor and events are committed together. Never let a reconnect
    // advance beyond a gap, even if a later terminal status is available.
    if (rows.length !== Math.min(16, last - after) || rows.some((row, index) => row.seq !== after + index + 1))
      throw new ServiceUnavailableException('Build events could not be confirmed. Retry from the last saved event.');
    const events = rows.map(row => ({ seq: row.seq, kind: row.kind, message: row.message, createdAt: row.created_at.toISOString() }));
    const nextAfter = events.at(-1)?.seq ?? after;
    return { ...state, events, nextAfter, hasMore: nextAfter < last };
  }

  async cancel(tx: Tx, scope: Scope, runId: string) {
    const previous = await findRun(tx, scope, runId);
    if (!active(previous.status)) return { ...envelope(scope), run: runView(previous) };
    const [row] = await tx.$queryRaw<RunRow[]>`UPDATE build_runs
      SET status='cancelled', result_code='cancelled', finished_at=clock_timestamp(),
        lease_token=NULL, lease_ends_at=NULL, event_no=event_no+1
      WHERE project_id=${scope.projectId} AND run_id=${runId}::uuid AND status IN ('queued','running') RETURNING ${columns}`;
    if (!row) return { ...envelope(scope), run: runView(await findRun(tx, scope, runId)) };
    await tx.$executeRaw`INSERT INTO build_run_events(project_id,run_id,seq,kind,message)
      VALUES (${scope.projectId},${runId}::uuid,${row.event_no},'status','Cancelled')`;
    return { ...envelope(scope), run: runView(row) };
  }
}
