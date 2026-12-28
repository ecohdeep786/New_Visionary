import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRANCHABLE_FORM_TYPES, DEFAULT_FORM_ACCENT, DISPLAY_ITEM_TYPES, EMAIL_MODES, FORM_ACCENTS, FORM_BACKGROUNDS, FORM_FONTS,
  FORM_GALLERY_TEMPLATES, FORM_TEMPLATES, FORM_TYPES, GOOGLE_QUESTION_TYPES, GRADED_FORM_TYPES, GROUPED_FORM_TYPES,
  LEGACY_FORM_TYPES, QUESTION_TYPES_WITH_OPTIONS, RATING_ICONS, RATING_SCALES, RESPONSE_COPY_MODES, VALIDATION_TYPES,
  addSectionItem, answerErrorMessage, answerIsEmpty, answerableQuestions, buildResponsePayload, buildResponseSheet,
  columnLetter, confirmationContent, convertFormQuestion, copyFormName, createBlankForm, createFormQuestion,
  createFormTemplate, duplicateFormQuestion, ensureOptionImages, formClosedState, formDraftKey, formProgress,
  formPublishReady, formResponseOverview, formatAnswerForQuestion, formatAnswerValue, groupQuestionsBySection,
  insertFormItemAfter, invalidAnswerIds, isAnswerableType, isDisplayItem, isFormType, isValidEmail, linkedSheetTitle,
  mergeResponseSheet, missingRequiredIds, moveFormQuestion, moveFormQuestionTo, normalizeFileUpload, normalizeFormContent, normalizeFormSettings,
  normalizeFormTheme, normalizeValidation, optionsForRespondent, orderedQuestionsForRespondent, pieChartGradient,
  questionNumberMap, questionTypeHasOptions, questionTypeIsGrid, questionTypeIsGrouped, questionTypeSupportsBranching,
  questionTypeSupportsGrading, questionTypeSupportsImages, ratingScaleFor, ratingScaleKey, ratingValues, removeFormQuestion,
  reorderFormQuestions, responseSummaries, safeExternalVideoUrl, sectionHeaderFor, shuffleArray, starRatingValues,
  summaryCountRows, summaryTextAnswers, themeCssVars, themeFontStack, validateAnswerValue, videoEmbedInfo, welcomeContent,
  withOptionImage,
} from '../src/lib/formFormat.js';

test('Google question types, legacy compatibility types and display items stay aligned with the contract', () => {
  assert.deepEqual(GOOGLE_QUESTION_TYPES, [
    'short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'file_upload', 'rating', 'star_rating',
    'multiple_choice_grid', 'checkbox_grid', 'date', 'time',
  ]);
  assert.deepEqual(LEGACY_FORM_TYPES, ['number', 'picture_choice']);
  assert.deepEqual(DISPLAY_ITEM_TYPES, ['title_description', 'image', 'video', 'section']);
  assert.deepEqual(FORM_TYPES, [...GOOGLE_QUESTION_TYPES, ...LEGACY_FORM_TYPES, ...DISPLAY_ITEM_TYPES]);
  assert.deepEqual(QUESTION_TYPES_WITH_OPTIONS, ['multiple_choice', 'checkboxes', 'dropdown', 'picture_choice']);
  assert.deepEqual(GRADED_FORM_TYPES, ['multiple_choice', 'dropdown', 'short_text', 'number', 'checkboxes']);
  assert.deepEqual(BRANCHABLE_FORM_TYPES, ['multiple_choice', 'dropdown']);
  assert.ok(GROUPED_FORM_TYPES.includes('star_rating') && GROUPED_FORM_TYPES.includes('multiple_choice_grid'));
  assert.deepEqual(RATING_ICONS, ['star', 'heart', 'thumbs_up']);
  assert.deepEqual(EMAIL_MODES, ['none', 'verified', 'input']);
  assert.deepEqual(RESPONSE_COPY_MODES, ['off', 'when_requested', 'always']);
  assert.deepEqual(VALIDATION_TYPES, ['number', 'text', 'length', 'regex']);
  for (const type of FORM_TYPES) assert.equal(isFormType(type), true, type);
  assert.equal(isFormType('section'), true);
  assert.equal(isDisplayItem('section'), true);
  assert.equal(isDisplayItem('image'), true);
  assert.equal(isAnswerableType('file_upload'), true);
  assert.equal(isAnswerableType('section'), false);
  assert.equal(isAnswerableType(undefined), true, 'legacy records without type remain answerable');
  assert.equal(questionTypeHasOptions('picture_choice'), true);
  assert.equal(questionTypeHasOptions('rating'), false);
  assert.equal(questionTypeSupportsImages('multiple_choice'), true);
  assert.equal(questionTypeSupportsImages('dropdown'), false);
  assert.equal(questionTypeIsGrid('checkbox_grid'), true);
  assert.equal(questionTypeIsGrid('multiple_choice'), false);
  assert.equal(questionTypeSupportsGrading('number'), true);
  assert.equal(questionTypeSupportsGrading('checkboxes'), true);
  assert.equal(questionTypeSupportsGrading('star_rating'), false);
  assert.equal(questionTypeSupportsBranching('dropdown'), true);
  assert.equal(questionTypeSupportsBranching('file_upload'), false);
  assert.equal(questionTypeIsGrouped('rating'), true);
  assert.equal(questionTypeIsGrouped('short_text'), false);
});

test('question factories create every Google type, legacy type and display item with safe defaults', () => {
  const choice = createFormQuestion('multiple_choice');
  assert.deepEqual(choice.options, ['Option 1', 'Option 2']);
  assert.equal(choice.allowOther, false);
  assert.equal(choice.shuffleOptions, false);
  assert.deepEqual(choice.optionImages, [null, null]);
  assert.equal(choice.correct, '');
  assert.equal(choice.points, 1);
  assert.deepEqual(choice.feedback, { correct: '', incorrect: '' });
  assert.equal(choice.validation, null);
  assert.equal(choice.imageItemId, null);

  const dropdown = createFormQuestion('dropdown');
  assert.equal(dropdown.optionImages, undefined);
  const boxes = createFormQuestion('checkboxes');
  assert.deepEqual(boxes.correct, []);
  assert.deepEqual(boxes.optionImages, [null, null]);
  const picture = createFormQuestion('picture_choice');
  assert.deepEqual(picture.optionImages, [null, null]);
  const grid = createFormQuestion('multiple_choice_grid');
  assert.deepEqual(grid.rows, ['Row 1', 'Row 2']);
  assert.deepEqual(grid.columns, ['Column 1', 'Column 2']);
  assert.equal(grid.requireOnePerRow, false);
  assert.equal(grid.limitOnePerColumn, false);
  const checkboxGrid = createFormQuestion('checkbox_grid');
  assert.equal(checkboxGrid.limitOnePerColumn, false);
  const linear = createFormQuestion('rating');
  assert.deepEqual({ scaleMin: linear.scaleMin, scaleMax: linear.scaleMax, lowLabel: linear.lowLabel, highLabel: linear.highLabel }, { scaleMin: 1, scaleMax: 5, lowLabel: '', highLabel: '' });
  const stars = createFormQuestion('star_rating');
  assert.equal(stars.ratingIcon, 'star');
  assert.equal(stars.scaleMax, 5);
  const upload = createFormQuestion('file_upload');
  assert.deepEqual(upload.fileUpload, { allowedTypes: ['any'], maxFiles: 1, maxSizeMb: 10 });
  assert.equal(createFormQuestion('time').type, 'time');
  assert.equal(createFormQuestion('number').correct, null);
  assert.equal(createFormQuestion('long_text').points, undefined);
  assert.equal(createFormQuestion('long_text').feedback, undefined);
  assert.equal(createFormQuestion('short_text').validation, null);
  const section = createFormQuestion('section');
  assert.equal(section.required, undefined);
  assert.equal(section.title, '');
  assert.equal(createFormQuestion('image').imageItemId, null);
  assert.equal(createFormQuestion('video').videoUrl, '');
  assert.equal(createFormQuestion('title_description').required, undefined);
  assert.notEqual(createFormQuestion('short_text').id, createFormQuestion('short_text').id);
  assert.equal(createFormQuestion('multiple_choice', { points: 4 }).points, 4);
});

