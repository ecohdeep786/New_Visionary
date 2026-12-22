// Pure presentation helpers for Visionary Slides: hidden-slide presenting, duplication, shapes and chart data.
export const SLIDE_WIDTH = 1280;
export const SLIDE_HEIGHT = 720;

export function visibleSlideIndexes(slides) {
  return (slides || []).map((slide, index) => slide?.hidden ? null : index).filter(index => index !== null);
}
export function hasVisibleSlides(slides) { return visibleSlideIndexes(slides).length > 0; }
export function presentStartIndex(slides, activeIndex) {
  const visible = visibleSlideIndexes(slides);
  if (!visible.length) return null;
  return visible.includes(activeIndex) ? activeIndex : visible[0];
}
export function stepPresentIndex(slides, current, direction) {
  const visible = visibleSlideIndexes(slides);
  if (!visible.length) return current;
  const position = visible.indexOf(current);
  if (position < 0) return visible[0];
  return visible[Math.min(visible.length - 1, Math.max(0, position + direction))];
}
export function presentPosition(slides, current) {
  const visible = visibleSlideIndexes(slides);
  const position = visible.indexOf(current);
  return { index: position < 0 ? 0 : position + 1, total: visible.length };
}
export function cloneSlideData(slide) {
  return {
    ...(slide || {}),
    id: crypto.randomUUID(),
    hidden: Boolean(slide?.hidden),
    notes: slide?.notes || '',
    elements: (slide?.elements || []).map(el => ({ ...el, id: crypto.randomUUID() })),
  };
}
export function duplicateElementData(el, offset = 24, maxWidth = SLIDE_WIDTH, maxHeight = SLIDE_HEIGHT) {
  return {
    ...(el || {}),
    id: crypto.randomUUID(),
    x: Math.max(0, Math.min(maxWidth - 40, (el?.x || 0) + offset)),
    y: Math.max(0, Math.min(maxHeight - 30, (el?.y || 0) + offset)),
  };
}
export function shapeClipPath(kind) {
  if (kind === 'triangle') return 'polygon(50% 0%, 100% 100%, 0% 100%)';
  if (kind === 'star') return 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)';
  return undefined;
}
export function parseChartElement(el) {
  const values = String(el?.values || '').split(',').map(part => Number(part.trim())).filter(Number.isFinite).slice(0, 12);
  const labels = String(el?.labels || '').split(',').map(label => label.trim());
  return { labels, values };
}
export function normalizeSlideDeck(input, fallbackName = 'Presentation') {
  const deck = input && typeof input === 'object' ? JSON.parse(JSON.stringify(input)) : {};
  const slides = (Array.isArray(deck.slides) ? deck.slides : []).map(slide => ({
    ...slide,
    id: String(slide?.id || crypto.randomUUID()),
    background: typeof slide?.background === 'string' ? slide.background : '#ffffff',
    notes: typeof slide?.notes === 'string' ? slide.notes : '',
    hidden: slide?.hidden === true,
    elements: (Array.isArray(slide?.elements) ? slide?.elements : []).filter(el => el && typeof el === 'object').map(el => ({ ...el, id: String(el.id || crypto.randomUUID()) })),
  }));
  if (!slides.length) slides.push({ id: crypto.randomUUID(), background: '#ffffff', notes: '', hidden: false, elements: [] });
  return {
    ...deck,
    title: typeof deck.title === 'string' && deck.title ? deck.title : fallbackName,
    theme: deck.theme && typeof deck.theme === 'object' ? deck.theme : { id: 'light', label: 'Light', background: '#ffffff', foreground: '#1d1d1f', accent: '#0071e3', font: 'system' },
    slides,
  };
}
export function shapeOptions() { return ['rect', 'pill', 'circle', 'line', 'triangle', 'star']; }
export function chartTypeOptions() { return ['bar', 'line', 'pie']; }
export const slideBackgroundPalette = [
  { label: 'White', value: '#ffffff' },
  { label: 'Dark', value: '#111113' },
  { label: 'Blue', value: '#e8f3ff' },
  { label: 'Green', value: '#eaf7ef' },
  { label: 'Orange', value: '#ffefe4' },
  { label: 'Purple', value: '#f1ecff' },
  { label: 'Yellow', value: '#fef3c7' },
  { label: 'Gray', value: '#e5e7eb' },
];
export function themeFontFamily(theme) { return theme?.font === 'serif' ? 'Georgia, "Iowan Old Style", "Times New Roman", serif' : undefined; }
