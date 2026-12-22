import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FORM_ACCENT, FORM_ACCENTS, FORM_TYPES, RATING_SCALES, confirmationContent, createBlankForm, createFormQuestion,
  ensureOptionImages, normalizeFormTheme, ratingScaleFor, ratingScaleKey, ratingValues, summaryCountRows, welcomeContent, withOptionImage,
} from '../src/lib/formFormat.js';

test('form question factories cover every supported type including rating and picture choice', () => {
  assert.deepEqual(FORM_TYPES, ['short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'date', 'number', 'rating', 'picture_choice']);
  const choice = createFormQuestion('multiple_choice');
  assert.equal(choice.type, 'multiple_choice');
  assert.deepEqual(choice.options, ['Option 1', 'Option 2']);
  assert.equal(choice.correct, '');
  assert.equal(choice.points, 1);
  assert.equal(choice.description, '');
  const checkboxes = createFormQuestion('checkboxes');
  assert.equal(checkboxes.correct, undefined);
  const picture = createFormQuestion('picture_choice');
  assert.deepEqual(picture.options, ['Option 1', 'Option 2']);
  assert.deepEqual(picture.optionImages, [null, null]);
  const rating = createFormQuestion('rating');
  assert.deepEqual({ scaleMin: rating.scaleMin, scaleMax: rating.scaleMax, lowLabel: rating.lowLabel, highLabel: rating.highLabel }, { scaleMin: 1, scaleMax: 5, lowLabel: '', highLabel: '' });
  assert.equal(createFormQuestion('number').correct, null);
  assert.equal(createFormQuestion('long_text').points, undefined);
  assert.notEqual(createFormQuestion('short_text').id, createFormQuestion('short_text').id);
});

test('rating scales clamp, expose presets and enumerate values for the fill UI', () => {
  assert.deepEqual(ratingValues({ scaleMin: 1, scaleMax: 5 }), [1, 2, 3, 4, 5]);
  assert.deepEqual(ratingValues({ scaleMin: 0, scaleMax: 10 }), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(ratingValues({ scaleMin: 1, scaleMax: 99 }), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(ratingValues({ scaleMin: 7, scaleMax: 7 }), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(ratingValues(null), [1, 2, 3, 4, 5]);
  assert.equal(ratingScaleKey({ scaleMin: 0, scaleMax: 10 }), '0-10');
  assert.equal(ratingScaleKey({ scaleMin: 2, scaleMax: 5 }), '1-5');
  for (const preset of RATING_SCALES) {
    assert.deepEqual(ratingScaleFor(preset.key), { scaleMin: preset.min, scaleMax: preset.max });
  }
  assert.deepEqual(ratingScaleFor('unknown'), { scaleMin: 1, scaleMax: 5 });
});

test('picture option images stay aligned with options and themes fall back safely', () => {
  const question = createFormQuestion('picture_choice');
  assert.deepEqual(ensureOptionImages(question), [null, null]);
  const imageId = '11111111-1111-4111-8111-111111111111';
  const images = withOptionImage(question, 1, imageId);
  assert.deepEqual(images, [null, imageId]);
  assert.deepEqual(withOptionImage(question, 9, imageId), [null, null]);
  assert.deepEqual(ensureOptionImages({ options: ['A', 'B', 'C'], optionImages: [imageId] }), [imageId, null, null]);
  assert.deepEqual(ensureOptionImages({ options: [] }), []);
  assert.deepEqual(normalizeFormTheme({ accent: '#AF52DE', style: 'plain' }), { accent: '#af52de', style: 'plain' });
  assert.deepEqual(normalizeFormTheme({ accent: 'purple', style: 'loud' }), { accent: DEFAULT_FORM_ACCENT, style: 'card' });
  assert.deepEqual(normalizeFormTheme(null), { accent: DEFAULT_FORM_ACCENT, style: 'card' });
  assert.ok(FORM_ACCENTS.includes(DEFAULT_FORM_ACCENT));
});

test('summary counts sort choice counts by frequency and rating distributions numerically with bar widths', () => {
  const choice = summaryCountRows({ type: 'multiple_choice', counts: { Proton: 1, Electron: 3, Neutron: 2 } });
  assert.equal(choice.total, 6);
  assert.deepEqual(choice.rows.map(row => row.label), ['Electron', 'Neutron', 'Proton']);
  assert.deepEqual(choice.rows.map(row => row.percent), [50, 33, 17]);
  assert.deepEqual(choice.rows.map(row => row.width), [100, 67, 33]);
  const rating = summaryCountRows({ type: 'rating', counts: { '5': 2, '1': 1, '3': 1 } });
  assert.deepEqual(rating.rows.map(row => row.label), ['1', '3', '5']);
  assert.deepEqual(rating.rows.map(row => row.count), [1, 1, 2]);
  assert.deepEqual(rating.rows.map(row => row.width), [50, 50, 100]);
  assert.deepEqual(summaryCountRows({}), { total: 0, rows: [] });
  assert.deepEqual(summaryCountRows({ counts: { A: 0 } }).rows.map(row => row.width), [4]);
});

test('blank forms, welcome copy and confirmation copy use safe defaults', () => {
  const form = createBlankForm('Check-in', { collectEmail: false });
  assert.equal(form.title, 'Check-in');
  assert.equal(form.collectEmail, false);
  assert.deepEqual(form.theme, { accent: '#0071e3', style: 'card' });
  assert.deepEqual(form.questions, []);
  assert.deepEqual(welcomeContent(form), { enabled: false, title: '', description: '', buttonLabel: 'Start' });
  assert.deepEqual(welcomeContent({ welcomeTitle: '  Welcome  ', welcomeDescription: ' Intro ', buttonLabel: ' Begin ' }), { enabled: true, title: 'Welcome', description: 'Intro', buttonLabel: 'Begin' });
  assert.deepEqual(welcomeContent({ welcomeDescription: 'Hello' }), { enabled: true, title: '', description: 'Hello', buttonLabel: 'Start' });
  assert.deepEqual(confirmationContent({ confirmationTitle: ' Thanks ', confirmationMessage: ' Bye ' }), { title: 'Thanks', message: 'Bye' });
  assert.deepEqual(confirmationContent({}), { title: '', message: '' });
});
