import { exampleParams } from './curriculumLinks.js';
import { navigationPathMatches } from './navigationPresentation.js';

// A return link may carry an existing view, never an invite, access token,
// free-text query, fragment or a destination supplied by another page.
const study = ['node', 'edition', 'session', 'step', 'explore', 'view', 'resumeReading', 'afterTopic'];
const classViews = ['view', 'selected', 'class', 'tab', 'assignment', 'submission', 'step', 'studyVersion',
  'status', 'filterAssignment', 'learner', 'reviewed', 'lesson', 'draft', 'topic', 'release'];
const routeKeys = {
  learn: study,
  practice: study,
  ask: ['learning', 'curriculum', 'conversation', 'history', 'archived', 'before', 'filter'],
  build: ['project', 'artifact', 'learning', 'curriculum', 'activity', 'revision', 'run', 'review', 'status', 'notes'],
  classes: classViews,
  class: classViews,
  prepare: classViews,
  library: ['view', 'topic', 'release'],
  learners: ['class', 'learner', 'view'],
  insights: ['class', 'learner', 'view'],
  growth: ['view'],
};
const flags = ['explore', 'resumeReading', 'notes', 'archived', 'history', 'reviewed'];

function viewQuery(section, search) {
  const allowed = routeKeys[section] || [];
  const query = new URLSearchParams();
  const source = new URLSearchParams(search);
  for (const [key, value] of source) {
    if (!allowed.includes(key) || source.getAll(key).length !== 1 || !/^[\w.:~-]{1,600}$/.test(value)) continue;
    if (!flags.includes(key) || value === '1') query.set(key, value);
  }
  if (['learn', 'ask', 'build'].includes(section)) {
    for (const [key, value] of Object.entries(exampleParams(source))) query.set(key, value);
  }
  return query;
}

export function connectActivity(navigation, { pathname = '', search = '' } = {}) {
  const page = navigation.find(item => navigationPathMatches(item.to, pathname));
  if (!page || !/^\/dashboard\/[a-z-]+(?:\/[\w-]+)*\/?$/.test(pathname)) return null;
  const query = viewQuery(pathname.split('/')[2], search);
  return { label: page.label, to: pathname + (query.size ? '?' + query : '') };
}

// The guide uses the menu's normal one-dimensional keyboard navigation.
// At the start and end of the grid, Radix handles entry to adjacent actions.
export function adjacentApp(index, key, count, rtl = false) {
  const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 3, ArrowUp: -3 }[key];
  const next = index + step;
  if (index < 0 || !step || next < 0 || next >= count) return null;
  return next;
}
