// Pure Forms helpers: question item defaults, type conversion, standalone items, sections,
// scales/rating, grids, validation, settings, themes, publishing, response summaries/charts,
// CSV/Sheets workbook shaping, shuffling and progress. Legacy welcome helpers stay exported.

export const GOOGLE_QUESTION_TYPES = [
  'short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'file_upload',
  'rating', 'star_rating', 'multiple_choice_grid', 'checkbox_grid', 'date', 'time',
];
export const LEGACY_FORM_TYPES = ['number', 'picture_choice'];
export const DISPLAY_ITEM_TYPES = ['title_description', 'image', 'video', 'section'];
export const QUESTION_FORM_TYPES = [...GOOGLE_QUESTION_TYPES, ...LEGACY_FORM_TYPES];
export const FORM_TYPES = [...QUESTION_FORM_TYPES, ...DISPLAY_ITEM_TYPES];
export const QUESTION_TYPES_WITH_OPTIONS = ['multiple_choice', 'checkboxes', 'dropdown', 'picture_choice'];
export const OPTION_IMAGE_TYPES = ['multiple_choice', 'checkboxes', 'picture_choice'];
export const GRID_FORM_TYPES = ['multiple_choice_grid', 'checkbox_grid'];
export const GRADED_FORM_TYPES = ['multiple_choice', 'dropdown', 'short_text', 'number', 'checkboxes'];
export const BRANCHABLE_FORM_TYPES = ['multiple_choice', 'dropdown'];
export const GROUPED_FORM_TYPES = [
  'multiple_choice', 'checkboxes', 'dropdown', 'picture_choice', 'rating', 'star_rating',
  'multiple_choice_grid', 'checkbox_grid',
];
export const VALIDATION_TYPES = ['number', 'text', 'length', 'regex'];
export const NUMBER_OPERATORS = ['greater_than', 'greater_than_or_equal', 'less_than', 'less_than_or_equal', 'equal_to', 'not_equal_to', 'between', 'not_between'];
export const TEXT_OPERATORS = ['contains', 'does_not_contain', 'starts_with', 'ends_with'];
export const RATING_ICONS = ['star', 'heart', 'thumbs_up'];
export const EMAIL_MODES = ['none', 'verified', 'input'];
export const RESPONSE_COPY_MODES = ['off', 'when_requested', 'always'];
export const FORM_MAX_QUESTIONS = 100;
export const FORM_MAX_OPTIONS = 100;
export const DEFAULT_FORM_ACCENT = '#0071e3';
export const FORM_ACCENTS = [
  '#0071e3', '#673ab7', '#3f51b5', '#009688', '#4caf50', '#ff9800', '#f44336', '#e91e63',
  '#db4437', '#4285f4', '#03a9f4', '#00bcd4', '#ff5722', '#607d8b', '#9e9e9e', '#5746e3',
];
export const FORM_FONTS = ['Roboto', 'Open Sans', 'Georgia', 'Arial', 'Verdana', 'Trebuchet MS', 'Courier New'];
export const FORM_FONT_SIZES = {
  header: [20, 24, 28, 32],
  question: [10, 12, 14, 16],
  body: [9, 11, 13, 14],
};
export const FORM_BACKGROUNDS = [
  { color: '#ffffff', label: 'White' },
  { color: '#f6f6f6', label: 'Light grey' },
  { color: '#eef2f9', label: 'Light blue' },
  { color: '#e6f4ea', label: 'Light green' },
  { color: '#fef7e0', label: 'Light yellow' },
  { color: '#fce8e6', label: 'Light red' },
  { color: '#eeedfc', label: 'Light purple' },
];
export const FORM_TEMPLATES = [
  { id: 'blank', label: 'Blank form' },
  { id: 'event-feedback', label: 'Event Feedback' },
  { id: 'order-form', label: 'Order Form' },
  { id: 'job-application', label: 'Job Application' },
  { id: 'time-off-request', label: 'Time Off Request' },
  { id: 'work-request', label: 'Work Request' },
];
export const FORM_GALLERY_TEMPLATES = [
  ...FORM_TEMPLATES,
  { id: 'course-evaluation', label: 'Course Evaluation' },
  { id: 'customer-feedback', label: 'Customer Feedback' },
  { id: 'contact-information', label: 'Contact Information' },
  { id: 'event-registration', label: 'Event Registration' },
  { id: 'exit-ticket', label: 'Exit Ticket' },
  { id: 'customer-satisfaction', label: 'Customer Satisfaction Survey' },
  { id: 'employee-feedback', label: 'Employee Feedback Survey' },
  { id: 'sign-up-sheet', label: 'Sign-up Sheet' },
  { id: 'event-rsvp', label: 'RSVP' },
  { id: 'team-check-in', label: 'Team Check-in' },
];
export const RATING_SCALES = [
  { key: '1-5', min: 1, max: 5 },
  { key: '1-10', min: 1, max: 10 },
  { key: '0-10', min: 0, max: 10 },
  { key: '0-5', min: 0, max: 5 },
];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const UUID = /^[a-f0-9-]{36}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function newQuestionId() {
  return globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `q-${Math.random().toString(36).slice(2)}`;
}

export function isFormType(type) { return FORM_TYPES.includes(type); }
export function isAnswerableType(type) { return !DISPLAY_ITEM_TYPES.includes(type); }
export function isDisplayItem(type) { return DISPLAY_ITEM_TYPES.includes(type); }
export function questionTypeHasOptions(type) { return QUESTION_TYPES_WITH_OPTIONS.includes(type); }
export function questionTypeSupportsImages(type) { return OPTION_IMAGE_TYPES.includes(type); }
export function questionTypeIsGrid(type) { return GRID_FORM_TYPES.includes(type); }
export function questionTypeSupportsGrading(type) { return GRADED_FORM_TYPES.includes(type); }
export function questionTypeSupportsBranching(type) { return BRANCHABLE_FORM_TYPES.includes(type); }
export function questionTypeIsGrouped(type) { return GROUPED_FORM_TYPES.includes(type); }
export function isHelpTextItem(type) { return DISPLAY_ITEM_TYPES.includes(type); }

function cleanHex(value, fallback) {
  return typeof value === 'string' && HEX_COLOR.test(value) ? value.toLowerCase() : fallback;
}
function validFont(value, fallback = 'Roboto') {
  return FORM_FONTS.includes(value) ? value : fallback;
}
function validSize(group, value, fallback) {
  const allowed = FORM_FONT_SIZES[group];
  return allowed.includes(value) ? value : fallback;
}
function validEmailMode(value) { return EMAIL_MODES.includes(value) ? value : null; }
function validCopyMode(value) { return RESPONSE_COPY_MODES.includes(value) ? value : null; }

export function normalizeFormTheme(theme) {
  const accent = cleanHex(theme?.accent, DEFAULT_FORM_ACCENT);
  const style = theme?.style === 'plain' ? 'plain' : 'card';
  const background = cleanHex(theme?.background, '#eeedfc');
  return {
    accent,
    style,
    fontHeader: validFont(theme?.fontHeader, 'Roboto'),
    fontQuestion: validFont(theme?.fontQuestion, 'Roboto'),
    fontBody: validFont(theme?.fontBody, 'Roboto'),
    headerSize: validSize('header', theme?.headerSize, 24),
    questionSize: validSize('question', theme?.questionSize, 12),
    bodySize: validSize('body', theme?.bodySize, 11),
    background,
    headerImageId: typeof theme?.headerImageId === 'string' && UUID.test(theme.headerImageId) ? theme.headerImageId : null,
    backgroundImageId: typeof theme?.backgroundImageId === 'string' && UUID.test(theme.backgroundImageId) ? theme.backgroundImageId : null,
  };
}

