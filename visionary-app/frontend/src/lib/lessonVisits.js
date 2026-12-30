import { exampleParams } from './curriculumLinks.js';

// History carries only an opaque key. Keep authored lesson positions in this
// tab, separate from draft text, answers, classroom records and API context.
const visits = new Map();
const lifetime = 30 * 60 * 1000;

export function rememberExample(uid, workspaceId, role, conversation, source, options) {
  if (!uid || !workspaceId || !role || !source) return null;
  const teacher = source.kind === 'rehearsal';
  if (teacher && role !== 'teacher') return null;
  const position = exampleParams(new URLSearchParams({ ...options, explore: '1' }));
  delete position.check;
  const visit = teacher
    ? { kind: 'rehearsal', model: source.model, goal: source.goal === 'mistake' ? 'mistake' : 'explain' }
    : { kind: 'curriculum', node: source.node, featured: Boolean(source.featured) };
  const key = crypto.randomUUID();
  if (visits.size >= 12) visits.delete(visits.keys().next().value);
  visits.set(key, { uid, workspaceId, role, conversation, until: Date.now() + lifetime, visit: { ...visit, position } });
  return key;
}

export function readExample(key, uid, workspaceId, role, conversation) {
  const entry = visits.get(key);
  if (!entry || Date.now() >= entry.until || uid !== entry.uid || workspaceId !== entry.workspaceId ||
      role !== entry.role || conversation !== entry.conversation) return null;
  return entry.visit;
}

export function forgetExample(key) {
  visits.delete(key);
}

// A return link never establishes authority. Only offer it after confirmed
// creation and when the freshly read conversation still matches the source.
export function matchesExample(visit, context) {
  if (!visit || context === undefined) return false;
  if (visit.kind === 'rehearsal' || visit.featured) return context === null;
  return context?.kind === 'curriculum' && context.id === visit.node &&
    context.state === 'ready' && !context.historical;
}
