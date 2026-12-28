import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { OrganizationService, type OrganizationScope } from './organization.service';
import { OrganizationNotificationsService } from './organization-notifications.service';
import { SeatRequestService } from './seat-request.service';

const editors = {
  cohort: { route: '/dashboard/cohorts#cohort-editor-title', title: 'Cohort draft' },
  curriculum: { route: '/dashboard/curriculum#assign-curriculum-title', title: 'Curriculum assignment draft' },
  seats: { route: '/dashboard/subscription?section=seats#plan-seats', title: 'Seat request draft' },
};
type Draft = OrganizationScope & { step: keyof typeof editors; updatedAt: Date | null };

@Injectable()
export class OrganizationHomeService {
  constructor(private readonly config: ConfigService, private readonly organization: OrganizationService,
    private readonly notifications: OrganizationNotificationsService, private readonly seats: SeatRequestService) {}

  read(uid: string, workspaceId: string) {
    return this.organization.withHomeApproval(uid, workspaceId, async (tx, active, approvals) => {
      const cohorts = this.config.get('DATA_ORGANIZATION_COHORTS_ENABLED') === 'true';
      const drafts: Prisma.Sql[] = [];
      if (cohorts) drafts.push(Prisma.sql`
        SELECT 'cohort' AS step,draft_saved_at AS "updatedAt" FROM organization_cohort_editors
        WHERE membership_id=s.membership AND approval_id=s.approval AND draft_revision>0
          AND (btrim(draft_name)<>'' OR btrim(draft_purpose)<>'' OR draft_cohort_id IS NOT NULL)`);
      if (cohorts && this.config.get('DATA_ORGANIZATION_CURRICULUM_ENABLED') === 'true') drafts.push(Prisma.sql`
        SELECT 'curriculum' AS step,draft_saved_at AS "updatedAt" FROM organization_curriculum_editors
        WHERE membership_id=s.membership AND approval_id=s.approval AND draft_revision>0
          AND (draft->>'cohortId' IS NOT NULL OR draft->>'reference' IS NOT NULL)`);
      if (this.config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') === 'true') drafts.push(Prisma.sql`
        SELECT 'seats' AS step,updated_at AS "updatedAt" FROM billing_seat_drafts
        WHERE membership_id=s.membership AND approval_id=s.approval AND s.role='OWNER'
          AND (seat_count<>'' OR btrim(purpose)<>'')`);
      const [draft] = drafts.length ? await tx.$queryRaw<Draft[]>`
        SELECT s.*,d.step,d."updatedAt" FROM (${approvals}) s
        CROSS JOIN LATERAL (${Prisma.join(drafts, ' UNION ALL ')}) d
        ORDER BY (s.id=${workspaceId}) DESC,d."updatedAt" DESC NULLS LAST,s.id,d.step LIMIT 1` : [];
      const [unread, seatPending] = active
        ? await Promise.all([this.notifications.homeUnread(tx, active), this.seats.homePending(tx, active)])
        : [null, null];
      const next = draft ? { kind: 'ORGANIZATION_DRAFT', activityId: null, step: draft.step,
        ...editors[draft.step], updatedAt: draft.updatedAt?.toISOString() ?? null,
        ...(draft.id !== workspaceId && { targetWorkspaceId: draft.id }) } : null;
      return { target: draft ?? null, value: { next, approved: Boolean(active),
        organization: unread === null && seatPending === null ? null : { unread, seatPending } } };
    });
  }
}