export function themeFontStack(name) {
  const font = validFont(name, 'Roboto');
  if (font === 'Roboto') return "'Roboto', 'Segoe UI', Arial, sans-serif";
  if (font === 'Georgia' || font === 'Courier New') return `'${font}', serif`;
  return `'${font}', Arial, sans-serif`;
}

export function themeCssVars(theme) {
  const normalized = normalizeFormTheme(theme);
  return {
    '--forms-accent': normalized.accent,
    '--forms-bg-color': normalized.background,
    '--forms-font-header': themeFontStack(normalized.fontHeader),
    '--forms-font-question': themeFontStack(normalized.fontQuestion),
    '--forms-font-body': themeFontStack(normalized.fontBody),
    '--forms-header-size': `${normalized.headerSize}pt`,
    '--forms-question-size': `${normalized.questionSize}pt`,
    '--forms-body-size': `${normalized.bodySize}pt`,
  };
}

export function createBlankForm(name, overrides = {}) {
  const hasMode = Object.prototype.hasOwnProperty.call(overrides, 'collectEmailMode') && validEmailMode(overrides.collectEmailMode);
  const hasLegacyEmail = Object.prototype.hasOwnProperty.call(overrides, 'collectEmail') && typeof overrides.collectEmail === 'boolean';
  const requestedMode = hasMode ? overrides.collectEmailMode : hasLegacyEmail ? (overrides.collectEmail ? 'verified' : 'none') : 'verified';
  const base = {
    title: name, description: '', published: false, acceptingResponses: true, allowMultiple: false, collectEmail: requestedMode !== 'none',
    collectEmailMode: requestedMode, sendResponseCopy: 'off', allowResponseEditing: false,
    showProgressBar: false, shuffleQuestions: false, showSubmitAnother: true, showResultsSummary: false,
    disableAutosave: false, closeDate: '', responseLimit: 0, closedMessage: '', linkedSheetId: '',
    releaseFeedback: false, quiz: false, showMissedQuestions: true, showCorrectAnswers: true, showPointValues: true,
    defaultPoints: 1,
    theme: { accent: '#5746e3', style: 'card', background: '#eeedfc' },
    welcomeTitle: '', welcomeDescription: '', buttonLabel: '',
    confirmationTitle: '', confirmationMessage: '',
    questions: [],
    ...overrides,
  };
  const mode = validEmailMode(base.collectEmailMode) || requestedMode;
  base.collectEmailMode = mode;
  base.collectEmail = mode !== 'none';
  base.sendResponseCopy = validCopyMode(base.sendResponseCopy) || 'off';
  base.theme = normalizeFormTheme(base.theme);
  base.acceptingResponses = base.acceptingResponses !== false;
  base.allowResponseEditing = base.allowResponseEditing === true;
  base.showProgressBar = base.showProgressBar === true;
  base.shuffleQuestions = base.shuffleQuestions === true;
  base.showSubmitAnother = base.showSubmitAnother !== false;
  base.showResultsSummary = base.showResultsSummary === true;
  base.disableAutosave = base.disableAutosave === true;
  base.showMissedQuestions = base.showMissedQuestions !== false;
  base.showCorrectAnswers = base.showCorrectAnswers !== false;
  base.showPointValues = base.showPointValues !== false;
  base.closeDate = typeof base.closeDate === 'string' ? base.closeDate : '';
  base.responseLimit = Number.isInteger(base.responseLimit) && base.responseLimit > 0 ? base.responseLimit : 0;
  base.closedMessage = typeof base.closedMessage === 'string' ? base.closedMessage : '';
  base.linkedSheetId = typeof base.linkedSheetId === 'string' && UUID.test(base.linkedSheetId) ? base.linkedSheetId : '';
  base.defaultPoints = Number.isFinite(Number(base.defaultPoints)) ? Math.max(0, Number(base.defaultPoints)) : 1;
  base.questions = Array.isArray(base.questions) ? base.questions : [];
  return base;
}

export function normalizeFormContent(raw, fallbackName = 'Untitled form') {
  const source = raw && typeof raw === 'object' ? raw : {};
  return createBlankForm(source.title || fallbackName, {
    ...source,
    theme: normalizeFormTheme(source.theme),
    questions: Array.isArray(source.questions) ? source.questions : [],
  });
}

export function normalizeFileUpload(value) {
  const source = value && typeof value === 'object' ? value : {};
  const allowedTypes = Array.isArray(source.allowedTypes)
    ? source.allowedTypes.filter(type => ['any', 'document', 'spreadsheet', 'presentation', 'pdf', 'image', 'video', 'audio'].includes(type))
    : [];
  const maxFiles = [1, 3, 5, 10].includes(source.maxFiles) ? source.maxFiles : 1;
  const maxSizeMb = Number.isFinite(Number(source.maxSizeMb)) ? Math.min(100, Math.max(1, Math.round(Number(source.maxSizeMb)))) : 10;
  return { allowedTypes: allowedTypes.length ? allowedTypes : ['any'], maxFiles, maxSizeMb };
}

export function normalizeGridFlags(question = {}) {
  return {
    requireOnePerRow: question.requireOnePerRow === true,
    limitOnePerColumn: question.limitOnePerColumn === true,
  };
}

export function createFormQuestion(type = 'multiple_choice', options = {}) {
  const id = newQuestionId();
  const base = { id, type, title: '', description: '', required: false, imageItemId: null, ...options };
  if (DISPLAY_ITEM_TYPES.includes(type)) {
    const display = { id, type, title: '', description: '' };
    if (type === 'image') display.imageItemId = null;
    if (type === 'video') display.videoUrl = '';
    return display;
  }
  if (type === 'multiple_choice' || type === 'dropdown') {
    return {
      ...base, options: ['Option 1', 'Option 2'], allowOther: false, shuffleOptions: false,
      optionImages: type === 'multiple_choice' ? [null, null] : undefined,
      correct: '', points: typeof options.points === 'number' ? options.points : 1, validation: null,
      feedback: { correct: '', incorrect: '' },
    };
  }
  if (type === 'checkboxes') {
    return {
      ...base, options: ['Option 1', 'Option 2'], allowOther: false, shuffleOptions: false,
      optionImages: [null, null], correct: [], points: typeof options.points === 'number' ? options.points : 1,
      feedback: { correct: '', incorrect: '' },
    };
  }
  if (type === 'picture_choice') {
    return { ...base, options: ['Option 1', 'Option 2'], optionImages: [null, null], allowOther: false, shuffleOptions: false };
  }
  if (type === 'rating') return { ...base, scaleMin: 1, scaleMax: 5, lowLabel: '', highLabel: '' };
  if (type === 'star_rating') return { ...base, ratingIcon: 'star', scaleMax: 5, lowLabel: '', highLabel: '' };
  if (type === 'multiple_choice_grid' || type === 'checkbox_grid') {
    return {
      ...base, rows: ['Row 1', 'Row 2'], columns: ['Column 1', 'Column 2'],
      requireOnePerRow: false, limitOnePerColumn: false, shuffleOptions: false,
    };
  }
  if (type === 'file_upload') return { ...base, fileUpload: normalizeFileUpload(null), validation: null };
  if (type === 'number') return { ...base, correct: null, points: typeof options.points === 'number' ? options.points : 1, validation: null, feedback: { correct: '', incorrect: '' } };
  if (type === 'short_text') {
    return { ...base, correct: '', points: typeof options.points === 'number' ? options.points : 1, validation: null, feedback: { correct: '', incorrect: '' } };
  }
  if (type === 'long_text') return { ...base, validation: null };
  return { ...base, validation: null };
}

function templateQuestion(type, title, patch = {}) {
  return { ...createFormQuestion(type), title, ...patch };
}