test('home strip and template gallery provide real usable templates built from broadly deployed types', () => {
  assert.deepEqual(FORM_TEMPLATES.map(template => template.label), [
    'Blank form', 'Event Feedback', 'Order Form', 'Job Application', 'Time Off Request', 'Work Request',
  ]);
  assert.ok(FORM_GALLERY_TEMPLATES.length >= 15, 'gallery has additional real templates');
  assert.deepEqual(FORM_GALLERY_TEMPLATES.slice(0, 6).map(row => row.id), FORM_TEMPLATES.map(row => row.id));
  const labels = FORM_GALLERY_TEMPLATES.map(row => row.label);
  for (const label of ['Course Evaluation', 'Customer Feedback', 'Contact Information', 'Event Registration', 'Exit Ticket', 'Customer Satisfaction Survey', 'Employee Feedback Survey', 'Sign-up Sheet', 'RSVP', 'Team Check-in']) {
    assert.ok(labels.includes(label), `${label} template exists`);
  }
  const blank = createFormTemplate('blank', 'Untitled form');
  assert.equal(blank.title, 'Untitled form');
  assert.deepEqual(blank.questions, []);
  for (const template of FORM_GALLERY_TEMPLATES.filter(row => row.id !== 'blank')) {
    const form = createFormTemplate(template.id, template.label);
    assert.equal(form.title, template.label);
    assert.equal(form.theme.accent, '#673ab7');
    assert.equal(form.allowMultiple, true, `${template.label} starts without a 1-response limit`);
    assert.equal(form.collectEmail, false, `${template.label} starts with email collection off`);
    assert.equal(form.collectEmailMode, 'none');
    assert.ok(form.questions.length >= 3, `${template.label} has starter questions`);
    const ids = new Set(form.questions.map(question => question.id));
    assert.equal(ids.size, form.questions.length, `${template.label} question ids are unique`);
    for (const question of form.questions) {
      assert.equal(isFormType(question.type), true, `${template.label} uses contract type ${question.type}`);
      assert.equal(['file_upload', 'rating', 'star_rating', 'multiple_choice_grid', 'checkbox_grid', 'time', 'picture_choice'].includes(question.type), false, `${template.label} stays on broadly deployed types`);
      assert.ok(question.title.trim(), `${template.label} questions have titles`);
      assert.equal(question.welcomeTitle, undefined);
      if (questionTypeHasOptions(question.type)) assert.ok(question.options.length >= 2);
    }
    assert.equal(formPublishReady(form), true);
  }
});

test('convertFormQuestion swaps type-specific fields without mutating the source', () => {
  const source = {
    id: 'q1', type: 'multiple_choice', title: 'Tea or coffee?', required: true, options: ['Tea', 'Coffee'], correct: 'Tea', points: 2,
    branchTo: 'q2', branchWhen: 'Tea', sectionTitle: 'Part 1', sectionDescription: 'Choose one.', allowOther: true,
    feedback: { correct: 'Nice', incorrect: 'Try again' }, validation: null,
  };
  const rating = convertFormQuestion(source, 'rating');
  assert.equal(rating.type, 'rating');
  assert.equal(rating.correct, undefined);
  assert.equal(rating.points, undefined);
  assert.equal(rating.options, undefined);
  assert.equal(rating.branchTo, undefined);
  assert.equal(rating.branchWhen, undefined);
  assert.equal(rating.scaleMin, 1);
  assert.equal(rating.scaleMax, 5);
  assert.equal(rating.sectionTitle, 'Part 1');
  assert.deepEqual(source.options, ['Tea', 'Coffee'], 'source stays untouched');

  const picture = convertFormQuestion({ id: 'q1', type: 'rating', options: ['A', 'B'], scaleMin: 0, scaleMax: 10 }, 'picture_choice');
  assert.equal(picture.type, 'picture_choice');
  assert.deepEqual(picture.options, ['A', 'B']);
  assert.deepEqual(picture.optionImages, [null, null]);
  assert.equal(picture.scaleMin, undefined);

  const choice = convertFormQuestion(picture, 'multiple_choice');
  assert.deepEqual(choice.options, ['A', 'B']);
  assert.deepEqual(choice.optionImages, [null, null]);
  assert.equal(choice.correct, '');
  assert.equal(choice.points, 1);
  assert.equal(choice.allowOther, false);

  const checkboxes = convertFormQuestion(source, 'checkboxes');
  assert.deepEqual(checkboxes.correct, []);
  assert.equal(checkboxes.points, 2, 'existing points survive a type conversion');
  assert.equal(checkboxes.branchTo, undefined);
  assert.equal(checkboxes.branchWhen, undefined);
  assert.deepEqual(checkboxes.optionImages, [null, null]);
  assert.deepEqual(checkboxes.feedback, { correct: 'Nice', incorrect: 'Try again' });

  const number = convertFormQuestion({ id: 'q2', type: 'short_text', correct: '42', points: 3, validation: { type: 'number', operator: 'greater_than', value: '1' } }, 'number');
  assert.equal(number.correct, null);
  assert.equal(number.points, 3);
  assert.equal(number.validation.operator, 'greater_than');
  const short = convertFormQuestion({ id: 'q2', type: 'number', correct: 42, points: 3 }, 'short_text');
  assert.equal(short.correct, '');
  assert.equal(short.points, 3);
  const text = convertFormQuestion(number, 'long_text');
  assert.equal(text.correct, undefined);
  assert.equal(text.points, undefined);
  assert.equal(text.feedback, undefined);
  assert.equal(text.validation.operator, 'greater_than');

  const clamped = convertFormQuestion({ id: 'q3', type: 'rating', scaleMin: 9, scaleMax: 9 }, 'rating');
  assert.equal(clamped.scaleMin, 9);
  assert.equal(clamped.scaleMax, 10);
  const kept = convertFormQuestion({ id: 'q4', type: 'rating', scaleMin: 0, scaleMax: 10 }, 'unknown');
  assert.equal(kept.type, 'rating');
  assert.equal(kept.scaleMin, 0);
  assert.equal(kept.scaleMax, 10);

  const grid = convertFormQuestion(source, 'checkbox_grid');
  assert.deepEqual(grid.rows, ['Row 1', 'Row 2']);
  assert.equal(grid.requireOnePerRow, false);
  assert.equal(grid.options, undefined);
  const stars = convertFormQuestion({ id: 's', type: 'multiple_choice', ratingIcon: 'heart', scaleMax: 10 }, 'star_rating');
  assert.equal(stars.ratingIcon, 'heart');
  assert.equal(stars.scaleMax, 10);
  assert.equal(stars.required, false);
  const upload = convertFormQuestion({ id: 'u', type: 'short_text', fileUpload: { allowedTypes: ['pdf'], maxFiles: 3, maxSizeMb: 50 } }, 'file_upload');
  assert.deepEqual(upload.fileUpload, { allowedTypes: ['pdf'], maxFiles: 3, maxSizeMb: 50 });
  const section = convertFormQuestion({ id: 'x', type: 'multiple_choice', options: ['A'], correct: 'A', points: 2, required: true }, 'section');
  assert.equal(section.type, 'section');
  assert.equal(section.options, undefined);
  assert.equal(section.required, undefined);
  const back = convertFormQuestion(section, 'time');
  assert.equal(back.type, 'time');
  assert.equal(back.required, false);
  assert.equal(back.validation, undefined);
});

