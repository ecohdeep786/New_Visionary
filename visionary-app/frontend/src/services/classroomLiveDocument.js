import { createAuthTransport } from '../api/firebase/authTransport.js';
import { computerWorkspace } from '../lib/workspaceProvider.js';
import { classroomDocumentNote, localDocumentAccount } from './classroomDocumentCopy.js';

const transport = createAuthTransport({ basePath: '/api' });
const prefix = 'Visionary live document · ';
const id = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const revision = value => Number.isSafeInteger(value) && value > 0;
const unavailable = () => Object.assign(Error('Live document unavailable.'), { status: 409 });

// Only the public label and this opaque assignment reference go into Classroom.
// Possession of the reference never establishes access to the document.
export function liveDocumentReference(item) {
  if (item?.kind !== 'note' || typeof item.content !== 'string' || !item.content.startsWith(prefix)) return null;
  const value = item.content.slice(prefix.length);
  return id(value) ? value : null;
}

export function liveTabAvailable(tabs, index) {
  return Array.isArray(tabs) && tabs.length <= 50 && Number.isInteger(index) && index >= 0 && index < tabs.length &&
    tabs.every(tab => typeof tab?.id === 'string' && tab.id.trim() && tab.id.length <= 100) &&
    new Set(tabs.map(tab => tab.id)).size === tabs.length;
}

export function classroomLiveDocument({ scope, assignmentId, getProfile, getComputerMode = computerWorkspace, request = transport }) {
  const { personId, workspaceId, role } = scope;
  const path = '/workspaces/' + encodeURIComponent(workspaceId) + '/apps/classroom-documents/' + assignmentId;
  async function send(method, reference, body, signal) {
    const beforeSend = () => {
      signal.throwIfAborted();
      if (!id(assignmentId) || typeof workspaceId !== 'string' || !/^[A-Za-z0-9_:~-]{1,160}$/.test(workspaceId) ||
          !localDocumentAccount({ personId, workspaceId, role }, getProfile(), getComputerMode()) ||
          (method !== 'GET' && role !== 'teacher') || (method !== 'POST' && !id(reference))) throw unavailable();
    };
    beforeSend();
    const value = await request(path + (reference ? '/' + reference : ''), {
      method, body, beforeSend, accountId: personId,
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      // Use the private transport's non-redirecting read mode for all methods.
      readResponse: response => response.json(),
    });
    beforeSend();
    if (!value || (value.storageLocation !== undefined && value.storageLocation !== 'computer') ||
        (value.workspaceApps !== undefined && value.workspaceApps !== true)) throw unavailable();
    return value;
  }
  return {
    async attach(review, tabIndex, label, signal) {
      const { item, tabs } = review;
      const note = classroomDocumentNote(label, tabs[tabIndex]?.text);
      if (!id(item?.id) || !revision(item.revision) || !liveTabAvailable(tabs, tabIndex) ||
          !note || item.workspaceId !== workspaceId || item.ownerUid !== personId || item.createdBy !== personId ||
          item.app !== 'documents' || item.kind !== 'document' || item.originKind !== null || item.originId !== null ||
          item.capability !== 'owner' || item.trashedAt !== null || item.shared !== false) throw unavailable();
      const { reference } = await send('POST', null, { documentId: item.id, revision: item.revision, tabIndex }, signal);
      if (!id(reference) || reference === item.id) throw unavailable();
      return { kind: 'note', title: note.title, content: prefix + reference };
    },
    async read(reference, signal) {
      const { text, revision: number, omitted } = await send('GET', reference, undefined, signal);
      if (!revision(number) || typeof omitted !== 'boolean' || !classroomDocumentNote('Preview', text)) throw unavailable();
      return { text, revision: number, omitted };
    },
    async stop(reference, signal) {
      const value = await send('DELETE', reference, {}, signal);
      if (value.revoked !== true) throw unavailable();
    },
  };
}
