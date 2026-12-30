// KAN-73. Two independent product clients and controller instances use
// separate session/device cookies. The lesson document store and published
// catalogue are isolated fixtures. Project writes use the restricted SQL role.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { billingMemory } from './billing-memory.cjs';
import { learningResumeClient, openPublishedStudy } from '../../../frontend/src/services/learningResumeClient.js';
import { privateProjects } from '../../../frontend/src/services/privateProjects.js';

const req = createRequire(new URL('../../upstream/backend/package.json', import.meta.url));
req('reflect-metadata');
const { NotFoundException, UnauthorizedException } = req('@nestjs/common');
const { LearningService } = req('./dist/src/learning/learning.service.js');
const { PublishedLessonSource } = req('./dist/src/learning/published-lesson.source.js');
const { PublishedLessonController } = req('./dist/src/learning/published-lesson.controller.js');
const { LearningResumeController } = req('./dist/src/learning/learning-resume.controller.js');
const { ProjectsController } = req('./dist/src/projects/projects.controller.js');
const { curriculumDigest } = req('./dist/src/learning/curriculum-bundle.js');

export async function completedLesson({ uid, workspaceId }, openProjects) {
  const { db } = billingMemory();
  const topicId = 'equal-rows';
  const edition = 'c'.repeat(64);
  let withdrawn = false;
  const content = {
    version: 1, answerKeySalt: 'e'.repeat(64), reviewReference: 'fixture-review', sourceSection: 'Equal rows',
    explanation: ['Divide a collection into rows with the same number of counters.'],
    checks: [
      { id: 'six', strategy: 'worked_example', prompt: 'Six counters in two equal rows. How many per row?',
        options: ['2', '3'], answerIndex: 1, feedback: 'Two rows of three make six.' },
      { id: 'eight', strategy: 'practice', prompt: 'Eight counters in two equal rows. How many per row?',
        options: ['4', '6'], answerIndex: 0, feedback: 'Two rows of four make eight.' },
    ],
    practice: [{ id: 'ten', prompt: 'Ten counters in two equal rows. How many per row?', options: ['2', '5'],
      answerIndex: 1, feedback: 'Two rows of five make ten.' }],
  };
  const view = {
    node: { id: topicId, kind: 'topic', title: 'Equal rows' },
    trail: ['Mathematics', 'Arithmetic', 'Division', 'Equal rows'].map(title => ({ title })), children: [],
    release: { id: 'maths-v3', revision: 3, manifestDigest: edition },
    source: { provider: 'Test curriculum', officialUrl: 'https://example.test/rows', version: '2026',
      verifiedOn: '2026-12-01', medium: 'en', sha256: 'd'.repeat(64) },
  };
  const origin = 'https://fixture.visionary.example';
  const config = { get: key => ({ DATA_PERSONAL_CURRICULUM_ENABLED: 'true', DATA_BUILD_PROJECTS_ENABLED: 'true',
    NODE_ENV: 'production', AUTH_PUBLIC_ORIGIN: origin })[key] };
  const owner = { withOwner: async (user, workspace, operation) => {
    assert.equal(user, uid);
    assert.equal(workspace, workspaceId);
    return operation();
  } };
  function device() {
    const session = randomUUID(), deviceId = randomUUID(), csrf = 'a'.repeat(64);
    let valid = true;
    const accounts = {
      getDatabase: () => db, rateLimit: async () => {},
      me: async () => ({ onboarding_complete: true, age_band: 'adult' }),
      authenticate: async (token, browser) => {
        if (!valid || token !== session || browser !== deviceId) throw new UnauthorizedException();
        return { uid };
      },
    };
    const catalogue = new PublishedLessonSource({ async lesson(user, workspace, topic) {
      assert.deepEqual([user, workspace, topic], [uid, workspaceId, topicId]);
      if (withdrawn) throw new NotFoundException();
      return { view, study: { content, contentDigest: curriculumDigest(content), sourceDigest: view.source.sha256 } };
    } }, config);
    const learning = new LearningService(accounts, config, catalogue);
    const published = new PublishedLessonController(accounts, config, learning, owner);
    const resume = new LearningResumeController(accounts, config, learning, owner);
    const build = new ProjectsController(accounts, config, { open: openProjects }, learning, owner);
    // Exercise the public client and controller contracts across a JSON boundary.
    const send = async (path, { beforeSend, accountId, body, method }) => {
      beforeSend();
      const headers = { Origin: origin, 'X-Visionary-Account': accountId, 'X-CSRF-Token': csrf };
      const request = { get: name => headers[name], cookies: {
        '__Host-visionary-session': session, '__Host-visionary-device': deviceId, '__Host-visionary-csrf': csrf,
      } };
      const payload = body && JSON.parse(JSON.stringify(body));
      const url = new URL(path, origin);
      const [, family, id, operation, tail] = url.pathname.split('/');
      let result;
      if (family === 'sessions') {
        if (id === 'published') result = await published.open(request, payload);
        else if (tail === 'checkpoints') result = await resume.save(request, id, payload);
        else if (tail === 'assessments') result = await resume.assess(request, id, payload);
        else {
          assert.equal(operation, 'resume');
          assert.equal(tail, undefined);
          result = await resume.read(request, id, Object.fromEntries(url.searchParams));
        }
      } else {
        assert.equal(family, 'workspaces');
        assert.equal(id, workspaceId);
        assert.equal(operation, 'projects');
        if (!tail) result = await build.create(request, workspaceId, payload);
        else if (method === 'POST') {
          assert.ok(url.pathname.endsWith('/revisions'));
          result = await build.save(request, workspaceId, tail, payload);
        }
        else result = await build.getProject(request, workspaceId, tail);
      }
      return JSON.parse(JSON.stringify(result));
    };
    return {
      open: () => openPublishedStudy({ accountId: uid, workspaceId, topicId, edition, commandId: randomUUID() }, () => uid, undefined, send),
      lesson: sessionId => learningResumeClient({ accountId: uid, workspaceId, sessionId }, () => uid, send),
      projects: privateProjects({ personId: uid, workspaceId }, () => uid, () => true, send),
      expire() { valid = false; },
    };
  }
  const first = device();
  const sessionId = await first.open();
  const lesson = first.lesson(sessionId);
  const start = await lesson.read();
  assert.equal(start.effectiveStep, 'explain');
  const checkpoint = (state, step, fields) => ({
    version: 1, commandId: randomUUID(), workspaceId, expectedRevision: state.resume.revision,
    expectedTeachingRevision: state.session.revision, sourceVersion: state.session.sourceVersion,
    criteriaVersion: state.session.criteriaVersion, step, position: { anchor: 'lesson-view', offset: 84 }, ...fields,
  });
  const check = await lesson.save(checkpoint(start, 'check'));
  const attempt = { version: 1, commandId: randomUUID(), workspaceId, expectedRevision: check.session.revision,
    expectedResumeRevision: check.resume.revision, sourceVersion: check.session.sourceVersion,
    criteriaVersion: check.session.criteriaVersion, checkId: check.question.checkId, selection: 1 };
  const result = await lesson.assess(attempt);
  assert.equal(result.passed, true);
  assert.deepEqual(await lesson.assess(attempt), result);
  const practice = await lesson.read();
  assert.equal(practice.effectiveStep, 'practice');
  const scored = await lesson.save(checkpoint(practice, 'practice', { practice: { kind: 'submit', round: 0, selection: 1 } }));
  assert.equal(scored.practice.passed, true);
  const finished = await lesson.save(checkpoint(scored, 'practice', { practice: { kind: 'next', round: 0 } }));
  assert.equal(finished.practice.question, null);
  assert.doesNotMatch(JSON.stringify(finished), /answerIndex|answerKeySalt/);
  return { first, device, reference: { sessionId, sourceRevision: finished.session.sourceVersion },
    replaceEdition() { view.release.manifestDigest = 'f'.repeat(64); },
    withdraw() { withdrawn = true; } };
}
