import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverageReport, inspectCoverageCase, schoolClassChoices, selectorValues, sha256, validateCoverage, verifySchoolEvidence } from '../lib/launch-coverage.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const matrix = JSON.parse(read('integration/contracts/launch-coverage.v1.json'));
const copy = () => structuredClone(matrix);
const adult = { role: 'student', category: 'higher-education', interfaceLocale: 'en', ageBand: 'adult', modality: 'text', device: 'desktop-browser', connectivity: 'online' };

test('source-backed candidate retains five roles, nine categories and separate language identities', () => {
  const { activeSetup, ...candidate } = validateCoverage(matrix, read);
  assert.deepEqual(candidate, { task: 'KAN-29 / SCOPE-02', status: 'candidate', roles: 5, categories: 9, interfaceLocales: 3, sourceAnchors: 8, releasedSlices: 0 });
  assert.deepEqual(activeSetup, {
    reference: '70a8d80b2788291ac068ce45f0eaca7ac22da016',
    choices: 437, classes1to8: 288, indexed: 94, viaAlias: 6, uncatalogued: 235, unmapped: 108, choicesWithOutlines: 4,
  });
  assert.equal(read('docs/architecture/LAUNCH_COVERAGE_MATRIX.md').replaceAll('\r\n', '\n'), coverageReport(matrix));
  assert.equal(matrix.categories.find(row => row.id === 'vocational').stage, null);
});

test('missing or duplicate exposed role/category rows cannot quietly shrink coverage scope', () => {
  for (const mutate of [m => m.categories.pop(), m => m.roles.pop(), m => m.categories.push(m.categories[0]), m => m.dimensions.categories.pop(), m => m.dimensions.roles.push('superadmin')]) {
    const candidate = copy(); mutate(candidate); assert.throws(() => validateCoverage(candidate, read));
  }
});

test('selector labels cannot become accepted source coverage or implicit language fallback', () => {
  for (const mutate of [m => { m.catalog.boards[0] = 'Invented board'; }, m => { m.catalog.exams = ['JEE Main']; }, m => { m.catalog.languageChoices.pop(); }, m => { m.dimensions.languageAxes = ['interface', 'output']; }, m => { m.catalog.choicesAreCoverage = true; }]) {
    const candidate = copy(); mutate(candidate); assert.throws(() => validateCoverage(candidate, read));
  }
});

test('literal extraction rejects dynamic or ambiguous declarations and rehash cannot bless a refactor', () => {
  assert.deepEqual(selectorValues('export const VALUES = [{ id: "[a]", label: "b]" }];', 'VALUES'), ['[a]']);
  assert.deepEqual(selectorValues('export const VALUES = ["en", "hi"].map((l) => ({ id: l, label: l }));', 'VALUES', 'strings'), ['en', 'hi']);
  for (const declaration of [
    'export const VALUES = [{ id: "a" }, ...extra];',
    'export const VALUES = [{ id: "a" + suffix }];',
    'export const VALUES = [{ id: enabled ? "a" : "b" }];',
    'export const VALUES = [{ id: "a", id: "b" }];',
    'export const VALUES = [{ label: "id: fake" }];',
    'export const VALUES = [/* { id: "a" } */ actual];',
    'export const VALUES = [{ id: "a" }].filter(enabled);',
    'export const VALUES = [{ id: "a" }].concat(extra);',
  ]) assert.throws(() => selectorValues(declaration, 'VALUES'));
  assert.throws(() => selectorValues('export const VALUES = ["a"].map((l) => ({ id: prefix + l, label: l }));', 'VALUES', 'strings'));
  const file = 'frontend/src/components/onboarding/stepConfigs.jsx';
  const changed = read(file).replace('id: "CBSE"', 'id: "CBSE" + suffix');
  const candidate = copy(); candidate.sourceAnchors.find(anchor => anchor.file === file).sha256 = sha256(changed);
  assert.throws(() => validateCoverage(candidate, anchor => anchor === file ? changed : read(anchor)), /reviewed source revision drift/);
});

