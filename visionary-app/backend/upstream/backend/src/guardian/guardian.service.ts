import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { LearningService } from '../learning/learning.service';
import { GuardianDatabase, guardianClock, guardianEnvelope, guardianPersonalScope, type GuardianTx } from './guardian.database';
import { guardianChanged, guardianDenied, guardianReviewers, sharingExpiry, validateCapture,
  type GuardianActor, type Period, type ReportSection, type guardianAskCommand, type guardianLinkCommand,
  type guardianNoticeCommand, type guardianPage, type guardianPositionCommand, type guardianRevokeCommand } from './guardian.contract';

type Link = {
  id: string; learnerUid: string; learnerWorkspace: string; guardianUid: string | null; guardianWorkspace: string | null;
  guardianName: string | null; learnerName: string | null; reviewer: string | null; verifiedUntil: Date | null;
  consentUntil: Date | null; from: string | null; to: string | null; revokedAt: Date | null; createdAt: Date;
  revision: number; current: boolean;
};
type Snapshot = Period & { id: string; capturedAt: Date; lessons: number; passed: number; reviews: number };
type ReportView = { linkId: string; snapshotId: string; section: ReportSection; scrollTop: number;
  prompt: ReportSection | null; questionId: string | null };
type Position = ReportView & { revision: number };
type Question = { id: string; prompt: ReportSection; askedAt: Date };
const pageSize = 20;
const linkFields = Prisma.sql`l.id,l.learner_uid AS "learnerUid",l.learner_workspace AS "learnerWorkspace",
  l.guardian_uid AS "guardianUid",l.guardian_workspace AS "guardianWorkspace",l.guardian_name AS "guardianName",
  l.learner_name AS "learnerName",l.reviewer_uid AS reviewer,l.verified_until AS "verifiedUntil",
  l.consent_until AS "consentUntil",l.period_from::text AS "from",l.period_to::text AS "to",l.revoked_at AS "revokedAt",
  l.created_at AS "createdAt",l.revision`;
const snapshotFields = Prisma.sql`id,period_from::text AS "from",period_to::text AS "to",
  lesson_count AS lessons,passed_count AS passed,review_count AS reviews,captured_at AS "capturedAt"`;
const viewFields = Prisma.sql`link_id AS "linkId",snapshot_id AS "snapshotId",section,scroll_top AS "scrollTop",
  prompt,question_id AS "questionId"`;
const questionFields = Prisma.sql`id,prompt,asked_at AS "askedAt"`;
const status = (link: Link) => !link.current ? 'closed'
  : link.consentUntil ? 'active' : link.reviewer ? 'awaiting_consent' : link.guardianUid ? 'pending_review' : 'awaiting_guardian';
const linkView = (link: Link, learner: boolean) => ({
  id: link.id, revision: link.revision, state: status(link), purpose: 'progress_summary',
  learnerName: (learner || status(link) === 'active') ? link.learnerName : null,
  guardianName: learner || link.current ? link.guardianName : null,
  expiresAt: link.consentUntil?.toISOString() ?? null,
  reviewExpiresAt: link.verifiedUntil?.toISOString() ?? null,
  createdAt: link.createdAt.toISOString(),
  period: link.from && link.to && (learner || status(link) === 'active') ? { from: link.from, to: link.to } : null,
});
const snapshotView = (row: Snapshot) => ({ ...row, capturedAt: row.capturedAt.toISOString() });
const questionMetric = { learning: 'lessons', practice: 'passed', updates: 'reviews' } as const;
const questionView = (row: Question, report: Snapshot) => ({
  ...row, askedAt: row.askedAt.toISOString(), count: report[questionMetric[row.prompt]],
});

@Injectable()
export class GuardianService {
  constructor(private readonly config: ConfigService, private readonly database: GuardianDatabase, private readonly learning: LearningService) {}

  private current() {
    const reviewers = [...guardianReviewers(this.config)];
    return Prisma.sql`(l.revoked_at IS NULL
      AND clock_timestamp()<COALESCE(l.consent_until,l.verified_until,l.created_at+interval '7 days')
      AND (l.reviewer_uid IS NULL OR l.reviewer_uid=ANY(${reviewers}::text[]))
      AND ${guardianPersonalScope(Prisma.sql`l.learner_uid`, Prisma.sql`l.learner_workspace`)}
      AND (l.guardian_uid IS NULL OR (${guardianPersonalScope(Prisma.sql`l.guardian_uid`, Prisma.sql`l.guardian_workspace`)})))`;
  }