test('duplicate, remove, move, drag reorder, insert and section helpers preserve nested data', () => {
  const picture = {
    id: 'q1', type: 'picture_choice', title: 'Pick one', options: ['A', 'B'], optionImages: ['img-1', null],
    branchTo: 'q3', branchWhen: 'A', sectionTitle: 'Section', sectionDescription: 'Details', allowOther: true,
    validation: { type: 'regex', pattern: '^A', message: 'Start with A' }, feedback: { correct: 'Yes', incorrect: 'No' },
    fileUpload: { allowedTypes: ['pdf'], maxFiles: 3, maxSizeMb: 20 },
  };
  const copy = duplicateFormQuestion(picture, () => 'copy-1');
  assert.equal(copy.id, 'copy-1');
  assert.equal(copy.branchTo, '');
  assert.equal(copy.branchWhen, 'A');
  assert.equal(copy.sectionTitle, undefined, 'duplicates stay inside the current section');
  assert.equal(copy.allowOther, true);
  assert.deepEqual(copy.options, ['A', 'B']);
  assert.deepEqual(copy.optionImages, ['img-1', null]);
  copy.options[0] = 'Changed';
  copy.optionImages[0] = 'changed';
  copy.validation.pattern = 'changed';
  copy.feedback.correct = 'changed';
  copy.fileUpload.allowedTypes.push('image');
  assert.equal(picture.options[0], 'A');
  assert.equal(picture.optionImages[0], 'img-1');
  assert.equal(picture.validation.pattern, '^A');
  assert.equal(picture.feedback.correct, 'Yes');
  assert.deepEqual(picture.fileUpload.allowedTypes, ['pdf']);
  assert.notEqual(duplicateFormQuestion(picture).id, duplicateFormQuestion(picture).id);

  const questions = [
    { id: 'q1', type: 'multiple_choice', title: 'One', sectionTitle: 'Part 1', sectionDescription: 'Intro', branchTo: 'q2' },
    { id: 'q2', type: 'short_text', title: 'Two', branchTo: 'q1' },
    { id: 'q3', type: 'long_text', title: 'Three', sectionTitle: 'Part 2' },
  ];
  const removed = removeFormQuestion(questions, 'q1');
  assert.deepEqual(removed.map(q => q.id), ['q2', 'q3']);
  assert.equal(removed[0].branchTo, '', 'references to the removed question are cleared');
  assert.equal(removed[0].sectionTitle, 'Part 1', 'section header moves to the following question');
  assert.equal(removed[0].sectionDescription, 'Intro');
  assert.equal(removed[1].sectionTitle, 'Part 2', 'existing next section header is preserved');
  assert.deepEqual(questions[0].branchTo, 'q2', 'source array stays untouched');
  assert.deepEqual(removeFormQuestion(questions, 'missing').map(q => q.id), ['q1', 'q2', 'q3']);
  const removedStart = removeFormQuestion([
    { id: 'a', type: 'short_text', sectionTitle: 'Only' },
    { id: 'b', type: 'short_text', sectionTitle: 'Next' },
  ], 'a');
  assert.equal(removedStart[0].sectionTitle, 'Next', 'a following header is not overwritten');
  const sectionRow = { id: 'sec', type: 'section', title: 'Part', description: 'Intro' };
  const removedSection = removeFormQuestion([sectionRow, { id: 's1', type: 'short_text' }], 'sec');
  assert.deepEqual(removedSection.map(q => q.id), ['s1']);

  assert.deepEqual(moveFormQuestion(questions, 'q1', 1).map(q => q.id), ['q2', 'q1', 'q3']);
  assert.deepEqual(moveFormQuestion(questions, 'q1', -1).map(q => q.id), ['q1', 'q2', 'q3']);
  assert.deepEqual(moveFormQuestion(questions, 'missing', 1).map(q => q.id), ['q1', 'q2', 'q3']);
  assert.deepEqual(reorderFormQuestions(questions, 0, 2).map(q => q.id), ['q2', 'q3', 'q1']);
  assert.deepEqual(reorderFormQuestions(questions, 2, 0).map(q => q.id), ['q3', 'q1', 'q2']);
  assert.deepEqual(reorderFormQuestions(questions, -1, 2).map(q => q.id), ['q1', 'q2', 'q3']);
  assert.deepEqual(reorderFormQuestions(questions, 0, 0).map(q => q.id), ['q1', 'q2', 'q3']);
  assert.deepEqual(moveFormQuestionTo(questions, 'q3', 0).map(q => q.id), ['q3', 'q1', 'q2']);
  assert.deepEqual(moveFormQuestionTo(questions, 'missing', 0).map(q => q.id), ['q1', 'q2', 'q3']);
  const inserted = insertFormItemAfter(questions, 'q1', { id: 'new', type: 'section' });
  assert.deepEqual(inserted.map(q => q.id), ['q1', 'new', 'q2', 'q3']);
  assert.deepEqual(insertFormItemAfter(questions, 'missing', { id: 'x', type: 'short_text' }).map(q => q.id), ['q1', 'q2', 'q3', 'x']);
  const added = addSectionItem(questions, 'Extra', 'Details');
  assert.equal(added.section.type, 'section');
  assert.equal(added.section.title, 'Extra');
  assert.equal(added.questions.at(-1).id, added.section.id);
});