test('matrix-only rehash cannot hide later catalog mutations or changed consumer/authority sources', () => {
  for (const anchor of matrix.sourceAnchors) {
    const file = anchor.file;
    let changed = read(file) + '\n// changed after the reviewed snapshot\n';
    if (file.endsWith('/stepConfigs.jsx')) changed = read(file) + '\nBOARDS.push({ id: "ExtraBoard", label: "Extra Board" });\n';
    if (file.endsWith('/ProductSetupFields.jsx')) changed = read(file).replace('options={schoolLevelsFor(data.board)}', 'options={schoolLevelsFor()}');
    assert.notEqual(changed, read(file));
    const candidate = copy(); candidate.sourceAnchors.find(row => row.file === file).sha256 = sha256(changed);
    assert.throws(() => validateCoverage(candidate, source => source === file ? changed : read(source)), /reviewed source revision drift/);
  }
});

test('local setup matches the product index and all eight partial English outlines', () => {
  const evidence = verifySchoolEvidence(matrix, read);
  assert.equal(evidence.activeSetup.reference, evidence.reference);
  assert.equal(evidence.activeSetup.matchedFiles, 18);
  assert.equal(evidence.matchedFiles, 5);
  assert.equal(evidence.indexedSubjects, 2288);
  assert.equal(evidence.partialOutlines, 8);
  assert.equal(evidence.activeSetup.choices, 437);
  assert.equal(evidence.activeSetup.indexed, 94);
  assert.equal(evidence.activeSetup.choicesWithOutlines, 4);
});

test('the setup parser reads the standard range and exact certificate choices without running product code', () => {
  const source = read('frontend/src/lib/productSetup.js');
  const { classes, openSchools } = schoolClassChoices(source);
  assert.deepEqual(classes, [
    'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5', 'Class 6',
    'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12',
  ]);
  assert.deepEqual(openSchools, new Map([
    ['NIOS', ['Class 10', 'Class 12']],
    ['Assam State Open School', ['Class 12']],
    ['BOSSE', ['Class 10', 'Class 12']],
  ]));
  for (const [from, to] of [
    ['length: 12', 'length: getLength()'],
    ['index + 1', 'index + 2'],
    ['label: id', 'label: translate(id)'],
    ["['BOSSE', openSchoolCertificateLevels]", "['NIOS', openSchoolCertificateLevels]"],
    ["['BOSSE', openSchoolCertificateLevels]", "['BOSSE', extraClasses()]"],
    ['openSchoolLevels.get(board)', 'openSchoolLevels.get(other)'],
  ]) {
    const changed = source.replace(from, to);
    assert.notEqual(changed, source);
    assert.throws(() => schoolClassChoices(changed));
  }
});

test('a changed class generator, certificate list or consumer invalidates both checks', () => {
  for (const [file, from, to] of [
    ['frontend/src/lib/productSetup.js', 'length: 12', 'length: 13'],
    ['frontend/src/lib/productSetup.js', "id: 'Class 10'", "id: 'Class 9'"],
    ['frontend/src/lib/productSetup.js', "['BOSSE', openSchoolCertificateLevels]", "['BOSSE', standardClasses]"],
    ['frontend/src/components/onboarding/stepConfigs.jsx', 'CLASSES = schoolLevelsFor()', "CLASSES = schoolLevelsFor('NIOS')"],
    ['frontend/src/components/onboarding/ProductSetupFields.jsx', 'options={schoolLevelsFor(data.board)}', 'options={schoolLevelsFor()}'],
  ]) {
    const changed = read(file).replace(from, to);
    assert.notEqual(changed, read(file));
    const readChanged = path => path === file ? changed : read(path);
    const candidate = copy();
    const anchor = candidate.sourceAnchors.find(row => row.file === file);
    assert.ok(anchor, file);
    anchor.sha256 = sha256(changed);
    assert.throws(() => validateCoverage(candidate, readChanged), /reviewed source revision drift/);
    assert.throws(() => verifySchoolEvidence(candidate, readChanged), /reference source drift/);
  }
});

