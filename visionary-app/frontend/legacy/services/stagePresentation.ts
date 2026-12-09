import type { RequestContext } from '../../src/domain/workspace.ts';
import { workspaceIdentity } from './workspaceService.ts';

// Stage presentation seam (Part X presentation half): the platform adapts to the
// learner's stage — a class-3 child and a higher-education student use the same
// services and safety model, but never the same presentation. The tier is DERIVED
// from the stage profile that onboarding and the Part W transition engine maintain —
// never a toggle a user can flip, and never a claim about ability. When the stage is
// unknown, the platform presents the simplest form it can for the account's age band.
import { presentationForPerson, tierForPerson } from '../../src/lib/stageProfile.ts';
export * from '../../src/lib/stageProfile.ts';
export function deriveStageTier(ctx: RequestContext) {
 return ctx.role === 'student' ? tierForPerson(workspaceIdentity(ctx).person) : 'higher';
}
export function getStagePresentation(ctx: RequestContext) {
 return presentationForPerson(ctx.role, workspaceIdentity(ctx).person);
}