// Real starter content for the Google Forms home strip and template gallery. Every
// question uses only the broadly deployed contract types (no file upload/grid/rating
// dependency) so creation works against older and current workspace APIs alike.
export function createFormTemplate(id, name = 'Untitled form') {
  const base = (overrides = {}) => createBlankForm(name, {
    theme: { accent: '#673ab7', style: 'card', background: '#eeedfc' }, allowMultiple: true, collectEmail: false, ...overrides,
  });
  if (id === 'blank') {
    return createBlankForm(name, {
      theme: { accent: '#5746e3', style: 'card', background: '#eeedfc' }, allowMultiple: true, collectEmail: false,
    });
  }
  if (id === 'event-feedback') {
    return base({
      description: 'Tell us what you thought of the event.',
      collectEmail: false,
      questions: [
        templateQuestion('short_text', 'Your name', { required: false }),
        templateQuestion('multiple_choice', 'How would you rate the event overall?', { required: true, options: ['Excellent', 'Good', 'Average', 'Poor'] }),
        templateQuestion('multiple_choice', 'Which session did you find most valuable?', { required: true, options: ['Keynote', 'Workshop', 'Panel discussion', 'Networking'] }),
        templateQuestion('long_text', 'What could we improve for next time?', { required: false }),
      ],
    });
  }
  if (id === 'order-form') {
    return base({
      description: 'Place an order and we will follow up with confirmation details.',
      questions: [
        templateQuestion('short_text', 'Full name', { required: true }),
        templateQuestion('short_text', 'Email address', { required: true }),
        templateQuestion('dropdown', 'Product', { required: true, options: ['Product A', 'Product B', 'Product C'] }),
        templateQuestion('number', 'Quantity', { required: true }),
        templateQuestion('long_text', 'Shipping address', { required: true }),
      ],
    });
  }
  if (id === 'job-application') {
    return base({
      description: 'Apply for a role on our team.',
      questions: [
        templateQuestion('short_text', 'Full name', { required: true }),
        templateQuestion('short_text', 'Email address', { required: true }),
        templateQuestion('dropdown', 'Position', { required: true, options: ['Design', 'Engineering', 'Operations', 'Sales'] }),
        templateQuestion('date', 'Available start date', { required: false }),
        templateQuestion('long_text', 'Why are you interested in this role?', { required: true }),
      ],
    });
  }
  if (id === 'time-off-request') {
    return base({
      description: 'Request time away from work.',
      questions: [
        templateQuestion('short_text', 'Employee name', { required: true }),
        templateQuestion('dropdown', 'Leave type', { required: true, options: ['Annual leave', 'Sick leave', 'Personal leave', 'Unpaid leave'] }),
        templateQuestion('date', 'First day of leave', { required: true }),
        templateQuestion('date', 'Last day of leave', { required: true }),
        templateQuestion('long_text', 'Reason (optional)', { required: false }),
      ],
    });
  }
  if (id === 'work-request') {
    return base({
      description: 'Tell us what you need and we will route the request.',
      questions: [
        templateQuestion('short_text', 'Your name', { required: true }),
        templateQuestion('short_text', 'Department', { required: false }),
        templateQuestion('dropdown', 'Request type', { required: true, options: ['New equipment', 'Software access', 'Facilities repair', 'Other'] }),
        templateQuestion('long_text', 'Describe the work you need', { required: true }),
      ],
    });
  }
  if (id === 'course-evaluation') {
    return base({
      description: 'Help improve the course.',
      collectEmail: false,
      questions: [
        templateQuestion('multiple_choice', 'How would you rate this course overall?', { required: true, options: ['Excellent', 'Good', 'Average', 'Poor'] }),
        templateQuestion('multiple_choice', 'Which activity helped you learn most?', { required: false, options: ['Lecture', 'Lab', 'Group task', 'Reading'] }),
        templateQuestion('long_text', 'What should we revisit next week?', { required: false }),
      ],
    });
  }
  if (id === 'customer-feedback') {
    return base({
      description: 'Tell us about your experience.',
      collectEmail: false,
      questions: [
        templateQuestion('short_text', 'Your name', { required: false }),
        templateQuestion('multiple_choice', 'How satisfied are you with our service?', { required: true, options: ['Very satisfied', 'Satisfied', 'Neutral', 'Dissatisfied'] }),
        templateQuestion('long_text', 'What could we do better?', { required: false }),
      ],
    });
  }
  if (id === 'contact-information') {
    return base({
      description: 'Share your contact details.',
      questions: [
        templateQuestion('short_text', 'Name', { required: true }),
        templateQuestion('short_text', 'Email', { required: true }),
        templateQuestion('short_text', 'Phone', { required: false }),
        templateQuestion('long_text', 'Address', { required: false }),
      ],
    });
  }
  if (id === 'event-registration') {
    return base({
      description: 'Register for the event.',
      questions: [
        templateQuestion('short_text', 'Full name', { required: true }),
        templateQuestion('short_text', 'Email address', { required: true }),
        templateQuestion('dropdown', 'Ticket type', { required: true, options: ['General admission', 'Student', 'Speaker', 'Volunteer'] }),
        templateQuestion('date', 'Date you will attend', { required: true }),
      ],
    });
  }
  if (id === 'exit-ticket') {
    return base({
      description: 'Quick check for understanding at the end of class.',
      collectEmail: false,
      questions: [
        templateQuestion('short_text', 'Your name', { required: true }),
        templateQuestion('long_text', 'What is one thing you learned today?', { required: true }),
        templateQuestion('dropdown', 'How confident do you feel about today’s topic?', { required: true, options: ['Very confident', 'Confident', 'Still practicing', 'Need more help'] }),
        templateQuestion('long_text', 'What question do you still have?', { required: false }),
      ],
    });
  }
  if (id === 'customer-satisfaction') {
    return base({
      description: 'Measure how happy customers are with your product and support.',
      questions: [
        templateQuestion('multiple_choice', 'How satisfied are you overall?', { required: true, options: ['Very satisfied', 'Satisfied', 'Neutral', 'Dissatisfied', 'Very dissatisfied'] }),
        templateQuestion('multiple_choice', 'How easy was it to get started?', { required: true, options: ['Very easy', 'Easy', 'Difficult', 'Very difficult'] }),
        templateQuestion('long_text', 'What did you like most?', { required: false }),
        templateQuestion('long_text', 'What should we improve?', { required: false }),
      ],
    });
  }
  if (id === 'employee-feedback') {
    return base({
      description: 'Collect honest input from the team.',
      collectEmail: false,
      questions: [
        templateQuestion('multiple_choice', 'How supported do you feel at work?', { required: true, options: ['Very supported', 'Supported', 'Neutral', 'Not supported'] }),
        templateQuestion('multiple_choice', 'Which area should we prioritise next quarter?', { required: true, options: ['Tools and equipment', 'Training', 'Team communication', 'Workload'] }),
        templateQuestion('long_text', 'What is one thing we should keep doing?', { required: false }),
        templateQuestion('long_text', 'What is one thing we should change?', { required: false }),
      ],
    });
  }
  if (id === 'sign-up-sheet') {
    return base({
      description: 'Collect names and shift preferences for an upcoming activity.',
      questions: [
        templateQuestion('short_text', 'Full name', { required: true }),
        templateQuestion('short_text', 'Email address', { required: true }),
        templateQuestion('checkboxes', 'Which shifts can you work?', { required: true, options: ['Morning', 'Afternoon', 'Evening'] }),
        templateQuestion('long_text', 'Notes for the organiser', { required: false }),
      ],
    });
  }
  if (id === 'event-rsvp') {
    return base({
      description: 'Let us know if you can join.',
      allowMultiple: true,
      collectEmail: false,
      questions: [
        templateQuestion('short_text', 'Your name', { required: true }),
        templateQuestion('multiple_choice', 'Will you attend?', { required: true, options: ['Yes', 'No', 'Maybe'] }),
        templateQuestion('number', 'Number of guests', { required: false, correct: null }),
        templateQuestion('long_text', 'Dietary requirements', { required: false }),
      ],
    });
  }
  if (id === 'team-check-in') {
    return base({
      description: 'A quick weekly pulse check for the team.',
      collectEmail: false,
      questions: [
        templateQuestion('short_text', 'Your name', { required: false }),
        templateQuestion('multiple_choice', 'How is your workload this week?', { required: true, options: ['Light', 'Balanced', 'Heavy', 'Overloaded'] }),
        templateQuestion('multiple_choice', 'What support would help most?', { required: false, options: ['Prioritisation', 'More time', 'Pairing', 'No blockers'] }),
        templateQuestion('long_text', 'Anything else the team should know?', { required: false }),
      ],
    });
  }
  return base();
}

