import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { modelProfile } from '../guide/model-profile';
import { buildModelInput, buildProposal, patchedSource, proposalDigest, type copilotApplyCommand,
  type copilotPromptCommand, type copilotRejectCommand, type copilotStartCommand } from './build-copilot.contract';
import { contentDigest } from './project-lookups';
import { maximumSourceRevision } from './project-source-contract';
import type { ProjectSources, ProjectSourceScope } from './project-sources';
import { ProjectError } from './project-types';

type Tx = Prisma.TransactionClient;
type PromptRow = { revision: number; prompt: string; lastCommand: string; updatedAt: Date };
type RunStatus = 'queued' | 'running' | 'ready' | 'applied' | 'failed' | 'cancelled';
type RunSummary = { runId: string; status: RunStatus; projectRevision: number; createdAt: Date; updatedAt: Date; revision: number; dismissed?: boolean };
type RunRow = RunSummary & { prompt: string; sourceDigest: string; commandDigest: string; progress: unknown; proposal: unknown; proposalDigest: string | null;
  applyCommand: string | null; appliedRevision: number | null; appliedDigest: string | null };
const baseFields = Prisma.sql`r.run_id::text AS "runId", r.status, r.revision,
  r.head_revision AS "projectRevision", r.created_at AS "createdAt", r.updated_at AS "updatedAt"`;
const workspaceView = ({ uid, workspaceId, projectId }: ProjectSourceScope) => ({ version: 1 as const, uid, workspaceId, projectId });
const active = (status: RunStatus) => status === 'queued' || status === 'running';
const stale = (message: string) => new ConflictException({ code: 'copilot_conflict', message });

async function promptRow(tx: Tx, projectId: string) {
  const [row] = await tx.$queryRaw<PromptRow[]>`SELECT prompt,revision,last_command::text AS "lastCommand",updated_at AS "updatedAt"
    FROM build_copilot_prompts WHERE project_id=${projectId}`;
  return row;
}

function promptView(row?: PromptRow) {
  return { text: row?.prompt ?? '', revision: row?.revision ?? 0, updatedAt: row?.updatedAt.toISOString() ?? null };
}

async function runRow(tx: Tx, projectId: string, runId: string) {
  const [row] = await tx.$queryRaw<RunRow[]>`SELECT ${baseFields},
    r.source_digest AS "sourceDigest", r.command_digest AS "commandDigest", r.prompt, r.progress,
    p.proposal, p.digest AS "proposalDigest", r.apply_command::text AS "applyCommand",
    r.applied_revision AS "appliedRevision", r.applied_digest AS "appliedDigest"
    FROM build_copilot_runs r LEFT JOIN build_patch_proposals p USING(run_id)
    WHERE r.project_id=${projectId} AND r.run_id=${runId}::uuid`;
  return row;
}

