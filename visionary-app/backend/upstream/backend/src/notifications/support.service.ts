import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { fileScope } from '../file/file-store.sql';
import { emptyIntake, initialSupport, intakeValue, supportClosed, supportPageSize as pageSize, updateChanged, updateMissing, type casesQuery,
  type openCase, type saveIntake, type sendMessage, type supportDraft, type SupportIntake,
  type SupportPosition } from './account-updates.contract';
import { AccountUpdatesStore, readPosition, recordPosition, type UpdatesTx } from './account-updates.store';

type SupportCase = {
  id: string; workspace_id: string | null; request_id: string; category: string; subject: string;
  created_at: Date; updated_at: Date; closed_at: Date | null;
};
type SupportMessage = { sequence: number; body: string; sent_at: Date };
type DraftRow = { revision: number; text: string; selection_start: number; selection_end: number; scroll_top: number };
const fields = Prisma.sql`id,workspace_id,request_id,category,subject,created_at,updated_at,closed_at`;
const emptyDraft = { revision: 0, text: '', selection_start: 0, selection_end: 0, scroll_top: 0 };

function view(row: SupportCase) {
  return { id: row.id, workspaceId: row.workspace_id, requestId: row.request_id, category: row.category, subject: row.subject,
    createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(), closedAt: row.closed_at?.toISOString() ?? null };
}

async function findCase(tx: UpdatesTx, uid: string, id: string) {
  const [row] = await tx.$queryRaw<SupportCase[]>`SELECT ${fields} FROM support_cases WHERE uid=${uid} AND id=${id}::uuid`;
  return row;
}

async function ownedCase(tx: UpdatesTx, uid: string, id: string) {
  const row = await findCase(tx, uid, id);
  if (!row) throw updateMissing();
  return row;
}

async function draftRow(tx: UpdatesTx, id: string) {
  const [row] = await tx.$queryRaw<DraftRow[]>`SELECT revision,text,selection_start,selection_end,scroll_top FROM support_drafts WHERE case_id=${id}::uuid`;
  return row ?? emptyDraft;
}

function draftView(draft: DraftRow) {
  return { revision: draft.revision, value: { text: draft.text, selectionStart: draft.selection_start,
    selectionEnd: draft.selection_end, scrollTop: draft.scroll_top } };
}