function validScale(source, type) {
  if (type === 'rating') {
    const minRaw = source?.scaleMin;
    const min = minRaw === 0 ? 0 : (Number.isInteger(minRaw) && minRaw >= 1 && minRaw <= 9 ? minRaw : 1);
    let max = Number.isInteger(source?.scaleMax) && source.scaleMax >= 1 && source.scaleMax <= 10 ? source.scaleMax : 5;
    if (max - min < 1) max = Math.min(10, min + 1);
    return { scaleMin: min, scaleMax: max };
  }
  if (type === 'star_rating') {
    const max = Number.isInteger(source?.scaleMax) && source.scaleMax >= 2 && source.scaleMax <= 10 ? source.scaleMax : 5;
    return { scaleMax: max };
  }
  return {};
}

export function convertFormQuestion(question, type) {
  const source = question && typeof question === 'object' ? question : {};
  const nextType = isFormType(type) ? type : (isFormType(source.type) ? source.type : 'short_text');
  const common = {
    id: source.id || newQuestionId(), type: nextType, title: source.title || '', description: source.description || '',
    imageItemId: typeof source.imageItemId === 'string' && UUID.test(source.imageItemId) ? source.imageItemId : null,
  };
  if (source.sectionTitle !== undefined) common.sectionTitle = source.sectionTitle;
  if (source.sectionDescription !== undefined) common.sectionDescription = source.sectionDescription;
  if (DISPLAY_ITEM_TYPES.includes(nextType)) {
    if (nextType === 'image') return { ...common, imageItemId: common.imageItemId };
    if (nextType === 'video') return { ...common, videoUrl: typeof source.videoUrl === 'string' ? source.videoUrl : '' };
    return common;
  }
  const base = { ...common, required: source.required === true };
  if (QUESTION_TYPES_WITH_OPTIONS.includes(nextType)) {
    const options = Array.isArray(source.options) && source.options.length ? [...source.options] : ['Option 1', 'Option 2'];
    const result = { ...base, options, allowOther: source.allowOther === true, shuffleOptions: source.shuffleOptions === true };
    if (OPTION_IMAGE_TYPES.includes(nextType)) result.optionImages = ensureOptionImages({ ...source, options });
    if (nextType === 'multiple_choice' || nextType === 'dropdown') {
      result.correct = typeof source.correct === 'string' ? source.correct : '';
      result.points = typeof source.points === 'number' ? source.points : 1;
      result.validation = null;
      result.feedback = normalizeFeedback(source.feedback);
    } else if (nextType === 'checkboxes') {
      result.correct = Array.isArray(source.correct) ? source.correct.filter(item => typeof item === 'string') : [];
      result.points = typeof source.points === 'number' ? source.points : 1;
      result.feedback = normalizeFeedback(source.feedback);
    }
    return result;
  }
  if (GRID_FORM_TYPES.includes(nextType)) {
    return {
      ...base,
      rows: Array.isArray(source.rows) && source.rows.length ? source.rows.map(String) : ['Row 1', 'Row 2'],
      columns: Array.isArray(source.columns) && source.columns.length ? source.columns.map(String) : ['Column 1', 'Column 2'],
      requireOnePerRow: source.requireOnePerRow === true, limitOnePerColumn: source.limitOnePerColumn === true,
      shuffleOptions: source.shuffleOptions === true,
    };
  }
  if (nextType === 'rating') {
    const scale = validScale(source, 'rating');
    return { ...base, ...scale, lowLabel: typeof source.lowLabel === 'string' ? source.lowLabel : '', highLabel: typeof source.highLabel === 'string' ? source.highLabel : '' };
  }
  if (nextType === 'star_rating') {
    const scale = validScale(source, 'star_rating');
    return {
      ...base, ...scale, ratingIcon: RATING_ICONS.includes(source.ratingIcon) ? source.ratingIcon : 'star',
      lowLabel: typeof source.lowLabel === 'string' ? source.lowLabel : '', highLabel: typeof source.highLabel === 'string' ? source.highLabel : '',
    };
  }
  if (nextType === 'file_upload') return { ...base, fileUpload: normalizeFileUpload(source.fileUpload), validation: null };
  if (nextType === 'short_text') {
    return {
      ...base, correct: typeof source.correct === 'string' ? source.correct : '',
      points: typeof source.points === 'number' ? source.points : 1,
      validation: normalizeValidation(source.validation), feedback: normalizeFeedback(source.feedback),
    };
  }
  if (nextType === 'long_text') return { ...base, validation: normalizeValidation(source.validation) };
  if (nextType === 'number') {
    return {
      ...base, correct: typeof source.correct === 'number' && Number.isFinite(source.correct) ? source.correct : null,
      points: typeof source.points === 'number' ? source.points : 1,
      validation: normalizeValidation(source.validation), feedback: normalizeFeedback(source.feedback),
    };
  }
  if (nextType === 'time' || nextType === 'date') return { ...base };
  return { ...base, validation: normalizeValidation(source.validation) };
}

function normalizeFeedback(value) {
  return {
    correct: typeof value?.correct === 'string' ? value.correct.slice(0, 500) : '',
    incorrect: typeof value?.incorrect === 'string' ? value.incorrect.slice(0, 500) : '',
  };
}

export function normalizeValidation(validation) {
  if (!validation || typeof validation !== 'object' || !VALIDATION_TYPES.includes(validation.type)) return null;
  const message = typeof validation.message === 'string' ? validation.message.slice(0, 300) : '';
  if (validation.type === 'regex') {
    const pattern = typeof validation.pattern === 'string' ? validation.pattern.slice(0, 200) : '';
    if (!pattern) return null;
    try { new RegExp(pattern); } catch { return null; }
    return { type: 'regex', pattern, message };
  }
  if (validation.type === 'text') {
    const operator = TEXT_OPERATORS.includes(validation.operator) ? validation.operator : 'contains';
    return { type: 'text', operator, value: typeof validation.value === 'string' ? validation.value.slice(0, 200) : '', message };
  }
  const operator = NUMBER_OPERATORS.includes(validation.operator) ? validation.operator : 'greater_than';
  const value = validation.value === undefined || validation.value === null ? '' : String(validation.value).slice(0, 40);
  const between = operator === 'between' || operator === 'not_between';
  const value2 = between ? String(validation.value2 ?? '').slice(0, 40) : '';
  if (value === '' || !Number.isFinite(Number(value))) return null;
  if (between && (value2 === '' || !Number.isFinite(Number(value2)))) return null;
  return { type: validation.type, operator, value, ...(between ? { value2 } : {}), message };
}