  private side(actor: GuardianActor) {
    if (actor.role === 'learner') return Prisma.sql`l.learner_uid=${actor.uid} AND l.learner_workspace=${actor.workspaceId}`;
    if (actor.role === 'guardian') return Prisma.sql`l.guardian_uid=${actor.uid} AND l.guardian_workspace=${actor.workspaceId}`;
    throw guardianDenied();
  }

  private viewer(link: Link, actor: GuardianActor) {
    return actor.role === 'learner' && link.learnerUid === actor.uid && link.learnerWorkspace === actor.workspaceId
      || actor.role === 'guardian' && link.guardianUid === actor.uid && link.guardianWorkspace === actor.workspaceId;
  }

  private async link(tx: GuardianTx, id: string, scope = Prisma.sql`TRUE`, write = false) {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT l.id FROM guardian_links l WHERE l.id=${id}::uuid
      AND (${scope}) ${write ? Prisma.sql`FOR UPDATE OF l` : Prisma.sql`FOR SHARE OF l`}`;
    if (!locked) throw guardianDenied();
    const [link] = await tx.$queryRaw<Link[]>`SELECT ${linkFields},${this.current()} AS current FROM guardian_links l WHERE l.id=${id}::uuid`;
    if (!link) throw guardianDenied();
    return link;
  }

  private async position(tx: GuardianTx, actor: GuardianActor, visibleOnly = false) {
    // A closed link still occupies the account's revision counter. Never send
    // its report or thread coordinates to the children page.
    const visible = visibleOnly ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM guardian_links l WHERE l.id=p.link_id AND (${this.side(actor)})
        AND l.consented_at IS NOT NULL AND (${this.current()}))` : Prisma.empty;
    const [value] = await tx.$queryRaw<Position[]>`SELECT ${viewFields},revision FROM guardian_report_positions p
      WHERE p.uid=${actor.uid} AND p.workspace_id=${actor.workspaceId} ${visible}`;
    return value ?? null;
  }

  private async requireActive(tx: GuardianTx, actor: GuardianActor, id: string) {
    const link = await this.link(tx, id, this.side(actor));
    if (status(link) !== 'active') throw guardianDenied();
  }

  links(actor: GuardianActor, after: string | null, children = false) {
    if (children && actor.role !== 'guardian') throw guardianDenied();
    const scope = this.side(actor);
    return this.database.read(actor, async tx => {
      const rows = await tx.$queryRaw<Link[]>`SELECT ${linkFields},${this.current()} AS current FROM guardian_links l
        WHERE (${scope}) ${children ? Prisma.sql`AND l.consented_at IS NOT NULL` : Prisma.empty}
          AND (${after}::uuid IS NULL OR (l.created_at,l.id)<(SELECT a.created_at,a.id FROM guardian_links a
            WHERE a.id=${after}::uuid
              AND (CASE WHEN ${actor.role}='learner' THEN a.learner_uid=${actor.uid} AND a.learner_workspace=${actor.workspaceId}
                ELSE a.guardian_uid=${actor.uid} AND a.guardian_workspace=${actor.workspaceId} END)))
        ORDER BY l.created_at DESC,l.id DESC LIMIT ${pageSize + 1}`;
      return { ...guardianEnvelope(actor), items: rows.slice(0,pageSize).map(link => linkView(link, actor.role === 'learner')),
        next: rows.length > pageSize ? rows[pageSize-1].id : null, position: children ? await this.position(tx, actor, true) : null };
    });
  }

  home(actor: GuardianActor) {
    if (actor.role !== 'guardian') throw guardianDenied();
    const scope = this.side(actor);
    return this.database.read(actor, async tx => {
      const [row] = await tx.$queryRaw<{
        linkId: string; snapshotId: string; from: string; to: string; capturedAt: Date;
        section: ReportSection | null; questionId: string | null; savedAt: Date | null;
      }[]>`
        SELECT l.id AS "linkId",s.id AS "snapshotId",s.period_from::text AS "from",s.period_to::text AS "to",
          s.captured_at AS "capturedAt",p.section,p.question_id AS "questionId",p.saved_at AS "savedAt"
        FROM guardian_links l JOIN guardian_report_snapshots s ON s.link_id=l.id
        LEFT JOIN guardian_report_positions p ON p.link_id=l.id AND p.snapshot_id=s.id
          AND p.uid=${actor.uid} AND p.workspace_id=${actor.workspaceId}
        WHERE (${scope}) AND l.consent_until IS NOT NULL AND (${this.current()})
        ORDER BY (p.revision IS NOT NULL) DESC,s.captured_at DESC,s.id DESC LIMIT 1`;
      if (!row) return null;
      const link = await this.link(tx, row.linkId, scope);
      if (status(link) !== 'active' || !link.learnerName) throw guardianDenied();
      const saved = row.section !== null;
      const step = row.section ?? 'learning';
      return { kind: 'FAMILY_REPORT', activityId: row.snapshotId, linkId: row.linkId, title: link.learnerName,
        step, questionId: row.questionId, period: { from: row.from, to: row.to }, saved,
        route: '/dashboard/reports?' + new URLSearchParams({ child: row.linkId, period: row.snapshotId,
          section: step, ...(row.questionId && { question: row.questionId }) }),
        updatedAt: (saved ? row.savedAt : row.capturedAt)?.toISOString() ?? null };
    });
  }