test('section grouping supports legacy metadata, standalone section items and display items', () => {
  assert.deepEqual(sectionHeaderFor(null), { title: '', description: '', enabled: false });
  assert.deepEqual(sectionHeaderFor({ sectionTitle: '  Warm-up  ', sectionDescription: ' Start here ' }), { title: 'Warm-up', description: 'Start here', enabled: true });
  assert.equal(sectionHeaderFor({ sectionTitle: '' }).enabled, false);
  assert.equal(sectionHeaderFor({ sectionDescription: 'Only description' }).enabled, true);
  const rows = [
    { id: 'a', type: 'short_text', title: 'A', sectionTitle: 'Part 1', sectionDescription: 'First part' },
    { id: 'b', type: 'short_text', title: 'B' },
    { id: 'c', type: 'long_text', title: 'C', sectionTitle: 'Part 2' },
    { id: 'd', type: 'rating', title: 'D' },
  ];
  const groups = groupQuestionsBySection(rows);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].questions.map(q => q.id), ['a', 'b']);
  assert.equal(groups[0].title, 'Part 1');
  assert.equal(groups[1].title, 'Part 2');
  const standalone = groupQuestionsBySection([
    { id: 's0', type: 'title_description', title: 'Welcome' },
    { id: 'q1', type: 'short_text', title: 'One' },
    { id: 'sec', type: 'section', title: 'About you', description: 'Intro' },
    { id: 'img', type: 'image', title: 'Team photo' },
    { id: 'q2', type: 'time', title: 'When?' },
    { id: 'sec2', type: 'section', title: 'Finish' },
    { id: 'q3', type: 'file_upload', title: 'Upload' },
  ]);
  assert.deepEqual(standalone.map(group => group.title), ['', 'About you', 'Finish']);
  assert.deepEqual(standalone[0].questions.map(q => q.id), ['s0', 'q1']);
  assert.equal(standalone[1].sectionId, 'sec');
  assert.deepEqual(standalone[1].questions.map(q => q.id), ['img', 'q2']);
  assert.deepEqual(standalone[2].questions.map(q => q.id), ['q3']);
  assert.deepEqual(groupQuestionsBySection([]), []);
  const map = questionNumberMap([{ id: 'a', type: 'short_text' }, { id: 'sec', type: 'section' }, { id: 'img', type: 'image' }, { id: 'b', type: 'checkbox_grid' }]);
  assert.deepEqual([...map.entries()], [['a', 1], ['b', 2]]);
  assert.deepEqual(answerableQuestions([{ id: 'a', type: 'section' }, { id: 'b', type: 'short_text' }, { id: 'c', type: 'time' }]).map(q => q.id), ['b', 'c']);
});

