import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_FORM_ACCENT, DISPLAY_ITEM_TYPES, FORM_ACCENTS, FORM_GALLERY_TEMPLATES, FORM_TEMPLATES, FORM_TYPES,
  GOOGLE_QUESTION_TYPES, GRADED_FORM_TYPES, LEGACY_FORM_TYPES, QUESTION_TYPES_WITH_OPTIONS, RATING_SCALES,
  answerableQuestions, createBlankForm, createFormQuestion, createFormTemplate, formPublishReady, normalizeFormTheme,
} from '../src/lib/formFormat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Forms home mirrors the Google structure, templates, filters and native lifecycle actions', () => {
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  for (const token of [
    "import '@/styles/forms-google-material3.css'", 'FormsHome', 'forms-home-topbar', 'forms-topbar-search',
    'forms-home-band', 'forms-gallery-btn', 'forms-template-strip', 'forms-template-card', 'forms-template-preview', 'forms-home-recent',
    'forms-home-recent-head', 'forms-home-controls', 'forms-owner-select', 'forms-view-toggle', 'forms-sort-btn', 'forms-bin-btn',
    'forms-home-cards', 'forms-home-thumb', 'forms-home-card-menu', 'forms-bin-banner', 'forms-rename-dialog', 'forms-delete-dialog',
    "t('Start a new form')", "t('Template gallery')", "t('Recent forms')", "t('Owned by anyone')", "t('Owned by me')",
    "t('Grid view')", "t('List view')", "t('Sort by name')", "t('Organize forms in File')", "navigate('/dashboard/files?view=home&type=form')", "t('More actions')",
    "t('Search')", "t('Open')", "t('Edited {when}'", "createFormTemplate(", "client.appCreate('forms'",
    "navigate('?item=' + encodeURIComponent(created.item.id))", 'listQuery.isSuccess', 'ResourceShareDialog',
    'forms-gallery-view', 'forms-gallery-grid', 'forms-gallery-card', "t('Hide all templates')", "t('Show all templates')",
    "t('General')", 'FormsPlus', 'ArrowLeft',
    "t('Bin')", "t('Back to forms')", "t('Show bin')", "t('Forms in the bin can be restored.')", "t('Empty bin')",
    "t('Moved to bin {when}'", "t('Rename')", "t('Make a copy')", "t('Move to bin')", "t('Restore')", "t('Delete forever')",
    "t('Rename form')", "t('Form name')", 'client.renameItem(item.id, name)',
    'client.trashItem(item.id)', 'client.restoreItem(item.id)', 'client.deleteItemForever(item.id)', "client.emptyTrash('forms')",
    'copyFormName(', "client.appList('forms', bin ? { trash: 1 } : {}, signal)", 'invalidateList()',
  ]) assert.ok(forms.includes(token), `WorkspaceForms home exposes ${token}`);
  for (const label of ['Exit Ticket', 'Customer Satisfaction Survey', 'Employee Feedback Survey', 'Sign-up Sheet', 'Event Registration']) {
    assert.ok(FORM_GALLERY_TEMPLATES.some(template => template.label === label), `gallery includes ${label}`);
  }
  assert.equal(FORM_TEMPLATES.length, 6);
  for (const removed of ['NativeAppLibrary', "t('New form')", 'Name it and choose a starting point.', 'apps-library-header', 'apps-card-grid']) {
    assert.equal(forms.includes(removed), false, `WorkspaceForms home no longer renders ${removed}`);
  }
});