  review(actor: GuardianActor, id: string) {
    if (!guardianReviewers(this.config).has(actor.uid)) throw guardianDenied();
    return this.database.read(actor, async tx => {
      const link = await this.link(tx, id);
      if (!link.current || status(link) !== 'pending_review' || [link.learnerUid, link.guardianUid].includes(actor.uid)) throw guardianDenied();
      return { ...guardianEnvelope(actor), id, revision: link.revision, learnerUid: link.learnerUid, guardianUid: link.guardianUid };
    });
  }

  private async audit(tx: GuardianTx, actor: GuardianActor, link: Pick<Link,'id' | 'learnerUid' | 'learnerWorkspace'>, action: string) {
    await tx.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","actorUid","resourceType","resourceId",outcome)
      VALUES (${randomUUID()},${link.learnerUid},${link.learnerWorkspace},${'guardian.' + action},
        ${action === 'review' ? 'operator' : 'user'},${actor.uid},'guardian_link',${link.id},'SUCCESS')`;
  }

  private async capture(tx: GuardianTx, link: Link, input: Period, now: Date) {
    validateCapture(input, now);
    const [prior] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM guardian_report_snapshots
      WHERE link_id=${link.id}::uuid AND period_from=${input.from}::date AND period_to=${input.to}::date`;
    if (prior) return prior.id;
    const { lessons, passed } = await this.learning.captureGuardianCounts(link.learnerUid, link.learnerWorkspace, input, now);
    const [counts] = await tx.$queryRaw<{ total: number }[]>`
      SELECT COUNT(*)::integer AS total FROM submission_reviews r JOIN submissions s ON s.id=r.submission_id
      WHERE s.learner_uid=${link.learnerUid} AND s.learner_workspace_id=${link.learnerWorkspace}
        AND r.released_at >= (${input.from}::date::timestamp AT TIME ZONE 'UTC')
        AND r.released_at < LEAST(((${input.to}::date+1)::timestamp AT TIME ZONE 'UTC'),${now})`;
    const id = randomUUID();
    await tx.$executeRaw`INSERT INTO guardian_report_snapshots
      (id,link_id,period_from,period_to,lesson_count,passed_count,review_count,captured_at)
      VALUES (${id}::uuid,${link.id}::uuid,${input.from}::date,${input.to}::date,${lessons},${passed},${counts.total},${now})`;
    await tx.$executeRaw`INSERT INTO guardian_notifications(id,link_id,snapshot_id,event) VALUES (${randomUUID()}::uuid,${link.id}::uuid,${id}::uuid,'shared')`;
    return id;
  }

