import { createHash } from 'node:crypto';

export const sha256 = text => createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
const equalSet = (actual, expected) => Array.isArray(actual) && actual.length === expected.length && new Set(actual).size === actual.length && expected.every(value => actual.includes(value));
const requireCondition = (condition, message) => { if (!condition) throw new Error(`Launch coverage: ${message}`); };
// This is a reviewed snapshot, not a general JavaScript data-flow analyzer.
// Pin both producers and consumers independently of the editable matrix. A
// matrix-only rehash must not bless later mutations, aliases or inline options.
// Updating these revisions requires source inspection and a new exact-SHA review.
const reviewedSources = {
  'integration/contracts/product-surface-review.json': '78ced2baab2b3f0080a95e992cb88b8d97856460de2ce2a6f074efde699a634e',
  'frontend/src/components/onboarding/stepConfigs.jsx': 'd3ce5bda017e38e61697bc099d67f2cc2f081c4c912b43f52378f454d0e6b564',
  'frontend/src/components/onboarding/ProductSetupFields.jsx': '0b423579460b86c9d1c32c8d269c8dfd0546f741be2758b12d614190d2e82475',
  'frontend/src/domain/workspace.ts': 'cd820b052fc31c17c1f86f2c0919d259cb2b6019f0517f8d9f5100ca9eddb87d',
  'frontend/tests/curriculum-category-acceptance.test.mjs': '8c7380c8b01a5aefb016fe527461a610740b5c8c186f37b60c4255ccf112d303',
  'backend/upstream/backend/src/auth/firebase-product/profile.ts': '15f841620d57d5dc7d7e1afc494ec1e7e700c7369d15ff771bc924af21466782',
  'frontend/src/lib/onboardingLearningContext.js': 'db69839445a86dcc7d084acb9beb9f6de79a804f87c44bad6d5775e1bd7c4d06',
};
const requiredAnchors = Object.keys(reviewedSources);
const categoryStages = { primary: 'school', secondary: 'school', 'higher-secondary': 'school', competitive: 'competitive', vocational: null, 'higher-education': 'higher_ed', 'independent-adult': 'professional', professional: 'professional', 'employer-sponsored': 'professional' };
const commonGates = ['KAN-60', 'KAN-34', 'KAN-156', 'KAN-158', 'KAN-121', 'KAN-127', 'KAN-116'];
const requiredGates = [...commonGates, 'KAN-44', 'KAN-96'];

// This proposal predates the current catalog. Keep the reference separate from
// the seven local source pins, so changing either side requires another review.
const schoolEvidenceDigest = 'ba1c8eea273a8ae6ccfded206a23f312a3aac6c1b27bb9be196ed17313e5e9f1';
const referenceFiles = {
  'src/learning/academy-catalog.data.ts': '18bda4b0aa8f300608e99f77a693288959ed84edd76255fd8b5f009b6aa1941c',
  'src/admission/student-admission.service.ts': '01d31b3bf05ecf3f7333cb4a98660f78df59300e67a10001f5d199938e17fe8a',
  'src/admission/admission.repository.ts': 'ea8b1fd592efa4bcd9082249e03dfb6c2716881f6430fa8dc2756996df5fe666',
  'prisma/curriculum/cbse-secondary-2026-27.json': '0699a8fafe820feed33bd2e40760e0d92265188657c0fa87bfe2b44d4cebc34e',
  'prisma/curriculum/cisce-mathematics-2027.json': 'b9d2c0dd9055535d95682d913d6a207adb1a9473b948e6e73f62f164249f1d1f',
};

function validateSchoolEvidence(matrix) {
  requireCondition(matrix.schoolEvidence && sha256(JSON.stringify(matrix.schoolEvidence)) === schoolEvidenceDigest,
    'school evidence changed. Compare the original catalog and request a new review.');
}

// Read only the fixed public metadata files. Never execute another checkout's
// TypeScript, fetch a source URL or infer permission from a published syllabus.
export function verifySchoolEvidence(matrix, readProduct) {
  validateSchoolEvidence(matrix);
  const sources = {};
  for (const [file, digest] of Object.entries(referenceFiles)) {
    const text = readProduct('backend/upstream/backend/' + file);
    requireCondition(sha256(text) === digest, `reference source drift: ${file}`);
    sources[file] = text;
  }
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
          topics: chapters.reduce((total, chapter) => total + chapter.topics.length, 0) });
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
  return { reference: matrix.schoolEvidence.reference, matchedFiles: Object.keys(sources).length,
    indexedSubjects: subjects.size, partialOutlines: outlines.length };
}

