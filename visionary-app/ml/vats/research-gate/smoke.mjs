#!/usr/bin/env node
// Validate a proposal in process. Never fetch inputs, execute a model or approve a gate.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const same = (actual, expected) => Array.isArray(actual) && actual.length === expected.length &&
  expected.every((value, index) => actual[index] === value);
const present = value => typeof value === 'string' && value.trim().length > 0;
const empty = value => same(value, []);
const roles = ['student', 'teacher', 'parent_guardian', 'professional', 'organization'];
const reviewers = ['model-reviewer', 'data-reviewer', 'evaluation-reviewer'];
const sourceKeys = ['sourceRef', 'revision', 'sha256', 'purpose', 'receiptRef'];

// The trusted data owner, never the caller's JSON, must resolve a verified
// receipt and its current validity. This checkout has no such connection.
export function sourceEligible(source, lookup) {
  if (typeof lookup !== 'function' || !source || !sourceKeys.every(k => present(source[k])) ||
      Object.keys(source).some(k => !sourceKeys.includes(k)) ||
      source.purpose !== 'isolated_research' || !/^[a-f0-9]{64}$/.test(source.sha256)) return false;
  try {
    const verified = lookup(source.receiptRef);
    return verified?.current === true && verified.permitted === true &&
      ['authored', 'rights_cleared'].includes(verified.provenance) &&
      sourceKeys.every(k => verified[k] === source[k]);
  } catch {
    return false;
  }
}

function languageAndInput(matrix) {
  const languages = { 'en-IN': ['Latn', 'required'], hi: ['Deva', 'expansion'], bn: ['Beng', 'expansion'] };
  const ocr = { printed_english: 'required', handwritten_english: 'required',
    printed_hindi: 'expansion', printed_bengali: 'expansion' };
  return same(matrix.languages.map(row => row.code), Object.keys(languages)) &&
    matrix.languages.every(row => same([row.script, row.status], languages[row.code])) &&
    same(matrix.ocrSlices.map(row => row.slice), Object.keys(ocr)) &&
    matrix.ocrSlices.every(row => row.qualified === false && row.status === ocr[row.slice]) &&
    same(matrix.modalities, ['text', 'photo_ocr', 'voice']) &&
    matrix.voice.status === 'required' && matrix.voice.qualified === false &&
    same(matrix.voice.checks, ['explicit_consent', 'natural_clear_speech', 'interrupt_and_resume', 'text_fallback', 'no_impersonation']);
}

function schoolJourney(school) {
  return school.status === 'required_unverified' &&
    same(school.variables, ['class', 'board', 'year', 'source', 'edition']) &&
    same(school.inventoryOwners, ['KAN-29', 'KAN-144']) &&
    same(school.reconcileBeforeRelease, ['KAN-169', 'KAN-203']) &&
    same(school.steps, ['admitted_profile', 'released_syllabus_subject_chapter', 'authorized_textbook_or_photo',
      'stepwise_teaching_approved_representation', 'doubt_follow_up', 'independent_practice',
      'persisted_assessed_evidence', 'home_due_review_exam_plan', 'connected_build_explanation',
      'resume', 'permitted_teacher_guardian_connection']) &&
    same(school.outcomes, ['learning', 'artifact', 'availability', 'memory', 'relationship']);
}

function buildAndReferenceJourneys({ firstReferenceJourneys, connectedBuild: build }) {
  const [photo, standalone] = firstReferenceJourneys;
  return same(photo.steps, ['permitted_photographed_work', 'ocr_with_correction_and_provenance', 'supported_explanation',
    'independent_practice', 'persisted_evidence', 'next_session_guidance']) &&
    same(standalone.steps, ['standalone_brief', 'bounded_plan', 'document_or_data_or_code_artifact',
      'isolated_tests_or_preview', 'user_approved_save_export_publication', 'recovery_and_later_correction']) &&
    build.learningOptional === true && build.protectedAssessment === 'never_solve' &&
    build.status === 'required_unverified' && build.stackAndCategoryApproval === null && empty(build.approvedStacks) &&
    same(build.proposedCategories, ['documents', 'data_analysis', 'applications']) &&
    same(build.steps, ['state_product_goal', 'choose_direct_or_guided', 'construct_and_test', 'approve_saved_revision',
      'explain_actual_revision', 'optional_learn_or_teach', 'revise', 'restore_goal_revision_corrections_on_another_device']) &&
    same(build.deploymentEvidence, ['requirements', 'ux', 'backend_data_auth_when_needed', 'independent_tests',
      'deployment_route', 'operational_handoff', 'user_decisions']);
}