test('answer validation, payload building, required grids, validation rules and progress handle every type', () => {
  assert.equal(answerIsEmpty(undefined), true);
  assert.equal(answerIsEmpty(null), true);
  assert.equal(answerIsEmpty(''), true);
  assert.equal(answerIsEmpty('   '), true);
  assert.equal(answerIsEmpty([]), true);
  assert.equal(answerIsEmpty({}), true);
  assert.equal(answerIsEmpty({ row: [] }), true);
  assert.equal(answerIsEmpty(0), false);
  assert.equal(answerIsEmpty(false), false);
  assert.equal(answerIsEmpty(['A']), false);
  assert.equal(answerIsEmpty({ row: 'A' }), false);
  assert.equal(answerIsEmpty([{ itemId: 'id', name: 'a.pdf' }]), false);

  const questions = [
    { id: 'q1', type: 'short_text', required: true },
    { id: 'q2', type: 'number', required: true },
    { id: 'q3', type: 'checkboxes', required: true },
    { id: 'q4', type: 'long_text', required: false },
    { id: 'q5', type: 'short_text', required: true },
    { id: 'sec', type: 'section', required: true },
    { id: 'title', type: 'title_description', required: true },
  ];
  const answers = { q2: 0, q3: [], q5: 'Done', q4: '', sec: 'ignored', title: 'ignored' };
  assert.deepEqual(missingRequiredIds(questions, answers), ['q1', 'q3']);
  assert.deepEqual(missingRequiredIds(questions, {}), ['q1', 'q2', 'q3', 'q5']);
  assert.deepEqual(buildResponsePayload(questions, answers), { q2: 0, q5: 'Done' });
  assert.deepEqual(buildResponsePayload(questions, { q1: 'A', q2: 0 }, { __respondentEmail: 'a@b.co' }), { q1: 'A', q2: 0, __respondentEmail: 'a@b.co' });
  assert.deepEqual(formProgress(questions, answers), { answered: 2, total: 5, percent: 40 });
  assert.deepEqual(formProgress([], {}), { answered: 0, total: 0, percent: 0 });

  const choiceGrid = createFormQuestion('multiple_choice_grid');
  choiceGrid.rows = ['Row 1', 'Row 2'];
  choiceGrid.columns = ['Col 1', 'Col 2'];
  const gridRequired = { ...choiceGrid, required: true };
  assert.equal(missingRequiredIds([gridRequired], { [gridRequired.id]: {} }).length, 1);
  assert.equal(missingRequiredIds([gridRequired], { [gridRequired.id]: { 'Row 1': 'Col 1' } }).length, 1, 'every required grid row must be answered');
  assert.equal(missingRequiredIds([gridRequired], { [gridRequired.id]: { 'Row 1': 'Col 1', 'Row 2': 'Col 2' } }).length, 0);
  assert.equal(validateAnswerValue(choiceGrid, { 'Row 1': 'Bad' }), 'Choose one of the options.');
  assert.equal(invalidAnswerIds([{ ...choiceGrid, requireOnePerRow: true }], { [choiceGrid.id]: { 'Row 1': 'Col 1' } }).length, 1);
  const checkGrid = createFormQuestion('checkbox_grid');
  checkGrid.rows = ['Row 1', 'Row 2']; checkGrid.columns = ['Col 1', 'Col 2'];
  assert.equal(missingRequiredIds([{ ...checkGrid, required: true }], { [checkGrid.id]: { 'Row 1': ['Col 1'], 'Row 2': ['Col 2'] } }).length, 0);
  assert.equal(validateAnswerValue(checkGrid, { 'Row 1': ['Bad'] }), 'Choose valid options.');

  const payload = buildResponsePayload([choiceGrid, checkGrid], { [choiceGrid.id]: { 'Row 1': 'Col 1', 'Row 2': '' }, [checkGrid.id]: { 'Row 1': ['Col 1'], 'Row 2': [] } });
  assert.deepEqual(payload, { [choiceGrid.id]: { 'Row 1': 'Col 1' }, [checkGrid.id]: { 'Row 1': ['Col 1'] } });

  const otherChoice = { ...createFormQuestion('multiple_choice'), options: ['A', 'B'], allowOther: true, validation: null };
  assert.equal(validateAnswerValue(otherChoice, 'Custom answer'), '');
  assert.equal(validateAnswerValue({ ...otherChoice, allowOther: false }, 'Custom answer'), 'Choose one of the options.');
  const otherBoxes = { ...createFormQuestion('checkboxes'), options: ['A'], allowOther: true };
  assert.equal(validateAnswerValue(otherBoxes, ['A', 'Custom']), '');
  assert.equal(validateAnswerValue({ ...otherBoxes, allowOther: false }, ['A', 'Custom']), 'Choose valid options.');
  assert.equal(validateAnswerValue(createFormQuestion('time'), '09:30'), '');
  assert.equal(validateAnswerValue(createFormQuestion('time'), '25:30'), 'Enter a valid time.');
  assert.equal(validateAnswerValue(createFormQuestion('star_rating'), 5), '');
  assert.equal(validateAnswerValue(createFormQuestion('star_rating'), 6), 'Choose a rating.');
  assert.equal(validateAnswerValue(createFormQuestion('rating'), 5), '');
  assert.equal(validateAnswerValue(createFormQuestion('rating'), 6), 'Choose a rating on the scale.');
  const upload = createFormQuestion('file_upload');
  assert.equal(validateAnswerValue({ ...upload, fileUpload: { allowedTypes: ['pdf'], maxFiles: 3, maxSizeMb: 5 } }, [{ itemId: 'a' }, { itemId: 'b' }, { itemId: 'c' }]), '');
  assert.equal(validateAnswerValue({ ...upload, fileUpload: { allowedTypes: ['pdf'], maxFiles: 3, maxSizeMb: 5 } }, [{ itemId: 'a' }, { itemId: 'b' }, { itemId: 'c' }, { itemId: 'd' }]), 'Too many files.');
  assert.equal(validateAnswerValue({ ...upload, fileUpload: { allowedTypes: ['pdf'], maxFiles: 3, maxSizeMb: 5 } }, 'bad'), 'Upload valid files.');

  const numberRule = { ...createFormQuestion('short_text'), validation: { type: 'number', operator: 'between', value: '2', value2: '5' } };
  assert.equal(validateAnswerValue(numberRule, '3'), '');
  assert.equal(validateAnswerValue(numberRule, '1'), 'Check the number range.');
  assert.equal(validateAnswerValue(numberRule, 'abc'), 'Enter a valid number.');
  assert.equal(validateAnswerValue({ ...numberRule, validation: { ...numberRule.validation, message: 'Pick 2-5' } }, '9'), 'Pick 2-5');
  const textRule = { ...createFormQuestion('short_text'), validation: { type: 'text', operator: 'does_not_contain', value: 'spam' } };
  assert.equal(validateAnswerValue(textRule, 'hello'), '');
  assert.equal(validateAnswerValue(textRule, 'this is spam'), 'Check the answer text.');
  const lengthRule = { ...createFormQuestion('long_text'), validation: { type: 'length', operator: 'greater_than_or_equal', value: '4' } };
  assert.equal(validateAnswerValue(lengthRule, 'abcd'), '');
  assert.equal(validateAnswerValue(lengthRule, 'abc'), 'Check the answer length.');
  const regexRule = { ...createFormQuestion('short_text'), validation: { type: 'regex', pattern: '^[A-Z]{2}\\d+$' } };
  assert.equal(validateAnswerValue(regexRule, 'AB12'), '');
  assert.equal(validateAnswerValue(regexRule, 'ab12'), 'Check the answer format.');
  assert.equal(answerErrorMessage(regexRule, 'ab12'), 'Check the answer format.');
  assert.equal(invalidAnswerIds([numberRule, textRule], { [numberRule.id]: '4', [textRule.id]: 'spam' }).length, 1);
  assert.equal(normalizeValidation({ type: 'regex', pattern: '(' }), null);
  assert.equal(normalizeValidation({ type: 'number', operator: 'greater_than', value: 'x' }), null);
  assert.equal(normalizeValidation({ type: 'text', operator: 'contains', value: 'A', message: 'bad' }).message, 'bad');
  assert.equal(normalizeValidation(null), null);
});

