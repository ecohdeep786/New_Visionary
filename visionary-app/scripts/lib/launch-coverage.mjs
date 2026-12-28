import { createHash } from 'node:crypto';

export const sha256 = text => createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
const equalSet = (actual, expected) => Array.isArray(actual) && actual.length === expected.length && new Set(actual).size === actual.length && expected.every(value => actual.includes(value));
const requireCondition = (condition, message) => { if (!condition) throw new Error(`Launch coverage: ${message}`); };
// This is a reviewed snapshot, not a general JavaScript data-flow analyzer.
// Pin both producers and consumers independently of the editable matrix. A
// matrix-only rehash must not bless later mutations, aliases or inline options.
// Updating these revisions requires source inspection and a new exact-SHA review.
const sharedSetupSources = {
  'frontend/src/components/onboarding/stepConfigs.jsx': 'c297d210326dac44c68f8c63358735ab4cf93e8ca1c9a14b33d4fc0189761211',
  'frontend/src/components/onboarding/ProductSetupFields.jsx': 'ba9a585221b6219c60711b2ffec19fae5bdb8df07784afc3c9b0b2a710efb7ff',
  'frontend/src/lib/productSetup.js': '0d9fd913a0258266c3f3b916986fb58379fc18c0a3696106c099b43ed9140479',
  'backend/upstream/backend/src/auth/firebase-product/profile.ts': 'e11e62ffe00a9e6527f641ce49f5fe4ae51eff6e31f1742ea12a241e41c6b52a',
};
const reviewedSources = {
  ...sharedSetupSources,
  'integration/contracts/product-surface-review.json': '595e249756f3abee4f57c22a55e64d2891b6963e0a03238c487df92fecbcc1b0',
  'frontend/src/domain/workspace.ts': 'cd820b052fc31c17c1f86f2c0919d259cb2b6019f0517f8d9f5100ca9eddb87d',
  'frontend/tests/curriculum-category-acceptance.test.mjs': 'd9859e80b220efe3d85346f612757865870957d30aa2a0337aa7574b0eef36ff',
  'frontend/src/lib/onboardingLearningContext.js': '75fc286f81fd12f03f76be7ce1b2c6f79e964ec58e479b7cf0aa8a9fea0c4b80',
};
const requiredAnchors = Object.keys(reviewedSources);
const categoryStages = { primary: 'school', secondary: 'school', 'higher-secondary': 'school', competitive: 'competitive', vocational: null, 'higher-education': 'higher_ed', 'independent-adult': 'professional', professional: 'professional', 'employer-sponsored': 'professional' };
const commonGates = ['KAN-60', 'KAN-34', 'KAN-156', 'KAN-158', 'KAN-121', 'KAN-127', 'KAN-116'];
const requiredGates = [...commonGates, 'KAN-44', 'KAN-96'];

// Keep curriculum evidence independent of the selector and account pins.
const schoolEvidenceDigest = 'a94803d10133f9224212f02e9d4eb9448d2bd7ef170237c72a375c8f66f0215a';
const referenceFiles = {
  'src/learning/academy-catalog.data.ts': '18bda4b0aa8f300608e99f77a693288959ed84edd76255fd8b5f009b6aa1941c',
  'src/admission/student-admission.service.ts': '01d31b3bf05ecf3f7333cb4a98660f78df59300e67a10001f5d199938e17fe8a',
  'src/admission/admission.repository.ts': 'ea8b1fd592efa4bcd9082249e03dfb6c2716881f6430fa8dc2756996df5fe666',
  'prisma/curriculum/cbse-secondary-2026-27.json': '0699a8fafe820feed33bd2e40760e0d92265188657c0fa87bfe2b44d4cebc34e',
  'prisma/curriculum/cisce-mathematics-2027.json': 'b9d2c0dd9055535d95682d913d6a207adb1a9473b948e6e73f62f164249f1d1f',
};

// Pin the setup and curriculum mapping separately from source revisions.
const setupDigest = '5dd8d1b29c1a400a186898862e0e6ec582e702284c738084757ba2f29df0178f';
const setupFiles = {
  ...sharedSetupSources,
  'docs/visionary/design/CURRICULUM_SOURCE_CHECK_2026-12-18.md': '103e8affd4468183c7431a96a4b0ad8f55024abbac25b1b01bdae7f32097fab1',
  'frontend/src/lib/stageProfile.ts': 'f390aed31fa27984b5f5540c1ba6ae67a7f3e22ae018163e4d9605970b7083b9',
  'frontend/src/components/onboarding/steps/IdentitySelection.jsx': '69b785f4420d23d162d9666ba86834fef9020f09a9bfe5cdd18d790fbf65b5d8',
  'frontend/src/services/settingsPreferences.js': '9d61fb376fc5572a805e950daf8bc01eae5375bfe3fbf702f8dff772d8e695a2',
  'frontend/src/components/dashboard/WorkspaceSettingsPage.jsx': '777a1e3347feb9264b092e8b15f1f804be4daa08b3ae4dfc60c608e6d845663e',
  'backend/upstream/backend/src/guide/model-profile.ts': 'a616d8888a1927a0085242ab7f0bdc43344f3fb87823eb82c522726f32773ed8',
  'backend/upstream/backend/src/admission/admission.contract.ts': '18462a48a8d3a14dea3398a95396b27716b26fba5e1b8521be3cc2e804d7519c',
  'frontend/src/App.jsx': '7346e2edfa21fe5ddddac20d30b7448f106413506ae439928aa1a9b08feef839',
  'frontend/src/pages/Onboarding.jsx': '7a3ac71cd63175d00f724314e5b7c3c512be1cfef79a4c3a43216b8bfc1a9de7',
  'frontend/src/lib/onboardingDraft.js': '8b645692a2ffd308a39ae516ad9551be5013010d5fcb593a550d64933e74b936',
  'backend/upstream/backend/src/auth/firebase-product/onboarding-draft.ts': '2b48b518b3eb36f7ecfb6f925c25d98025fadafcce55e65f97d849f91cfca46d',
  'backend/upstream/backend/src/auth/firebase-product/firebase-product.service.ts': '5ebc2fc30bb028dbced4d69c3d17543caf3aa2a0c3de5b3dacd296cc717b051a',
  'backend/upstream/backend/src/learning/curriculum-selection.ts': '87da90930bde546bd3b9f2b2f36c114bd92396c5835567f50eda81b2a17b647a',
  'backend/upstream/backend/src/learning/personal-curriculum.service.ts': '6e186d1181421ea56e7976a1ad8524e3e16222b026d10455da21d0faf358c43d',
};