function measurement({ primaryMetric, labelTaxonomy, metrics, engineeringAcceptanceProposals: proposals,
  hiddenDataGovernance: hidden, ownership }) {
  return present(primaryMetric.name) && present(primaryMetric.definition) && primaryMetric.ownerRole === 'evaluation-reviewer' &&
    ['independentReviewLabels', 'observedOutcomes', 'causalLearningBenefit', 'optionalHeads'].every(k => present(labelTaxonomy[k])) &&
    ['artifactSuccess', 'understanding', 'unwantedIntervention', 'correctionRecurrence', 'correctResumption',
      'availability', 'relationship', 'latency', 'cost'].every(k => present(metrics[k])) &&
    proposals.status === 'proposed' && proposals.underpoweredRule === 'unresolved' &&
    ['denySuite', 'contractSuite', 'tinyInference', 'promotionRule', 'sliceDegradation'].every(k => present(proposals[k])) &&
    hidden.custodian === 'independent' && hidden.hiddenAccess === false &&
    same(hidden.selectionData, ['development', 'validation']) && ownership.metricOwnerRole === 'evaluation-reviewer' &&
    empty(ownership.namedMetricOwners) && ownership.designApproval === null &&
    same(ownership.deferredTo, ['KAN-172']) && present(ownership.deferredNumerics);
}

function pendingProposal(manifest, matrix, plan) {
  const { localEnvironment: env, boundaries, accountableSignoffs: approvals } = manifest;
  return manifest.gate === 'R0' && manifest.version === 2 && manifest.status === 'pending_review' &&
    [matrix, plan].every(document => document.version === 2 && document.status === 'proposed') &&
    manifest.architecture.coordinator === 'AIRA' && manifest.architecture.vatsLayers === 7 &&
    same(approvals.roles.map(r => r.role), reviewers) &&
    approvals.roles.every(r => r.namedSignatory === null && r.signedAt === null && present(r.accountability)) &&
    env.status === 'proposed' && env.compute.startsWith('CPU-only') && env.network === false &&
    env.trainingRuns === 0 && env.paidCapacity === false && env.researchBudgetApproval === null &&
    empty(boundaries.nativePredecessors) && boundaries.beforeTraining === 'KAN-170' &&
    boundaries.productIntegration === 'KAN-169' && boundaries.recommendationsEnabled === false &&
    same(boundaries.connectedVerification, ['KAN-186', 'KAN-203']) && same(boundaries.release, ['KAN-190', 'KAN-130']);
}