// Deliberately restricted to the current flat literal selector catalogs. A
// refactor or dynamic expression must receive a reviewed extractor update.
export function selectorValues(source, name, kind = 'ids') {
  requireCondition(/^[A-Z_]+$/.test(name) && ['ids', 'strings'].includes(kind), 'unknown selector grammar');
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
    if (kind === 'strings') values.push(string(item));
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

export function validateCoverage(matrix, read) {
  requireCondition(matrix?.schemaVersion === 1 && matrix.task === 'KAN-29 / SCOPE-02', 'unknown contract');
  requireCondition(matrix.status === 'candidate' && matrix.releaseQualified === false && matrix.founderAcceptance === null, 'candidate cannot claim accepted release coverage');
  requireCondition(Array.isArray(matrix.releasedSlices) && matrix.releasedSlices.length === 0, 'release slices require separately accepted, provenance-qualified evidence');
  validateSchoolEvidence(matrix);
  const anchors = matrix.sourceAnchors;
  requireCondition(Array.isArray(anchors), 'source anchors missing');
  const seen = new Set();
  for (const anchor of anchors) {
    const file = anchor?.file;
    requireCondition(typeof file === 'string' && /^(frontend\/(src|tests)\/|backend\/upstream\/backend\/src\/|integration\/contracts\/)/.test(file) && !file.includes('..') && !file.includes('\\') && !seen.has(file), 'invalid or duplicate source anchor');
    requireCondition(/^[a-f0-9]{64}$/.test(anchor.sha256) && sha256(read(file)) === anchor.sha256, `source drift: ${file}`);
    requireCondition(anchor.sha256 === reviewedSources[file], `reviewed source revision drift: ${file}; matrix-only rehash is insufficient`);
    seen.add(file);
  }
  requireCondition(equalSet([...seen], requiredAnchors), 'required source anchors missing or replaced');
  const inventoryPath = 'integration/contracts/product-surface-review.json';
  requireCondition(seen.has(inventoryPath), 'source inventory anchor missing');
  const inventory = JSON.parse(read(inventoryPath)), d = matrix.dimensions;
  requireCondition(d && equalSet(d.roles, inventory.roles), 'five-role coverage drift');
  requireCondition(equalSet(d.categories, inventory.categories), 'category coverage drift');
  requireCondition(equalSet(d.interfaceLocales, inventory.interfaceLocales) && equalSet(d.teachingLocaleTypes, inventory.teachingLocaleTypes), 'locale dimensions drift');
  requireCondition(equalSet(d.languageAxes, ['interface', 'source', 'input', 'output', 'script', 'speech']), 'language identities must remain separate');
  requireCondition(equalSet(d.ageBands, ['adult', 'minor']) && equalSet(d.educationStages, ['school', 'higher_ed', 'competitive', 'professional']), 'admission/stage dimensions incomplete');
  requireCondition(equalSet(d.modalities, ['text', 'voice', 'visual', 'build']) && equalSet(d.devices, ['desktop-browser', 'mobile-browser', 'native-client']) && equalSet(d.connectivity, ['online', 'offline', 'reconnecting']), 'modality/device/connectivity dimensions incomplete');
  requireCondition(Array.isArray(matrix.categories) && equalSet(matrix.categories.map(row => row.id), d.categories), 'every category needs one explicit matrix row');
  requireCondition(Array.isArray(matrix.roles) && equalSet(matrix.roles.map(row => row.id), d.roles), 'every role needs an authority row');
  requireCondition(matrix.admission?.candidateServer === 'adult-only' && matrix.admission.minorActivation === 'blocked' && matrix.admission.ageDeclarationIsVerification === false, 'guardian admission cannot be granted by a matrix');
  requireCondition(matrix.catalog?.choicesAreCoverage === false && Array.isArray(matrix.catalog.boards) && matrix.catalog.boards.length === 5 && Array.isArray(matrix.catalog.languageChoices) && matrix.catalog.languageChoices.length === 14, 'selector choices are not source qualification');
  const choicesPath = 'frontend/src/components/onboarding/stepConfigs.jsx';
  requireCondition(seen.has(choicesPath), 'selector source anchor missing');
  const choices = read(choicesPath);
  for (const [key, name, kind] of [['boards', 'BOARDS', 'ids'], ['languageChoices', 'LANGUAGES', 'strings'], ['states', 'INDIAN_STATES', 'strings'], ['classes', 'CLASSES', 'strings'], ['teacherCategories', 'TEACHER_CATEGORIES', 'ids'], ['organizationTypes', 'ORG_TYPES', 'ids']]) requireCondition(equalSet(matrix.catalog[key], selectorValues(choices, name, kind)), `selector drift: ${key}`);
  requireCondition(equalSet(matrix.catalog.exams, [...selectorValues(choices, 'COMPETITIVE_TARGETS'), 'Other']), 'active competitive-exam choices drift');
  const gates = new Set(matrix.gates?.map(gate => gate.key));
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
  return { task: matrix.task, status: matrix.status, roles: d.roles.length, categories: d.categories.length, interfaceLocales: d.interfaceLocales.length, sourceAnchors: anchors.length, releasedSlices: 0 };
}

// Engineering diagnosis only. Never an endpoint permission or admission grant.
// Even a complete adult input remains unqualified without accepted release data.
export function inspectCoverageCase(matrix, input) {
  const result = reason => ({ releaseQualified: false, runtimeAuthorization: false, reason });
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
    if (!matrix.catalog.boards.includes(input.board)) return result('school-board-required');
    if (input.board === 'State' && !matrix.catalog.states.includes(input.state)) return result('state-board-state-required');
    if (!matrix.catalog.classes.includes(input.classLevel ?? input.class) ||
        (input.classLevel !== undefined && input.class !== undefined && input.classLevel !== input.class)) return result('school-class-required');
  }
  if (input.category === 'competitive' && !matrix.catalog.exams.includes(input.exam)) return result('competitive-target-required');
  if (![input.sourceId, input.sourceVersion, input.sourceLanguage, input.inputLanguage, input.outputLanguage, input.script].every(value => typeof value === 'string' && value.trim().length > 0)) return result('source-and-language-provenance-required');
  const pending = result('release-source-provider-and-founder-acceptance-required');
  if (categoryStages[input.category] !== 'school') return pending;
  if (['withdrawn', 'unavailable'].includes(input.sourceStatus)) {
    return { ...result('source-' + input.sourceStatus), outlineStatus: input.sourceStatus };
  }
  validateSchoolEvidence(matrix);
  const evidence = matrix.schoolEvidence;
  const matched = (input.sourceStatus === undefined || input.sourceStatus === 'published') &&
    input.sourceLanguage === evidence.requiredMedium && input.medium === evidence.requiredMedium &&
    input.state == null && input.exam == null &&
    evidence.inventory.outlines.some(row => (input.classLevel ?? input.class) === row.classLevel &&
      ['sourceId', 'revision', 'sourceVersion', 'sourceSha256', 'subjectId', 'board', 'academicYear'].every(key => input[key] === row[key]));
  return { ...pending, outlineStatus: matched ? 'partial' : 'unverified' };
}