test('publish readiness, response overview, summaries, charts, sheets workbook and answer formatting are real', () => {
  assert.equal(formPublishReady(createBlankForm('Empty')), false);
  assert.equal(formPublishReady(null), false);
  assert.equal(formPublishReady({ questions: [{ id: 'sec', type: 'section', title: 'Only a section' }] }), false);
  assert.equal(formPublishReady({ questions: [createFormQuestion('short_text')] }), true);

  const choice = createFormQuestion('multiple_choice'); choice.id = 'q1'; choice.title = 'Pick'; choice.options = ['A', 'B'];
  const boxes = createFormQuestion('checkboxes'); boxes.id = 'q2'; boxes.title = 'Boxes';
  const grid = createFormQuestion('multiple_choice_grid'); grid.id = 'g1'; grid.title = 'Grid'; grid.rows = ['r1', 'r2']; grid.columns = ['c1', 'c2'];
  const files = createFormQuestion('file_upload'); files.id = 'f1'; files.title = 'Files';
  const star = createFormQuestion('star_rating'); star.id = 's1'; star.title = 'Stars';
  const time = createFormQuestion('time'); time.id = 't1'; time.title = 'Time';
  const display = createFormQuestion('title_description'); display.id = 'title'; display.title = 'Heading';
  const responses = [
    { id: 'r1', respondentEmail: 'a@example.test', score: 2, answers: { q1: 'A', q2: ['A', 'B'], g1: { r1: 'c1', r2: 'c2' }, f1: [{ name: 'essay.pdf', size: 12, itemId: '11111111-1111-4111-8111-111111111111' }], s1: 5, t1: '09:30' } },
    { id: 'r2', respondentEmail: null, score: 4, answers: { q1: 'B', q2: ['A'], g1: { r1: 'c2' }, s1: 3, t1: '10:00' } },
    { id: 'r3', respondentEmail: '', score: null, answers: { q1: 'Other text', s1: 4 } },
    { id: 'r4', respondentEmail: 'd@example.test', score: 3, answers: {} },
  ];
  const overview = formResponseOverview(responses, 5);
  assert.deepEqual(overview, { total: 4, identified: 2, anonymous: 2, scored: 3, averageScore: 3, maxScore: 5 });
  assert.deepEqual(formResponseOverview([], null), { total: 0, identified: 0, anonymous: 0, scored: 0, averageScore: null, maxScore: null });
  assert.deepEqual(summaryTextAnswers('q1', responses), ['A', 'B', 'Other text']);
  assert.deepEqual(summaryTextAnswers('q1', responses, 1), ['A']);
  assert.deepEqual(summaryTextAnswers('q2', responses), ['A, B', 'A']);
  assert.deepEqual(summaryTextAnswers('missing', responses), []);
  assert.equal(formatAnswerValue(null), '');
  assert.equal(formatAnswerValue(['A', 'B']), 'A, B');
  assert.equal(formatAnswerValue(0), '0');
  assert.equal(formatAnswerValue([{ name: 'a.pdf' }]), 'a.pdf');
  assert.equal(formatAnswerForQuestion(grid, { r1: 'c1', r2: 'c2' }), 'r1: c1; r2: c2');
  assert.equal(formatAnswerForQuestion({ ...grid, type: 'checkbox_grid' }, { r1: ['c1', 'c2'], r2: ['c2'] }), 'r1: c1, c2; r2: c2');
  assert.equal(formatAnswerForQuestion(files, [files.fileUpload && { name: 'a.pdf' }, { name: 'b.docx' }]), 'a.pdf, b.docx');

  const summaries = responseSummaries([display, choice, boxes, grid, files, star, time], responses);
  assert.equal(summaries.length, 6, 'display items are excluded from summaries');
  const choiceSummary = summaries.find(item => item.id === 'q1');
  assert.deepEqual(choiceSummary.counts, { A: 1, B: 1, 'Other text': 1 });
  const boxSummary = summaries.find(item => item.id === 'q2');
  assert.deepEqual(boxSummary.counts, { A: 2, B: 1 });
  const gridSummary = summaries.find(item => item.id === 'g1');
  assert.deepEqual(gridSummary.gridRows, [{ label: 'r1', counts: { c1: 1, c2: 1 } }, { label: 'r2', counts: { c2: 1 } }]);
  assert.deepEqual(gridSummary.gridColumns, [{ label: 'c1', count: 1 }, { label: 'c2', count: 2 }]);
  const fileSummary = summaries.find(item => item.id === 'f1');
  assert.deepEqual(fileSummary.fileAnswers, [{ name: 'essay.pdf', size: 12, mimeType: '', itemId: '11111111-1111-4111-8111-111111111111' }]);
  const starSummary = summaries.find(item => item.id === 's1');
  assert.equal(starSummary.average, 4);
  assert.deepEqual(starSummary.counts, { '5': 1, '3': 1, '4': 1 });
  const timeSummary = summaries.find(item => item.id === 't1');
  assert.deepEqual(timeSummary.textAnswers, ['09:30', '10:00']);

  const choiceCounts = summaryCountRows({ type: 'multiple_choice', counts: { Proton: 1, Electron: 3, Neutron: 2 } });
  assert.equal(choiceCounts.total, 6);
  assert.deepEqual(choiceCounts.rows.map(row => row.label), ['Electron', 'Neutron', 'Proton']);
  assert.deepEqual(choiceCounts.rows.map(row => row.percent), [50, 33, 17]);
  assert.deepEqual(choiceCounts.rows.map(row => row.width), [100, 67, 33]);
  const stars = summaryCountRows({ type: 'star_rating', counts: { '10': 1, '2': 1, '5': 1 } });
  assert.deepEqual(stars.rows.map(row => row.label), ['2', '5', '10']);
  assert.deepEqual(summaryCountRows({}), { total: 0, rows: [] });
  assert.deepEqual(summaryCountRows({ counts: { A: 0 } }).rows.map(row => row.width), [4]);
  assert.equal(pieChartGradient([{ count: 1 }, { count: 3 }]), 'conic-gradient(#0071e3 0.00deg 90.00deg, #673ab7 90.00deg 360.00deg)');
  assert.equal(pieChartGradient([]), 'conic-gradient(#e8eaed 0deg 360deg)');
  assert.equal(pieChartGradient([{ count: 0 }]), 'conic-gradient(#e8eaed 0deg 360deg)');

  assert.equal(columnLetter(0), 'A');
  assert.equal(columnLetter(25), 'Z');
  assert.equal(columnLetter(26), 'AA');
  const workbook = buildResponseSheet('Survey', [display, choice, grid], responses);
  assert.equal(workbook.title, 'Survey (Responses)');
  assert.equal(workbook.sheets[0].name, 'Form Responses 1');
  assert.equal(workbook.sheets[0].frozenRows, 1);
  assert.equal(workbook.sheets[0].cells.A1.v, 'Timestamp');
  assert.equal(workbook.sheets[0].cells.D1.v, 'Pick');
  assert.equal(workbook.sheets[0].cells.E1.v, 'Grid');
  assert.equal(workbook.sheets[0].cells.F1, undefined, 'display items are not columns');
  assert.equal(workbook.sheets[0].cells.D2.v, 'A');
  assert.equal(workbook.sheets[0].cells.E2.v, 'r1: c1; r2: c2');
  assert.equal(linkedSheetTitle(''), 'Untitled form (Responses)');
  assert.equal(copyFormName('My form'), 'Copy of My form');
  assert.equal(isValidEmail('a@example.test'), true);
  assert.equal(isValidEmail('bad'), false);
});

test('Forms does not embed or link video URLs containing sign-in details', () => {
  for (const url of [
    'https://sample@video.example.test/clip.mp4',
    'https://:example@video.example.test/clip.webm',
    'https://sample:example@youtu.be/abcdefghijk',
    'https://sample@vimeo.com/123456789',
    'https://sample@video.example.test/watch',
  ]) {
    assert.equal(videoEmbedInfo(url), null);
    assert.equal(safeExternalVideoUrl(url), '');
  }

  const plain = 'https://video.example.test/@lesson/clip.mp4?view=demo@school#start';
  assert.deepEqual(videoEmbedInfo(plain), { kind: 'video', src: plain, provider: 'file' });
  assert.equal(safeExternalVideoUrl(plain), plain);
});

test('Forms embeds only complete YouTube and Vimeo ID segments', () => {
  for (const route of ['embed', 'shorts', 'live']) {
    const base = 'https://www.youtube.com/' + route + '/';
    for (const id of ['ab_-19', 'x'.repeat(20)]) {
      assert.deepEqual(videoEmbedInfo(base + id + '/?t=30'), {
        kind: 'iframe', src: 'https://www.youtube.com/embed/' + id, provider: 'youtube',
      });
    }
    for (const id of ['abcde', 'x'.repeat(21), 'abc123.bad']) {
      assert.equal(videoEmbedInfo(base + id), null, route + '/' + id);
    }
  }
  for (const base of ['https://vimeo.com/', 'https://player.vimeo.com/video/']) {
    for (const id of ['12345', '123456789012']) {
      assert.deepEqual(videoEmbedInfo(base + id + '?h=abc'), {
        kind: 'iframe', src: 'https://player.vimeo.com/video/' + id, provider: 'vimeo',
      });
    }
    for (const id of ['1234', '1234567890123', '123456x']) {
      assert.equal(videoEmbedInfo(base + id), null, base + id);
    }
  }
});