export function duplicateFormQuestion(question, makeId = newQuestionId) {
  const source = question && typeof question === 'object' ? question : createFormQuestion();
  const copy = { ...source, id: typeof makeId === 'function' ? makeId() : makeId, branchTo: '' };
  delete copy.sectionTitle; delete copy.sectionDescription;
  if (Array.isArray(source.options)) copy.options = [...source.options];
  if (source.type === 'picture_choice' || Array.isArray(source.optionImages)) copy.optionImages = [...ensureOptionImages(source)];
  if (Array.isArray(source.rows)) copy.rows = [...source.rows];
  if (Array.isArray(source.columns)) copy.columns = [...source.columns];
  if (Array.isArray(source.correct)) copy.correct = [...source.correct];
  if (source.validation) copy.validation = { ...source.validation };
  if (source.feedback) copy.feedback = { ...source.feedback };
  if (source.fileUpload) copy.fileUpload = { ...normalizeFileUpload(source.fileUpload), allowedTypes: [...normalizeFileUpload(source.fileUpload).allowedTypes] };
  return copy;
}

export function removeFormQuestion(questions, id) {
  const rows = Array.isArray(questions) ? questions : [];
  const index = rows.findIndex(question => question?.id === id);
  if (index < 0) return rows.slice();
  const removed = rows[index];
  const next = rows.filter((_, rowIndex) => rowIndex !== index).map(question => (
    question && question.branchTo === id ? { ...question, branchTo: '' } : question
  ));
  if (removed?.type !== 'section' && sectionHeaderFor(removed).enabled && index < next.length && !sectionHeaderFor(next[index]).enabled && next[index].type !== 'section') {
    next[index] = {
      ...next[index],
      sectionTitle: String(removed.sectionTitle || ''),
      sectionDescription: String(removed.sectionDescription || ''),
    };
  }
  return next;
}

export function moveFormQuestion(questions, id, direction) {
  const list = Array.isArray(questions) ? [...questions] : [];
  const index = list.findIndex(question => question?.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= list.length) return list;
  [list[index], list[target]] = [list[target], list[index]];
  return list;
}

export function reorderFormQuestions(questions, fromIndex, toIndex) {
  const list = Array.isArray(questions) ? [...questions] : [];
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return list;
  if (fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length || fromIndex === toIndex) return list;
  const [moved] = list.splice(fromIndex, 1);
  list.splice(toIndex, 0, moved);
  return list;
}

export function moveFormQuestionTo(questions, id, targetIndex) {
  const list = Array.isArray(questions) ? [...questions] : [];
  const fromIndex = list.findIndex(question => question?.id === id);
  if (fromIndex < 0) return list;
  return reorderFormQuestions(list, fromIndex, targetIndex);
}

export function insertFormItemAfter(questions, id, item) {
  const list = Array.isArray(questions) ? [...questions] : [];
  const index = id ? list.findIndex(question => question?.id === id) : list.length - 1;
  if (id && index < 0) { list.push(item); return list; }
  list.splice(Math.max(0, index + 1), 0, item);
  return list;
}

export function addSectionItem(questions, title = '', description = '') {
  const list = Array.isArray(questions) ? [...questions] : [];
  const section = { ...createFormQuestion('section'), title, description };
  return { section, questions: [...list, section] };
}

export function sectionHeaderFor(question) {
  const title = String(question?.sectionTitle || '').trim();
  const description = String(question?.sectionDescription || '').trim();
  return { title, description, enabled: Boolean(title || description) };
}

export function questionHasSection(question) { return sectionHeaderFor(question).enabled; }

export function groupQuestionsBySection(questions) {
  const rows = Array.isArray(questions) ? questions : [];
  const groups = [];
  rows.forEach((question, index) => {
    if (!question || typeof question !== 'object') return;
    if (question.type === 'section') {
      groups.push({
        index: groups.length, title: String(question.title || '').trim(), description: String(question.description || '').trim(),
        startIndex: index, sectionId: question.id, questions: [],
      });
      return;
    }
    const header = sectionHeaderFor(question);
    if (!groups.length || header.enabled) {
      groups.push({
        index: groups.length, title: header.title, description: header.description, startIndex: index,
        sectionId: header.enabled ? question.id : '', questions: [],
      });
    }
    groups[groups.length - 1].questions.push(question);
  });
  return groups.filter(group => group.questions.length > 0 || group.sectionId);
}

export function answerableQuestions(questions) {
  return (Array.isArray(questions) ? questions : []).filter(question => question && isAnswerableType(question.type));
}

export function questionNumberMap(questions) {
  const map = new Map();
  let number = 0;
  for (const question of Array.isArray(questions) ? questions : []) {
    if (!question?.id || !isAnswerableType(question.type)) continue;
    number += 1;
    map.set(question.id, number);
  }
  return map;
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

export function starRatingValues(question) {
  const max = Number.isInteger(question?.scaleMax) ? Math.min(10, Math.max(2, question.scaleMax)) : 5;
  return Array.from({ length: max }, (_, index) => index + 1);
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

export function answerIsEmpty(value) {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0 || Object.values(value).every(entry => answerIsEmpty(entry));
  return false;
}

export function gridRowValues(question, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const rows = Array.isArray(question?.rows) ? question.rows : Object.keys(value);
  const out = {};
  for (const row of rows) out[row] = value[row];
  return out;
}

export function gridMissingRows(question, value) {
  if (!question || !GRID_FORM_TYPES.includes(question.type)) return [];
  const source = gridRowValues(question, value);
  const rows = Array.isArray(question.rows) ? question.rows : [];
  if (question.type === 'multiple_choice_grid') return rows.filter(row => typeof source[row] !== 'string' || !source[row]);
  return rows.filter(row => !Array.isArray(source[row]) || source[row].length === 0);
}

export function isQuestionAnswered(question, value) {
  if (!question || !isAnswerableType(question.type)) return true;
  if (GRID_FORM_TYPES.includes(question.type)) return gridMissingRows(question, value).length === 0;
  return !answerIsEmpty(value);
}

export function missingRequiredIds(questions, answers) {
  const map = answers && typeof answers === 'object' ? answers : {};
  return (Array.isArray(questions) ? questions : [])
    .filter(question => {
      if (!question?.id || !question.required || !isAnswerableType(question.type)) return false;
      const value = map[question.id];
      if (GRID_FORM_TYPES.includes(question.type)) return gridMissingRows(question, value).length > 0;
      return answerIsEmpty(value);
    })
    .map(question => question.id);
}

function compareNumber(actual, operator, expected, expected2) {
  switch (operator) {
    case 'greater_than': return actual > expected;
    case 'greater_than_or_equal': return actual >= expected;
    case 'less_than': return actual < expected;
    case 'less_than_or_equal': return actual <= expected;
    case 'equal_to': return actual === expected;
    case 'not_equal_to': return actual !== expected;
    case 'between': return actual >= Math.min(expected, expected2) && actual <= Math.max(expected, expected2);
    case 'not_between': return actual < Math.min(expected, expected2) || actual > Math.max(expected, expected2);
    default: return true;
  }
}

export function validateAnswerValue(question, value) {
  if (!question) return '';
  if (GRID_FORM_TYPES.includes(question.type)) {
    if (question.requireOnePerRow === true && gridMissingRows(question, value).length > 0) return 'Choose one option in each row.';
    if (answerIsEmpty(value)) return '';
    if (question.type === 'multiple_choice_grid') {
      const entries = Object.entries(gridRowValues(question, value));
      for (const [, selected] of entries) {
        if (selected === undefined || selected === null || selected === '') continue;
        if (typeof selected !== 'string' || !(question.columns || []).includes(selected)) return 'Choose one of the options.';
      }
      return '';
    }
    const entries = Object.entries(gridRowValues(question, value));
    for (const [, selected] of entries) {
      if (!Array.isArray(selected)) return 'Choose valid options.';
      for (const item of selected) if (typeof item !== 'string' || !(question.columns || []).includes(item)) return 'Choose valid options.';
    }
    return '';
  }
  if (answerIsEmpty(value)) return '';
  if (question.type === 'star_rating') {
    const max = Number.isInteger(question.scaleMax) ? question.scaleMax : 5;
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max ? '' : 'Choose a rating.';
  }
  if (question.type === 'rating') {
    const values = ratingValues(question);
    return typeof value === 'number' && Number.isInteger(value) && values.includes(value) ? '' : 'Choose a rating on the scale.';
  }
  if (question.type === 'multiple_choice' || question.type === 'dropdown' || question.type === 'picture_choice') {
    if (typeof value !== 'string' || !value.trim()) return 'Choose one of the options.';
    return (question.options || []).includes(value) || question.allowOther === true ? '' : 'Choose one of the options.';
  }
  if (question.type === 'checkboxes') {
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !item.trim())) return 'Choose valid options.';
    return value.every(item => (question.options || []).includes(item) || question.allowOther === true) ? '' : 'Choose valid options.';
  }
  if (question.type === 'time') {
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? '' : 'Enter a valid time.';
  }
  if (question.type === 'file_upload') {
    if (!Array.isArray(value)) return 'Upload valid files.';
    const config = normalizeFileUpload(question.fileUpload);
    return value.length <= config.maxFiles ? '' : 'Too many files.';
  }
  const validation = normalizeValidation(question.validation);
  if (!validation || typeof value !== 'string') return '';
  const text = value.trim();
  const custom = validation.message ? validation.message : '';
  if (validation.type === 'number') {
    const actual = Number(text);
    if (text === '' || !Number.isFinite(actual)) return custom || 'Enter a valid number.';
    const expected = Number(validation.value);
    const expected2 = validation.value2 === undefined ? expected : Number(validation.value2);
    return compareNumber(actual, validation.operator, expected, expected2) ? '' : custom || 'Check the number range.';
  }
  if (validation.type === 'length') {
    const actual = text.length;
    const expected = Number(validation.value);
    const expected2 = validation.value2 === undefined ? expected : Number(validation.value2);
    return compareNumber(actual, validation.operator, expected, expected2) ? '' : custom || 'Check the answer length.';
  }
  if (validation.type === 'text') {
    const expected = validation.value;
    switch (validation.operator) {
      case 'contains': return text.includes(expected) ? '' : custom || 'Check the answer text.';
      case 'does_not_contain': return !text.includes(expected) ? '' : custom || 'Check the answer text.';
      case 'starts_with': return text.startsWith(expected) ? '' : custom || 'Check the answer text.';
      case 'ends_with': return text.endsWith(expected) ? '' : custom || 'Check the answer text.';
      default: return '';
    }
  }
  if (validation.type === 'regex') {
    try { return new RegExp(validation.pattern).test(text) ? '' : custom || 'Check the answer format.'; }
    catch { return ''; }
  }
  return '';
}