test('source anchors, actual category mappings and every required acceptance gate cannot be dropped', () => {
  for (const mutate of [
    m => { m.sourceAnchors.pop(); },
    m => { m.categories.find(row => row.id === 'vocational').stage = 'professional'; },
    m => { m.categories.find(row => row.id === 'primary').stage = 'higher_ed'; },
    m => { m.gates = m.gates.filter(gate => gate.key !== 'KAN-116'); m.categories.forEach(row => { row.requiredGates = row.requiredGates.filter(key => key !== 'KAN-116'); }); },
    m => { m.categories[0].requiredGates = ['KAN-60']; },
    m => { m.categories[0].requiredGates = m.categories[0].requiredGates.filter(key => key !== 'KAN-34'); },
    m => { m.categories[0].requiredGates.push('KAN-60'); },
  ]) { const candidate = copy(); mutate(candidate); assert.throws(() => validateCoverage(candidate, read)); }
});

test('source changes and non-source/private/path-traversal anchors require explicit review', () => {
  assert.throws(() => validateCoverage(matrix, file => read(file) + '\nchanged'), /source drift/);
  for (const file of ['backend/upstream/backend/.env', '../README.md', '/README.md', 'frontend\\src\\private.js']) {
    const candidate = copy(); candidate.sourceAnchors[0].file = file; assert.throws(() => validateCoverage(candidate, read), /invalid/);
  }
});

test('synthetic fixtures, role preferences and admission declarations cannot close real release gates', () => {
  for (const mutate of [m => { m.releaseQualified = true; }, m => { m.releasedSlices.push({ sourceId: 'synthetic', accepted: true }); }, m => { m.categories[0].released = true; }, m => { m.categories[0].coverage = 'supported'; }, m => { m.roles[1].preferenceGrantsAccess = true; }, m => { m.admission.offlineInspector = 'all'; }, m => { m.admission.minorActivation = 'active'; }, m => { m.gates[0].state = 'accepted'; }, m => { m.boundaries.speechFromUiLocale = true; }]) {
    const candidate = copy(); mutate(candidate); assert.throws(() => validateCoverage(candidate, read));
  }
});

test('diagnostic cases distinguish unknown locale, guardian, speech, native, offline and relationship gates', () => {
  const reason = changes => inspectCoverageCase(matrix, { ...adult, ...changes }).reason;
  assert.equal(reason({ interfaceLocale: 'ta' }), 'unsupported-interfaceLocale');
  assert.equal(reason({ ageBand: 'minor' }), 'verified-guardian-admission-required');
  assert.equal(reason({ modality: 'voice' }), 'speech-qualification-required');
  assert.equal(reason({ device: 'native-client' }), 'native-client-not-released');
  assert.equal(reason({ connectivity: 'offline' }), 'online-domain-authority-required');
  assert.equal(reason({ role: 'parent', verifiedRelationship: true }), 'server-verified-relationship-required');
  assert.equal(reason({ category: 'employer-sponsored' }), 'server-verified-relationship-required');
  assert.equal(reason({ category: 'secondary', board: 'State' }), 'state-board-state-required');
  assert.equal(reason({ category: 'primary' }), 'school-board-required');
  assert.equal(reason({ category: 'primary', board: 'CBSE' }), 'school-class-required');
  assert.equal(reason({ category: 'competitive' }), 'competitive-target-required');
  assert.equal(reason({ category: 'vocational' }), 'category-source-mapping-required');
  assert.equal(reason({}), 'source-and-language-provenance-required');
});

test('curriculum context and source identifiers cannot masquerade as qualification', () => {
  const source = { sourceId: 'claimed-source', sourceVersion: '1', sourceLanguage: 'en', inputLanguage: 'en', outputLanguage: 'en', script: 'Latn' };
  for (const context of [{ category: 'primary', board: 'CBSE', class: 'Class 1' }, { category: 'competitive', exam: 'Other' }]) {
    assert.equal(inspectCoverageCase(matrix, { ...adult, ...source, ...context }).reason, 'release-source-provider-and-founder-acceptance-required');
  }
  for (const value of [null, {}, [], 1, true, '   ']) assert.equal(inspectCoverageCase(matrix, { ...adult, ...source, sourceId: value }).reason, 'source-and-language-provenance-required');
});