async function requireWorkspace(tx: UpdatesTx, uid: string, workspaceId: string | null) {
  const [scope] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT (${fileScope(Prisma.sql`${uid}::text`, Prisma.sql`${workspaceId}::text`)}) AS allowed`;
  if (!scope?.allowed) throw updateMissing();
}

async function intakeRow(tx: UpdatesTx, uid: string, workspaceId: string) {
  const [row] = await tx.$queryRaw<{ revision: number; value: unknown }[]>`
    SELECT revision,value FROM support_case_intakes WHERE uid=${uid} AND workspace_id=${workspaceId}`;
  if (!row) return { revision: 0, value: emptyIntake };
  try { return { revision: row.revision, value: intakeValue(row.value) }; }
  catch { throw Error('Invalid stored support draft.'); }
}

async function writeIntake(tx: UpdatesTx, uid: string, workspaceId: string, revision: number, value: SupportIntake) {
  await tx.$executeRaw`
    INSERT INTO support_case_intakes(uid,workspace_id,revision,value)
    VALUES (${uid},${workspaceId},${revision},${JSON.stringify(value)}::jsonb)
    ON CONFLICT(uid,workspace_id) DO UPDATE SET revision=EXCLUDED.revision,value=EXCLUDED.value,updated_at=clock_timestamp()`;
}

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);
  constructor(private readonly store: AccountUpdatesStore) {}

  cases(uid: string, query: ReturnType<typeof casesQuery>) {
    return this.store.scoped(uid, async tx => {
      const { workspaceId } = query;
      if (workspaceId) await requireWorkspace(tx, uid, workspaceId);
      const saved = await readPosition(tx, uid, 'support', initialSupport);
      const requested = query.caseId === null && query.after === null ? saved.position.after : query.after;
      const after = requested && await findCase(tx, uid, requested) ? requested : null;
      const rows = await tx.$queryRaw<SupportCase[]>`
        SELECT ${fields} FROM support_cases WHERE uid=${uid}
        ${after ? Prisma.sql`AND (updated_at,id) < (SELECT updated_at,id FROM support_cases WHERE uid=${uid} AND id=${after}::uuid)` : Prisma.empty}
        ORDER BY updated_at DESC,id DESC LIMIT ${pageSize + 1}`;
      const selected = query.caseId ? await ownedCase(tx, uid, query.caseId)
        : saved.position.caseId && await findCase(tx, uid, saved.position.caseId) || rows[0];
      return { version: 1, uid, saved, after, selected: selected?.id ?? null,
        items: rows.slice(0, pageSize).map(view), next: rows.length > pageSize ? rows[pageSize - 1].id : null,
        ...(workspaceId && { workspaceId, intake: await intakeRow(tx, uid, workspaceId) }) };
    });
  }

  readIntake(uid: string, workspaceId: string) {
    return this.store.scoped(uid, async tx => {
      await requireWorkspace(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, intake: await intakeRow(tx, uid, workspaceId) };
    });
  }

  saveIntake(uid: string, input: ReturnType<typeof saveIntake>) {
    const { workspaceId, expectedRevision, value } = input;
    return this.store.command(uid, 'support_save_intake', workspaceId, input, async tx => {
      const current = await intakeRow(tx, uid, workspaceId);
      if (current.revision !== expectedRevision) throw updateChanged();
      const revision = expectedRevision + 1;
      await writeIntake(tx, uid, workspaceId, revision, value);
      return { revision };
    }, tx => requireWorkspace(tx, uid, workspaceId));
  }

  thread(uid: string, id: string, before: number | null) {
    return this.store.scoped(uid, async tx => {
      const row = await ownedCase(tx, uid, id);
      const draft = await draftRow(tx, id);
      const messages = await tx.$queryRaw<SupportMessage[]>`
        SELECT sequence,body,sent_at FROM support_messages WHERE case_id=${id}::uuid
        ${before !== null ? Prisma.sql`AND sequence<${before}` : Prisma.empty}
        ORDER BY sequence DESC LIMIT ${pageSize + 1}`;
      return { version: 1, uid, case: view(row), before,
        items: messages.slice(0, pageSize).reverse().map(message => ({
          sequence: message.sequence, body: message.body, sentAt: message.sent_at.toISOString(),
        })),
        next: messages.length > pageSize ? messages[pageSize - 1].sequence : null,
        draft: draftView(draft) };
    });
  }

  readDraft(uid: string, id: string) {
    return this.store.scoped(uid, async tx => {
      await ownedCase(tx, uid, id);
      return { version: 1, uid, id, draft: draftView(await draftRow(tx, id)) };
    });
  }

  open(uid: string, input: ReturnType<typeof openCase>, requestId?: string) {
    const { workspaceId } = input;
    if (!('expectedRevision' in input)) return this.store.command(uid, 'support_open', null, input, async tx => {
      await requireWorkspace(tx, uid, workspaceId);
      return { id: await this.recordCase(tx, uid, workspaceId, input, requestId) };
    });
    return this.store.command(uid, 'support_open_intake', workspaceId, input, async tx => {
      const { revision, value } = await intakeRow(tx, uid, workspaceId);
      if (revision !== input.expectedRevision) throw updateChanged();
      if (!value.subject.trim() || !value.body.trim()) throw new ConflictException({
        code: 'support_message_required', message: 'Save a subject and message before creating the case.',
      });
      const id = await this.recordCase(tx, uid, workspaceId, value, requestId);
      await writeIntake(tx, uid, workspaceId, revision + 1, emptyIntake);
      return { id, revision: revision + 1 };
    }, tx => requireWorkspace(tx, uid, workspaceId));
  }

  private async recordCase(tx: UpdatesTx, uid: string, workspaceId: string | null,
    { category, subject, body }: Pick<SupportIntake, 'category' | 'subject' | 'body'>, requestId: string = randomUUID()) {
    const id = randomUUID();
    await tx.$executeRaw`INSERT INTO support_cases(id,uid,workspace_id,category,subject,request_id)
      VALUES (${id}::uuid,${uid},${workspaceId},${category},${subject.trim()},${requestId}::uuid)`;
    await tx.$executeRaw`INSERT INTO support_messages(case_id,sequence,body) VALUES (${id}::uuid,1,${body.trim()})`;
    await recordPosition(tx, uid, 'support', { ...initialSupport, caseId: id });
    this.logger.log({ event: 'support_case_recorded', requestId });
    return id;
  }

  draft(uid: string, id: string, input: ReturnType<typeof supportDraft>) {
    return this.store.command(uid, 'support_save_draft', id, input, async tx => {
      if ((await ownedCase(tx, uid, id)).closed_at) throw supportClosed();
      if ((await draftRow(tx, id)).revision !== input.expectedRevision) throw updateChanged();
      const revision = input.expectedRevision + 1;
      await tx.$executeRaw`INSERT INTO support_drafts(case_id,revision,text,selection_start,selection_end,scroll_top)
        VALUES (${id}::uuid,${revision},${input.text},${input.selectionStart},${input.selectionEnd},${input.scrollTop})
        ON CONFLICT(case_id) DO UPDATE SET revision=EXCLUDED.revision,text=EXCLUDED.text,
          selection_start=EXCLUDED.selection_start,selection_end=EXCLUDED.selection_end,scroll_top=EXCLUDED.scroll_top,
          updated_at=clock_timestamp()`;
      return { id, revision };
    });
  }

  send(uid: string, id: string, input: ReturnType<typeof sendMessage>) {
    return this.store.command(uid, 'support_send', id, input, async tx => {
      if ((await ownedCase(tx, uid, id)).closed_at) throw supportClosed();
      const saved = await draftRow(tx, id);
      if (saved.revision !== input.expectedRevision) throw updateChanged();
      if (!saved.text.trim()) throw new ConflictException({ code: 'support_message_required', message: 'Save a reply before sending.' });
      const [message] = await tx.$queryRaw<{ sequence: number }[]>`
        INSERT INTO support_messages(case_id,sequence,body)
        SELECT ${id}::uuid,COALESCE(MAX(sequence),0)+1,${saved.text}
        FROM support_messages WHERE case_id=${id}::uuid RETURNING sequence`;
      const revision = saved.revision + 1;
      await tx.$executeRaw`UPDATE support_drafts SET text='',revision=${revision},selection_start=0,selection_end=0,scroll_top=0,
        updated_at=clock_timestamp() WHERE case_id=${id}::uuid`;
      await tx.$executeRaw`UPDATE support_cases SET updated_at=clock_timestamp() WHERE uid=${uid} AND id=${id}::uuid`;
      return { id, revision, sequence: message.sequence };
    });
  }

  close(uid: string, id: string, input: { commandId: string }) {
    return this.store.command(uid, 'support_close', id, input, async tx => {
      await ownedCase(tx, uid, id);
      await tx.$executeRaw`UPDATE support_cases SET closed_at=clock_timestamp(),updated_at=clock_timestamp()
        WHERE uid=${uid} AND id=${id}::uuid AND closed_at IS NULL`;
      return { id };
    });
  }

  position(uid: string, input: { commandId: string; expectedRevision: number; position: SupportPosition }) {
    return this.store.savePosition(uid, 'support', input, initialSupport, async tx => {
      const { after, before, caseId, anchor } = input.position;
      if (after) await ownedCase(tx, uid, after);
      if (caseId) await ownedCase(tx, uid, caseId);
      const sequences = [...new Set([before, anchor?.sequence, anchor?.through].filter(
        (sequence): sequence is number => typeof sequence === 'number'))];
      if (sequences.length) {
        const rows = await tx.$queryRaw<{ sequence: number }[]>`SELECT sequence FROM support_messages
          WHERE case_id=${caseId}::uuid AND sequence IN (${Prisma.join(sequences)})`;
        if (rows.length !== sequences.length) throw updateMissing();
      }
    });
  }
}