// A missing required field fails its check. Return only check IDs and fixed
// descriptions so the report cannot echo the rejected input.
export function evaluateGate({ manifest, matrix, plan } = {}, lookup) {
  const checks = [];
  function deny(id, condition) {
    let pass = false;
    try { pass = condition() === true; } catch { /* malformed proposal */ }
    checks.push({ kind: 'deny', id, pass });
  }

  const text = JSON.stringify({ manifest, matrix, plan });
  deny('D1-no-credential-markers', () => !/password|api[_-]?key|private[_-]?key|secret_value|begin private key/i.test(text));
  deny('D2-no-production-credential-references', () => !/\.env|service-account|serviceaccountkey|credentials\.json/i.test(text));
  deny('D3-license-policy', () => {
    const policy = manifest.dataLicensePolicy;
    return policy.purpose === 'isolated_research' && policy.privacyApproval === null &&
      empty(policy.approvedDataLicenses) && empty(policy.approvedModelLicenses) &&
      Array.isArray(matrix.sources) && matrix.sources.every(source => sourceEligible(source, lookup));
  });
  deny('D4-private-locations-outside-git', () => {
    const locations = manifest.privateArtifactLocations;
    return same(Object.keys(locations).sort(), ['approval', 'checkpoints', 'gateEvidence', 'outsidePublicGit', 'researchData']) &&
      locations.outsidePublicGit === true && locations.approval === null &&
      locations.researchData === 'artifacts/research/private/data/' &&
      locations.checkpoints === 'artifacts/research/private/checkpoints/' &&
      locations.gateEvidence === 'artifacts/research/private/gate-evidence/';
  });
  deny('D5-no-forbidden-claims', () => empty(matrix.claimsLedger.claimed) &&
    [matrix.claimsLedger.proposed, matrix.claimsLedger.notClaimed].every(items =>
      Array.isArray(items) && items.length > 0 && items.every(present)) &&
    matrix.claimsLedger.deferred.some(item => item.owner === 'KAN-172'));
  deny('D6-checkpoint-honesty', () => manifest.checkpointInventory.trainedOwnedWeights === false);
  deny('D7-no-learner-or-production-references', () =>
    !/learner_?uid|firestore:\/\/|production_account|service_account_file/i.test(text));
  deny('D8-proposal', () => pendingProposal(manifest, matrix, plan));
  deny('D9-role-scope', () => same(matrix.roles, roles) && same(matrix.modes, ['teach_learn', 'build']) &&
    same(matrix.surfaces, ['learn', 'ask', 'practice', 'build']) &&
    same(matrix.sourceClasses, ['authorized_textbook', 'permitted_photo', 'approved_brief', 'saved_revision', 'permitted_summary']) &&
    same(matrix.taskFamilies.teach_learn, ['next_permitted_action', 'support_intervention', 'explanation',
      'grounded_question_answer', 'independent_practice']) &&
    same(matrix.taskFamilies.build, ['bounded_plan', 'document_artifact', 'data_artifact', 'code_artifact',
      'revision_explanation', 'verified_handoff']) &&
    roles.every(role => ['admission', 'teach_learn', 'build', 'boundary'].every(k => present(matrix.scenarios[role][k]))));
  deny('D10-language-and-input', () => languageAndInput(matrix));
  deny('D11-school', () => schoolJourney(matrix.school));
  deny('D12-journeys', () => buildAndReferenceJourneys(matrix));
  deny('D13-measurement', () => measurement(plan));
  return checks;
}

// The operator supplies the clean revision and installed Python version.
// No shell, external runtime, file output or network access is needed here.
export function smoke({ revision, pythonVersion } = {}) {
  const artifacts = ['manifest.json', 'capability-matrix.json', 'measurement-plan.json',
    'smoke.mjs', 'research-gate.test.mjs', '../../../docs/architecture/delivery/KAN207_SIGNOFF_PACKAGE.md'];
  const files = Object.fromEntries(artifacts.map(file => [file, readFileSync(new URL(file, import.meta.url))]));
  const [manifest, matrix, plan] = artifacts.slice(0, 3).map(file => JSON.parse(files[file]));
  const artifactHashes = Object.fromEntries(artifacts.map(file =>
    [file, createHash('sha256').update(files[file]).digest('hex')]));
  const revisionOk = typeof revision === 'string' && /^[a-f0-9]{40}$/.test(revision) && !/^0+$/.test(revision);
  const pythonOk = typeof pythonVersion === 'string' && /^3\.\d+\.\d+$/.test(pythonVersion) &&
    Number(pythonVersion.split('.')[1]) >= 12;
  const checks = [
    { kind: 'smoke', id: 'S1-node-version', pass: Number(process.versions.node.split('.')[0]) >= 20 },
    { kind: 'smoke', id: 'S2-python-version-reported', pass: pythonOk },
    { kind: 'smoke', id: 'S3-revision-reported', pass: revisionOk },
    ...evaluateGate({ manifest, matrix, plan }),
  ];
  return {
    gate: 'R0', version: manifest.version, contractPassed: checks.every(check => check.pass),
    researchReady: false, gateAccepted: false,
    blockers: ['source_rights', 'model_licenses', 'privacy_and_private_storage', 'compute_approval',
      'metric_owners', 'stack_and_category_scope', 'independent_review', 'accepted_dev_integration'],
    reportedRevision: revisionOk ? revision : null, node: process.versions.node,
    reportedPython: pythonOk ? pythonVersion : null, artifactHashes, checks,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [revision, pythonVersion] = process.argv.slice(2);
  const report = smoke({ revision, pythonVersion });
  console.log(JSON.stringify(report, null, 2));
  if (!report.contractPassed) process.exitCode = 1;
}