test('all declared role/category/locale/admission/delivery combinations remain non-authorizing', () => {
  const d = matrix.dimensions; let checked = 0;
  for (const role of d.roles) for (const category of d.categories) for (const interfaceLocale of d.interfaceLocales) for (const ageBand of d.ageBands) for (const modality of d.modalities) for (const device of d.devices) for (const connectivity of d.connectivity) {
    const result = inspectCoverageCase(matrix, { role, category, interfaceLocale, ageBand, modality, device, connectivity });
    assert.equal(result.runtimeAuthorization, false); assert.equal(result.releaseQualified, false); checked++;
  }
  assert.equal(checked, 9720);
});

test('a complete self-asserted source/language tuple is still not founder/provider/source acceptance', () => {
  const result = inspectCoverageCase(matrix, { ...adult, sourceId: 'claimed-source', sourceVersion: '1', sourceLanguage: 'en', inputLanguage: 'en', outputLanguage: 'en', script: 'Latn', founderAccepted: true, providerQualified: true });
  assert.equal(result.reason, 'release-source-provider-and-founder-acceptance-required');
  assert.equal(result.runtimeAuthorization, false); assert.equal(result.releaseQualified, false);
});

const school = {
  ...adult, category: 'secondary', board: 'CBSE', classLevel: 'Class 9', subjectId: 'mathematics',
  sourceId: 'cbse-class9-2026-27-en-r2', sourceVersion: '2026-27', academicYear: '2026-27',
  sourceSha256: '932ea66d6fbfcefce8182f28ab921c886187f5dea674321088b5c7230bbe6c32',
  sourceLanguage: 'en', medium: 'en', revision: 2, inputLanguage: 'en', outputLanguage: 'en', script: 'Latn',
};

test('only the five selectable open-school certificates reach the index and none inherit an English outline', () => {
  for (const [board, authority, state, levels] of [
    ['NIOS', 'NIOS', null, [10, 12]], ['Assam State Open School', 'AS-ASOS', 'Assam', [12]], ['BOSSE', 'SK-BOSSE', 'Sikkim', [10, 12]],
  ]) {
    for (let grade = 1; grade <= 12; grade++) {
      const result = inspectCoverageCase(matrix, { ...school, board, classLevel: 'Class ' + grade });
      if (levels.includes(grade)) {
        assert.equal(result.authority, authority);
        assert.equal(result.authorityState, state);
        assert.equal(result.catalogStatus, 'indexed');
      } else {
        assert.equal(result.reason, 'school-class-required');
        assert.equal(result.catalogStatus, 'invalid');
      }
      assert.equal(result.outlineStatus, 'unverified');
      assert.equal(result.runtimeAuthorization, false);
      assert.equal(result.releaseQualified, false);
    }
  }
});

test('the generated setup table shows the actual open-school choices and their exact catalog identities', () => {
  const rows = coverageReport(matrix).split('\n').filter(line => /^\| (NIOS|Assam State Open School|BOSSE) \|/.test(line));
  assert.deepEqual(rows, [
    '| NIOS | Class 10, Class 12 | NIOS | — |',
    '| Assam State Open School | Class 12 | AS-ASOS | Assam |',
    '| BOSSE | Class 10, Class 12 | SK-BOSSE | Sikkim |',
  ]);
});

test('exact authority and grade distinguish missing mappings, absent index rows and unverified selections', () => {
  for (const [board, state, grade, authority, status] of [
    ['CBSE', undefined, 1, 'CBSE', 'uncatalogued'], ['IB', undefined, 9, 'IB', 'uncatalogued'],
    ['Cambridge', undefined, 10, 'Cambridge', 'indexed'], ['State', 'Gujarat', 10, null, 'unmapped'],
    ['State', 'West Bengal', 10, 'WBBSE', 'indexed'], ['State', 'West Bengal', 11, 'WB-WBCHSE', 'indexed'],
    ['State', 'Telangana', 10, 'TG-BSE', 'indexed'], ['State', 'Telangana', 12, 'TG-BIE', 'indexed'],
    ['State', 'Andhra Pradesh', 12, 'AP-BSE', 'uncatalogued'], ['State', 'Sikkim', 12, null, 'unmapped'],
  ]) {
    const result = inspectCoverageCase(matrix, { ...adult, category: 'secondary', board, state, classLevel: 'Class ' + grade });
    assert.equal(result.authority, authority);
    assert.equal(result.catalogStatus, status);
    assert.equal(result.outlineStatus, 'unverified');
    assert.equal(result.runtimeAuthorization, false);
    assert.equal(result.releaseQualified, false);
  }
});

