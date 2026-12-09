const targetPattern = /^(?:lesson-start|lesson-heading|lesson-view|lesson-tutor|lesson-source|source-reference|source-concepts|source-paragraph-(?:[0-9]|[1-5][0-9]|6[0-3])|lesson-question|lesson-hints|lesson-model|lesson-links|lesson-actions)$/;
const anchorSelector = '[data-lesson-anchor]';

export function validReadingAnchor(value) {
  return Boolean(value && typeof value === 'object' && Object.keys(value).length === 2 &&
    typeof value.target === 'string' && targetPattern.test(value.target) &&
    Number.isInteger(value.progress) && value.progress >= 0 && value.progress <= 10000);
}

export const sameReadingAnchor = (left, right) =>
  left?.target === right?.target && left?.progress === right?.progress;

function visibleAnchor(element) {
  const popup = element.closest('details:not([open])');
  return (!popup || popup === element) && element.getClientRects().length > 0;
}

export function measureLessonPosition(panel, stage) {
  const main = panel?.closest('main');
  if (!stage || !main) return { anchor: 'lesson-view', offset: 0 };
  const start = main.getBoundingClientRect().top + main.clientTop;
  const offset = Math.min(100000, Math.max(0, Math.round(start - stage.getBoundingClientRect().top)));
  if (main.scrollTop <= 1) return { anchor: 'lesson-view', offset, readingAnchor: { target: 'lesson-start', progress: 0 } };
  let nearest = null;
  for (const element of panel.querySelectorAll(anchorSelector)) {
    if (!visibleAnchor(element)) continue;
    const { top, height } = element.getBoundingClientRect();
    if (height > 0 && top <= start && (!nearest || top >= nearest.top)) {
      nearest = { target: element.dataset.lessonAnchor, top, height };
    }
  }
  const readingAnchor = nearest && { target: nearest.target,
    progress: Math.min(10000, Math.max(0, Math.round((start - nearest.top) * 10000 / nearest.height))) };
  return { anchor: 'lesson-view', offset, ...(readingAnchor && { readingAnchor }) };
}

export function restoreLessonPosition(panel, stage, position) {
  const main = panel?.closest('main');
  if (!main || !stage) return;
  const anchor = position?.readingAnchor;
  if (anchor?.target === 'lesson-start') {
    main.scrollTop = 0;
    return;
  }
  const target = anchor && [...panel.querySelectorAll(anchorSelector)]
    .find(element => element.dataset.lessonAnchor === anchor.target && visibleAnchor(element));
  const bounds = (target || stage).getBoundingClientRect();
  const offset = target ? bounds.height * anchor.progress / 10000 : (position?.offset ?? 0);
  main.scrollTop += bounds.top - main.getBoundingClientRect().top - main.clientTop + offset;
}