test('Forms editor keeps the Google top bar, tabs and question order while adding Google question types and items', () => {
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  const format = read('src/lib/formFormat.js');
  for (const token of [
    'forms-editor-topbar', 'forms-topbar-title', 'forms-publish-wrap', 'forms-publish-pill', 'forms-publish-panel',
    "aria-label={t('Customize theme')}", "aria-label={t('Preview')}", "aria-label={t('Undo')}",
    "aria-label={t('Redo')}", "aria-label={t('Copy responder link')}", "aria-label={t('Share')}", "t('Published')", "t('Publish')",
    "t('Accepting responses')", "t('More options')", "t('Publishing options')", 'togglePublished', 'client.publishForm',
    'copyFormLink', 'filesClient.createLink', 'navigator.clipboard.writeText', 'window.open', "url.searchParams.set('preview', '1')",
    "t('Move to bin?')", "t('Make a copy')", 'makeCopyFromEditor', 'moveFormToBin', 'client.restoreItem', 'forms-progress',
  ]) assert.ok(forms.includes(token), `WorkspaceForms editor exposes ${token}`);
  const topbar = forms.slice(forms.indexOf('forms-editor-topbar'), forms.indexOf('</header>', forms.indexOf('forms-editor-topbar')));
  const order = ["aria-label={t('Customize theme')}", "aria-label={t('Preview')}", "aria-label={t('Undo')}",
    "aria-label={t('Redo')}", "aria-label={t('Copy responder link')}", "aria-label={t('Share')}", "t('Published')", "label={t('More options')}"];
  for (let i = 1; i < order.length; i += 1) assert.ok(topbar.indexOf(order[i - 1]) < topbar.indexOf(order[i]), `${order[i - 1]} precedes ${order[i]}`);
  const tabs = forms.slice(forms.indexOf('className="forms-tabs"'), forms.indexOf('</nav>', forms.indexOf('className="forms-tabs"')));
  assert.ok(tabs.includes("t('Questions')") && tabs.includes("t('Responses')") && tabs.includes("t('Settings')"));
  assert.equal(tabs.includes("t('Build')") || tabs.includes("t('Preview')") || tabs.includes("t('Fill out')"), false);
  for (const removed of ['apps-back', 'forms-app-logo', 'EditorHeader', 'Publish form', 'Unsaved changes', 'forms-toolbar', 'forms-question-dialog', 'forms-add-question']) {
    assert.equal(forms.includes(removed), false, `non-Google editor chrome removed: ${removed}`);
  }
  assert.equal(forms.includes("t('Close form')"), false, 'editor more menu uses Unpublish form instead of Close form');
  assert.ok(format.includes('GOOGLE_QUESTION_TYPES'));
  assert.deepEqual(GOOGLE_QUESTION_TYPES, [
    'short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'file_upload', 'rating', 'star_rating',
    'multiple_choice_grid', 'checkbox_grid', 'date', 'time',
  ]);
  assert.deepEqual(FORM_TYPES, [...GOOGLE_QUESTION_TYPES, ...LEGACY_FORM_TYPES, ...DISPLAY_ITEM_TYPES]);
  for (const label of ['Short answer', 'Paragraph', 'Multiple choice', 'Checkboxes', 'Drop-down', 'File upload', 'Linear scale', 'Rating', 'Multiple-choice grid', 'Tick box grid', 'Date', 'Time', 'Picture choice']) {
    assert.ok(forms.includes(label), `question type label present: ${label}`);
  }
  assert.equal(forms.includes("rating: 'Rating scale'"), false);
  assert.ok(format.includes('Picture choice') || forms.includes('Picture choice'));
  const typeLabels = forms.slice(forms.indexOf('const TYPE_LABELS'), forms.indexOf('const TYPE_ICONS'));
  const labelOrder = ["short_text: 'Short answer'", "long_text: 'Paragraph'", "multiple_choice: 'Multiple choice'", "checkboxes: 'Checkboxes'", "dropdown: 'Drop-down'", "file_upload: 'File upload'", "rating: 'Linear scale'", "star_rating: 'Rating'", "multiple_choice_grid: 'Multiple-choice grid'", "checkbox_grid: 'Tick box grid'", "date: 'Date'", "time: 'Time'"];
  for (let i = 1; i < labelOrder.length; i += 1) assert.ok(typeLabels.indexOf(labelOrder[i - 1]) < typeLabels.indexOf(labelOrder[i]), `${labelOrder[i - 1]} precedes ${labelOrder[i]}`);
});