test('theme, settings, closing state, video embeds, shuffling and legacy helpers stay deterministic', () => {
  const theme = normalizeFormTheme({
    accent: '#AF52DE', style: 'plain', fontHeader: 'Georgia', fontQuestion: 'Bad', fontBody: 'Verdana',
    headerSize: 32, questionSize: 99, bodySize: 13, background: '#FEF7E0',
    headerImageId: '11111111-1111-4111-8111-111111111111', backgroundImageId: 'bad',
  });
  assert.equal(theme.accent, '#af52de');
  assert.equal(theme.style, 'plain');
  assert.equal(theme.fontHeader, 'Georgia');
  assert.equal(theme.fontQuestion, 'Roboto');
  assert.equal(theme.fontBody, 'Verdana');
  assert.equal(theme.headerSize, 32);
  assert.equal(theme.questionSize, 12);
  assert.equal(theme.bodySize, 13);
  assert.equal(theme.background, '#fef7e0');
  assert.equal(theme.headerImageId, '11111111-1111-4111-8111-111111111111');
  assert.equal(theme.backgroundImageId, null);
  const fallback = normalizeFormTheme({ accent: 'purple', style: 'loud' });
  assert.equal(fallback.accent, DEFAULT_FORM_ACCENT);
  assert.equal(fallback.style, 'card');
  assert.equal(fallback.background, '#eeedfc', 'fallback matches the live Google Forms lavender canvas');
  assert.ok(FORM_ACCENTS.includes(DEFAULT_FORM_ACCENT));
  assert.ok(FORM_ACCENTS.includes('#5746e3'), 'live Google Forms primary is available as a theme accent');
  assert.ok(FORM_BACKGROUNDS.some(row => row.color === '#eeedfc'), 'default Google Forms background is a real swatch');
  const blank = createBlankForm('Google default');
  assert.equal(blank.theme.accent, '#5746e3');
  assert.equal(blank.theme.background, '#eeedfc');
  const blankTemplate = createFormTemplate('blank', 'Blank form');
  assert.equal(blankTemplate.theme.accent, '#5746e3');
  assert.equal(blankTemplate.theme.background, '#eeedfc');
  assert.ok(FORM_FONTS.includes('Roboto'));
  assert.ok(FORM_BACKGROUNDS.some(row => row.color === '#ffffff'));
  assert.match(themeFontStack('Georgia'), /Georgia/);
  assert.match(themeCssVars(theme)['--forms-font-header'], /Georgia/);
  assert.equal(themeCssVars(theme)['--forms-header-size'], '32pt');
  assert.equal(themeCssVars(theme)['--forms-bg-color'], '#fef7e0');

  const form = createBlankForm('Check-in', { collectEmail: false });
  assert.equal(form.title, 'Check-in');
  assert.equal(form.collectEmail, false);
  assert.equal(form.collectEmailMode, 'none');
  assert.equal(createBlankForm('Verified').collectEmailMode, 'verified');
  const inputForm = createBlankForm('Input', { collectEmailMode: 'input' });
  assert.equal(inputForm.collectEmail, true);
  assert.equal(inputForm.collectEmailMode, 'input');
  assert.equal(normalizeFormContent({ title: 'Legacy', collectEmail: false, questions: [] }).collectEmailMode, 'none');
  assert.deepEqual(normalizeFormSettings({ collectEmail: false, showProgressBar: true, sendResponseCopy: 'always', closeDate: '2027-01-01T00:00:00.000Z', responseLimit: 25 }), {
    published: false, acceptingResponses: true, collectEmailMode: 'none', sendResponseCopy: 'always', allowResponseEditing: false,
    allowMultiple: false, showProgressBar: true, shuffleQuestions: false, showSubmitAnother: true, showResultsSummary: false,
    disableAutosave: false, releaseFeedback: false, closeDate: '2027-01-01T00:00:00.000Z', responseLimit: 25, closedMessage: '',
    quiz: false, showMissedQuestions: true, showCorrectAnswers: true, showPointValues: true,
  });
  assert.equal(formClosedState({ published: false }).closed, true);
  assert.equal(formClosedState({ published: true, acceptingResponses: false }).closed, true);
  assert.equal(formClosedState({ published: true, acceptingResponses: false, closedMessage: ' Closed ' }).message, 'Closed');
  assert.equal(formClosedState({ published: true, closeDate: '2020-01-01T00:00:00.000Z', closedMessage: 'Too late' }).closed, true);
  assert.equal(formClosedState({ published: true, closeDate: '2020-01-01T00:00:00.000Z', closedMessage: 'Too late' }).message, 'Too late');
  assert.equal(formClosedState({ published: true, closeDate: '2030-01-01T00:00:00.000Z' }).closed, false);
  assert.equal(formClosedState({ published: true }).closed, false);

  assert.deepEqual(videoEmbedInfo('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { kind: 'iframe', src: 'https://www.youtube.com/embed/dQw4w9WgXcQ', provider: 'youtube' });
  assert.deepEqual(videoEmbedInfo('https://youtu.be/dQw4w9WgXcQ'), { kind: 'iframe', src: 'https://www.youtube.com/embed/dQw4w9WgXcQ', provider: 'youtube' });
  assert.deepEqual(videoEmbedInfo('https://vimeo.com/123456789'), { kind: 'iframe', src: 'https://player.vimeo.com/video/123456789', provider: 'vimeo' });
  assert.equal(videoEmbedInfo('https://example.test/clip.mp4').kind, 'video');
  assert.equal(videoEmbedInfo('http://youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(videoEmbedInfo('javascript:alert(1)'), null);
  assert.equal(safeExternalVideoUrl('https://example.test/video'), 'https://example.test/video');
  assert.equal(safeExternalVideoUrl('javascript:alert(1)'), '');

  const list = [1, 2, 3, 4];
  assert.deepEqual(shuffleArray(list, () => 0.1), [2, 3, 4, 1]);
  assert.deepEqual(list, [1, 2, 3, 4], 'shuffle does not mutate input');
  const questions = [
    { id: 'a', type: 'short_text' }, { id: 'b', type: 'short_text' }, { id: 'sec', type: 'section' }, { id: 'c', type: 'short_text' },
  ];
  assert.deepEqual(orderedQuestionsForRespondent({ questions, shuffleQuestions: false }, () => 0).map(q => q.id), ['a', 'b', 'sec', 'c']);
  const shuffled = orderedQuestionsForRespondent({ questions, shuffleQuestions: true }, () => 0).map(q => q.id);
  assert.equal(shuffled[2], 'sec', 'sections stay between blocks');
  assert.deepEqual(shuffled.filter(id => id !== 'sec').sort(), ['a', 'b', 'c']);
  assert.deepEqual(optionsForRespondent({ options: ['A', 'B'], shuffleOptions: true }, () => 0), ['B', 'A']);
  assert.deepEqual(optionsForRespondent({ options: ['A', 'B'], shuffleOptions: false }, () => 0), ['A', 'B']);
  assert.equal(formDraftKey('id', 'acct'), 'visionary-forms-draft:id:acct');

  assert.deepEqual(welcomeContent(form), { enabled: false, title: '', description: '', buttonLabel: 'Start' });
  assert.deepEqual(welcomeContent({ welcomeTitle: '  Welcome  ', welcomeDescription: ' Intro ', buttonLabel: ' Begin ' }), { enabled: true, title: 'Welcome', description: 'Intro', buttonLabel: 'Begin' });
  assert.deepEqual(confirmationContent({ confirmationTitle: ' Thanks ', confirmationMessage: ' Bye ' }), { title: 'Thanks', message: 'Bye' });
  assert.deepEqual(confirmationContent({}), { title: '', message: '' });
});

test('rating scales, star values and picture option images stay aligned', () => {
  assert.deepEqual(ratingValues({ scaleMin: 1, scaleMax: 5 }), [1, 2, 3, 4, 5]);
  assert.deepEqual(ratingValues({ scaleMin: 0, scaleMax: 10 }), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(ratingValues({ scaleMin: 1, scaleMax: 99 }), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(ratingValues(null), [1, 2, 3, 4, 5]);
  assert.equal(ratingScaleKey({ scaleMin: 0, scaleMax: 10 }), '0-10');
  assert.equal(ratingScaleKey({ scaleMin: 2, scaleMax: 5 }), '1-5');
  for (const preset of RATING_SCALES) assert.deepEqual(ratingScaleFor(preset.key), { scaleMin: preset.min, scaleMax: preset.max });
  assert.deepEqual(ratingScaleFor('unknown'), { scaleMin: 1, scaleMax: 5 });
  assert.deepEqual(starRatingValues({ scaleMax: 5 }), [1, 2, 3, 4, 5]);
  assert.deepEqual(starRatingValues({ scaleMax: 99 }), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const question = createFormQuestion('picture_choice');
  assert.deepEqual(ensureOptionImages(question), [null, null]);
  const imageId = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(withOptionImage(question, 1, imageId), [null, imageId]);
  assert.deepEqual(withOptionImage(question, 9, imageId), [null, null]);
  assert.deepEqual(ensureOptionImages({ options: ['A', 'B', 'C'], optionImages: [imageId] }), [imageId, null, null]);
  assert.equal(normalizeFileUpload({ allowedTypes: ['bad', 'pdf'], maxFiles: 7, maxSizeMb: 500 }).maxFiles, 1);
  assert.equal(normalizeFileUpload({ allowedTypes: ['bad', 'pdf'], maxFiles: 7, maxSizeMb: 500 }).maxSizeMb, 100);
  assert.deepEqual(normalizeFileUpload({ allowedTypes: ['bad'], maxFiles: 2, maxSizeMb: 0 }).allowedTypes, ['any']);
});

test('legacy response-sheet merge preserves charts, sheet formatting, extra tabs and linked-form metadata', () => {
  const formId = '11111111-1111-4111-8111-111111111111';
  const first = buildResponseSheet('Survey', [{ id: 'q1', type: 'short_text', title: 'Name' }], [
    { id: 'r1', submittedAt: '2026-12-24T10:00:00.000Z', respondentEmail: 'a@example.test', answers: { q1: 'Ada' } },
    { id: 'r2', submittedAt: '2026-12-24T11:00:00.000Z', respondentEmail: 'b@example.test', answers: { q1: 'Grace' } },
  ], { id: formId, title: 'Survey' });
  assert.equal(first.linkedFormId, formId);
  assert.equal(first.linkedFormTitle, 'Survey');
  assert.equal(first.sheets[0].cells.D1.v, 'Name');

  const existing = {
    title: 'My custom response workbook',
    activeSheetId: 'sheet-1',
    linkedFormId: formId,
    linkedFormTitle: 'Survey',
    sheets: [
      {
        id: 'sheet-1', name: 'Form Responses 1', rowCount: 400, colCount: 30, frozenRows: 1, frozenCols: 0,
        cells: {
          D1: { v: 'Name', bold: true, fill: '#fff2cc', color: '#112233' },
          D2: { v: 'Ada', fill: '#e6f4ea' },
          D3: { v: 'Grace' },
          Z10: { v: 'Owner note' },
        },
        charts: [{ id: 'chart-1', type: 'pie', range: 'D1:D3', title: 'Names' }],
        columnWidths: { D: 220 },
        conditionalFormats: [{ id: 'rule-1', range: 'D2:D400', type: 'singleColor', operator: 'notEmpty', color: '#e6f4ea' }],
      },
      { id: 'sheet-2', name: 'Owner notes', rowCount: 100, colCount: 10, cells: { A1: { v: 'Keep me' } }, charts: [] },
    ],
  };
  const nextGenerated = buildResponseSheet('Survey', [{ id: 'q1', type: 'short_text', title: 'Name' }], [
    { id: 'r2', submittedAt: '2026-12-24T11:00:00.000Z', respondentEmail: 'b@example.test', answers: { q1: 'Grace' } },
  ], { id: formId, title: 'Survey' });
  const merged = mergeResponseSheet(existing, nextGenerated);
  assert.equal(merged.title, 'My custom response workbook');
  assert.equal(merged.sheets.length, 2);
  assert.equal(merged.sheets[1].name, 'Owner notes');
  assert.equal(merged.sheets[1].cells.A1.v, 'Keep me');
  const sheet = merged.sheets[0];
  assert.equal(sheet.name, 'Form Responses 1');
  assert.deepEqual(sheet.charts, existing.sheets[0].charts);
  assert.deepEqual(sheet.columnWidths, { D: 220 });
  assert.deepEqual(sheet.conditionalFormats, existing.sheets[0].conditionalFormats);
  assert.equal(sheet.rowCount, 400);
  assert.equal(sheet.colCount, 30);
  assert.equal(sheet.cells.D1.v, 'Name');
  assert.equal(sheet.cells.D1.fill, '#fff2cc');
  assert.equal(sheet.cells.D1.bold, true);
  assert.equal(sheet.cells.D2.v, 'Grace', 'updated response row is written');
  assert.equal(sheet.cells.D2.fill, '#e6f4ea', 'existing cell formatting survives rewrite');
  assert.equal(sheet.cells.D3, undefined, 'removed response row no longer holds the stale value');
  assert.equal(sheet.cells.Z10.v, 'Owner note', 'content outside the response table is preserved');
  assert.equal(merged.linkedFormId, formId);
  assert.equal(merged.linkedFormTitle, 'Survey');
  assert.equal(mergeResponseSheet(null, nextGenerated), nextGenerated);
  assert.equal(buildResponseSheet('Survey', [], []).linkedFormId, undefined, 'three-argument builder call stays unchanged');
});
