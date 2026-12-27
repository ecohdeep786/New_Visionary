import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as gate from './smoke.mjs';

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const proposal = {
  manifest: read('manifest.json'),
  matrix: read('capability-matrix.json'),
  plan: read('measurement-plan.json'),
};

function refuses(id, mutate) {
  const changed = structuredClone(proposal);
  mutate(changed);
  const check = gate.evaluateGate(changed).find(item => item.id === id);
  assert.equal(check?.pass, false, `Expected rejection by ${id}`);
}

test('a valid R0 proposal grants no research, training, integration or release permission', () => {
  const checks = gate.evaluateGate(proposal);
  assert.deepEqual(checks.filter(check => !check.pass), []);
  assert.equal(proposal.manifest.status, 'pending_review');
  assert.deepEqual(proposal.matrix.sources, []);
  assert.deepEqual(proposal.matrix.claimsLedger.claimed, []);
  const report = gate.smoke({ revision: 'a'.repeat(40), pythonVersion: '3.12.1' });
  assert.equal(report.contractPassed, true);
  assert.equal(report.researchReady, false);
  assert.equal(report.gateAccepted, false);
  assert.ok(report.blockers.includes('source_rights'));
  assert.ok(report.blockers.includes('metric_owners'));
  assert.ok(report.blockers.includes('independent_review'));
  assert.equal(report.artifactHashes['manifest.json'], createHash('sha256')
    .update(readFileSync(new URL('manifest.json', import.meta.url))).digest('hex'));
});

test('smoke rejects an unbound revision or unsupported tooling without starting a subprocess', () => {
  for (const revision of [undefined, 'unknown', 'abc123', '0'.repeat(40)]) {
    assert.equal(gate.smoke({ revision, pythonVersion: '3.13.0' }).contractPassed, false);
  }
  for (const pythonVersion of [undefined, '3.9.2', '3.11.10', '3.12.x']) {
    assert.equal(gate.smoke({ revision: 'b'.repeat(40), pythonVersion }).contractPassed, false);
  }
});

test('an inline license, invented approval or public URL cannot admit a research source', () => {
  for (const license of ['authored', 'rights_cleared', 'public_availability']) {
    refuses('D3-license-policy', ({ matrix }) => matrix.sources.push({
      sourceRef: 'unverified', license, approved: true, receipt: { status: 'approved' },
    }));
  }
  refuses('D3-license-policy', ({ matrix }) => { delete matrix.sources; });
});

test('research eligibility requires an independent current decision for the exact original and use', () => {
  // Synthetic metadata only. These values never enter the proposal or a real authority.
  const source = { sourceRef: 'test-only', revision: 'v1', purpose: 'isolated_research',
    sha256: createHash('sha256').update('Authored test case. Which number follows two?').digest('hex'),
    receiptRef: 'fixture-only' };
  const decision = { ...source, current: true, permitted: true, provenance: 'authored',
    issuerRef: 'fixture-owner', signatureRef: 'fixture-signature' };
  assert.equal(gate.sourceEligible(source), false);
  assert.equal(gate.sourceEligible(source, () => null), false);
  assert.equal(gate.sourceEligible(source, () => { throw Error('unavailable'); }), false);
  assert.equal(gate.sourceEligible(source, ref => ref === source.receiptRef ? decision : null), true);
  assert.equal(gate.sourceEligible(source, () => ({ ...decision, provenance: 'rights_cleared' })), true);
  for (const patch of [{ current: false }, { permitted: false }, { sourceRef: 'other' }, { revision: 'v2' },
    { sha256: '0'.repeat(64) }, { receiptRef: 'stale' }, { purpose: 'training' }, { provenance: 'public' }]) {
    assert.equal(gate.sourceEligible(source, () => ({ ...decision, ...patch })), false);
  }
  refuses('D3-license-policy', ({ matrix }) => matrix.sources.push(source));
  const { issuerRef, signatureRef, ...unsigned } = decision;
  for (const invalid of [unsigned, { ...unsigned, issuerRef }, { ...unsigned, signatureRef },
    { ...decision, issuerRef: ' ' }, { ...decision, signatureRef: true },
    { ...decision, withdrawn: true }, { ...decision, status: 'expired' }]) {
    assert.equal(gate.sourceEligible(source, () => invalid), false);
  }
  assert.equal(gate.sourceEligible({ ...source, issuerRef, signatureRef }, () => decision), false);
});

test('the proposal cannot replace independent rights review or drop the protected input rules', () => {
  refuses('D3-license-policy', ({ manifest }) => { manifest.dataLicensePolicy.receiptAuthority = 'self'; });
  refuses('D3-license-policy', ({ manifest }) => { manifest.dataLicensePolicy.excluded = []; });
  refuses('D3-license-policy', ({ manifest }) => { delete manifest.dataLicensePolicy.rule; });
});