  command(actor: GuardianActor, input: ReturnType<typeof guardianLinkCommand>) {
    const action = input.action;
    if ((action === 'invite' || action === 'consent' || action === 'capture') && actor.role !== 'learner'
        || action === 'claim' && actor.role !== 'guardian'
        || action === 'review' && !guardianReviewers(this.config).has(actor.uid)) throw guardianDenied();
    return this.database.command(actor, action, input, async tx => {
      if (input.action === 'invite') {
        const id = randomUUID();
        await tx.$executeRaw`INSERT INTO guardian_links(id,learner_uid,learner_workspace) VALUES (${id}::uuid,${actor.uid},${actor.workspaceId})`;
        await this.audit(tx, actor, { id, learnerUid: actor.uid, learnerWorkspace: actor.workspaceId }, action);
        return { id, revision: 1 };
      }
      const link = await this.link(tx, input.linkId, Prisma.sql`TRUE`, true);
      const now = await guardianClock(tx);
      if (!link.current) throw guardianDenied();
      if (input.action === 'claim') {
        if (status(link) !== 'awaiting_guardian' || link.learnerUid === actor.uid) throw guardianDenied();
        await tx.$executeRaw`UPDATE guardian_links SET guardian_uid=${actor.uid},guardian_workspace=${actor.workspaceId},
          guardian_name=${actor.name},revision=revision+1 WHERE id=${link.id}::uuid`;
      } else {
        if (input.action === 'review') {
          if (status(link) !== 'pending_review' || [link.learnerUid, link.guardianUid].includes(actor.uid)) throw guardianDenied();
        } else if (!this.viewer(link, actor)) throw guardianDenied();
        if (link.revision !== input.expectedRevision) throw guardianChanged();
        if (input.action === 'review') {
          const expires = sharingExpiry(input.expires, now);
          await tx.$executeRaw`UPDATE guardian_links SET reviewer_uid=${actor.uid},proof_ref=${input.proofRef},
            verified_until=${expires},revision=revision+1 WHERE id=${link.id}::uuid`;
        } else if (input.action === 'consent') {
          if (status(link) !== 'awaiting_consent') throw guardianDenied();
          validateCapture(input, now);
          const expires = sharingExpiry(input.expires, now, link.verifiedUntil);
          await tx.$executeRaw`UPDATE guardian_links SET learner_name=${input.name},consented_at=${now},consent_until=${expires},
            period_from=${input.from}::date,period_to=${input.to}::date,revision=revision+1 WHERE id=${link.id}::uuid`;
          await this.capture(tx, link, input, now);
          if (!(await this.link(tx, link.id)).current) throw guardianDenied();
        } else {
          if (status(link) !== 'active' || input.from < link.from || input.to > link.to) throw guardianDenied();
          const id = await this.capture(tx, link, input, now);
          if (!(await this.link(tx, link.id)).current) throw guardianDenied();
          await this.audit(tx, actor, link, action);
          return { id, revision: link.revision };
        }
      }
      await this.audit(tx, actor, link, action);
      return { id: link.id, revision: link.revision + 1 };
    });
  }

  revoke(actor: GuardianActor, id: string, input: ReturnType<typeof guardianRevokeCommand>) {
    const scope = this.side(actor);
    return this.database.command(actor, 'revoke', { ...input, id }, async tx => {
      const link = await this.link(tx, id, scope, true);
      if (link.revokedAt) return { id, revision: link.revision };
      if (link.revision !== input.expectedRevision) throw guardianChanged();
      await tx.$executeRaw`UPDATE guardian_links SET revoked_at=clock_timestamp(),revision=revision+1 WHERE id=${id}::uuid`;
      if (link.guardianUid) await tx.$executeRaw`INSERT INTO guardian_notifications(id,link_id,event) VALUES (${randomUUID()}::uuid,${id}::uuid,'ended')`;
      await this.audit(tx, actor, link, 'revoke');
      return { id, revision: link.revision + 1 };
    });
  }

  private async snapshot(tx: GuardianTx, link: Link, id: string) {
    if (status(link) !== 'active') throw guardianDenied();
    const [report] = await tx.$queryRaw<Snapshot[]>`SELECT ${snapshotFields} FROM guardian_report_snapshots
      WHERE link_id=${link.id}::uuid AND id=${id}::uuid`;
    if (!report) throw guardianDenied();
    return report;
  }

  private async snapshotViewPosition(tx: GuardianTx, linkId: string, snapshotId: string, active: Position | null) {
    if (active?.linkId === linkId && active.snapshotId === snapshotId) return active;
    const [saved] = await tx.$queryRaw<ReportView[]>`SELECT ${viewFields} FROM guardian_report_views
      WHERE link_id=${linkId}::uuid AND snapshot_id=${snapshotId}::uuid`;
    return saved ? { ...saved, revision: active?.revision ?? 0 } : null;
  }

