// Pure Forms helpers: question defaults, rating scales, picture options, themes, welcome/ending copy and summary bars.
export const FORM_TYPES = ['short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'date', 'number', 'rating', 'picture_choice'];
export const DEFAULT_FORM_ACCENT = '#0071e3';
export const FORM_ACCENTS = ['#0071e3', '#34c759', '#ff9500', '#af52de', '#ff2d55', '#1d1d1f'];
export const RATING_SCALES = [
  { key: '1-5', min: 1, max: 5 },
  { key: '1-10', min: 1, max: 10 },
  { key: '0-10', min: 0, max: 10 },
  { key: '0-5', min: 0, max: 5 },
];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function createBlankForm(name, overrides = {}) {
  return {
    title: name, description: '', published: false, allowMultiple: false, collectEmail: true, releaseFeedback: false,
    theme: { accent: DEFAULT_FORM_ACCENT, style: 'card' },
    welcomeTitle: '', welcomeDescription: '', buttonLabel: '',
    confirmationTitle: '', confirmationMessage: '',
    questions: [],
    ...overrides,
  };
}

export function createFormQuestion(type = 'multiple_choice') {
  const id = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `q-${Math.random().toString(36).slice(2)}`;
  const base = { id, type, title: '', description: '', required: false };
  if (type === 'multiple_choice' || type === 'dropdown') return { ...base, options: ['Option 1', 'Option 2'], correct: '', points: 1 };
  if (type === 'checkboxes') return { ...base, options: ['Option 1', 'Option 2'] };
  if (type === 'picture_choice') return { ...base, options: ['Option 1', 'Option 2'], optionImages: [null, null] };
  if (type === 'rating') return { ...base, scaleMin: 1, scaleMax: 5, lowLabel: '', highLabel: '' };
  if (type === 'number') return { ...base, correct: null, points: 1 };
  if (type === 'short_text') return { ...base, correct: '', points: 1 };
  return base;
}

export function ratingValues(question) {
  const rawMin = Number.isInteger(question?.scaleMin) ? question.scaleMin : 1;
  const rawMax = Number.isInteger(question?.scaleMax) ? question.scaleMax : 5;
  const min = rawMin === 0 ? 0 : 1;
  const max = Math.min(10, Math.max(min + 1, rawMax));
  const values = [];
  for (let value = min; value <= max; value += 1) values.push(value);
  return values;
}

export function ratingScaleKey(question) {
  const values = ratingValues(question);
  return `${values[0]}-${values[values.length - 1]}`;
}

export function ratingScaleFor(key) {
  const preset = RATING_SCALES.find(item => item.key === key);
  return preset ? { scaleMin: preset.min, scaleMax: preset.max } : { scaleMin: 1, scaleMax: 5 };
}

export function ensureOptionImages(question) {
  const count = Array.isArray(question?.options) ? question.options.length : 0;
  const source = Array.isArray(question?.optionImages) ? question.optionImages : [];
  return Array.from({ length: count }, (_, index) => (typeof source[index] === 'string' && source[index] ? source[index] : null));
}

export function withOptionImage(question, index, itemId) {
  const images = ensureOptionImages(question);
  if (index < 0 || index >= images.length) return images;
  images[index] = itemId || null;
  return images;
}

export function normalizeFormTheme(theme) {
  const accent = typeof theme?.accent === 'string' && HEX_COLOR.test(theme.accent) ? theme.accent.toLowerCase() : DEFAULT_FORM_ACCENT;
  const style = theme?.style === 'plain' ? 'plain' : 'card';
  return { accent, style };
}

export function summaryCountRows(item) {
  const entries = Object.entries(item?.counts || {}).map(([label, count]) => ({ label: String(label), count: Number(count) || 0 }));
  const isRating = item?.type === 'rating';
  const rows = [...entries].sort((a, b) => {
    if (isRating) { const left = Number(a.label); const right = Number(b.label); if (Number.isFinite(left) && Number.isFinite(right)) return left - right; }
    return b.count - a.count || a.label.localeCompare(b.label);
  });
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const max = Math.max(1, ...rows.map(row => row.count));
  return {
    total,
    rows: rows.map(row => ({
      ...row,
      percent: total ? Math.round((row.count / total) * 100) : 0,
      width: Math.max(4, Math.round((row.count / max) * 100)),
    })),
  };
}

export function welcomeContent(content) {
  const title = String(content?.welcomeTitle || '').trim();
  const description = String(content?.welcomeDescription || '').trim();
  const buttonLabel = String(content?.buttonLabel || '').trim() || 'Start';
  return { enabled: Boolean(title || description), title, description, buttonLabel };
}

export function confirmationContent(content) {
  return {
    title: String(content?.confirmationTitle || '').trim(),
    message: String(content?.confirmationMessage || '').trim(),
  };
}