// A saved preference can select a curriculum medium without selecting a UI
// language. This snapshot describes the pinned sources, never provider support.
const preferenceCodes = {
  English: 'en', Hindi: 'hi', Bengali: 'bn', Tamil: 'ta', Telugu: 'te', Kannada: 'kn', Malayalam: 'ml',
  Marathi: 'mr', Gujarati: 'gu', Punjabi: 'pa', Urdu: 'ur', Odia: 'or', Assamese: 'as', Others: 'und',
};
const guideLabels = ['English', 'Hindi', 'Bengali'];

// Called only after readPinned has verified the full declarations and consumers.
// Read literal IDs here without importing or evaluating the product checkout.
function verifyProfileChoices(matrix, setup) {
  const roles = matrix.dimensions.roles;
  const labels = matrix.catalog.languageChoices;
  const ui = matrix.dimensions.interfaceLocales;
  const matches = (source, pattern) => [...source.matchAll(pattern)].map(match => match[1]);
  const identity = setup['frontend/src/components/onboarding/steps/IdentitySelection.jsx'];
  const client = setup['frontend/src/lib/productSetup.js'].split(';')[0];
  const server = setup['backend/upstream/backend/src/auth/firebase-product/profile.ts'];
  const choices = setup['frontend/src/components/dashboard/WorkspaceSettingsPage.jsx'];
  const settings = setup['frontend/src/services/settingsPreferences.js'];
  const guide = setup['backend/upstream/backend/src/guide/model-profile.ts'];
  const selection = setup['backend/upstream/backend/src/learning/curriculum-selection.ts'];
  requireCondition(equalSet(matches(identity, /\{ id: '([a-z]+)', label:/g), roles) &&
    equalSet(matches(client, /([a-z]+): '/g), roles) &&
    equalSet(selectorValues(server.replace('const onboardingRoles =', 'const ROLES ='), 'ROLES', 'literals'), roles),
    'role choices differ across onboarding and the account service');
  requireCondition(equalSet(matches(choices.match(/^const languageOptions = .*/m)?.[0] ?? '', /\['([a-z]+)',/g), ui) &&
    equalSet(selectorValues(settings.replace('const interfaceLanguages =', 'const UI ='), 'UI', 'literals'), ui),
    'interface languages differ from the settings controls');
  const offered = selectorValues(setup['frontend/src/components/onboarding/stepConfigs.jsx'], 'SERVED_UI_LANGUAGES', 'strings');
  requireCondition(equalSet(offered.map(label => preferenceCodes[label]), ui), 'onboarding interface languages differ from settings');
  const purposes = setup['backend/upstream/backend/src/admission/admission.contract.ts'];
  const stages = setup['frontend/src/lib/stageProfile.ts'];
  requireCondition(purposes.includes("const purposes = ['learner', 'guardian', 'adult'] as const;") &&
    stages.includes("return level<=5?'primary':level<=10?'secondary':'higher-secondary'"),
    'admission purpose or presentation stage changed');
  const media = selection.split('const languages: Record<string, string> = {')[1]?.split('};')[0] ?? '';
  const model = guide.split(';')[0];
  requireCondition(equalSet(labels, Object.keys(preferenceCodes)) &&
    equalSet(matches(media, /([A-Za-z]+): '/g), labels) &&
    labels.every(label => media.includes(label + ": '" + preferenceCodes[label] + "'")) &&
    equalSet(matches(model, /([a-z]+): '/g), guideLabels.map(label => label.toLowerCase())) &&
    guideLabels.every(label => model.includes(label.toLowerCase() + ": '" + preferenceCodes[label] + "'")) &&
    guide.includes("profile.learning_language || profile.preferred_language") && guide.includes("? language : 'en'"),
    'preference mappings differ from curriculum or Guide');
  return { roles: roles.length, interfaceLocales: ui.length, preferences: labels.length,
    guideEnglishFallbacks: labels.filter(label => !guideLabels.includes(label)).length };
}

function validateSetup(matrix) {
  requireCondition(sha256(JSON.stringify([matrix.activeSetup, matrix.catalog])) === setupDigest,
    'active setup changed. Review the linked onboarding and curriculum sources.');
}

// Only the index uses these identifiers. Keep the learner's original authority
// for selecting an edition, checking source provenance and reporting gaps.
function catalogId(setup, authority) {
  return Object.hasOwn(setup.indexAliases, authority) ? setup.indexAliases[authority] : authority;
}

function schoolChoice({ catalog, activeSetup }, { role, board, state, classLevel, class: alternate }) {
  const invalid = reason => ({ reason, catalogStatus: 'invalid' });
  if (role !== 'student') return invalid('student-school-setup-required');
  const open = activeSetup.openSchools.find(row => row.board === board);
  if (!open && !catalog.boards.includes(board)) return invalid('school-board-required');
  if (board === 'State' && !catalog.states.includes(state)) return invalid('state-board-state-required');
  if (board !== 'State' && state != null) return invalid('stale-school-state');
  const level = classLevel ?? alternate;
  if (!(open ?? catalog).classes.includes(level) ||
      (classLevel !== undefined && alternate !== undefined && classLevel !== alternate)) return invalid('school-class-required');
  const grade = Number(level.slice('Class '.length));
  const senior = grade >= 11 ? activeSetup.seniorSecondaryAuthorities[state] : undefined;
  const authority = board === 'State' ? senior ?? activeSetup.stateAuthorities[state] ?? null : open?.authority ?? board;
  const id = catalogId(activeSetup, authority);
  const indexed = activeSetup.indexedChoices.some(row => row.classes.includes(grade) && row.authorities.includes(id));
  return { authority, catalogAuthority: id, authorityState: open?.authorityState ?? state ?? null,
    catalogStatus: !authority ? 'unmapped' : indexed ? 'indexed' : 'uncatalogued' };
}

function setupInventory(matrix, authorities) {
  const { catalog, activeSetup, schoolEvidence } = matrix;
  const counts = { reference: activeSetup.reference, choices: 0, classes1to8: 0, indexed: 0, viaAlias: 0, uncatalogued: 0, unmapped: 0, choicesWithOutlines: 0 };
  const regular = catalog.boards.flatMap(board => board === 'State'
    ? catalog.states.map(state => ({ board, state })) : [{ board }]);
  for (const { board, state, classes = catalog.classes } of [...regular, ...activeSetup.openSchools]) {
    for (const classLevel of classes) {
      const { authority, catalogAuthority, catalogStatus } = schoolChoice(matrix, { role: 'student', board, state, classLevel });
      requireCondition(catalogStatus !== 'invalid', 'invalid active setup choice');
      if (authorities) {
        const indexed = authorities.some(row => row.id === catalogAuthority &&
          row.classes.some(([grade]) => 'Class ' + grade === classLevel));
        requireCondition(indexed === (catalogStatus === 'indexed'), 'active setup differs from the academy index');
      }
      counts.choices++;
      counts[catalogStatus]++;
      if (catalogStatus === 'indexed' && authority !== catalogAuthority) counts.viaAlias++;
      if (/^Class [1-8]$/.test(classLevel)) counts.classes1to8++;
      if (schoolEvidence.inventory.outlines.some(row => row.board === authority && row.classLevel === classLevel)) counts.choicesWithOutlines++;
    }
  }
  return counts;
}

function validateSchoolEvidence(matrix) {
  requireCondition(matrix.schoolEvidence && sha256(JSON.stringify(matrix.schoolEvidence)) === schoolEvidenceDigest,
    'school evidence changed. Compare the original catalog and request a new review.');
}

// Read only the fixed public metadata files. Never execute another checkout's
// TypeScript, fetch a source URL or infer permission from a published syllabus.
function readPinned(files, readProduct, prefix = '') {
  const sources = {};
  for (const [file, digest] of Object.entries(files)) {
    const text = readProduct(prefix + file);
    requireCondition(sha256(text) === digest, `reference source drift: ${file}`);
    sources[file] = text;
  }
  return sources;
}

export function verifySchoolEvidence(matrix, readProduct) {
  validateSchoolEvidence(matrix);
  validateSetup(matrix);
  const sources = readPinned(referenceFiles, readProduct, 'backend/upstream/backend/');
  const setup = readPinned(setupFiles, readProduct);
  const profileChoices = verifyProfileChoices(matrix, setup);
  verifySetupSelectors(matrix, setup);
  const catalog = sources['src/learning/academy-catalog.data.ts'];
  const authorities = catalog.split('\n').filter(line => line.startsWith('  {'))
    .map(line => JSON.parse(line.trim().replace(/,$/, '')));
  const subjects = new Map(), grades = new Set();
  let authorityClasses = 0;
  const key = (board, grade, subject) => JSON.stringify([board, grade, subject]);
  for (const authority of authorities) {
    for (const [grade, entries] of authority.classes) {
      grades.add(grade);
      authorityClasses++;
      for (const [subject, , state] of entries) {
        const id = key(authority.id, 'Class ' + grade, subject);
        requireCondition(!subjects.has(id), 'duplicate board, class and subject');
        subjects.set(id, state);
      }
    }
  }
  const count = state => [...subjects.values()].filter(value => value === state).length;
  const outlines = [];
  for (const [file, content] of Object.entries(sources)) {
    if (!file.endsWith('.json')) continue;
    for (const release of JSON.parse(content).releases) {
      const { id, revision, board, classLevel, academicYear, medium } = release;
      requireCondition(release.kind === 'school' && release.state === null && release.exam === null &&
        release.status === 'published' && release.current === true &&
        medium === matrix.schoolEvidence.requiredMedium, 'expected a current English syllabus');
      for (const { id: subjectId, source, books } of release.subjects) {
        requireCondition(subjects.get(key(board, classLevel, subjectId)) === 'parsed-official-syllabus' &&
          source.kind === 'syllabus' && source.medium === medium && source.provider === board, 'unmatched syllabus');
        const chapters = books.flatMap(book => book.chapters);
        outlines.push({ sourceId: id, revision, board, classLevel, academicYear, subjectId, sourceVersion: source.version,
          sourceSha256: source.sha256, books: books.length, chapters: chapters.length,
          topics: chapters.reduce((total, chapter) => total + chapter.topics.length, 0),
          provider: source.provider, sourceKind: source.kind, officialUrl: source.officialUrl, verifiedOn: source.verifiedOn });
      }
    }
  }
  const inventory = {
    catalogDate: /academyCatalogDate = "([0-9-]+)"/.exec(catalog)?.[1],
    authorities: authorities.length, classes: [...grades].sort((a, b) => a - b), authorityClasses, subjects: subjects.size,
    parsedSyllabuses: count('parsed-official-syllabus'), languageGroups: count('language-bucket'),
    evidenceGaps: count('evidence-gap'), outlines,
  };
  requireCondition(JSON.stringify(inventory) === JSON.stringify(matrix.schoolEvidence.inventory), 'school evidence differs from product');
  return { profileChoices, reference: matrix.schoolEvidence.reference, matchedFiles: Object.keys(sources).length,
    activeSetup: { ...setupInventory(matrix, authorities), matchedFiles: Object.keys(setup).length },
    indexedSubjects: subjects.size, partialOutlines: outlines.length };
}

// Deliberately restricted to the current flat literal selector catalogs. A
// refactor or dynamic expression must receive a reviewed extractor update.
export function selectorValues(source, name, kind = 'ids') {
  requireCondition(/^[A-Z_]+$/.test(name) && ['ids', 'strings', 'literals'].includes(kind), 'unknown selector grammar');
  const declarations = [...source.matchAll(new RegExp(`^export const ${name} = ([\\s\\S]*?);`, 'gm'))];
  requireCondition(declarations.length === 1, `cannot inspect selector ${name}`);
  const body = declarations[0][1];
  // Parse every token of the current literal catalog without executing source.
  // Comments, spreads, expressions, duplicate properties and arbitrary .map /
  // .filter / .concat transforms fail closed, even if an anchor was refreshed.
  const token = /\s*("[^"\\\r\n]*"|'[^'\\\r\n]*'|[A-Za-z_$][\w$]*|[\[\]{},:])/y;
  let offset = 0;
  const next = () => { token.lastIndex = offset; const match = token.exec(body); requireCondition(match, `non-literal selector ${name}`); offset = token.lastIndex; return match[1]; };
  const expect = expected => requireCondition(next() === expected, `non-literal selector ${name}`);
  const string = value => { requireCondition(/^("[^"\\\r\n]*"|'[^'\\\r\n]*')$/.test(value), `non-literal selector ${name}`); return value.slice(1, -1); };
  const values = [];
  expect('[');
  let item = next();
  while (item !== ']') {
    if (kind !== 'ids') values.push(string(item));
    else {
      requireCondition(item === '{', `non-literal selector ${name}`);
      const properties = new Map();
      let key = next();
      while (key !== '}') {
        requireCondition(/^[A-Za-z_$][\w$]*$/.test(key) && !properties.has(key), `ambiguous selector ${name}`);
        expect(':'); properties.set(key, string(next()));
        key = next();
        if (key === ',') key = next();
        else requireCondition(key === '}', `non-literal selector ${name}`);
      }
      requireCondition(properties.has('id'), `missing id in selector ${name}`);
      values.push(properties.get('id'));
    }
    item = next();
    if (item === ',') item = next();
    else requireCondition(item === ']', `non-literal selector ${name}`);
  }
  const suffix = body.slice(offset).trim();
  const identityMap = /^\.map\(\s*\(\s*([A-Za-z_$][\w$]*)\s*\)\s*=>\s*\(\s*\{\s*id:\s*\1\s*,\s*label:\s*\1\s*\}\s*\)\s*\)$/;
  requireCondition(kind === 'strings' ? identityMap.test(suffix) : suffix === '', `unsupported selector transform ${name}`);
  requireCondition(values.length > 0 && new Set(values).size === values.length, `ambiguous selector ${name}`);
  return values;
}

// The shared producer generates regular grades and dispatches open schools
// through a Map. Accept only this reviewed grammar. Never evaluate the input.
export function schoolClassChoices(source) {
  const range = /^const standardClasses = Array\.from\(\{ length: ([1-9]\d?) \}, \(_, index\) => \{\s*const id = 'Class ' \+ \(index \+ 1\);\s*return \{ id, label: id \};\s*\}\);$/m.exec(source);
  requireCondition(range && source.includes('export const schoolLevelsFor = board => openSchoolLevels.get(board) || standardClasses;'),
    'cannot inspect standard classes or board selection');
  const classes = Array.from({ length: Number(range[1]) }, (_, index) => 'Class ' + (index + 1));
  const certificates = selectorValues(source.replace('const openSchoolCertificateLevels =', 'export const CERTIFICATES ='), 'CERTIFICATES');
  const rows = /^export const openSchoolLevels = new Map\(\[\r?\n([\s\S]+?)^\]\);$/m.exec(source);
  requireCondition(rows, 'cannot inspect open-school levels');
  const openSchools = new Map();
  for (const line of rows[1].trim().split(/\r?\n/)) {
    const row = /^\s*\['([^']+)', (openSchoolCertificateLevels|\[.+\])\],$/.exec(line);
    requireCondition(row && !openSchools.has(row[1]), 'invalid or duplicate open-school choice');
    openSchools.set(row[1], row[2] === 'openSchoolCertificateLevels'
      ? certificates : selectorValues('export const LEVELS = ' + row[2] + ';', 'LEVELS'));
  }
  return { classes, openSchools };
}

function verifySetupSelectors(matrix, setup) {
  const selectors = setup['frontend/src/components/onboarding/stepConfigs.jsx'];
  const fields = setup['frontend/src/components/onboarding/ProductSetupFields.jsx'];
  const additions = fields.replace('const schoolBoards = [...BOARDS,', 'export const OPEN_SCHOOLS = [');
  const { classes, openSchools } = schoolClassChoices(setup['frontend/src/lib/productSetup.js']);
  requireCondition(selectors.includes('export const CLASSES = schoolLevelsFor();') &&
    fields.includes('options={schoolBoards}') && fields.includes('options={schoolLevelsFor(data.board)}') &&
    equalSet(matrix.catalog.classes, classes) &&
    equalSet(matrix.activeSetup.openSchools.map(row => row.board), selectorValues(additions, 'OPEN_SCHOOLS')) &&
    openSchools.size === matrix.activeSetup.openSchools.length &&
    matrix.activeSetup.openSchools.every(row => equalSet(openSchools.get(row.board), row.classes)),
    'school classes or board choices differ from product');
  for (const [key, name, kind] of [
    ['boards', 'BOARDS', 'ids'], ['languageChoices', 'LANGUAGES', 'strings'], ['states', 'INDIAN_STATES', 'strings'],
    ['teacherCategories', 'TEACHER_CATEGORIES', 'ids'], ['organizationTypes', 'ORG_TYPES', 'ids'],
  ]) requireCondition(equalSet(matrix.catalog[key], selectorValues(selectors, name, kind)), 'selector drift: ' + key);
  requireCondition(equalSet(matrix.catalog.exams, [...selectorValues(selectors, 'COMPETITIVE_TARGETS'), 'Other']),
    'active competitive-exam choices drift');
}

export function validateCoverage(matrix, read) {
  requireCondition(matrix?.schemaVersion === 1 && matrix.task === 'KAN-29 / SCOPE-02', 'unknown contract');
  requireCondition(matrix.status === 'candidate' && matrix.releaseQualified === false && matrix.founderAcceptance === null, 'candidate cannot claim accepted release coverage');
  requireCondition(Array.isArray(matrix.releasedSlices) && matrix.releasedSlices.length === 0, 'release slices require separately accepted, provenance-qualified evidence');
  validateSchoolEvidence(matrix);
  validateSetup(matrix);
  const anchors = matrix.sourceAnchors;
  requireCondition(Array.isArray(anchors), 'source anchors missing');
  const localSources = {};
  for (const anchor of anchors) {
    const file = anchor?.file;
    requireCondition(typeof file === 'string' && requiredAnchors.includes(file) && !Object.hasOwn(localSources, file),
      'invalid or duplicate source anchor');
    localSources[file] = read(file);
    requireCondition(sha256(localSources[file]) === anchor.sha256, 'source drift: ' + file);
    requireCondition(anchor.sha256 === reviewedSources[file], `reviewed source revision drift: ${file}; matrix-only rehash is insufficient`);
  }
  requireCondition(equalSet(Object.keys(localSources), requiredAnchors), 'required source anchors missing or replaced');
  const inventoryPath = 'integration/contracts/product-surface-review.json';
  const inventory = JSON.parse(localSources[inventoryPath]), d = matrix.dimensions;
  requireCondition(d && equalSet(d.roles, inventory.roles), 'five-role coverage drift');
  requireCondition(equalSet(d.categories, inventory.categories), 'category coverage drift');
  requireCondition(equalSet(d.interfaceLocales, inventory.interfaceLocales) && equalSet(d.teachingLocaleTypes, inventory.teachingLocaleTypes), 'locale dimensions drift');
  requireCondition(equalSet(d.languageAxes, ['interface', 'source', 'input', 'output', 'script', 'speech']), 'language identities must remain separate');
  requireCondition(equalSet(d.ageBands, ['adult', 'minor']) && equalSet(d.educationStages, ['school', 'higher_ed', 'competitive', 'professional']), 'admission/stage dimensions incomplete');
  requireCondition(equalSet(d.modalities, ['text', 'voice', 'visual', 'build']) && equalSet(d.devices, ['desktop-browser', 'mobile-browser', 'native-client']) && equalSet(d.connectivity, ['online', 'offline', 'reconnecting']), 'modality/device/connectivity dimensions incomplete');
  requireCondition(Array.isArray(matrix.categories) && equalSet(matrix.categories.map(row => row.id), d.categories), 'every category needs one explicit matrix row');
  requireCondition(Array.isArray(matrix.roles) && equalSet(matrix.roles.map(row => row.id), d.roles), 'every role needs an authority row');
  requireCondition(matrix.admission?.offlineInspector === 'adult-only' && matrix.admission.minorActivation === 'blocked' && matrix.admission.ageDeclarationIsVerification === false, 'guardian admission cannot be granted by a matrix');
  requireCondition(matrix.catalog?.choicesAreCoverage === false && Array.isArray(matrix.catalog.boards) && matrix.catalog.boards.length === 5 && Array.isArray(matrix.catalog.languageChoices) && matrix.catalog.languageChoices.length === 14, 'selector choices are not source qualification');
  verifySetupSelectors(matrix, localSources);
  requireCondition(equalSet(matrix.gates?.map(gate => gate.key), requiredGates), 'all acceptance gates must remain explicit');
  for (const gate of matrix.gates) requireCondition(/^KAN-\d+$/.test(gate.key) && gate.state === 'open' && typeof gate.reason === 'string' && gate.reason.length > 10, 'gate requires explicit open scope');
  for (const row of matrix.categories) {
    requireCondition(row.coverage === 'unqualified' && row.fixtureEvidence === 'synthetic-only' && row.released === false, `category ${row.id} cannot turn fixtures into launch evidence`);
    requireCondition(row.stage === categoryStages[row.id], `source stage mapping drift in ${row.id}`);
    const expected = row.stage === 'school' ? requiredGates : commonGates;
    requireCondition(typeof row.mappingNote === 'string' && row.mappingNote.length > 15 && equalSet(row.requiredGates, expected), `missing mapping/acceptance gates: ${row.id}`);
  }
  for (const row of matrix.roles) requireCondition(row.accountProfile === 'connected-local' && row.domainAuthority === 'not-qualified' && row.preferenceGrantsAccess === false && typeof row.relationshipRequirement === 'string' && row.relationshipRequirement.length > 10, `role preference cannot grant linked access: ${row.id}`);
  requireCondition(matrix.boundaries?.runtimeAuthorization === false && matrix.boundaries.sourceRightsFromSelector === false && matrix.boundaries.speechFromUiLocale === false && matrix.boundaries.offlineInferenceQualified === false && matrix.boundaries.nativeClientReleased === false, 'matrix must not grant runtime/source/speech/offline/native authority');
  return { task: matrix.task, status: matrix.status, roles: d.roles.length, categories: d.categories.length, interfaceLocales: d.interfaceLocales.length, sourceAnchors: anchors.length, activeSetup: setupInventory(matrix), releasedSlices: 0 };
}

// Engineering diagnosis only. Never an endpoint permission or admission grant.
// Even a complete adult input remains unqualified without accepted release data.
export function inspectCoverageCase(matrix, input) {
  let selection;
  const result = reason => ({ ...selection, releaseQualified: false, runtimeAuthorization: false, reason });
  if (!input || typeof input !== 'object' || Array.isArray(input)) return result('invalid-input');
  const dimensions = { role: 'roles', category: 'categories', interfaceLocale: 'interfaceLocales', ageBand: 'ageBands', modality: 'modalities', device: 'devices', connectivity: 'connectivity' };
  for (const [key, dimension] of Object.entries(dimensions)) if (!matrix.dimensions[dimension].includes(input[key])) return result(`unsupported-${key}`);
  if (input.ageBand === 'minor') return result('verified-guardian-admission-required');
  if (input.device === 'native-client') return result('native-client-not-released');
  if (input.connectivity !== 'online') return result('online-domain-authority-required');
  if (input.modality === 'voice') return result('speech-qualification-required');
  if (['teacher', 'parent', 'organization'].includes(input.role) || input.category === 'employer-sponsored') return result('server-verified-relationship-required');
  if (categoryStages[input.category] === null) return result('category-source-mapping-required');
  if (categoryStages[input.category] === 'school') {
    validateSetup(matrix);
    selection = { outlineStatus: 'unverified', ...schoolChoice(matrix, input) };
    if (selection.reason) return result(selection.reason);
    // Mirror stageForPerson only for an already validated school choice.
    const grade = Number((input.classLevel ?? input.class).slice('Class '.length));
    const stage = grade <= 5 ? 'primary' : grade <= 10 ? 'secondary' : 'higher-secondary';
    if (input.category !== stage) return result('school-category-mismatch');
    // A known withdrawal still applies when language or edition details are missing.
    const blocked = ['withdrawn', 'unavailable'].find(state => input.sourceStatus === state || input.status === state);
    if (blocked) return { ...result('source-' + blocked), outlineStatus: blocked };
  }
  if (input.category === 'competitive' && !matrix.catalog.exams.includes(input.exam)) return result('competitive-target-required');
  if (![input.sourceId, input.sourceVersion, input.sourceLanguage, input.inputLanguage, input.outputLanguage, input.script].every(value => typeof value === 'string' && value.trim().length > 0)) return result('source-and-language-provenance-required');
  const pending = result('release-source-provider-and-founder-acceptance-required');
  if (categoryStages[input.category] !== 'school') return pending;
  validateSchoolEvidence(matrix);
  const evidence = matrix.schoolEvidence;
  const matched = selection.catalogStatus === 'indexed' &&
    ['sourceStatus', 'status'].every(key => !Object.hasOwn(input, key) || input[key] === 'published') &&
    ['current', 'isCurrent'].every(key => !Object.hasOwn(input, key) || input[key] === true) &&
    input.sourceLanguage === evidence.requiredMedium && input.medium === evidence.requiredMedium &&
    input.state == null && input.exam == null &&
    evidence.inventory.outlines.some(row => (input.classLevel ?? input.class) === row.classLevel &&
      ['provider', 'officialUrl', 'verifiedOn', 'sourceKind'].every(key => !Object.hasOwn(input, key) || input[key] === row[key]) &&
      (!Object.hasOwn(input, 'kind') || input.kind === row.sourceKind) &&
      ['sourceId', 'revision', 'sourceVersion', 'sourceSha256', 'subjectId', 'board', 'academicYear'].every(key => input[key] === row[key]));
  return { ...pending, outlineStatus: matched ? 'partial' : 'unverified' };
}

export function coverageReport(matrix) {
  const { reference, inventory } = matrix.schoolEvidence;
  const setup = setupInventory(matrix);
  const unmapped = matrix.catalog.states.filter(state => !matrix.activeSetup.stateAuthorities[state]);
  const lines = ['# Launch coverage matrix — KAN-29', '',
    '**Candidate only. This matrix authorizes no releases.** English is required at launch. An interface translation provides no evidence of teaching, source or speech coverage.', '',
    '## Student school setup', '',
    `At \`${setup.reference}\`, the student onboarding form offers ${setup.choices} board, state and class combinations. ${matrix.catalog.boards.filter(board => board !== 'State').join(', ')} and the ${matrix.catalog.states.length} State options each offer Classes 1–12. The ${setup.classes1to8} choices in Classes 1–8 have no indexed syllabus. The five additional open-school choices appear below.`, '',
    '| Open school | Selectable classes | Authority ID | Authority state |', '| --- | --- | --- | --- |'];
  for (const row of matrix.activeSetup.openSchools) {
    lines.push(`| ${row.board} | ${row.classes.join(', ')} | ${row.authority} | ${row.authorityState ?? '—'} |`);
  }
  lines.push('',
    `The academy index matches ${setup.indexed} authority and class choices, including ${setup.viaAlias} through documented aliases. Only ${setup.choicesWithOutlines} have partial outlines in the two checked bundles. The other ${setup.uncatalogued} mapped choices lack a catalog entry. Another ${setup.unmapped} choices have no mapped authority across ${unmapped.join(', ')}.`, '',
    'The 18 December curriculum source check documents two catalog aliases. Cambridge matches IN-CA for Classes 9–12. West Bengal maps WBBSE to WB-WBBSE for Classes 9–10 and retains WB-WBCHSE for Classes 11–12. IB has no confirmed alias here. Catalog aliases cannot establish edition rights or allow delivery.', '',
    'That dated staging inventory reported 138 board, class and medium selections with 1,000 subjects and 13,969 chapters or units. The two local manifests below cover a smaller set. The counts have different scopes and should never be added together.', '',
    'The inspector keeps selectable choices unverified until the exact source and language evidence matches. It rejects unsupported classes and stale state fields. The draft clears incompatible grades and states when the board changes. The server checks the reviewed profile separately. An English setup default cannot supply missing medium or source language evidence.', '',
    '## School catalog evidence', '',
    `Reference \`${reference}\` contains the academy index dated ${inventory.catalogDate}. It lists ${inventory.authorities} authorities, ${inventory.authorityClasses} authority and class pairs, and ${inventory.subjects} distinct subject entries across classes ${inventory.classes.join(', ')}. The index identifies ${inventory.parsedSyllabuses} parsed syllabus entries, ${inventory.languageGroups} language groups and ${inventory.evidenceGaps} evidence gaps.`, '',
    'The index omits some intended boards, classes and years. Classes 1–8 still need a source inventory. The number of selectable choices cannot establish an all-board coverage percentage.', '',
    `The two checked English curriculum bundles contain ${inventory.outlines.length} partial outlines. The other ${inventory.subjects - inventory.outlines.length} indexed entries remain unverified by these bundles. The counts below describe syllabus structure. Textbook edition rights, assessment coverage and approved representations remain unverified for every row.`, '',
    '| Board | Class | Academic year | Subject | Syllabus version | Book entries | Chapters | Topics |',
    '| --- | --- | --- | --- | --- | ---: | ---: | ---: |');
  for (const row of inventory.outlines) {
    lines.push(`| ${row.board} | ${row.classLevel} | ${row.academicYear} | ${row.subjectId} | ${row.sourceVersion} | ${row.books} | ${row.chapters} | ${row.topics} |`);
  }
  lines.push('',
    'Each source ID identifies a bundle release. Its revision, subject ID, board, class, year, English medium, syllabus version and source digest must also match. The matrix retains this evidence in `schoolEvidence`. An outline describes one subject and provides no approval of a category or class range.', '',
    'A later profile or board change needs a reviewed mapping under [KAN-159](https://visionary-team.atlassian.net/browse/KAN-159). Preserve the previous evidence and check the new selection separately. Neither selection establishes subject mastery.', '',
    '| Evidence state | Interpretation |', '| --- | --- |',
    '| Complete | Requires independently accepted source rights, scope and delivery evidence. No row qualifies. |',
    '| Partial | The exact syllabus has an outline. The learner still needs an authorized source. |',
    '| Unverified | The selection or edition lacks matching evidence. Keep the selection without substituting another edition. |',
    '| Unavailable / source-unavailable | The source is reported unavailable. Check availability again before use. |',
    '| Withdrawn / source-withdrawn | The source has been withdrawn. Stop using the affected version. |', '',
    '## Admission and account boundaries', '',
    'The offline inspector limits outline checks to adults. The reference product separately supports guardian-first admission when enabled. A minor needs current age evidence, a reviewed guardian relationship and confirmed consent. Recheck eligibility on expiry or withdrawal. A profile declaration cannot establish age, enrollment or a linked role. Guardian reports require a separate grant.', '',
    'Admission cases cover learners, guardians and adults. The service distinguishes blocked, pending_guardian and admitted. A guardian link can be absent, requested, approved, linked, revoked or marked renewal_required. Only the service can decide current access.', '',
    '## Category coverage', '', '| Category | Candidate setup stage | Category test evidence | Current release state | Mapping boundary |', '| --- | --- | --- | --- | --- |');
  for (const row of matrix.categories) lines.push(`| ${row.id} | ${row.stage || 'No distinct stage'} | Synthetic fixtures only | Unqualified | ${row.mappingNote} |`);
  lines.push('', '## Role authority', '', '| Role | Account setup | Domain/relationship requirement |', '| --- | --- | --- |');
  for (const row of matrix.roles) lines.push(`| ${row.id} | Connected locally | ${row.relationshipRequirement} |`);
  lines.push('', '## Language preferences', '',
    'When a profile supplies only a preferred language, curriculum and Guide can interpret it differently. The table describes the profile mapping before any provider call. A fallback supplies no evidence for a lesson, translation or speech. Guide remains unqualified.', '',
    '| Preference | Curriculum code | Interface available | Guide locale |', '| --- | --- | --- | --- |');
  for (const label of matrix.catalog.languageChoices) {
    const code = preferenceCodes[label];
    const available = matrix.dimensions.interfaceLocales.includes(code) ? 'Yes' : 'No';
    lines.push('| ' + [label, code, available, guideLabels.includes(label) ? code : 'English fallback'].join(' | ') + ' |');
  }
  lines.push('', '## Candidate language and delivery options', '',
    `- The interface and teaching locale lists contain ${matrix.dimensions.interfaceLocales.join(', ')}.`,
    `- Setup offers ${matrix.catalog.languageChoices.join(', ')} as preferences.`,
    `- Each release requires separate checks for ${matrix.dimensions.languageAxes.join(', ')}.`,
    `- Delivery checks cover ${matrix.dimensions.modalities.join(', ')} across ${matrix.dimensions.devices.join(', ')} in these states — ${matrix.dimensions.connectivity.join(', ')}.`,
    '', '## Open acceptance gates', '', '| Jira gate | Required evidence |', '| --- | --- |');
  for (const gate of matrix.gates) lines.push(`| [${gate.key}](https://visionary-team.atlassian.net/browse/${gate.key}) | ${gate.reason} |`);
  lines.push('', '## Unsupported states and recovery to validate', '', 'These are proposed product acceptance requirements for downstream wiring. The offline inspector supplies reason codes; it does not display these states or enforce product permissions.', '', '| Scenario / diagnostic reason | Required visible outcome | Recovery boundary |', '| --- | --- | --- |',
    '| School stage / school-category-mismatch | Keep the selected class and show its stage. | Classes 1–5 use primary, 6–10 secondary and 11–12 higher-secondary. Do not infer age or source access. |',
    '| Minor / verified-guardian-admission-required | Explain that verified guardian admission is required. | Check current age, relationship and consent evidence through the admission service. |',
    '| Native / native-client-not-released | Identify native delivery as unavailable. | Offer the supported browser journey only when independently available. |',
    '| Offline or reconnecting / online-domain-authority-required | Show saved draft and pending server validation separately. | Reconnect, revalidate current UID/workspace/consent/source/revision and refetch; no silent inference or duplicate commit. |',
    '| Voice / speech-qualification-required | Explain that speech for the chosen language/script/device is not qualified. | Offer text only if that exact text slice is independently accepted and the user chooses it. |',
    '| Linked role / server-verified-relationship-required | Show the missing class/guardian/organization/employer verification. | Verify current scoped membership; never expose private learner history from a selected role. |',
    '| Vocational / category-source-mapping-required | Keep the category visible and identify missing curriculum mapping. | Obtain an accepted vocational/source mapping; never silently use professional content. |',
    '| School / school-board-required, state-board-state-required, school-class-required, stale-school-state, student-school-setup-required | Identify the invalid role, board, state or class. | Request a valid student selection without changing the board or grade. |',
    '| School catalog / unmapped, uncatalogued, indexed | Distinguish a missing authority mapping from an absent or present index entry. | Keep the selection. Require exact edition, language, source rights and admission evidence before delivery. |',
    '| Competitive / competitive-target-required | Request the target exam and exact syllabus/source context. | Other is a preference, not an approved exam or source. |',
    '| Missing provenance / source-and-language-provenance-required | Identify the missing source/version/language/script. | No substituted source, language or edition; retain the original selection. |',
    '| Complete candidate / release-source-provider-and-founder-acceptance-required | Explain that current coverage is unqualified. | Require reviewed source/provider/admission/entitlement and product acceptance before learning delivery. |',
    '| Unknown dimension / unsupported-* | Identify the unsupported selection without a support claim. | Preserve input and offer only separately accepted choices. |');
  lines.push('', '## Product acceptance still required', '',
    'All exposed categories remain in scope. Record the role, admission status, category, source ID, edition, rights, board or exam, medium, six language identities, modality, device, connectivity and entitlements for each proposed release.', '',
    'Verify the connected Teach/Learn and Build journeys from the interface through storage and recovery. Record denied access and obtain founder, source, provider and admission review. KAN-29 remains open pending acceptance. See [the decision worksheet](../visionary/design/KAN29_LAUNCH_COVERAGE_DECISIONS.md) for the remaining decisions.', '',
    'The offline inspector always returns `runtimeAuthorization: false`. The backend retains authority over user identity, workspace, consent, source, billing and admission.', '', '## Source anchors', '');
  lines.push(`Run \`npm run coverage:check\` to validate the candidate and generated report. Run \`node scripts/coverage-matrix.mjs --verify-product <path-to-visionary-app>\` against the active setup checkout to verify ${Object.keys(setupFiles).length} setup and authority files plus the five curriculum and admission files. The checker recounts the catalog and compares each selectable authority and class without executing product code. After review, regenerate this report from \`integration/contracts/launch-coverage.v1.json\` with \`npm run coverage:write\`.`, '',
    'The checker pins these sources independently of the matrix. Review changes to the class generator, setup controls and authority checks before refreshing any digest.', '');
  for (const anchor of matrix.sourceAnchors) lines.push(`- \`${anchor.file}\` — normalized SHA-256 \`${anchor.sha256}\``);
  return lines.join('\n') + '\n';
}