test('credential markers, protected inputs and escaping any private directory fail closed', () => {
  refuses('D1-no-credential-markers', ({ plan }) => { plan.note = 'api_key=fixture'; });
  refuses('D2-no-production-credential-references', ({ manifest }) => { manifest.note = '.env.local'; });
  refuses('D7-no-learner-or-production-references', ({ matrix }) => matrix.sources.push({ learnerUid: 'fixture' }));
  for (const key of ['researchData', 'gateEvidence', 'checkpoints']) {
    refuses('D4-private-locations-outside-git', ({ manifest }) => {
      manifest.privateArtifactLocations[key] = 'artifacts/research/private/../../../public/';
    });
  }
});

test('an edited claim, checkpoint, reviewer or compute flag cannot turn a proposal into evidence', () => {
  for (const claim of ['evaluated Tiny-D1', 'retention gain', 'AGI', 'launch-ready']) {
    refuses('D5-no-forbidden-claims', ({ matrix }) => matrix.claimsLedger.claimed.push(claim));
  }
  refuses('D6-checkpoint-honesty', ({ manifest }) => { manifest.checkpointInventory.trainedOwnedWeights = true; });
  refuses('D8-proposal', ({ manifest }) => { manifest.accountableSignoffs.roles[0].namedSignatory = 'implementer'; });
  refuses('D8-proposal', ({ manifest }) => { manifest.accountableSignoffs.roles.pop(); });
  refuses('D8-proposal', ({ manifest }) => { manifest.localEnvironment.paidCapacity = true; });
  refuses('D8-proposal', ({ manifest }) => { manifest.status = 'accepted'; });
});

test('Ask and Practice are supporting surfaces and both modes apply to every admitted role', () => {
  assert.deepEqual(proposal.matrix.modes, ['teach_learn', 'build']);
  for (const role of ['student', 'teacher', 'parent_guardian', 'professional', 'organization']) {
    refuses('D9-role-scope', ({ matrix }) => { delete matrix.scenarios[role].build; });
    refuses('D9-role-scope', ({ matrix }) => { delete matrix.scenarios[role].admission; });
  }
  refuses('D9-role-scope', ({ matrix }) => matrix.modes.push('ask'));
  refuses('D9-role-scope', ({ matrix }) => { matrix.surfaces = ['learn', 'build']; });
});

test('a proposal cannot move an excluded outcome into scope or add a verification channel', () => {
  refuses('D5-no-forbidden-claims', ({ matrix: { claimsLedger } }) => {
    claimsLedger.proposed.push(claimsLedger.notClaimed.pop());
  });
  refuses('D5-no-forbidden-claims', ({ matrix }) => matrix.claimsLedger.proposed.splice(1, 1));
  refuses('D5-no-forbidden-claims', ({ matrix }) => { matrix.claimsLedger.notClaimed = ['unknown']; });
  refuses('D5-no-forbidden-claims', ({ matrix }) => { matrix.claimsLedger.verified = ['AGI']; });
});

test('only dataset splits, thresholds and sample rationale may be deferred to KAN-172', () => {
  refuses('D5-no-forbidden-claims', ({ matrix }) => { matrix.claimsLedger.deferred[0].item = 'metric ownership'; });
  refuses('D5-no-forbidden-claims', ({ matrix }) => matrix.claimsLedger.deferred.push({ owner: 'KAN-172' }));
  refuses('D5-no-forbidden-claims', ({ matrix }) => { matrix.claimsLedger.deferred[0].approved = true; });
});

test('all student ages remain eligible and a minor still needs current guardian confirmation', () => {
  refuses('D9-role-scope', ({ matrix }) => { delete matrix.ageAdmission; });
  refuses('D9-role-scope', ({ matrix }) => { matrix.ageAdmission.student.eligibleAges = '13+'; });
  refuses('D9-role-scope', ({ matrix }) => { matrix.ageAdmission.student.adult = []; });
  refuses('D9-role-scope', ({ matrix }) => { matrix.ageAdmission.student.minor = ['current_minor_assurance']; });
  refuses('D9-role-scope', ({ matrix }) => matrix.ageAdmission.student.minor.pop());
  refuses('D9-role-scope', ({ matrix }) => { matrix.ageAdmission.student.scope = 'admission_and_reporting'; });
});

test('each scenario must use its own role admission requirements', () => {
  refuses('D9-role-scope', ({ matrix }) => { matrix.scenarios.student.admission = 'bypass'; });
  for (const role of proposal.matrix.roles) {
    refuses('D9-role-scope', ({ matrix }) => { delete matrix.ageAdmission[role]; });
    refuses('D9-role-scope', ({ matrix }) => { matrix.ageAdmission[role] = ['onboarding_profile']; });
  }
});