  private async saveView(tx: GuardianTx, actor: GuardianActor, view: ReportView, revision: number) {
    const { linkId, snapshotId, section, scrollTop, prompt, questionId } = view;
    await tx.$executeRaw`INSERT INTO guardian_report_positions(uid,workspace_id,link_id,snapshot_id,section,scroll_top,prompt,question_id,revision,saved_at)
      VALUES (${actor.uid},${actor.workspaceId},${linkId}::uuid,${snapshotId}::uuid,${section},${scrollTop},
        ${prompt},${questionId}::uuid,${revision},clock_timestamp()) ON CONFLICT(uid,workspace_id) DO UPDATE SET
        link_id=excluded.link_id,snapshot_id=excluded.snapshot_id,section=excluded.section,scroll_top=excluded.scroll_top,
        prompt=excluded.prompt,question_id=excluded.question_id,revision=excluded.revision,saved_at=excluded.saved_at`;
    await tx.$executeRaw`INSERT INTO guardian_report_views(link_id,snapshot_id,section,scroll_top,prompt,question_id)
      VALUES (${linkId}::uuid,${snapshotId}::uuid,${section},${scrollTop},${prompt},${questionId}::uuid)
      ON CONFLICT (link_id,snapshot_id) DO UPDATE SET
        section=excluded.section,scroll_top=excluded.scroll_top,prompt=excluded.prompt,question_id=excluded.question_id`;
  }

  private async questionPage(tx: GuardianTx, linkId: string, report: Snapshot, after: string | null) {
    const [anchor] = after ? await tx.$queryRaw<{ id: string; at: string }[]>`SELECT id,asked_at::text AS at FROM guardian_questions
      WHERE link_id=${linkId}::uuid AND snapshot_id=${report.id}::uuid AND id=${after}::uuid` : [];
    if (after && !anchor) throw guardianDenied();
    const rows = await tx.$queryRaw<Question[]>`SELECT ${questionFields} FROM guardian_questions
      WHERE link_id=${linkId}::uuid AND snapshot_id=${report.id}::uuid
        ${anchor ? Prisma.sql`AND (asked_at,id)<(${anchor.at}::timestamptz,${anchor.id}::uuid)` : Prisma.empty}
      ORDER BY asked_at DESC,id DESC LIMIT ${pageSize+1}`;
    return { questions: rows.slice(0,pageSize).map(question => questionView(question, report)),
      nextQuestion: rows.length > pageSize ? rows[pageSize-1].id : null };
  }

  reports(actor: GuardianActor, id: string, period: string | null, questionAfter: string | null = null) {
    if (actor.role !== 'guardian') throw guardianDenied();
    return this.database.read(actor, async tx => {
      const link = await this.link(tx, id, this.side(actor));
      const active = await this.position(tx, actor);
      const base = { ...guardianEnvelope(actor), link: linkView(link, false), positionRevision: active?.revision ?? 0 };
      const noQuestions = { questions: [], nextQuestion: null };
      if (status(link) !== 'active') return { ...base, periods: [], report: null, ...noQuestions, position: null, currentView: false };
      const periods = await tx.$queryRaw<(Period & { id: string })[]>`SELECT id,period_from::text AS "from",period_to::text AS "to"
        FROM guardian_report_snapshots WHERE link_id=${id}::uuid ORDER BY captured_at DESC,id DESC`;
      const selected = period ?? (active?.linkId === id ? active.snapshotId : null) ?? periods[0]?.id;
      const report = selected ? await this.snapshot(tx, link, selected) : null;
      if (!report) return { ...base, periods, report: null, ...noQuestions, position: null, currentView: false };
      const history = await this.questionPage(tx, id, report, questionAfter);
      const position = await this.snapshotViewPosition(tx, id, report.id, active);
      await this.requireActive(tx, actor, id);
      return { ...base, periods, report: snapshotView(report), ...history, position,
        currentView: active?.linkId === id && active.snapshotId === report.id };
    });
  }

