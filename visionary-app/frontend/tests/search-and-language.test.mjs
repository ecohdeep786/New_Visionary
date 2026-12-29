import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { deviceTransferCopy } from '../src/lib/deviceTransferCopy.js';
import { guideContinuityCopy } from '../src/lib/guideContinuityCopy.js';
import { organizationCopy } from '../src/lib/organizationCopy.js';
import { personalCurriculumCopy } from '../src/lib/personalCurriculumCopy.js';
import { projectCopy } from '../src/lib/projectCopy.js';
import { roomCopy } from '../src/lib/roomCopy.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import { workspaceText } from '../src/lib/workspaceStrings.js';
import * as curriculum from '../src/services/classroomCurriculum.js';

const locales = ['en', 'hi', 'bn'];
const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('KAN-65 clearing a published topic search keeps the release and resets the query and cursor', () => {
  const release = 'up-msp-class10-hi';
  for (const text of ['Algebra', 'बीजगणित', 'বীজগণিত']) {
    const search = curriculum.topicSearchSelection(release, ' ' + text + ' ');
    const page = curriculum.curriculumCatalogParams({ ...search, after: 'previous-topic' });
    const active = curriculum.curriculumCatalogSelection(page);
    assert.equal(active.query, text);
    const cleared = curriculum.topicSearchSelection(active.releaseId);
    assert.deepEqual(cleared, { releaseId: release, topicId: null, query: '', after: null });
    assert.equal(curriculum.curriculumCatalogParams(cleared).toString(), 'release=' + release);
  }
});

test('KAN-65 both topic forms clear an applied filter without submitting an empty search', () => {
  for (const [component, handler] of [['ClassroomCurriculumLibrary', 'onSelect'], ['AccountOrganizationCurriculum', 'onBrowse']]) {
    const source = read('components/dashboard/' + component + '.jsx');
    const field = source.match(/<SearchField\b[^<]*?Find a topic[\s\S]*?\/>/)?.[0];
    assert.ok(field?.includes('onClear='), component);
    assert.ok(field.includes(handler + '(topicSearchSelection(releaseId))'), component);
    assert.match(field, /if \((?:!blocked && )?query\)/);
    if (handler === 'onBrowse') assert.match(field, /!blocked && query/);
  }
});

test('page titles and launch actions use the same names as navigation in each language', () => {
  for (const locale of locales) {
    const apps = workspaceAppsCopy(locale);
    const ask = workspaceText(locale, 'ask');
    assert.equal(guideContinuityCopy(locale)('Ask'), ask);
    assert.equal(classroomCopy(locale)('Ask'), ask);
    assert.equal(apps('Ask'), ask);
    assert.ok(roomCopy(locale).guide.includes(ask));
    assert.equal(projectCopy(locale)('Build'), workspaceText(locale, 'build'));
    assert.equal(apps('File'), workspaceText(locale, 'files'));
    assert.equal(classroomCopy(locale)('Classes'), workspaceText(locale, 'classes'));
    assert.equal(organizationCopy(locale, 'Insights'), workspaceText(locale, 'insights'));
    assert.equal(organizationCopy(locale, 'Cohorts'), workspaceText(locale, 'cohorts'));
  }
});

test('search cues have translations and the clear control has a consistent accessible name', () => {
  for (const locale of locales) {
    const clear = workspaceAppsCopy(locale)('Clear search');
    const translateOrg = key => organizationCopy(locale, key);
    const scopes = [
      [guideContinuityCopy(locale), 'Search conversations', 'Search by title'],
      [translateOrg, 'Search cohorts', 'Cohort name'],
      [personalCurriculumCopy(locale), 'Find a subject', 'Find a chapter'],
      [classroomCopy(locale), 'Search assignments', 'Find a lesson draft', 'Find a student'],
      [projectCopy(locale), 'Find a project'],
      [workspaceAppsCopy(locale), 'Search files and folders', 'Search notes', 'Search events', 'Search messages', 'Search tasks'],
    ];
    for (const [translate, ...names] of scopes) {
      assert.equal(translate('Clear search'), clear);
      if (locale !== 'en') {
        for (const name of [...names, 'Clear search']) assert.notEqual(translate(name), name, locale + ' ' + name);
      }
    }
  }
});

test('resource titles and blank templates describe the singular item being created', () => {
  for (const locale of locales) {
    const apps = workspaceAppsCopy(locale);
    for (const key of ['document', 'spreadsheet', 'presentation', 'form', 'canvas', 'project']) {
      const noun = apps(key);
      const title = apps('New ' + key);
      const description = apps('Start with a blank {app}', { app: noun });
      assert.ok(title.includes(noun) && description.includes(noun));
      if (locale !== 'en') assert.notEqual(title, 'New ' + key);
    }
  }
  assert.equal(workspaceAppsCopy('hi')('New presentation'), 'नई प्रस्तुति');
  assert.equal(workspaceAppsCopy('hi')('New spreadsheet'), 'नई स्प्रेडशीट');
});

test('one seat or saved record uses singular grammar without affecting larger totals', () => {
  assert.equal(organizationCopy('en', '{count} requested seats', { count: 1 }), '1 requested seat');
  assert.equal(organizationCopy('en', '{count} requested seats', { count: 7 }), '7 requested seats');
  for (const locale of locales) {
    assert.ok(organizationCopy(locale, '{count} requested seats for {workspace}', { count: 1, workspace: 'Math' }).includes('Math'));
    assert.doesNotMatch(deviceTransferCopy(locale, 'Confirmed {count} of 1 record.', { count: 1 }), /[{}]/);
    if (locale !== 'en') {
      for (const key of ['1 response', 'Downloaded 1 file', '{done} of 1 milestone complete']) assert.notEqual(workspaceAppsCopy(locale)(key), key);
    }
  }
});

test('the page finder, public help and filter forms use the shared native search control', () => {
  for (const page of ['pages/landing/SchoolPage', 'components/dashboard/DashboardTopbar',
    'components/dashboard/GuideConversations', 'components/dashboard/AccountCohorts']) {
    assert.match(read(page + '.jsx'), /<SearchField\b/);
  }
  const field = read('components/ui/WorkspaceFeedback.jsx');
  assert.match(field, /type="search"/);
  assert.match(field, /enterKeyHint="search"/);
  assert.match(field, /aria-label=\{clearLabel\}/);
});