test('the two documented catalog aliases only match their indexed grades and never authorize delivery', () => {
  for (const [board, state] of [['Cambridge', undefined], ['State', 'West Bengal']]) {
    for (let grade = 1; grade <= 12; grade++) {
      const result = inspectCoverageCase(matrix, { ...adult, board, state, classLevel: 'Class ' + grade,
        category: grade > 10 ? 'higher-secondary' : grade >= 9 ? 'secondary' : 'primary' });
      assert.equal(result.authority, state ? grade > 10 ? 'WB-WBCHSE' : 'WBBSE' : 'Cambridge');
      assert.equal(result.catalogAuthority, state ? grade > 10 ? 'WB-WBCHSE' : 'WB-WBBSE' : 'IN-CA');
      assert.equal(result.catalogStatus, grade >= 9 ? 'indexed' : 'uncatalogued');
      assert.equal(result.outlineStatus, 'unverified');
      assert.equal(result.runtimeAuthorization, false);
      assert.equal(result.releaseQualified, false);
    }
  }
  for (const board of ['IN-CA', 'WB-WBBSE']) {
    const result = inspectCoverageCase(matrix, { ...adult, category: 'secondary', board, classLevel: 'Class 10' });
    assert.equal(result.catalogStatus, 'invalid');
  }
});

test('stale state, fabricated selectors and incompatible role or grade never resolve a school outline', () => {
  for (const change of [
    { state: 'Bihar' }, { board: 'BOSSE', state: 'Sikkim', classLevel: 'Class 10' },
    { board: 'State', state: 'Unknown' }, { board: 'SK-BOSSE' }, { board: 'constructor' },
    { classLevel: 'Class 13' }, { class: 'Class 10' }, { role: 'professional' },
  ]) {
    const result = inspectCoverageCase(matrix, { ...school, ...change });
    assert.equal(result.catalogStatus, 'invalid');
    assert.equal(result.authority, undefined);
    assert.equal(result.outlineStatus, 'unverified');
  }
  for (const change of [{ medium: undefined }, { sourceLanguage: undefined }, { medium: 'bn' }]) {
    const result = inspectCoverageCase(matrix, { ...school, ...change });
    assert.equal(result.catalogStatus, 'indexed');
    assert.equal(result.outlineStatus, 'unverified');
  }
});

test('a matrix edit cannot add a school choice or supply a missing authority', () => {
  for (const mutate of [
    m => { m.activeSetup = { reference: 'a'.repeat(40) }; },
    m => { m.activeSetup.openSchools[0].classes.push('Class 11'); },
    m => { m.activeSetup.stateAuthorities.Gujarat = 'GJ-GSEB'; },
    m => { m.catalog.states.push('Unknown'); },
  ]) {
    const candidate = copy();
    mutate(candidate);
    assert.throws(() => validateCoverage(candidate, read), /setup/);
    assert.throws(() => inspectCoverageCase(candidate, school), /setup/);
    assert.throws(() => verifySchoolEvidence(candidate, () => 'changed'), /setup/);
  }
});

test('a pinned English syllabus supplies a partial outline, never a book licence, assessment or release', () => {
  const result = inspectCoverageCase(matrix, { ...school, founderAccepted: true, rights: 'granted', coverage: 'complete' });
  assert.equal(result.outlineStatus, 'partial');
  assert.equal(result.runtimeAuthorization, false);
  assert.equal(result.releaseQualified, false);
  assert.equal(result.reason, 'release-source-provider-and-founder-acceptance-required');
  const { inventory } = matrix.schoolEvidence;
  assert.equal(inventory.subjects, 2288);
  assert.equal(inventory.outlines.length, 8);
  assert.equal(inventory.outlines.reduce((sum, row) => sum + row.chapters, 0), 114);
  assert.equal(inventory.outlines.reduce((sum, row) => sum + row.topics, 0), 428);
  for (const row of inventory.outlines) {
    const inspected = inspectCoverageCase(matrix, { ...school, ...row });
    assert.equal(inspected.outlineStatus, 'partial', row.sourceId);
    assert.equal(inspected.releaseQualified, false);
    assert.equal(inspected.runtimeAuthorization, false);
  }
});