function summary(row: RunSummary) {
  return { runId: row.runId, status: row.status, ...(row.dismissed && { dismissed: true }), projectRevision: row.projectRevision, revision: row.revision,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

function confirmedProposal(row: RunRow) {
  const proposal = buildProposal(row.proposal);
  if (proposalDigest(proposal) !== row.proposalDigest) throw new ProjectError('integrity');
  return proposal;
}

function details(row: RunRow) {
  const dismissed = row.status === 'cancelled' && row.proposalDigest !== null;
  const patch = row.status === 'ready' || row.status === 'applied' ? confirmedProposal(row)
    : row.status === 'running' && row.progress !== null ? buildProposal(row.progress) : null;
  return { ...summary(row), ...(dismissed && { dismissed: true }), prompt: row.prompt, sourceDigest: row.sourceDigest,
    plan: patch?.plan ?? null, changes: patch?.changes ?? [], proposalDigest: dismissed ? null : row.proposalDigest, appliedRevision: row.appliedRevision };
}

export async function readyBuildCopilot(tx: Tx) {
  const [heartbeat] = await tx.$queryRaw<{ version: string }[]>`SELECT adapter_version AS version FROM build_copilot_worker_health
    WHERE id AND checked_at > clock_timestamp() - interval '90 seconds' AND checked_at <= clock_timestamp()`;
  return heartbeat?.version ?? null;
}

/** The caller holds current workspace authority and the private project row for every operation. */
export class ProjectCopilot {
  async state(tx: Tx, scope: ProjectSourceScope, sources: ProjectSources, selected: string | null) {
    const { projectId, headRevision } = scope;
    const [prompt, draft, adapterVersion, history] = await Promise.all([
      promptRow(tx, projectId), sources.workingDraft(tx, scope), readyBuildCopilot(tx),
      tx.$queryRaw<RunSummary[]>`SELECT ${baseFields}, (r.status='cancelled' AND p.run_id IS NOT NULL) AS dismissed
        FROM build_copilot_runs r LEFT JOIN build_patch_proposals p USING(run_id)
        WHERE r.project_id=${projectId} ORDER BY r.created_at DESC, r.run_id DESC LIMIT 12`,
    ]);
    const selectedId = selected ?? history[0]?.runId;
    const run = selectedId ? await runRow(tx, projectId, selectedId) : null;
    if (selected && !run) throw new ProjectError('unavailable');
    return { ...workspaceView(scope), prompt: promptView(prompt), adapterVersion, canDismiss: true,
      source: { projectRevision: headRevision, baseRevision: draft.baseRevision, draftRevision: draft.revision, digest: draft.manifest.digest },
      items: history.map(summary), run: run ? details(run) : null };
  }

  async savePrompt(tx: Tx, scope: ProjectSourceScope, command: ReturnType<typeof copilotPromptCommand>) {
    const row = await promptRow(tx, scope.projectId);
    if (row?.lastCommand === command.commandId) {
      if (row.prompt !== command.prompt || row.revision !== command.expectedRevision + 1) throw new ProjectError('command_conflict');
      return { ...workspaceView(scope), commandId: command.commandId, prompt: promptView(row) };
    }
    if ((row?.revision ?? 0) !== command.expectedRevision || command.expectedRevision >= maximumSourceRevision)
      throw stale('The Copilot prompt changed on another device.');
    const [saved] = await tx.$queryRaw<PromptRow[]>`INSERT INTO build_copilot_prompts (project_id, revision, prompt, last_command)
      VALUES (${scope.projectId},${command.expectedRevision + 1},${command.prompt},${command.commandId}::uuid)
      ON CONFLICT(project_id) DO UPDATE SET revision=EXCLUDED.revision,prompt=EXCLUDED.prompt,
        last_command=EXCLUDED.last_command,updated_at=clock_timestamp()
      RETURNING revision,prompt,updated_at AS "updatedAt"`;
    return { ...workspaceView(scope), commandId: command.commandId, prompt: promptView(saved) };
  }

  async start(tx: Tx, scope: ProjectSourceScope, sources: ProjectSources, command: ReturnType<typeof copilotStartCommand>,
    profile: Record<string, unknown>) {
    const { projectId, uid, workspaceId, headRevision } = scope;
    const commandDigest = contentDigest(JSON.stringify(command));
    const prior = await runRow(tx, projectId, command.runId);
    if (prior) {
      if (prior.commandDigest !== commandDigest) throw new ProjectError('command_conflict');
      return { ...workspaceView(scope), run: details(prior) };
    }
    const draft = await sources.workingDraft(tx, scope);
    if (command.projectRevision !== headRevision || draft.baseRevision !== headRevision || draft.manifest.digest !== command.manifestDigest)
      throw stale('The project files changed. Load the latest draft before generating a plan.');
    const prompt = await promptRow(tx, projectId);
    if (prompt?.revision !== command.promptRevision || prompt.prompt !== command.prompt)
      throw stale('The Copilot prompt changed. Load the saved prompt before generating a plan.');
    const adapterVersion = await readyBuildCopilot(tx);
    if (!adapterVersion) throw new ServiceUnavailableException({ code: 'awaiting_model_runtime', message: 'Build Copilot is waiting for its model runtime.' });
    const [existing] = await tx.$queryRaw<{ status: RunStatus }[]>`SELECT status FROM build_copilot_runs
      WHERE project_id=${projectId} AND status IN ('queued','running') LIMIT 1`;
    if (existing) throw new ConflictException({ code: 'copilot_active', message: 'A Copilot run is already working on this project.' });
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(current_schema() || ':build-copilot-admission',0))`;
    const [capacity] = await tx.$queryRaw<{ available: boolean }[]>`SELECT count(*) < 2 AND
      (SELECT count(*) < 60 FROM build_copilot_jobs) AS available FROM build_copilot_runs r JOIN build_projects p ON p.id=r.project_id
      WHERE p.owner_uid=${uid} AND r.status IN ('queued','running')`;
    if (!capacity?.available) throw new ServiceUnavailableException({ code: 'copilot_capacity', message: 'Build Copilot is busy. Your prompt is saved.' });
    const input = buildModelInput({ version: 1, requestId: command.runId, uid, workspaceId, ...modelProfile(profile), projectId,
      projectRevision: headRevision, sourceRevision: draft.manifest.digest, prompt: prompt.prompt, files: draft.manifest.files });
    const admitted = await tx.$executeRaw`INSERT INTO build_copilot_runs
      (run_id,project_id,head_revision,prompt_revision,prompt,source_digest,command_digest,request_digest,adapter_version)
      VALUES (${command.runId}::uuid,${projectId},${headRevision},${command.promptRevision},${command.prompt},${command.manifestDigest},${commandDigest},
        ${contentDigest(JSON.stringify(input))},${adapterVersion}) ON CONFLICT(run_id) DO NOTHING`;
    if (!admitted) throw new ProjectError('command_conflict');
    await tx.$executeRaw`INSERT INTO build_copilot_jobs (run_id,request) VALUES (${command.runId}::uuid,${JSON.stringify(input)}::jsonb)`;
    const run = await runRow(tx, projectId, command.runId);
    return { ...workspaceView(scope), run: details(run) };
  }

  async read(tx: Tx, scope: ProjectSourceScope, runId: string, after: number | null) {
    const row = await runRow(tx, scope.projectId, runId);
    if (!row) throw new ProjectError('unavailable');
    if (after !== null && after > row.revision) throw stale('The model progress changed. Reload the run.');
    return { ...workspaceView(scope), runId, revision: row.revision, run: after === row.revision ? null : details(row) };
  }

  async cancel(tx: Tx, scope: ProjectSourceScope, runId: string) {
    const row = await runRow(tx, scope.projectId, runId);
    if (!row) throw new ProjectError('unavailable');
    if (row.status === 'cancelled' && row.proposalDigest !== null) throw stale('This suggestion was already dismissed.');
    if (row.status !== 'cancelled') {
      if (!active(row.status)) throw stale('This run has already finished.');
      await tx.$executeRaw`UPDATE build_copilot_runs SET status='cancelled',progress=NULL,revision=revision+1,updated_at=clock_timestamp()
        WHERE run_id=${runId}::uuid`;
      await tx.$executeRaw`DELETE FROM build_copilot_jobs WHERE run_id=${runId}::uuid`;
    }
    return this.read(tx, scope, runId, null);
  }

  // A cancelled generation has no proposal. Retain the immutable proposal on
  // dismissal so a retry can verify the exact decision without touching files.
  async reject(tx: Tx, scope: ProjectSourceScope, runId: string, command: ReturnType<typeof copilotRejectCommand>) {
    const row = await runRow(tx, scope.projectId, runId);
    if (!row) throw new ProjectError('unavailable');
    if ((row.status !== 'ready' && row.status !== 'cancelled') || row.proposalDigest !== command.proposalDigest)
      throw stale('This suggestion has changed. Open the current version.');
    confirmedProposal(row);
    const replayed = row.status === 'cancelled';
    if (!replayed) {
      const changed = await tx.$executeRaw`UPDATE build_copilot_runs SET status='cancelled',revision=revision+1,updated_at=clock_timestamp()
        WHERE project_id=${scope.projectId} AND run_id=${runId}::uuid AND status='ready' AND revision=${row.revision}`;
      if (changed !== 1) throw stale('This suggestion has changed. Open the current version.');
    }
    return { ...workspaceView(scope), runId, proposalDigest: command.proposalDigest, status: 'cancelled' as const,
      dismissed: true, revision: replayed ? row.revision : row.revision + 1, replayed };
  }

  async apply(tx: Tx, scope: ProjectSourceScope, sources: ProjectSources, runId: string, command: ReturnType<typeof copilotApplyCommand>) {
    const row = await runRow(tx, scope.projectId, runId);
    if (!row) throw new ProjectError('unavailable');
    const receipt = { ...workspaceView(scope), runId, commandId: command.commandId, proposalDigest: command.proposalDigest };
    if (row.status === 'applied' && row.applyCommand === command.commandId) {
      if (row.appliedRevision !== command.expectedDraftRevision + 1 || row.proposalDigest !== command.proposalDigest)
        throw new ProjectError('command_conflict');
      return { ...receipt, revision: row.appliedRevision, manifestDigest: row.appliedDigest, replayed: true };
    }
    if (row.status !== 'ready' || row.proposalDigest !== command.proposalDigest)
      throw stale('The reviewed proposal changed. Open the current proposal.');
    const draft = await sources.workingDraft(tx, scope);
    if (scope.headRevision !== row.projectRevision || draft.baseRevision !== scope.headRevision ||
        draft.revision !== command.expectedDraftRevision || draft.manifest.digest !== row.sourceDigest)
      throw stale('Your source draft changed. Generate a proposal from the latest files.');
    const proposal = confirmedProposal(row);
    if (proposal.changes.length === 0) throw stale('This plan has no file changes to apply.');
    const next = await sources.applyProposal(tx, scope, draft, patchedSource(draft.manifest, proposal));
    await tx.$executeRaw`UPDATE build_copilot_runs SET status='applied',apply_command=${command.commandId}::uuid,
      applied_revision=${next.revision},applied_digest=${next.digest},revision=revision+1,updated_at=clock_timestamp()
      WHERE run_id=${runId}::uuid`;
    return { ...receipt, revision: next.revision, manifestDigest: next.digest, replayed: false };
  }
}
