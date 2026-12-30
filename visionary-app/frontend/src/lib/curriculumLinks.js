// Navigation carries an identifier only. Ask must resolve it against the
// currently authorized outline, even when a saved lesson is also available.
const validId = /^[A-Za-z0-9_:.~-]{1,600}$/;
// Used only to name an authorized return link. Unfamiliar references keep
// the generic Learn label, and never supply or infer access to an outline.
export function curriculumLinkKind(id) {
  return typeof id === 'string' && validId.test(id) ? /:(chapter|topic|concept):[^:]+$/.exec(id)?.[1] ?? null : null;
}

export function curriculumAskLink(id) {
  return '/dashboard/ask?' + new URLSearchParams({ curriculum: id });
}

const exampleId = id => Boolean(curriculumLinkKind(id) || (id && validId.test(id) && /:subject:[^:]+$/.test(id)));
export function studyDestination(item, { pathname, search }) {
  const params = new URLSearchParams(search);
  const linked = ['/dashboard/ask','/dashboard/build','/dashboard/practice'];
  if (['learn','practice','ask','build'].includes(item.key) && pathname !== item.to &&
      linked.includes(pathname) && params.get('explore') === '1') {
    const id = requestedCurriculum(params);
    if (exampleId(id)) return examplePath(item.key,id,exampleParams(params));
  }
  if (pathname !== '/dashboard/learn') return item.to;
  if (['build','ask','practice'].includes(item.key) && !params.has('session') && params.get('explore') === '1' &&
      params.getAll('node').length === 1 && exampleId(params.get('node'))) {
    return examplePath(item.key,params.get('node'),exampleParams(params));
  }
  if (item.key !== 'ask') return item.to;
  const session = params.get('session');
  if (session && validId.test(session)) return '/dashboard/ask?' + new URLSearchParams({ learning: session });
  const node = params.get('node');
  return node && validId.test(node) && /:(chapter|topic|concept):/.test(node)
    ? '/dashboard/ask?' + new URLSearchParams({ curriculum: node, ...exampleParams(params) }) : item.to;
}

export function requestedCurriculum(params) {
  if (!params.has('curriculum') || params.has('conversation') || params.has('learning')) return null;
  const id = params.get('curriculum');
  return params.getAll('curriculum').length === 1 && id && id !== 'root' && validId.test(id) ? id : '';
}

export function resolvedCurriculum(data, id) {
  if (!id || data?.status !== 'ready' || data.node?.id !== id ||
    !['chapter', 'topic', 'concept'].includes(data.node.kind)) return null;
  return { nodeId: id, title: data.node.title, kind: data.node.kind, locale: data.source.medium,
    subject: data.trail[0]?.id, trail: data.trail.filter(item => item.kind !== 'book') };
}

// A link can restore the control and question step. No answers, scores,
// assignment data, or user-supplied text are put in URLs.
export function exampleParams(params) {
  if (params.get('explore') !== '1') return {};
  const setting = params.get('setting');
  const frame = params.get('frame');
  return { explore: '1', ...(/^[0-3]$/.test(setting ?? '') && { setting }),
    ...(params.getAll('lab').length === 1 && params.get('lab') === 'trolley' && { lab: 'trolley' }),
    ...(/^[0-5]$/.test(frame ?? '') && { frame }),
    ...(params.get('transcript') === '1' && { transcript: '1' }),
    ...(['en', 'hi', 'bn'].includes(params.get('teach')) && { teach: params.get('teach') }),
    ...(params.get('check') === '1' && { check: '1' }) };
}

export function examplePath(section, id, options = {}) {
  const param = section === 'learn' ? 'node' : 'curriculum';
  const state = exampleParams(new URLSearchParams({ ...options, explore: '1' }));
  return '/dashboard/' + section + '?' + new URLSearchParams({ [param]: id, ...state });
}