test('withdrawal and unavailability override the outline and unknown editions cannot inherit evidence', () => {
  for (const [change, expected] of [
    [{ sourceStatus: 'withdrawn' }, 'withdrawn'], [{ sourceStatus: 'unavailable' }, 'unavailable'],
    [{ sourceStatus: 'draft' }, 'unverified'], [{ sourceStatus: 'complete' }, 'unverified'],
    [{ subjectId: 'history' }, 'unverified'], [{ sourceVersion: 'later' }, 'unverified'],
    [{ sourceId: 'cbse-class10-2026-27-en-r2' }, 'unverified'], [{ sourceSha256: 'a'.repeat(64) }, 'unverified'],
    [{ classLevel: 'Class 10' }, 'unverified'], [{ academicYear: '2027-28' }, 'unverified'],
    [{ board: 'CISCE' }, 'unverified'], [{ sourceLanguage: 'hi' }, 'unverified'],
    [{ medium: 'hi' }, 'unverified'], [{ medium: undefined }, 'unverified'],
    [{ revision: 1 }, 'unverified'], [{ revision: undefined }, 'unverified'],
    [{ exam: 'NEET' }, 'unverified'], [{ state: 'Bihar' }, 'unverified'],
    [{ interfaceLocale: 'bn' }, 'partial'],
  ]) {
    const result = inspectCoverageCase(matrix, { ...school, ...change });
    assert.equal(result.outlineStatus, expected, JSON.stringify(change));
    if (['withdrawn', 'unavailable'].includes(expected)) {
      assert.equal(result.reason, 'source-' + expected);
      assert.match(coverageReport(matrix), new RegExp(result.reason));
    }
    assert.equal(result.runtimeAuthorization, false);
    assert.equal(result.releaseQualified, false);
  }
});

test('both publication fields and the current edition must agree before an outline can count', () => {
  const outline = { ...school, ...matrix.schoolEvidence.inventory.outlines[0] };
  for (const [change, state] of [
    [{ status: 'withdrawn' }, 'withdrawn'],
    [{ status: 'unavailable', sourceStatus: 'published' }, 'unavailable'],
    [{ status: 'withdrawn', sourceStatus: 'unavailable' }, 'withdrawn'],
    [{ sourceStatus: 'withdrawn', script: '' }, 'withdrawn'],
    [{ sourceStatus: 'unavailable', sourceVersion: '' }, 'unavailable'],
    [{ status: 'draft' }, 'unverified'],
    [{ status: null }, 'unverified'],
    [{ current: false }, 'unverified'],
    [{ current: 'true' }, 'unverified'],
    [{ isCurrent: false }, 'unverified'],
    [{ current: true, isCurrent: false }, 'unverified'],
    [{ isCurrent: 'true' }, 'unverified'],
    [{ isCurrent: true, current: true, status: 'published' }, 'partial'],
    [{ current: null }, 'unverified'],
    [{ current: true, status: 'published', sourceStatus: 'published' }, 'partial'],
  ]) {
    const result = inspectCoverageCase(matrix, { ...outline, ...change });
    assert.equal(result.outlineStatus, state, JSON.stringify(change));
    assert.equal(result.releaseQualified, false);
    assert.equal(result.runtimeAuthorization, false);
    if (state === 'withdrawn' || state === 'unavailable') assert.equal(result.reason, 'source-' + state);
  }
  assert.equal(inspectCoverageCase(matrix, { ...outline, status: 'withdrawn', ageBand: 'minor' }).reason,
    'verified-guardian-admission-required');
});

test('evidence cannot bypass current guardian checks, conflicting grades or linked-role authority', () => {
  const inspect = fields => inspectCoverageCase(matrix, { ...school, ...fields });
  assert.equal(inspect({ ageBand: 'minor', consent: true, guardianVerified: true }).reason, 'verified-guardian-admission-required');
  assert.equal(inspect({ role: 'teacher', verifiedRelationship: true }).reason, 'server-verified-relationship-required');
  assert.equal(inspect({ class: 'Class 6' }).reason, 'school-class-required');
  assert.equal(inspect({ modality: 'voice' }).reason, 'speech-qualification-required');
});