test('Questions canvas supports standalone items, Other, grids, scales, rating, file upload, validation, feedback and theme depth', () => {
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  for (const token of [
    'forms-canvas', 'forms-canvas-flex', 'forms-canvas-column', 'forms-form-head', 'forms-form-title', 'forms-form-desc',
    'forms-qcard', 'forms-qcard-title-row', 'forms-qtype', 'forms-qcard-tools', 'forms-drag-handle', 'forms-qcard-foot',
    'forms-required-switch', 'forms-option-glyph', "t('Add option')", "t('Required')", "t('Duplicate')", "t('Delete')",
    "t('Description')", "t('Go to section based on answer')", 'branchTo', 'branchWhen', 'reorderFormQuestions',
    'forms-add-toolbar', "t('Add question')", "t('Import questions')", "t('Add title and description')", "t('Add image')",
    "t('Add video')", "t('Add section')", 'forms-add-panel', 'forms-add-type', 'importFormQuery', 'importSelectedQuestions',
    'forms-theme-panel', "t('Customize theme')", "t('Theme')", "t('Color')", "t('Theme color')", 'forms-swatches', 'updateTheme',
    'forms-tab-badge', 'forms-bin-banner', "t('Text style')", "t('Background')", "t('Add custom color')", "'Choose image'",
    'forms-theme-font-row', 'forms-theme-custom-color', 'forms-theme-thumb', 'headerImageId', 'backgroundImageId',
    'forms-item-card', 'forms-section-card', 'forms-title-card', 'forms-image-card', 'forms-video-card', "t('Section title')",
    "t('No image selected')", "t('Video link')", "t('Use a YouTube or Vimeo link to embed a video, or a direct video file link.')",
    'forms-item-media', 'forms-video-preview', 'renderDisplayEditor', 'renderDisplayItem', 'forms-display-card',
    'Add "Other"', 'Remove other option', 'allowOther', 'forms-other-option-editor', 'Shuffle option order', 'Unshuffle option order',
    'updateValidation', 'forms-validation-box', "t('Response validation')", "t('Validation type')", "t('Regular expression')",
    "t('Custom error text')", "t('Remove validation')", 'answerErrorMessage', 'invalidAnswerIds',
    'forms-feedback-row', "t('Feedback for correct answers')", "t('Feedback for incorrect answers')", 'updateFeedback',
    'forms-grid-editor', "t('Rows')", "t('Columns')", "t('Add row')", "t('Add column')", "t('Require each row to have one selection')",
    "t('Limit to one response per column')", 'multiple_choice_grid', 'checkbox_grid',
    'forms-star-rating', 'star_rating', 'ratingIcon', "'Heart'", "'Thumbs up'", 'forms-fileupload-editor', 'file_upload',
    "t('Allowed file types')", "t('Maximum number of files')", "t('Maximum file size (MB)')", "t('File uploads use workspace Files storage.')",
    'forms-option-image-btn', 'Add image to option', 'forms-qcard-image-btn', 'Add image to question', 'forms-question-image-editor',
    'forms-picture-choice', 'forms-picture-options', 'forms-rating', 'forms-swatches', 'Picture choice',
    'forms-summary-bars', "t('Move up')", "t('Move down')", "t('Add section after')", 'insertFormItemAfter', 'moveFormQuestion',
  ]) assert.ok(forms.includes(token), `WorkspaceForms editor exposes ${token}`);
  const addToolbar = forms.slice(forms.indexOf('className="forms-add-toolbar"'), forms.indexOf('</aside>', forms.indexOf('className="forms-add-toolbar"')));
  for (const label of ['Add question', 'Import questions', 'Add title and description', 'Add image', 'Add video', 'Add section']) {
    assert.ok(addToolbar.includes(`t('${label}')`), `add toolbar exposes ${label}`);
  }
  assert.equal(forms.includes('apps-library-header'), false);
  assert.equal(forms.includes("t('Build')"), false);
});

test('Settings tab covers email modes, response copy, editing, progress, shuffle, summary, autosave, closing and quiz review', () => {
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  for (const token of [
    "t('Make this a quiz')", "t('Release grades')", "t('Immediately after each submission')", "t('Later, after manual review')",
    "t('Missed questions')", "t('Correct answers')", "t('Point values')", "t('Default question point value')",
    "t('Collect email addresses')", "'Do not collect'", "'Verified'", "'Responder input'",
    "t('Send responders a copy of their responses')", "'Off'", "'When requested'", "'Always'",
    "t('Allow response editing')", "t('Limit to 1 response')", "t('Accepting responses')", "t('Close form on')", "t('Response limit')",
    "t('Custom closed message')", "t('Response notification emails are not sent by Visionary.')", "t('Show progress bar')",
    "t('Shuffle question order')", "t('Confirmation message')", "t('Show link to submit another response')",
    "t('View results summary')", "t('Disable auto-save for all respondents')",
    "t('Respondents will lose their progress if their browser is closed or refreshed')", "t('Presentation')",
    "t('Edit')", "t('Save')", "t('Cancel')", 'toggleQuiz', 'releaseFeedback', 'collectEmail', 'allowMultiple', 'quizMode',
    'collectEmailMode', 'sendResponseCopy', 'allowResponseEditing', 'showProgressBar', 'shuffleQuestions', 'showSubmitAnother',
    'showResultsSummary', 'disableAutosave', 'closeDate', 'responseLimit', 'closedMessage', 'formClosedState', 'normalizeFormSettings',
    'update({ acceptingResponses: event.target.checked })', 'forms-setting-select', 'forms-setting-textarea',
  ]) assert.ok(forms.includes(token), `WorkspaceForms settings exposes ${token}`);
  for (const removed of [
    'Form settings', 'Theme and response options', 'Welcome screen', 'Welcome title', 'Welcome description', 'Start button label',
    'Allow multiple submissions', 'Show score after submission', 'Accent color', 'Cards', 'Plain', 'themeOpen] = useState(true)',
    'forms-question-index', 'Section description', 'welcomeContent', 'confirmationTitle',
  ]) assert.equal(forms.includes(removed), false, `non-Google editor control removed: ${removed}`);
  assert.doesNotMatch(forms, /className="forms-theme-panel"[^>]*hidden/);
});

