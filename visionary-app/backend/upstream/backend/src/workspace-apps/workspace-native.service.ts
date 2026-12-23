import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { WorkspaceFilesService } from '../workspace-files/workspace-files.service';
import { workspaceActivity } from './workspace-activity';
import { WorkspaceAppsAuthority, sha, type Actor, type Tx } from './workspace-apps.authority';
import {
  appConflict, boundedInteger, escapeCsv, invalidAppRequest, nativeApps, nativeKindToApp,
  parseAppCommand, resourceMissing, safeJson, scoreForm, unsupportedApp, validateFormAnswers, validateNativeContent,
  type NativeApp,
} from './workspace-apps.contract';
import { evaluateWorkbook, isFormulaError } from './workspace-sheet-formula';

const isApp = (value: string): value is NativeApp => Object.prototype.hasOwnProperty.call(nativeApps, value);

@Injectable()
export class WorkspaceNativeService {
  constructor(
    private readonly authority: WorkspaceAppsAuthority,
    private readonly admin: FirebaseAdminService,
    private readonly files: WorkspaceFilesService,
  ) {}

  async activity(actor: Actor, query: Record<string, unknown>) {
    return workspaceActivity(this.authority, actor, query, this.files.enabled());
  }

  private requireApp(appValue: string) {
    const app = appValue as NativeApp;
    if (!isApp(app)) throw unsupportedApp();
    return { app, kind: nativeApps[app] };
  }

  async list(actor: Actor, appValue: string, query: Record<string, unknown>) {
    const { app, kind } = this.requireApp(appValue);
    return this.authority.nativeList(actor, app, kind, query);
  }

  async create(actor: Actor, appValue: string, input: unknown) {
    const { app, kind } = this.requireApp(appValue);
    const result = await this.authority.nativeCreate(actor, app, kind, input);
    return result;
  }