test('matrix-only changes cannot broaden current admission, drop indexed coverage or certify rights', () => {
  for (const mutate of [
    s => { s.reference = 'a'.repeat(40); }, s => { s.requiredMedium = 'bn'; }, s => { s.admission = 'automatic'; },
    s => { s.inventory.subjects--; }, s => { s.inventory.outlines.pop(); },
    s => { s.inventory.outlines[0].sourceSha256 = 'a'.repeat(64); }, s => { s.inventory.outlines[0].rights = 'licensed'; },
    s => { s.inventory.outlines[1] = s.inventory.outlines[0]; }, s => { s.allBoardsVerified = true; },
  ]) {
    const candidate = copy();
    mutate(candidate.schoolEvidence);
    assert.throws(() => validateCoverage(candidate, read), /school evidence/);
    assert.throws(() => inspectCoverageCase(candidate, school), /school evidence/);
  }
});

test('the product comparison rejects changed source bytes before reading a catalog as data', () => {
  assert.throws(() => verifySchoolEvidence(matrix, () => 'unreviewed source'), /reference source drift/);
});

test('an exact English outline cannot cross a presentation stage or contradict source metadata', () => {
  const row = matrix.schoolEvidence.inventory.outlines[0];
  for (const change of [
    { category: 'primary' }, { category: 'higher-secondary' }, { provider: 'CISCE' },
    { sourceKind: 'textbook' }, { kind: 'textbook' }, { verifiedOn: '2000-01-01' },
    { officialUrl: 'https://example.invalid/other.pdf' }, { provider: null },
  ]) {
    const result = inspectCoverageCase(matrix, { ...school, ...row, ...change });
    assert.equal(result.outlineStatus, 'unverified', JSON.stringify(change));
    assert.equal(result.releaseQualified, false);
    assert.equal(result.runtimeAuthorization, false);
  }
  assert.equal(row.provider, 'CBSE');
  assert.equal(row.sourceKind, 'syllabus');
  assert.match(row.officialUrl, /^https:\/\//);
  assert.equal(row.verifiedOn, '2026-12-02');
  assert.equal(inspectCoverageCase(matrix, { ...school, ...row }).outlineStatus, 'partial');
});

test('class boundaries follow the current school presentation without conferring age or admission', () => {
  for (const [grade, expected] of [[1,'primary'],[5,'primary'],[6,'secondary'],[10,'secondary'],[11,'higher-secondary'],[12,'higher-secondary']]) {
    for (const category of ['primary','secondary','higher-secondary']) {
      const input = { ...school, classLevel: 'Class ' + grade, category };
      const result = inspectCoverageCase(matrix, input);
      assert.equal(result.reason === 'school-category-mismatch', category !== expected);
      assert.equal(result.runtimeAuthorization, false);
      assert.equal(inspectCoverageCase(matrix, { ...input, ageBand: 'minor', admitted: true }).reason, 'verified-guardian-admission-required');
    }
  }
});

test('the report distinguishes a preferred language from an interface, curriculum or Guide qualification', () => {
  const report = coverageReport(matrix);
  const rows = report.split('\n').filter(line => /^\| [A-Za-z]+ \| [a-z]{2,3} \| (Yes|No) \|/.test(line));
  assert.equal(rows.length, 14);
  assert.equal(rows.filter(line => line.includes('| Yes |')).length, 3);
  assert.equal(rows.filter(line => line.includes('English fallback')).length, 11);
  assert.ok(rows.includes('| Tamil | ta | No | English fallback |'));
  assert.ok(rows.includes('| Others | und | No | English fallback |'));
  assert.ok(rows.includes('| Bengali | bn | Yes | bn |'));
  assert.match(report, /school-category-mismatch/);
  assert.match(report, /renewal_required/);
});

test('a plain role or locale list cannot contain transforms, duplicates or an inferred option', () => {
  const parse = value => selectorValues('export const UI = ' + value + ';', 'UI', 'literals');
  assert.deepEqual(parse("['en', 'bn', 'hi']"), ['en', 'bn', 'hi']);
  for (const value of ["['en','en']", "['en'].concat(['ta'])", "[name]", "['en', ...extras]"]) {
    assert.throws(() => parse(value));
  }
});