test('Respondent view renders all question types, Other, grids, uploads, validation, progress, editing and closing', () => {
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  for (const token of [
    'FormRespondent', 'forms-respondent-column', 'forms-respondent-head', 'forms-rqcard', 'forms-rq-title', 'forms-rq-required',
    'forms-rq-options', 'forms-rq-actions', 'forms-submit-btn', 'forms-clear-btn', 'forms-closed-card', 'forms-thanks-card',
    "t('Submit')", "t('Clear form')", "t('Your answer')", "t('Choose')", "t('Your response has been recorded.')",
    "t('Submit another response')", "t('This is a required question')", "t('This form is no longer accepting responses.')",
    "t('Score: {score}'", "t('Question {number}'", "t('Anonymous')", 'visibleQuestions', 'branchTo', 'missingRequiredIds',
    'invalidAnswerIds', 'buildResponsePayload', 'client.submitForm', 'myFormResponse', 'forms-rating', 'forms-picture-choice',
    'forms-grid', 'forms-grid-wrap', 'multiple_choice_grid', 'checkbox_grid', 'forms-star-rating', 'forms-upload',
    'handleFileUpload', 'filesClient.upload(', 'fileMatchesTypes', 'acceptForFileTypes', 'forms-upload-list', 'forms-other-option',
    'setOtherText', 'toggleGridCheckbox', 'limitOnePerColumn', 'forms-display-card', 'forms-title-card', 'forms-image-card',
    'forms-video-card', 'videoEmbedInfo', 'forms-video-frame', 'safeExternalVideoUrl', 'forms-email-field',
    "t('Email')", "t('Your email address')", "t('Email me a copy of my responses')", 'sendResponseCopy',
    'forms-progress', 'forms-progress-bar', "t('Form progress')", "t('Page {current} of {total}',", 'formProgress',
    "t('Edit your response')", 'allowResponseEditing', 'editingResponse', 'editResponse', 'disableAutosave',
    'readFormDraft', 'cacheFormDraft', 'clearFormDraft',
    'orderedQuestionsForRespondent', 'optionsForRespondent', 'forms-feedback-list', "t('Results summary')",
    'settings.showResultsSummary', 'summaryQuery', 'formClosedState', 'closedState.message', 'themeCssVars', 'themeCssVars(theme)',
    'forms-respondent-banner', 'forms-respondent-bg', 'normalizeFormSettings',
  ]) assert.ok(forms.includes(token), `WorkspaceForms respondent exposes ${token}`);
  assert.ok(forms.includes("row.respondentEmail || t('Anonymous')"));
  assert.ok(forms.includes('fill-title-${q.id}'), 'question title and answer control use distinct element ids');
  assert.ok(forms.includes('key="forms-next"') && forms.includes('key="forms-submit"'), 'next/submit buttons replace their DOM node when switching page state');
  assert.ok(forms.includes('answers: submitResult.answers || mySubmitted?.answers || answers'), 'confirmation keeps answers for response editing');
  assert.ok(forms.includes("forms-title-card"), 'standalone title/description card gets its Google class');
  const respondent = forms.slice(forms.indexOf('function FormRespondent'), forms.indexOf('export default function WorkspaceForms'));
  for (const removed of ['Required chip', 'forms-required-chip', 'forms-welcome', 'Will appear', 'Feedback will appear',
    'Email collection is off', 'Submit response', 'Please answer all required questions.', 'forms-fill-toolbar']) {
    assert.equal(respondent.includes(removed), false, `respondent view removed non-Google extra: ${removed}`);
  }
  assert.equal(respondent.includes("t('Submit response')"), false);
  assert.ok(forms.indexOf('if (previewMode || fillMode || !canManage) return <FormRespondent') > forms.indexOf('function FormEditor'));
  assert.ok(forms.includes('const previewMode = preview && canManage;'));
  assert.ok(forms.includes('const fillMode = fill && !preview;'));
  assert.ok(forms.includes('forms-respondent') && !forms.includes('tab === \'fill\''));
});

