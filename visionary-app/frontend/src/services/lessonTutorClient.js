const roles = ['ask', 'tutor', 'voice', 'practice', 'build'];
const runStates = ['queued', 'running', 'ready', 'failed'];
const version = /^[A-Za-z0-9._-]{1,100}$/;
const id = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const language = /^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/;
const text = (value, limit) => typeof value === 'string' && value.trim() && value.length <= limit;
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const integer = (value, min, max) => Number.isSafeInteger(value) && inRange(value, min, max);
const vector = (value, min, max) => Array.isArray(value) && value.length === 3 && value.every(point => inRange(point, min, max));
const camera = value => value && integer(value.yaw, 0, 360) && integer(value.pitch, -75, 75) && integer(value.zoom, 60, 180);
const error = () => Object.assign(new Error('The saved tutor view could not be confirmed.'), { status: 503 });

export function intelligenceStatus(value) {
  const items = value?.capabilities;
  if (value?.version !== 1 || !Array.isArray(items) || items.length !== roles.length ||
      items.some(item => !roles.includes(item?.capability) || !['ready', 'awaiting_model_runtime', 'degraded'].includes(item.state) ||
        (item.state === 'ready' ? typeof item.adapterVersion !== 'string' || !version.test(item.adapterVersion) : item.adapterVersion !== null)) ||
      new Set(items.map(item => item.capability)).size !== roles.length) throw error();
  return items;
}

export function confirmedScene(value) {
  const { description, nodes, hotspots, camera: initial } = value ?? {};
  if (!text(description, 700) || !camera(initial) || !Array.isArray(nodes) || nodes.length < 1 || nodes.length > 16 ||
      !Array.isArray(hotspots) || hotspots.length > 12) throw error();
  const ids = new Set();
  for (const node of nodes) {
    if (typeof node?.id !== 'string' || !id.test(node.id) || ids.has(node.id) ||
        !['box', 'sphere', 'cylinder', 'cone'].includes(node.shape) ||
        !['blue', 'green', 'orange', 'violet', 'rose', 'gray'].includes(node.color) ||
        !vector(node.center, -12, 12) || !vector(node.size, 0.15, 12)) throw error();
    ids.add(node.id);
  }
  const labels = new Set();
  for (const spot of hotspots) {
    if (typeof spot?.id !== 'string' || !id.test(spot.id) || labels.has(spot.id) || !ids.has(spot.nodeId) ||
        !text(spot.label, 120) || !text(spot.text, 480)) throw error();
    labels.add(spot.id);
  }
  return { description, nodes, hotspots, camera: initial };
}

function confirmedTrack(value) {
  if (value === null) return null;
  const { id: runId, status, sequence, cursor } = value ?? {};
  if (typeof runId !== 'string' || !uuid.test(runId) || !runStates.includes(status) ||
      !cursor || !integer(cursor.step, 0, 5) || !['model', 'text'].includes(cursor.mode) ||
      cursor.camera !== null && !camera(cursor.camera) ||
      cursor.hotspot !== null && (typeof cursor.hotspot !== 'string' || !id.test(cursor.hotspot))) throw error();
  if (status !== 'ready') {
    if (sequence !== null || cursor.step || cursor.camera !== null || cursor.hotspot !== null) throw error();
    return { id: runId, status, cursor, sequence };
  }
  if (!sequence || typeof sequence.locale !== 'string' || !language.test(sequence.locale) ||
      !Array.isArray(sequence.steps) || sequence.steps.length < 1 || sequence.steps.length > 6 ||
      cursor.step >= sequence.steps.length) throw error();
  const steps = sequence.steps.map(step => {
    if (!text(step?.title, 180) || !text(step.text, 1400)) throw error();
    return { title: step.title, text: step.text, scene: step.scene === null ? null : confirmedScene(step.scene) };
  });
  const scene = steps[cursor.step].scene;
  if (cursor.camera && !scene || cursor.hotspot && !scene?.hotspots.some(spot => spot.id === cursor.hotspot)) throw error();
  return { id: runId, status, cursor, sequence: { locale: sequence.locale, steps } };
}

export function confirmedTutor(tutor, published, session) {
  if (tutor === undefined) return undefined;
  if (!tutor || !published || session.status !== 'active' ||
      tutor.version !== 1 || tutor.sourceVersion !== session.concept.sourceVersion ||
      !integer(tutor.revision, 1, 1_000_000_000) || typeof tutor.doubt?.open !== 'boolean' ||
      typeof tutor.doubt.question !== 'string' || tutor.doubt.question.length > 2000) throw error();
  const run = confirmedTrack(tutor.doubt.run);
  if (run && (!tutor.doubt.question.trim() || tutorPending(run) && !tutor.doubt.open)) throw error();
  return { revision: tutor.revision, explanation: confirmedTrack(tutor.explanation),
    doubt: { open: tutor.doubt.open, question: tutor.doubt.question, run } };
}

export const tutorPending = run => run?.status === 'queued' || run?.status === 'running';
