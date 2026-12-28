import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { buildAppCommand, interactiveArtifact, type BuildAppTarget } from './project-app.contract';
import type { ProjectRuns } from './project-runs';
import type { ProjectDeployments } from './project-deployments';
import type { ProjectSources, ProjectSourceScope } from './project-sources';
import type { BuildAppRuntime } from './project-app-runtime';
import { contentDigest } from './project-lookups';
import { ProjectError } from './project-types';

type Tx = Prisma.TransactionClient;
type Command = ReturnType<typeof buildAppCommand>;
const changed = () => new ConflictException({ code: 'app_revision_changed', message: 'The preview changed on another device. Load the saved view.' });
const missing = () => new NotFoundException('Interactive Build preview unavailable.');
const commandHash = (command: Command) => contentDigest(JSON.stringify(command));

export class ProjectApps {
  constructor(readonly runtime: BuildAppRuntime, private readonly runs: ProjectRuns, private readonly deployments?: ProjectDeployments) {}

  private async saved(tx: Tx, scope: ProjectSourceScope, target: BuildAppTarget) {
    let initialHtml: string | null;
    let sourceDigest: string;
    let projectRevision: number;
    if (target.kind === 'runs') {
      const value = await this.runs.detail(tx, scope, target.id);
      initialHtml = value.previewHtml;
      sourceDigest = value.run.sourceDigest;
      projectRevision = value.run.projectRevision;
    } else {
      if (!this.deployments) throw missing();
      const value = await this.deployments.read(tx, scope, target.id);
      initialHtml = value.artifactHtml;
      sourceDigest = value.deployment.sourceDigest;
      projectRevision = value.deployment.projectRevision;
    }
    if (!initialHtml || !interactiveArtifact(initialHtml)) throw missing();
    const initialDigest = contentDigest(initialHtml);
    const [row] = await tx.$queryRaw<{ initial_digest: string; revision: number; rendered_html: string }[]>`
      SELECT initial_digest,revision,rendered_html FROM build_app_states WHERE project_id=${scope.projectId}
        AND target_kind=${target.kind} AND target_id=${target.id}::uuid`;
    if (row && row.initial_digest !== initialDigest) throw new ProjectError('integrity');
    const artifact = interactiveArtifact(row?.rendered_html ?? initialHtml);
    if (!artifact) throw new ProjectError('integrity');
    return { ...artifact, initialDigest, sourceDigest, projectRevision, revision: row?.revision ?? 0 };
  }

  async frame(tx: Tx, scope: ProjectSourceScope, target: BuildAppTarget) {
    const saved = await this.saved(tx, scope, target);
    return { html: saved.html, revision: saved.revision, available: this.runtime.available };
  }

  private async replay(tx: Tx, scope: ProjectSourceScope, target: BuildAppTarget, command: Command) {
    const [prior] = await tx.$queryRaw<{ command_digest: string; revision: number }[]>`
      SELECT command_digest,revision FROM build_app_commands WHERE project_id=${scope.projectId} AND target_kind=${target.kind}
        AND target_id=${target.id}::uuid AND command_id=${command.commandId}::uuid`;
    if (!prior) return null;
    if (prior.command_digest !== commandHash(command)) throw new ProjectError('command_conflict');
    return { revision: prior.revision, replayed: true };
  }

  async prepare(tx: Tx, scope: ProjectSourceScope, sources: ProjectSources, target: BuildAppTarget, command: Command) {
    const saved = await this.saved(tx, scope, target);
    const replay = await this.replay(tx, scope, target, command);
    if (replay) return { kind: 'replay', receipt: replay } as const;
    if (saved.revision !== command.expectedRevision) throw changed();
    if (!this.runtime.available) throw new ServiceUnavailableException({ code: 'app_runner_unavailable', message: 'The interactive Build runner is unavailable.' });
    const source = await sources.atRevision(tx, scope.projectId, saved.projectRevision);
    if (source.digest !== saved.sourceDigest) throw new ProjectError('integrity');
    return { kind: 'execute', initialDigest: saved.initialDigest, sourceDigest: source.digest, sources: source.files, state: saved.state } as const;
  }

  async commit(tx: Tx, scope: ProjectSourceScope, target: BuildAppTarget, command: Command, initialDigest: string, rendered: string) {
    const saved = await this.saved(tx, scope, target);
    const replay = await this.replay(tx, scope, target, command);
    if (replay) return replay;
    if (saved.initialDigest !== initialDigest || saved.revision !== command.expectedRevision) throw changed();
    if (!interactiveArtifact(rendered)) throw new ProjectError('integrity');
    const revision = saved.revision + 1;
    const count = await tx.$executeRaw`INSERT INTO build_app_states(project_id,target_kind,target_id,initial_digest,revision,rendered_html)
      VALUES (${scope.projectId},${target.kind},${target.id}::uuid,${initialDigest},${revision},${rendered})
      ON CONFLICT(project_id,target_kind,target_id) DO UPDATE SET revision=EXCLUDED.revision,
        rendered_html=EXCLUDED.rendered_html,updated_at=clock_timestamp()
      WHERE build_app_states.revision=${saved.revision} AND build_app_states.initial_digest=${initialDigest}`;
    if (!count) throw changed();
    await tx.$executeRaw`INSERT INTO build_app_commands(project_id,target_kind,target_id,command_id,command_digest,revision)
      VALUES (${scope.projectId},${target.kind},${target.id}::uuid,${command.commandId}::uuid,${commandHash(command)},${revision})`;
    return { revision, replayed: false };
  }
}