export function invalidAnswerIds(questions, answers) {
  const map = answers && typeof answers === 'object' ? answers : {};
  return (Array.isArray(questions) ? questions : [])
    .filter(question => question?.id && isAnswerableType(question.type) && validateAnswerValue(question, map[question.id]))
    .map(question => question.id);
}

export function answerErrorMessage(question, value) {
  return validateAnswerValue(question, value);
}

export function buildResponsePayload(questions, answers, extra = {}) {
  const map = answers && typeof answers === 'object' ? answers : {};
  const payload = { ...extra };
  for (const question of Array.isArray(questions) ? questions : []) {
    if (!question?.id || !isAnswerableType(question.type) || !Object.prototype.hasOwnProperty.call(map, question.id)) continue;
    const value = map[question.id];
    if (question.type === 'multiple_choice_grid' || question.type === 'checkbox_grid') {
      const rows = gridRowValues(question, value);
      const cleaned = {};
      for (const row of question.rows || []) {
        const entry = rows[row];
        if (question.type === 'multiple_choice_grid') { if (typeof entry === 'string' && entry) cleaned[row] = entry; }
        else if (Array.isArray(entry) && entry.length) cleaned[row] = entry.filter(item => typeof item === 'string' && item);
      }
      if (Object.keys(cleaned).length) payload[question.id] = cleaned;
      continue;
    }
    if (answerIsEmpty(value)) continue;
    payload[question.id] = value;
  }
  return payload;
}

export function formProgress(questions, answers) {
  const rows = answerableQuestions(questions);
  const map = answers && typeof answers === 'object' ? answers : {};
  const total = rows.length;
  const answered = rows.filter(question => question && !answerIsEmpty(map[question.id])).length;
  return { answered, total, percent: total ? Math.round((answered / total) * 100) : 0 };
}

export function formPublishReady(content) {
  return Boolean(content && Array.isArray(content.questions) && content.questions.some(item => item && isAnswerableType(item.type)));
}

export function formatAnswerValue(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    return value.map(item => {
      if (item && typeof item === 'object') return item.name || item.itemId || '';
      return String(item);
    }).filter(Boolean).join(', ');
  }
  if (typeof value === 'object') {
    return Object.entries(value).filter(([, entry]) => !answerIsEmpty(entry)).map(([key, entry]) => `${key}: ${formatAnswerValue(entry)}`).join('; ');
  }
  return String(value);
}

export function formatAnswerForQuestion(question, value) {
  if (answerIsEmpty(value)) return '';
  if (question?.type === 'checkbox_grid') {
    return (question.rows || []).map(row => {
      const selected = Array.isArray(value?.[row]) ? value[row] : [];
      return selected.length ? `${row}: ${selected.join(', ')}` : '';
    }).filter(Boolean).join('; ');
  }
  if (question?.type === 'multiple_choice_grid') {
    return (question.rows || []).map(row => (value?.[row] ? `${row}: ${value[row]}` : '')).filter(Boolean).join('; ');
  }
  return formatAnswerValue(value);
}

export function normalizeFormSettings(content) {
  const form = createBlankForm(content?.title || 'Untitled form', content || {});
  return {
    published: form.published === true,
    acceptingResponses: form.acceptingResponses !== false,
    collectEmailMode: form.collectEmailMode,
    sendResponseCopy: form.sendResponseCopy,
    allowResponseEditing: form.allowResponseEditing,
    allowMultiple: form.allowMultiple !== false,
    showProgressBar: form.showProgressBar,
    shuffleQuestions: form.shuffleQuestions,
    showSubmitAnother: form.showSubmitAnother,
    showResultsSummary: form.showResultsSummary,
    disableAutosave: form.disableAutosave,
    releaseFeedback: form.releaseFeedback === true,
    closeDate: form.closeDate,
    responseLimit: form.responseLimit,
    closedMessage: form.closedMessage,
    quiz: form.quiz === true,
    showMissedQuestions: form.showMissedQuestions,
    showCorrectAnswers: form.showCorrectAnswers,
    showPointValues: form.showPointValues,
  };
}

export function parseCloseDate(closeDate) {
  if (typeof closeDate !== 'string' || !closeDate.trim()) return null;
  const time = Date.parse(closeDate);
  return Number.isFinite(time) ? time : null;
}

export function formClosedState(content, now = Date.now()) {
  const published = content?.published === true;
  const accepting = content?.acceptingResponses !== false;
  const closeAt = parseCloseDate(content?.closeDate);
  const closedByDate = closeAt !== null && closeAt <= (typeof now === 'number' ? now : Date.parse(now));
  const closed = !published || !accepting || closedByDate;
  const custom = String(content?.closedMessage || '').trim();
  return {
    closed,
    closedByDate,
    published,
    message: closed ? (custom || 'This form is no longer accepting responses.') : '',
  };
}

export function isValidEmail(value) {
  return typeof value === 'string' && EMAIL.test(value.trim());
}

export function collectEmailModeFor(content) {
  return validEmailMode(content?.collectEmailMode) || (content?.collectEmail === false ? 'none' : 'verified');
}