  setPosition(actor: GuardianActor, input: ReturnType<typeof guardianPositionCommand>) {
    if (actor.role !== 'guardian') throw guardianDenied();
    return this.database.command(actor, 'position', input, async tx => {
      const link = await this.link(tx, input.linkId, this.side(actor));
      await this.snapshot(tx, link, input.snapshotId);
      if (input.questionId) {
        const [thread] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM guardian_questions WHERE link_id=${link.id}::uuid
          AND snapshot_id=${input.snapshotId}::uuid AND id=${input.questionId}::uuid`;
        if (!thread) throw guardianDenied();
      }
      const current = await this.position(tx, actor);
      if ((current?.revision ?? 0) !== input.expectedRevision) throw guardianChanged();
      const next = current ? current.revision + 1 : 1;
      await this.saveView(tx, actor, input, next);
      return { id: input.snapshotId, revision: next };
    }, tx => this.requireActive(tx, actor, input.linkId));
  }

  ask(actor: GuardianActor, id: string, input: ReturnType<typeof guardianAskCommand>) {
    if (actor.role !== 'guardian') throw guardianDenied();
    return this.database.command(actor, 'ask', { ...input, id }, async tx => {
      const link = await this.link(tx, id, this.side(actor));
      const report = await this.snapshot(tx, link, input.snapshotId);
      const active = await this.position(tx, actor);
      const checked = input.expectedRevision !== undefined;
      if (checked && (active?.linkId !== id || active.snapshotId !== report.id ||
          active.revision !== input.expectedRevision || active.prompt !== input.prompt)) throw guardianChanged();
      const saved = await this.snapshotViewPosition(tx, id, report.id, active);
      const questionId = randomUUID();
      await tx.$executeRaw`INSERT INTO guardian_questions(id,link_id,snapshot_id,prompt)
        VALUES (${questionId}::uuid,${id}::uuid,${report.id}::uuid,${input.prompt})`;
      const revision = (active?.revision ?? 0) + 1;
      await this.saveView(tx, actor, { linkId: id, snapshotId: report.id, section: saved?.section ?? input.prompt,
        scrollTop: saved?.scrollTop ?? 0, prompt: null, questionId }, revision);
      return { id: questionId, ...(checked && { revision }) };
    }, tx => this.requireActive(tx, actor, id));
  }

  question(actor: GuardianActor, id: string) {
    if (actor.role !== 'guardian') throw guardianDenied();
    return this.database.read(actor, async tx => {
      const [record] = await tx.$queryRaw<{ linkId: string; snapshotId: string }[]>`SELECT q.link_id AS "linkId",q.snapshot_id AS "snapshotId"
        FROM guardian_questions q JOIN guardian_links l ON l.id=q.link_id WHERE q.id=${id}::uuid AND (${this.side(actor)})`;
      if (!record) throw guardianDenied();
      const link = await this.link(tx, record.linkId, this.side(actor));
      const report = await this.snapshot(tx, link, record.snapshotId);
      const [thread] = await tx.$queryRaw<Question[]>`SELECT ${questionFields} FROM guardian_questions WHERE id=${id}::uuid AND link_id=${link.id}::uuid`;
      if (!thread) throw guardianDenied();
      await this.requireActive(tx, actor, record.linkId);
      return { ...guardianEnvelope(actor), ...record, ...questionView(thread, report), from: report.from, to: report.to,
        capturedAt: report.capturedAt.toISOString() };
    });
  }

  private noticeScope(actor: GuardianActor) {
    if (actor.role !== 'guardian') throw guardianDenied();
    return Prisma.sql`(${this.side(actor)}) AND (n.event='ended' OR (l.consented_at IS NOT NULL AND ${this.current()}))`;
  }

  notifications(actor: GuardianActor, { after, filter }: ReturnType<typeof guardianPage>) {
    const scope = this.noticeScope(actor);
    return this.database.read(actor, async tx => {
      const rows = await tx.$queryRaw<{ id: string; event: string; linkId: string; snapshotId: string | null; createdAt: Date; readAt: Date | null }[]>`
        SELECT n.id,n.event,l.id AS "linkId",n.snapshot_id AS "snapshotId",n.created_at AS "createdAt",n.read_at AS "readAt"
        FROM guardian_notifications n JOIN guardian_links l ON l.id=n.link_id WHERE ${scope}
          AND (${filter}='all' OR n.read_at IS NULL)
          AND (${after}::uuid IS NULL OR (n.created_at,n.id)<(SELECT p.created_at,p.id FROM guardian_notifications p
            JOIN guardian_links a ON a.id=p.link_id WHERE p.id=${after}::uuid AND a.guardian_uid=${actor.uid} AND a.guardian_workspace=${actor.workspaceId}))
        ORDER BY n.created_at DESC,n.id DESC LIMIT ${pageSize + 1}`;
      return { ...guardianEnvelope(actor), items: rows.slice(0,pageSize).map(row => ({ ...row,
        createdAt: row.createdAt.toISOString(), readAt: row.readAt?.toISOString() ?? null })), next: rows.length > pageSize ? rows[pageSize-1].id : null };
    });
  }

  readNotification(actor: GuardianActor, input: ReturnType<typeof guardianNoticeCommand>) {
    const scope = this.noticeScope(actor);
    return this.database.command(actor, 'notice_read', input, async tx => {
      await tx.$executeRaw`UPDATE guardian_notifications n SET read_at=clock_timestamp()
        FROM guardian_links l WHERE l.id=n.link_id AND ${scope} AND (${input.id}::uuid IS NULL OR n.id=${input.id}::uuid) AND n.read_at IS NULL`;
      return { id: input.id };
    });
  }
}