test('Responses tab adds real charts, summaries, review, deletion, Sheets link and honest notifications', () => {
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  for (const token of [
    'forms-responses', 'forms-responses-head', 'forms-responses-actions', 'forms-response-tabs', 'forms-response-summary',
    'forms-summary-grid', 'forms-summary-card', 'forms-summary-card-head', 'forms-summary-bars', 'forms-bar-track',
    'forms-question-responses', 'forms-individual', 'forms-individual-nav', 'forms-response-card', 'forms-response-card-head',
    'forms-answer-index', 'forms-response-text-list', 'forms-grid-summary', 'forms-pie-wrap', 'forms-pie', 'forms-pie-legend',
    'forms-chart-toggle', 'forms-review-box', 'forms-released-badge', 'forms-honest-note',
    "t('Summary')", "t('Question')", "t('Individual')", "t('Previous')", "t('Next')", "t('Response {number}',",
    "t('Response views')", "t('Download responses (.csv)')", "t('Average score')", "t('{count} answered',", "t('Average')",
    "t('No responses yet')", "'1 response'", "'{count} responses'", 'summaryCountRows', 'formatAnswerForQuestion',
    'formatWhen', 'formResponseOverview', 'exportCsv', 'client.formCsv', 'downloadBlob', 'responsesQuery.refetch()',
    'responseSummaries', 'questionSummaries', 'renderSummaryCard', 'pieChartGradient', "t('Bar chart')", "t('Pie chart')",
    "t('Chart type')", "t('Response chart')", 'forms-chart-toggle',
    "t('Link to Sheets')", "t('Linking…')", "t('View spreadsheet')", "t('Unlink spreadsheet')", 'linkToSheets', 'unlinkSheet',
    'buildResponseSheet', "client.appCreate('sheets'", 'client.save(current.linkedSheetId', 'linkedSheetId', 'sheetSyncRef', 'mergeResponseSheet', 'sheetSyncCapable',
    "t('Email notifications are not sent by Visionary.')", 'canDeleteResponse', 'canDeleteAllResponses', 'canUpdateResponse',
    'client.deleteFormResponse', 'client.deleteAllFormResponses', 'client.updateFormResponse', "t('Delete response')",
    "t('Delete response?')", "t('Delete all responses')", "t('Delete all responses?')", "t('Save score')", "t('Release grade')",
    "t('Score saved.')", "t('Grade released.')", "t('Grade released')", "t('Manual review requires the response review backend.')",
    'forms-confirm-dialog', 'formatAnswerForQuestion',
  ]) assert.ok(forms.includes(token), `WorkspaceForms responses exposes ${token}`);
  const responses = forms.slice(forms.indexOf("{tab === 'responses' && <div className=\"forms-responses\">"), forms.indexOf("{tab === 'settings' && <div className=\"forms-settings-page\">"));
  assert.ok(responses.includes("hasResponses && <button type=\"button\" role=\"tab\""));
  assert.ok(forms.includes("responsesView === 'summary' && !hasResponses ? 'question' : responsesView"));
  for (const removed of ['Export CSV', 'Refresh', 'Anonymous responses', 'Recent answers', 'forms-response-table', 'forms-stat-card', 'Total responses', 'forms-response-stats']) {
    assert.equal(responses.includes(removed), false, `responses removed non-Google extra: ${removed}`);
  }
});