export function summaryCountRows(item) {
  const entries = Object.entries(item?.counts || {}).map(([label, count]) => ({ label: String(label), count: Number(count) || 0 }));
  const numeric = item?.type === 'rating' || item?.type === 'star_rating' || item?.type === 'number';
  const rows = [...entries].sort((a, b) => {
    if (numeric) { const left = Number(a.label); const right = Number(b.label); if (Number.isFinite(left) && Number.isFinite(right)) return left - right; }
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

export function pieChartGradient(rows, colors = FORM_ACCENTS) {
  const list = Array.isArray(rows) ? rows.filter(row => Number(row.count) > 0) : [];
  const total = list.reduce((sum, row) => sum + Number(row.count), 0);
  if (!total) return 'conic-gradient(#e8eaed 0deg 360deg)';
  let cursor = 0;
  const stops = [];
  list.forEach((row, index) => {
    const start = (cursor / total) * 360;
    cursor += Number(row.count);
    const end = (cursor / total) * 360;
    const color = colors[index % colors.length];
    stops.push(`${color} ${start.toFixed(2)}deg ${end.toFixed(2)}deg`);
  });
  return `conic-gradient(${stops.join(', ')})`;
}

export function summaryTextAnswers(itemId, responses, limit = 6) {
  const rows = Array.isArray(responses) ? responses : [];
  const out = [];
  for (const response of rows) {
    const text = formatAnswerValue(response?.answers?.[itemId]).trim();
    if (!text) continue;
    out.push(text);
    if (out.length >= limit) break;
  }
  return out;
}

export function responseSummaries(questions, responses, backendSummary = []) {
  const rows = Array.isArray(responses) ? responses : [];
  const backendById = new Map((Array.isArray(backendSummary) ? backendSummary : []).map(item => [item?.id, item]));
  return answerableQuestions(questions).map(question => {
    const values = rows.map(row => row?.answers?.[question.id]).filter(value => !answerIsEmpty(value));
    const counts = {};
    const gridRows = [];
    const gridColumns = [];
    const textAnswers = [];
    const fileAnswers = [];
    const numericValues = [];
    if (question.type === 'multiple_choice' || question.type === 'dropdown' || question.type === 'picture_choice') {
      values.forEach(value => { counts[String(value)] = (counts[String(value)] || 0) + 1; });
    } else if (question.type === 'checkboxes') {
      values.forEach(value => (Array.isArray(value) ? value : [value]).forEach(entry => { counts[String(entry)] = (counts[String(entry)] || 0) + 1; }));
    } else if (question.type === 'rating' || question.type === 'star_rating' || question.type === 'number') {
      values.forEach(value => {
        const numeric = typeof value === 'number' ? value : Number(value);
        if (Number.isFinite(numeric)) { numericValues.push(numeric); counts[String(numeric)] = (counts[String(numeric)] || 0) + 1; }
      });
    } else if (GRID_FORM_TYPES.includes(question.type)) {
      const rowLabels = Array.isArray(question.rows) ? question.rows : [];
      const colLabels = Array.isArray(question.columns) ? question.columns : [];
      const rowCounts = Object.fromEntries(rowLabels.map(row => [row, {}]));
      const colCounts = Object.fromEntries(colLabels.map(col => [col, 0]));
      values.forEach(value => {
        if (!value || typeof value !== 'object') return;
        for (const row of rowLabels) {
          const selected = question.type === 'checkbox_grid' ? (Array.isArray(value[row]) ? value[row] : []) : (value[row] ? [value[row]] : []);
          selected.forEach(col => {
            if (!rowCounts[row][col]) Object.assign(rowCounts[row], { [col]: 0 });
            rowCounts[row][col] += 1;
            if (Object.prototype.hasOwnProperty.call(colCounts, col)) colCounts[col] += 1;
          });
        }
      });
      rowLabels.forEach(row => gridRows.push({ label: row, counts: rowCounts[row] }));
      colLabels.forEach(col => gridColumns.push({ label: col, count: colCounts[col] }));
    } else if (question.type === 'file_upload') {
      values.forEach(value => (Array.isArray(value) ? value : []).forEach(file => fileAnswers.push({ name: file?.name || 'File', size: Number(file?.size) || 0, mimeType: file?.mimeType || '', itemId: file?.itemId || '' })));
    } else {
      values.forEach(value => textAnswers.push(formatAnswerValue(value)));
    }
    const backend = backendById.get(question.id);
    return {
      id: question.id, title: question.title, type: question.type, answered: values.length,
      counts, average: numericValues.length ? numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length : null,
      gridRows, gridColumns, textAnswers, fileAnswers,
      ...(backend?.score && !values.length ? { score: backend.score } : {}),
    };
  });
}

export function formResponseOverview(responses, maxScore = null) {
  const rows = Array.isArray(responses) ? responses : [];
  const scores = rows.map(row => row?.score).filter(score => typeof score === 'number' && Number.isFinite(score));
  const anonymous = rows.filter(row => !row?.respondentEmail).length;
  return {
    total: rows.length,
    identified: rows.length - anonymous,
    anonymous,
    scored: scores.length,
    averageScore: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
    maxScore: typeof maxScore === 'number' && Number.isFinite(maxScore) ? maxScore : null,
  };
}

export function orderedQuestionsForRespondent(content, random = Math.random) {
  const questions = Array.isArray(content?.questions) ? [...content.questions] : [];
  if (content?.shuffleQuestions !== true) return questions;
  const result = [];
  let block = [];
  const flush = () => {
    if (!block.length) return;
    const positions = [];
    const movable = [];
    block.forEach((item, index) => {
      if (isAnswerableType(item?.type) && item.type !== 'section') { positions.push(index); movable.push(item); }
    });
    const shuffled = shuffleArray(movable, random);
    positions.forEach((position, index) => { block[position] = shuffled[index]; });
    result.push(...block);
    block = [];
  };
  for (const item of questions) {
    if (item?.type === 'section') { flush(); result.push(item); }
    else block.push(item);
  }
  flush();
  return result;
}

export function optionsForRespondent(question, random = Math.random) {
  const options = Array.isArray(question?.options) ? [...question.options] : [];
  return question?.shuffleOptions === true ? shuffleArray(options, random) : options;
}

export function shuffleArray(list, random = Math.random) {
  const result = Array.isArray(list) ? [...list] : [];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const next = Math.floor(random() * (index + 1));
    [result[index], result[next]] = [result[next], result[index]];
  }
  return result;
}

export function shuffleOptionOrder(question, random = Math.random) {
  return optionsForRespondent(question, random);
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

export function copyFormName(name) {
  const base = String(name || 'Untitled form').trim().slice(0, 171);
  return `Copy of ${base}`;
}

export function linkedSheetTitle(name) {
  return `${String(name || 'Untitled form').trim() || 'Untitled form'} (Responses)`.slice(0, 180);
}

export function columnLetter(index) {
  let value = Number(index) + 1;
  let out = '';
  while (value > 0) {
    const rem = (value - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    value = Math.floor((value - 1) / 26);
  }
  return out;
}

function parseSheetCellKey(key) {
  const match = /^([A-Z]+)([1-9][0-9]*)$/.exec(String(key || ''));
  if (!match) return null;
  let col = 0;
  for (const char of match[1]) col = col * 26 + (char.charCodeAt(0) - 64);
  return { col: col - 1, row: Number(match[2]) };
}

// A changed score or corrected answer can leave every response ID untouched.
// Compare only values exported to the workbook, never submission metadata or
// object identity alone. The first observation of each link is a baseline.
export function responseSheetChanged(previous, sheetId, responses, questions) {
  const before = previous?.responses;
  if (!sheetId || previous?.sheetId !== sheetId || !Array.isArray(before) || !Array.isArray(responses)
    || before === responses) return false;
  if (before.length !== responses.length) return true;
  const columns = answerableQuestions(questions);
  return responses.some((row, index) => {
    const prior = before[index];
    if (prior === row) return false;
    if ((prior?.submittedAt || '') !== (row?.submittedAt || '')
      || (prior?.respondentEmail || '') !== (row?.respondentEmail || '')
      || (prior?.score ?? '') !== (row?.score ?? '')) return true;
    return columns.some(question => formatAnswerForQuestion(question, prior?.answers?.[question.id])
      !== formatAnswerForQuestion(question, row?.answers?.[question.id]));
  });
}

export function buildResponseSheet(formTitle, questions, responses, linkedForm = null) {
  const answerable = answerableQuestions(questions);
  const headers = ['Timestamp', 'Respondent', 'Score', ...answerable.map(question => String(question.title || 'Question').slice(0, 200))];
  const cells = {};
  headers.forEach((header, index) => { cells[`${columnLetter(index)}1`] = { v: header, bold: true }; });
  const rows = Array.isArray(responses) ? responses : [];
  rows.forEach((response, rowIndex) => {
    const rowNumber = rowIndex + 2;
    const values = [
      response?.submittedAt ? new Date(response.submittedAt).toISOString() : '',
      response?.respondentEmail || '',
      response?.score ?? '',
      ...answerable.map(question => formatAnswerForQuestion(question, response?.answers?.[question.id])),
    ];
    values.forEach((value, index) => {
      if (value === '') return;
      cells[`${columnLetter(index)}${rowNumber}`] = { v: value };
    });
  });
  const workbook = {
    title: linkedSheetTitle(formTitle),
    activeSheetId: 'sheet-1',
    sheets: [{
      id: 'sheet-1', name: 'Form Responses 1', rowCount: Math.max(200, rows.length + 40), colCount: Math.max(26, headers.length),
      cells, frozenRows: 1, frozenCols: 0, charts: [],
    }],
  };
  if (linkedForm && typeof linkedForm.id === 'string' && linkedForm.id) {
    workbook.linkedFormId = linkedForm.id;
    workbook.linkedFormTitle = String(linkedForm.title || formTitle || 'Untitled form').slice(0, 180);
  }
  return workbook;
}

// Legacy-server fallback only: writer used to replace the whole workbook and drop charts, tab names,
// widths, conditional formats and user notes. Merge the response table into the existing workbook instead.
export function mergeResponseSheet(existingContent, workbook) {
  const generatedBook = workbook && typeof workbook === 'object' ? workbook : {};
  const generatedSheet = Array.isArray(generatedBook.sheets) ? generatedBook.sheets[0] : null;
  if (!generatedSheet) return generatedBook;
  const existingSheets = Array.isArray(existingContent?.sheets)
    ? existingContent.sheets.filter(sheet => sheet && typeof sheet === 'object') : [];
  if (!existingSheets.length) return generatedBook;
  const targetIndex = Math.max(0, existingSheets.findIndex(sheet => sheet.id === generatedSheet.id));
  const existingSheet = existingSheets[targetIndex] || {};
  const generatedCells = generatedSheet.cells && typeof generatedSheet.cells === 'object' ? generatedSheet.cells : {};
  const existingCells = existingSheet.cells && typeof existingSheet.cells === 'object' ? existingSheet.cells : {};
  const headerColumns = Object.keys(generatedCells).map(parseSheetCellKey).filter(pos => pos && pos.row === 1).map(pos => pos.col);
  const headerCount = headerColumns.length ? Math.max(...headerColumns) + 1 : 0;
  const nextCells = {};
  for (const [key, cell] of Object.entries(existingCells)) {
    if (!cell || typeof cell !== 'object' || Array.isArray(cell)) { nextCells[key] = cell; continue; }
    const pos = parseSheetCellKey(key);
    const inDataRegion = pos && pos.row >= 2 && pos.col < headerCount;
    if (!inDataRegion || generatedCells[key]) { if (!inDataRegion) nextCells[key] = cell; continue; }
    const { v: _value, f: _formula, ...style } = cell;
    if (Object.keys(style).length) nextCells[key] = style;
  }
  for (const [key, cell] of Object.entries(generatedCells)) {
    const existingCell = existingCells[key];
    // The response owns the value, including header cells. A previous formula
    // would otherwise take precedence over the respondent's new answer.
    const { v: _value, f: _formula, ...style } = existingCell && typeof existingCell === 'object' && !Array.isArray(existingCell)
      ? existingCell : {};
    nextCells[key] = { ...style, ...(cell && typeof cell === 'object' ? cell : {}) };
  }
  const mergedSheet = {
    ...existingSheet,
    ...generatedSheet,
    id: existingSheet.id || generatedSheet.id,
    name: existingSheet.name || generatedSheet.name,
    cells: nextCells,
    charts: Array.isArray(existingSheet.charts) ? existingSheet.charts : (Array.isArray(generatedSheet.charts) ? generatedSheet.charts : []),
    frozenRows: existingSheet.frozenRows !== undefined ? existingSheet.frozenRows : generatedSheet.frozenRows,
    frozenCols: existingSheet.frozenCols !== undefined ? existingSheet.frozenCols : generatedSheet.frozenCols,
    rowCount: Math.max(Number(generatedSheet.rowCount) || 0, Number(existingSheet.rowCount) || 0),
    colCount: Math.max(Number(generatedSheet.colCount) || 0, Number(existingSheet.colCount) || 0),
  };
  const sheets = existingSheets.map((sheet, index) => (index === targetIndex ? mergedSheet : sheet));
  const activeSheetId = existingContent.activeSheetId && sheets.some(sheet => sheet.id === existingContent.activeSheetId)
    ? existingContent.activeSheetId : (mergedSheet.id || generatedBook.activeSheetId);
  const merged = {
    ...existingContent,
    ...generatedBook,
    title: existingContent.title || generatedBook.title,
    activeSheetId,
    sheets,
  };
  if (existingContent.linkedFormId && !merged.linkedFormId) merged.linkedFormId = existingContent.linkedFormId;
  if (existingContent.linkedFormTitle && !merged.linkedFormTitle) merged.linkedFormTitle = existingContent.linkedFormTitle;
  return merged;
}

export function videoEmbedInfo(url) {
  const raw = String(url || '').trim();
  if (!raw) return null;
  let parsed;
  try { parsed = new URL(raw); } catch { return null; }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0];
    return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? { kind: 'iframe', src: `https://www.youtube.com/embed/${id}`, provider: 'youtube' } : null;
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    const id = parsed.searchParams.get('v') || (parsed.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{6,20})(?:\/|$)/) || [])[1];
    return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? { kind: 'iframe', src: `https://www.youtube.com/embed/${id}`, provider: 'youtube' } : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = (parsed.pathname.match(/\/(\d{5,12})(?:\/|$)/) || [])[1];
    return id ? { kind: 'iframe', src: `https://player.vimeo.com/video/${id}`, provider: 'vimeo' } : null;
  }
  if (/\.(mp4|webm|ogg)$/i.test(parsed.pathname)) return { kind: 'video', src: raw, provider: 'file' };
  return null;
}

export function safeExternalVideoUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try { const parsed = new URL(raw); return parsed.protocol === 'https:' ? raw : ''; } catch { return ''; }
}

export function formDraftKey(itemId, accountId = '') {
  return `visionary-forms-draft:${itemId}:${accountId || 'anonymous'}`;
}

// Client sync is only safe for the original response tab. In particular, a
// deleted tab must not silently redirect survey answers into a different tab.
export function isResponseDestination(detail, sheetId, formId) {
  return Boolean(sheetId && formId && detail?.item?.id === sheetId && detail.item.kind === 'sheet'
    && !detail.item.trashedAt && detail.capabilities?.edit === true
    && detail.content?.linkedFormId === formId && Array.isArray(detail.content.sheets)
    && detail.content.sheets.some(tab => tab?.id === 'sheet-1'));
}