test('only English is required and unverified voice and OCR remain explicit requirements', () => {
  assert.deepEqual(proposal.matrix.languages.filter(l => l.status === 'required').map(l => l.code), ['en-IN']);
  refuses('D10-language-and-input', ({ matrix }) => { matrix.languages[1].status = 'required'; });
  refuses('D10-language-and-input', ({ matrix }) => { matrix.modalities = ['text', 'photo_ocr']; });
  refuses('D10-language-and-input', ({ matrix }) => { matrix.voice.qualified = true; });
  refuses('D10-language-and-input', ({ matrix }) => { matrix.ocrSlices[0].qualified = true; });
  refuses('D10-language-and-input', ({ matrix }) => { matrix.ocrSlices = []; });
});

test('school coverage remains variable and includes independent practice, Home, Build and permitted connections', () => {
  for (const axis of ['class', 'board', 'year', 'source']) {
    refuses('D11-school', ({ matrix }) => { matrix.school.variables = matrix.school.variables.filter(name => name !== axis); });
  }
  for (const step of ['independent_practice', 'home_due_review_exam_plan', 'connected_build_explanation', 'permitted_teacher_guardian_connection']) {
    refuses('D11-school', ({ matrix }) => { matrix.school.steps = matrix.school.steps.filter(value => value !== step); });
  }
  refuses('D11-school', ({ matrix }) => { matrix.school.outcomes = ['learning']; });
  refuses('D11-school', ({ matrix }) => { matrix.school.inventoryOwners = []; });
});

test('both reference journeys and the optional Build learning detour require recovery and independent evidence', () => {
  refuses('D12-journeys', ({ matrix }) => matrix.firstReferenceJourneys[0].steps.pop());
  refuses('D12-journeys', ({ matrix }) => matrix.firstReferenceJourneys[1].steps.pop());
  refuses('D12-journeys', ({ matrix }) => { matrix.connectedBuild.learningOptional = false; });
  refuses('D12-journeys', ({ matrix }) => { matrix.connectedBuild.protectedAssessment = 'solve'; });
  refuses('D12-journeys', ({ matrix }) => { matrix.connectedBuild.steps = ['generate_files']; });
  refuses('D12-journeys', ({ matrix }) => { matrix.connectedBuild.deploymentEvidence = []; });
});

test('measurement separates labels, learning and artifact outcomes and reserves hidden evaluation for KAN-172', () => {
  refuses('D13-measurement', ({ plan }) => { delete plan.labelTaxonomy.causalLearningBenefit; });
  refuses('D13-measurement', ({ plan }) => { plan.engineeringAcceptanceProposals.status = 'passed'; });
  refuses('D13-measurement', ({ plan }) => { plan.hiddenDataGovernance.selectionData = ['hidden']; });
  refuses('D13-measurement', ({ plan }) => { plan.ownership.deferredTo = []; });
  for (const endpoint of ['understanding', 'artifactSuccess', 'unwantedIntervention', 'correctionRecurrence', 'correctResumption', 'latency', 'cost']) {
    refuses('D13-measurement', ({ plan }) => { delete plan.metrics[endpoint]; });
  }
});

test('malformed evidence lists and extra private destinations fail closed', () => {
  refuses('D4-private-locations-outside-git', ({ manifest }) => {
    manifest.privateArtifactLocations.exports = 'frontend/public/';
  });
  refuses('D5-no-forbidden-claims', ({ matrix }) => { matrix.claimsLedger.proposed = 'unknown'; });
  refuses('D9-role-scope', ({ matrix }) => { matrix.taskFamilies.teach_learn = ['independent_practice']; });
  refuses('D13-measurement', ({ plan }) => { delete plan.ownership.deferredNumerics; });
});

test('measurement belongs to the fixed Tiny-D1 task and paired independent comparison', () => {
  refuses('D13-measurement', ({ plan }) => { delete plan.researchTask; });
  refuses('D13-measurement', ({ plan }) => { plan.planId = 'other-plan'; });
  refuses('D13-measurement', ({ plan }) => { plan.researchTask = 'classify misconceptions from counts'; });
  refuses('D13-measurement', ({ plan }) => { plan.primaryMetric.name = 'generated output count'; });
  refuses('D13-measurement', ({ plan }) => { plan.primaryMetric.definition = 'compare to self'; });
});

test('the engineering proposals cannot silently relax the declared acceptance limits', () => {
  for (const key of ['denySuite', 'contractSuite', 'tinyInference', 'promotionRule', 'sliceDegradation']) {
    refuses('D13-measurement', ({ plan }) => { plan.engineeringAcceptanceProposals[key] = 'any result passes'; });
  }
});