  async detail(actor: Actor, itemId: string) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId);
      return this.authority.nativeDetailValue(tx, actor, access, doc);
    });
  }

  async save(actor: Actor, itemId: string, input: unknown) {
    return this.authority.nativeSave(actor, itemId, input);
  }

  async revisions(actor: Actor, itemId: string) {
    return this.authority.nativeRevisions(actor, itemId);
  }

  async restoreRevision(actor: Actor, itemId: string, revision: unknown, input: unknown) {
    return this.authority.nativeRestoreRevision(actor, itemId, revision, input);
  }

  async comments(actor: Actor, itemId: string) { return this.authority.listNativeComments(actor, itemId); }
  async addComment(actor: Actor, itemId: string, input: unknown) { return this.authority.addNativeComment(actor, itemId, input); }
  async resolveComment(actor: Actor, commentId: string, input: unknown) { return this.authority.resolveNativeComment(actor, commentId, input); }

  async evaluateSheets(actor: Actor, input: unknown) {
    await this.authority.transaction(async tx => { await this.authority.requireWorkspaceRead(tx, actor); });
    if (!input || typeof input !== 'object' || !Array.isArray((input as any).sheets)) throw invalidAppRequest('Workbook data is invalid.');
    try {
      const values = evaluateWorkbook((input as any).sheets);
      return { values };
    } catch (error: any) {
      if (isFormulaError(error)) throw invalidAppRequest(`Formula error: ${error.error}`);
      throw invalidAppRequest('Workbook formulas could not be calculated.');
    }
  }

  // ---------- Forms ----------
  async publishForm(actor: Actor, itemId: string, input: unknown) {
    const command = parseAppCommand(input, ['published'] as const);
    if (typeof command.published !== 'boolean') throw invalidAppRequest();
    const payloadDigest = sha(['forms.publish', itemId, command.published]);
    return this.authority.transaction(async tx => {
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.forms.publish', payloadDigest);
      if (replay) return replay;
      await this.authority.lockItemForEdit(tx, actor, itemId, false);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const content = safeJson<Record<string, any>>(doc.content, {});
      if (command.published && !(Array.isArray(content.questions) && content.questions.length)) throw invalidAppRequest('Add at least one question before publishing.');
      const next = validateNativeContent('forms', { ...content, published: command.published, publishedRevision: access.item.current_revision + 1 });
      await this.authority.updateNativeContent(tx, actor, itemId, next, access.item.current_revision);
      const fresh = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const result = await this.authority.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.authority.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'apps.forms.publish', payloadDigest, result);
      return result;
    });
  }

  private async actorEmail(uid: string) {
    try {
      const user = await this.admin.getAuth().getUser(uid);
      if (!user?.email) throw Error();
      return user.email.toLowerCase();
    } catch { throw new NotFoundException({ code: 'recipient_unavailable', message: 'Your verified account email is unavailable.' }); }
  }

  async submitForm(actor: Actor, itemId: string, input: unknown) {
    const command = parseAppCommand(input, ['answers'] as const);
    const email = await this.actorEmail(actor.uid);
    const payloadDigest = sha(['forms.submit', itemId, command.answers]);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.forms.submit', payloadDigest);
      if (replay) return replay;
      const content = safeJson<Record<string, any>>(doc.content, {});
      if (!content.published) throw appConflict('form_not_published', 'This form is not accepting responses.');
      const answers = validateFormAnswers(content, command.answers);
      if (!content.allowMultiple) {
        const [existing] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM workspace_form_responses WHERE form_item_id = ${access.item.id}::uuid AND respondent_uid = ${actor.uid}`;
        if (existing) throw appConflict('already_submitted', 'You have already submitted this form.');
      }
      const scored = scoreForm(content, answers);
      const responseId = randomUUID();
      const respondentEmail = content.collectEmail === false ? '' : email;
      await tx.$executeRaw`
        INSERT INTO workspace_form_responses(id, form_item_id, respondent_uid, respondent_email, schema_revision, schema_snapshot, answers, score)
        VALUES (${responseId}::uuid, ${access.item.id}::uuid, ${actor.uid}, ${respondentEmail}, ${access.item.current_revision},
          ${JSON.stringify(content)}::jsonb, ${JSON.stringify(answers)}::jsonb, ${scored.score})`;
      const released = content.releaseFeedback === true;
      const result = { submitted: true, responseId, formId: access.item.id, schemaRevision: access.item.current_revision,
        feedbackReleased: released, score: released ? scored.score : null, maxScore: released ? scored.maxScore : null };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.forms.submit', payloadDigest, result);
      return result;
    });
  }

  async myFormResponse(actor: Actor, itemId: string) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const content = safeJson<Record<string, any>>(doc.content, {});
      const [row] = await tx.$queryRaw<any[]>`
        SELECT id, schema_revision, answers, score, submitted_at FROM workspace_form_responses
        WHERE form_item_id = ${access.item.id}::uuid AND respondent_uid = ${actor.uid} ORDER BY submitted_at DESC LIMIT 1`;
      if (!row) return { submitted: false, response: null };
      const released = content.releaseFeedback === true;
      return { submitted: true, response: {
        id: row.id, schemaRevision: row.schema_revision, answers: safeJson(row.answers, {}),
        submittedAt: row.submitted_at, feedbackReleased: released, score: released ? row.score : null,
      } };
    });
  }

  async formResponses(actor: Actor, itemId: string) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      if (!access.workspaceAccess || access.role === 'viewer') throw resourceMissing();
      const content = safeJson<Record<string, any>>(doc.content, {});
      const rows = await tx.$queryRaw<any[]>`
        SELECT id, respondent_uid, respondent_email, schema_revision, answers, score, submitted_at
        FROM workspace_form_responses WHERE form_item_id = ${access.item.id}::uuid ORDER BY submitted_at DESC LIMIT 1000`;
      const questions = Array.isArray(content.questions) ? content.questions : [];
      const summary = questions.map((question: any) => {
        const values = rows.map(row => safeJson<Record<string, any>>(row.answers, {})[question.id]).filter(value => value !== undefined && value !== null && value !== '');
        const counts: Record<string, number> = {};
        if (['multiple_choice', 'dropdown', 'checkboxes', 'picture_choice', 'rating'].includes(question.type)) {
          for (const value of values) for (const option of Array.isArray(value) ? value : [value]) counts[String(option)] = (counts[String(option)] || 0) + 1;
        }
        const numeric = values.filter(value => typeof value === 'number') as number[];
        return {
          id: question.id, title: question.title, type: question.type, answered: values.length, counts,
          average: ['number', 'rating'].includes(question.type) && numeric.length ? numeric.reduce((a, b) => a + b, 0) / numeric.length : null,
        };
      });
      return {
        formId: access.item.id, schemaRevision: access.item.current_revision, published: Boolean(content.published),
        maxScore: scoreForm(content, {}).graded ? questions.reduce((sum: number, q: any) => sum + (q.correct !== undefined && q.correct !== null && q.correct !== '' ? Math.max(0, Number(q.points) || 1) : 0), 0) : null,
        responses: rows.map(row => ({
          id: row.id, respondentUid: row.respondent_uid, respondentEmail: row.respondent_email || null,
          schemaRevision: row.schema_revision, answers: safeJson(row.answers, {}), score: row.score, submittedAt: row.submitted_at,
        })),
        summary,
      };
    });
  }

  async exportFormCsv(actor: Actor, itemId: string) {
    const data = await this.formResponses(actor, itemId);
    const detail = await this.authority.nativeDetail(actor, itemId, 'forms');
    const questions = Array.isArray(detail.content.questions) ? detail.content.questions : [];
    const header = ['Submitted at', 'Respondent', 'Score', ...questions.map((q: any) => String(q.title || q.id))];
    const lines = [header.map(escapeCsv).join(',')];
    for (const response of data.responses) {
      lines.push([response.submittedAt ? new Date(response.submittedAt).toISOString() : '', response.respondentEmail || '', response.score ?? '', ...questions.map((q: any) => {
        const value = response.answers?.[q.id];
        return Array.isArray(value) ? value.join('; ') : value ?? '';
      })].map(escapeCsv).join(','));
    }
    return { filename: `form-${itemId}.csv`, csv: lines.join('\r\n') + '\r\n' };
  }

}