test('Forms stylesheet defines the Google surface and remaining-depth component styles', () => {
  const css = read('src/styles/forms-google-material3.css');
  for (const token of [
    '.v-forms-home', '.v-forms-editor', '.v-forms-respondent', '.forms-topbar', '.forms-topbar-search', '.forms-home-band',
    '.forms-gallery-view', '.forms-gallery-grid', '.forms-home-band-actions',
    '.forms-template-strip', '.forms-home-cards', '.forms-home-thumb', '.forms-tabs', '.forms-canvas', '.forms-qcard',
    '.forms-add-toolbar', '.forms-add-panel', '.forms-theme-panel', '.forms-settings-page', '.forms-summary-bars',
    '.forms-response-tabs', '.forms-import-dialog', '.forms-respondent-column', '.forms-rqcard', '.forms-rq-options',
    '.forms-submit-btn', '.forms-clear-btn', '.forms-swatches', 'body:has(.v-forms-home) .workspace-topbar',
    'body:has(.v-forms-editor) .workspace-bottom-nav', '@media (max-width: 900px)', '@media (prefers-reduced-motion: reduce)',
    '@media (forced-colors: active)', '@media print',
    '.forms-bin-banner', '.forms-progress', '.forms-progress-bar', '.forms-star-rating', '.forms-star-choice', '.forms-grid',
    '.forms-grid-wrap', '.forms-upload', '.forms-upload-button', '.forms-display-card', '.forms-video-frame',
    '.forms-item-card', '.forms-section-card', '.forms-grid-editor', '.forms-validation-box', '.forms-fileupload-editor',
    '.forms-theme-font-row', '.forms-pie', '.forms-pie-legend', '.forms-chart-toggle', '.forms-grid-summary',
    '.forms-review-box', '.forms-respondent-bg', '.forms-respondent-banner', '.forms-option-thumb', '.forms-honest-note',
    '.forms-upload-list', '.forms-other-option', '.forms-setting-select', '.forms-confirm-dialog',
  ]) assert.ok(css.includes(token), `Forms stylesheet defines ${token}`);
  assert.equal(/#[a-zA-Z]+\(/.test(css), false, 'no invalid hex-functional CSS values');
  assert.equal(/https?:\/\//.test(css), false, 'no remote assets');
  assert.doesNotMatch(css, /\.forms-response-stats|\.forms-style-toggle\s*\{/);
});

test('Forms stylesheet keeps the measured Google Forms desktop and mobile metrics', () => {
  const css = read('src/styles/forms-google-material3.css');
  for (const metric of [
    '--forms-purple: #5746e3;',
    '--forms-purple-dark: #3a2f97;',
    '--forms-bg-default: #eeedfc;',
    'width: min(100% - 48px, 1140px);',
    'flex: 0 1 720px;',
    'border-radius: 28px;',
    'width: 171px;',
    'height: 128px;',
    'border-top: 10px solid var(--forms-accent, var(--forms-purple));',
    'max-width: 770px;',
    'grid-template-columns: repeat(auto-fill, 210px);',
    'grid-template-columns: repeat(auto-fill, 205px);',
    'padding: 8px 6px;',
    'width: 36px;',
    'width: 180px;',
    'padding: 12px 12px 24px 24px;',
    'grid-template-columns: minmax(0, 1fr) 60px;',
    'min-height: 40px !important;',
  ]) assert.ok(css.includes(metric), `Forms stylesheet keeps Google metric: ${metric}`);
  assert.match(css, /\.forms-editor-topbar \{ height: 64px; min-height: 64px;/);
  assert.match(css, /\.v-forms-editor\.v-forms-editor \.forms-tabs \{[^}]*height: 36px;/);
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*?\.forms-add-toolbar \{[\s\S]*?position: fixed;[\s\S]*?height: 62px;/);
  assert.match(css, /\.forms-respondent-column \{ display: flex; flex-direction: column; gap: 12px; width: min\(100%, 640px\);/);
  assert.match(css, /\.forms-home-band \{ background: #f0f4f9; padding: 0 0 5px; \}/);
});

test('Forms copy is routed through the page translator', () => {
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  const format = read('src/lib/formFormat.js');
  for (const key of [
    'Start a new form', 'Template gallery', 'Recent forms', 'Owned by anyone', 'Owned by me', 'Grid view', 'List view',
    'Sort by name', 'Search', 'More actions', 'Open', 'Share', 'Customize theme', 'Preview', 'Undo', 'Redo',
    'Copy responder link', 'Publish', 'Published', 'Accepting responses', 'Publishing options', 'More options',
    'Download responses (.csv)', 'Questions', 'Responses', 'Settings', 'Add question', 'Import questions', 'Question type',
    'Description', 'Go to section based on answer', 'Add option', 'Required', 'Duplicate', 'Delete', 'Theme', 'Color', 'Theme color',
    'Make this a quiz', 'Release grades', 'Immediately after each submission', 'Later, after manual review', 'Collect email addresses',
    'Limit to 1 response', 'Presentation', 'Confirmation message', 'Your response has been recorded.', 'Edit', 'Save', 'Cancel',
    'Summary', 'Question', 'Individual', 'Previous', 'Next', 'Download responses (.csv)', 'Submit', 'Clear form', 'Your answer',
    'Choose', 'Submit another response', 'This is a required question', 'This form is no longer accepting responses.',
    'No responses yet', 'Print', 'Unpublish form', 'Hide all templates', 'Show all templates', 'General', 'Open in new tab',
    'Assign point values, set answers and automatically provide feedback', 'Manage how responses are collected and protected',
    'Manage how the form and responses are presented', 'Template gallery',
    'This form changed elsewhere. Reload before saving again.', 'Could not save. Your changes remain in this tab.',
    'Could not create form. Try again.', 'Select questions to import from another form.', 'No other forms are available to import from.',
    'This form has no questions to import.', 'Label (optional)', 'Low label (optional)', 'High label (optional)',
    'Publish this form before copying a response link.', 'Add at least one question before publishing.',
    'Organize forms in File', 'A form can contain up to 100 items.',
    // Remaining-depth additions
    'Bin', 'Show bin', 'Back to forms', 'Empty bin', 'Empty bin?', 'Bin is empty', 'Move to bin', 'Move to bin?',
    'Delete forever', 'Delete forever?', 'Restore', 'Rename', 'Make a copy', 'Rename form', 'Form name',
    'Enter a new name for this form.', 'Forms in the bin can be restored.', 'Moved to bin {when}', 'Form renamed.',
    'Form moved to bin.', 'Form restored.', 'Form deleted forever.', 'Bin emptied.', 'Form copied.', 'Action could not be completed.',
    'This permanently deletes the selected forms and their responses. This cannot be undone.', 'You can restore forms from the bin later.',
    'Add title and description', 'Add image', 'Add video', 'Add section', 'Section title', 'Title', 'Section',
    'Image', 'Video', 'Add image to question', 'Change question image', 'Add image to option', 'Change option image',
    'Remove option', 'Remove other option', 'Remove image', 'Choose image', 'Change image', 'Upload image', 'No image selected',
    'Video link', 'Use a YouTube or Vimeo link to embed a video, or a direct video file link.', 'This video cannot be embedded.',
    'Open video', 'No image selected', 'Picture choice', 'Drop-down', 'File upload', 'Linear scale', 'Rating',
    'Multiple-choice grid', 'Tick box grid', 'Time', 'Allowed file types', 'Any file type', 'Documents', 'Spreadsheets',
    'Presentations', 'PDF', 'Images', 'Videos', 'Audio', 'Maximum number of files', 'Maximum file size (MB)',
    'File uploads use workspace Files storage.', 'Response validation', 'Validation type', 'Number', 'Text', 'Length',
    'Regular expression', 'Condition', 'Value', 'Maximum value', 'And', 'Custom error text', 'Remove validation',
    'greater than', 'greater than or equal to', 'less than', 'less than or equal to', 'equal to', 'not equal to',
    'between', 'not between', 'contains', 'does not contain', 'starts with', 'ends with', 'Feedback for correct answers',
    'Feedback for incorrect answers', 'Icon', 'Star', 'Heart', 'Thumbs up', 'Scale', 'Scale start', 'Scale end',
    'Row {number}', 'Column {number}', 'Add row', 'Add column', 'Remove row', 'Remove column', 'Require each row to have one selection',
    'Limit to one response per column', 'Rows', 'Columns', 'Add "Other"', 'Other', 'Shuffle option order', 'Unshuffle option order',
    'Move up', 'Move down', 'Add section after', 'Section: {title}', 'or', 'Question {number}', 'Text style', 'Header',
    'Background', 'White', 'Light grey', 'Light blue', 'Light green', 'Light yellow', 'Light red', 'Light purple',
    'Change image', 'Choose image', 'Remove image', 'Choose background image', 'Change background image', 'Remove background image',
    'Add custom color', 'Current color', 'Brick red', 'Cornflower blue', 'Light blue', 'Cyan', 'Red orange', 'Blue grey', 'Grey',
    'Do not collect', 'Verified', 'Responder input', 'Off', 'When requested', 'Always', 'Send responders a copy of their responses',
    'Allow response editing', 'Close form on', 'Response limit', 'Custom closed message', 'Response notification emails are not sent by Visionary.',
    'Show progress bar', 'Shuffle question order', 'Show link to submit another response', 'View results summary',
    'Disable auto-save for all respondents', 'Respondents will lose their progress if their browser is closed or refreshed',
    'Missed questions', 'Correct answers', 'Point values', 'Default question point value', 'Respondents can see',
    'Responders can submit responses while this is on.', 'Publish this form before accepting responses.',
    'Email', 'Your email address', 'Email me a copy of my responses', 'Enter a valid email address.', 'Form progress',
    'Page {current} of {total}', 'Back', '{answered} of {total} answered', 'Other', 'Uploading…', 'Add files',
    'Maximum {count} file(s), up to {size} MB each.', 'This file type is not allowed.', 'You can upload up to {count} files.',
    'Too many files.', 'Upload valid files.',
    'File is larger than {size} MB.', 'File upload failed. Files storage may be unavailable.', 'Remove file',
    'Choose an image file.', 'Uploading image…', 'Image uploaded', 'Image could not be uploaded.', 'Image unavailable', 'Loading…',
    'Enter a valid number.', 'Check the number range.', 'Check the answer length.', 'Check the answer text.',
    'Check the answer format.', 'Choose a rating.', 'Choose a rating on the scale.', 'Enter a valid time.',
    'Choose one of the options.', 'Choose valid options.', 'Choose one option in each row.', 'Check the answer.',
    'Edit your response', 'Results summary', 'Correct', 'Incorrect', 'Response could not be submitted.',
    'Link to Sheets', 'Linking…', 'View spreadsheet', 'Unlink spreadsheet', 'Responses linked to Sheets.',
    'Could not link to Sheets.', 'Spreadsheet unlinked.', 'Email notifications are not sent by Visionary.',
    'Delete response', 'Delete response?', 'Delete all responses', 'Delete all responses?', 'Response deleted.',
    'All responses deleted.', 'This action cannot be undone.', 'Score saved.', 'Grade released.', 'Grade released',
    'Save score', 'Release grade', 'Manual review requires the response review backend.', 'Score', 'Average',
    'Bar chart', 'Pie chart', 'Chart type', 'Response chart', 'More options for responses',
    'Workspace response link copied.', 'Response link copied.', 'Copy responder link', 'Responder link',
    'Select and copy the link below.',
    'Response links require responders to sign in with a Visionary account. Anonymous public links are not available.',
    'Linked spreadsheet is unavailable', 'Sync now', 'Syncing…', 'Spreadsheet synced.', 'Could not sync spreadsheet.',
    'Sync responses to the linked spreadsheet now.', 'Sync responses with this legacy workspace connection.',
    'You do not have access to this file.', 'Files storage is unavailable. Try again later.',
    'This file is no longer available.', 'File could not be opened.', 'File', 'Download {name}',
    'Send to Chat', 'Share this form in a Chat conversation.', 'Conversations could not be loaded.',
    'No conversations yet. Start one in Chat.', 'Conversation', 'Choose a conversation', 'Message (optional)',
    'Add a note', 'Send', 'Form sent to Chat.', 'Could not send to Chat.', '{title}: {url}', 'Untitled form',
    'Close', 'Save', 'Cancel', 'Back to list', 'Form unavailable', 'Try again', 'View', 'Owner', 'Recent',
  ]) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const literalKey = forms.includes(`'${key}'`) || format.includes(`'${key}'`);
    assert.ok(new RegExp(`t\\('${escaped}'`).test(forms) || literalKey, `${key} is translated through t() or present as a dynamic label key`);
  }
});

test('phone toolbars preserve author actions and a keyboard-accessible publishing label', () => {
  const source = read('src/pages/dashboard/WorkspaceForms.jsx');
  const styles = read('src/styles/connect-workspace.css');
  const compact = source.split('forms-editor-more')[1].split('</PopoverMenu>')[0];
  for (const action of ['Share', 'Preview', 'Redo']) {
    const item = compact.split('\n').find(row => row.includes("t('" + action + "')"));
    assert.ok(item?.includes('forms-compact-action') && item.includes('role="menuitem"'), action);
  }
  for (const label of ['Publish', 'Published']) assert.ok(source.includes("aria-label={t('" + label + "')}"));
  assert.match(compact, /canShare &&/);
  assert.ok(source.includes('trigger.current?.focus()'));
  assert.ok(source.includes("'Home', 'End', 'ArrowDown', 'ArrowUp'"));
  assert.match(styles, /min-width: 641px[^}]*forms-compact-action[^}]*display: none/);
  assert.match(styles, /forms-editor-topbar .forms-menu-panel[^}]*overflow-y: auto/);
});