export function coverageReport(matrix) {
  const { reference, inventory } = matrix.schoolEvidence;
  const lines = ['# Launch coverage matrix — KAN-29', '',
    '**Candidate only. This matrix authorizes no releases.** English is required at launch. An interface translation provides no evidence of teaching, source or speech coverage.', '',
    '## School catalog evidence', '',
    `Reference \`${reference}\` contains the academy index dated ${inventory.catalogDate}. It lists ${inventory.authorities} authorities, ${inventory.authorityClasses} authority and class pairs, and ${inventory.subjects} distinct subject entries across classes ${inventory.classes.join(', ')}. The index identifies ${inventory.parsedSyllabuses} parsed syllabus entries, ${inventory.languageGroups} language groups and ${inventory.evidenceGaps} evidence gaps.`, '',
    'The index does not enumerate all intended boards, classes or years. Coverage outside it remains unverified. Classes 1–8 still need an inventory. No all-board coverage percentage can be inferred.', '',
    `The two checked English curriculum bundles contain ${inventory.outlines.length} partial outlines. The other ${inventory.subjects - inventory.outlines.length} indexed entries remain unverified by these bundles. The counts below describe syllabus structure. Textbook edition rights, assessment coverage and approved representations remain unverified for every row.`, '',
    '| Board | Class | Academic year | Subject | Syllabus version | Book entries | Chapters | Topics |',
    '| --- | --- | --- | --- | --- | ---: | ---: | ---: |'];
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
    'The original coverage endpoint limits its checks to adults. The reference product separately supports guardian-first admission when enabled. A minor needs current age evidence, a reviewed guardian relationship and confirmed consent. Recheck eligibility on expiry or withdrawal. A profile declaration cannot establish age, enrollment or a linked role. Guardian reports require a separate grant.', '',
    '## Category coverage', '', '| Category | Candidate setup stage | Category test evidence | Current release state | Mapping boundary |', '| --- | --- | --- | --- | --- |');
  for (const row of matrix.categories) lines.push(`| ${row.id} | ${row.stage || 'No distinct stage'} | Synthetic fixtures only | Unqualified | ${row.mappingNote} |`);
  lines.push('', '## Role authority', '', '| Role | Account setup | Domain/relationship requirement |', '| --- | --- | --- |');
  for (const row of matrix.roles) lines.push(`| ${row.id} | Connected locally | ${row.relationshipRequirement} |`);
  lines.push('', '## Candidate language and delivery options', '',
    `- The interface and teaching locale lists contain ${matrix.dimensions.interfaceLocales.join(', ')}.`,
    `- Setup offers ${matrix.catalog.languageChoices.join(', ')} as preferences.`,
    `- Each release requires separate checks for ${matrix.dimensions.languageAxes.join(', ')}.`,
    `- Board choices include ${matrix.catalog.boards.join(', ')}. A state board also requires the state.`,
    `- Delivery checks cover ${matrix.dimensions.modalities.join(', ')} across ${matrix.dimensions.devices.join(', ')} in these states — ${matrix.dimensions.connectivity.join(', ')}.`,
    '', '## Open acceptance gates', '', '| Jira gate | Required evidence |', '| --- | --- |');
  for (const gate of matrix.gates) lines.push(`| [${gate.key}](https://visionary-team.atlassian.net/browse/${gate.key}) | ${gate.reason} |`);
  lines.push('', '## Unsupported states and recovery to validate', '', 'These are proposed product acceptance requirements for downstream wiring. The offline inspector supplies reason codes; it does not display these states or enforce product permissions.', '', '| Scenario / diagnostic reason | Required visible outcome | Recovery boundary |', '| --- | --- | --- |',
    '| Minor / verified-guardian-admission-required | Explain that verified guardian admission is required. | Check current age, relationship and consent evidence through the admission service. |',
    '| Native / native-client-not-released | Identify native delivery as unavailable. | Offer the supported browser journey only when independently available. |',
    '| Offline or reconnecting / online-domain-authority-required | Show saved draft and pending server validation separately. | Reconnect, revalidate current UID/workspace/consent/source/revision and refetch; no silent inference or duplicate commit. |',
    '| Voice / speech-qualification-required | Explain that speech for the chosen language/script/device is not qualified. | Offer text only if that exact text slice is independently accepted and the user chooses it. |',
    '| Linked role / server-verified-relationship-required | Show the missing class/guardian/organization/employer verification. | Verify current scoped membership; never expose private learner history from a selected role. |',
    '| Vocational / category-source-mapping-required | Keep the category visible and identify missing curriculum mapping. | Obtain an accepted vocational/source mapping; never silently use professional content. |',
    '| School / school-board-required, state-board-state-required, school-class-required | Request the missing curriculum context. | Preserve input; board/state/class labels still require exact source edition and rights. |',
    '| Competitive / competitive-target-required | Request the target exam and exact syllabus/source context. | Other is a preference, not an approved exam or source. |',
    '| Missing provenance / source-and-language-provenance-required | Identify the missing source/version/language/script. | No substituted source, language or edition; retain the original selection. |',
    '| Complete candidate / release-source-provider-and-founder-acceptance-required | Explain that current coverage is unqualified. | Require reviewed source/provider/admission/entitlement and product acceptance before learning delivery. |',
    '| Unknown dimension / unsupported-* | Identify the unsupported selection without a support claim. | Preserve input and offer only separately accepted choices. |');
  lines.push('', '## Product acceptance still required', '',
    'All exposed categories remain in scope. Record the role, admission status, category, source ID, edition, rights, board or exam, medium, six language identities, modality, device, connectivity and entitlements for each proposed release.', '',
    'Verify the connected Teach/Learn and Build journeys from the interface through storage and recovery. Record denied access and obtain founder, source, provider and admission review. KAN-29 remains open pending acceptance. See [the decision worksheet](../visionary/design/KAN29_LAUNCH_COVERAGE_DECISIONS.md) for the remaining decisions.', '',
    'The offline inspector always returns `runtimeAuthorization: false`. The backend retains authority over user identity, workspace, consent, source, billing and admission.', '', '## Source anchors', '');
  lines.push('Run `npm run coverage:check` to validate the candidate and generated report. Run `node scripts/coverage-matrix.mjs --verify-product <path-to-visionary-app>` against the reference checkout to verify all five source hashes and recount the catalog. After review, regenerate this report from `integration/contracts/launch-coverage.v1.json` with `npm run coverage:write`.', '',
    'The checker pins the following seven sources from the original candidate independently of the matrix. Review any changed producers, consumers and authority checks before integration with newer onboarding and account code.', '');
  for (const anchor of matrix.sourceAnchors) lines.push(`- \`${anchor.file}\` — normalized SHA-256 \`${anchor.sha256}\``);
  return lines.join('\n') + '\n';
}
