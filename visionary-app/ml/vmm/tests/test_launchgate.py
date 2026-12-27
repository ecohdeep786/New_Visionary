"""VMM-31 (KAN-203) — two-mode launch acceptance tests over the frozen day-one
contract: evidence-gated readiness, two-mode coherence, and separate sign-off."""
import unittest

from vmm.launchgate import LaunchGateError, TwoModeLaunchGate

FROZEN = {"mode": "teach-learn+build", "pinned": {"policy": "doc03-reference-v1", "criteria": "c1", "graph": "g1", "source": "s1"}, "dayOneCapabilities": ["explain", "doubt", "check", "build-generate", "build-deploy"]}
CUSTODIAN = {"uid": "uid-custodian", "role": "release-custodian"}
REVIEWER = {"reviewerUid": "uid-reviewer", "decision": "accepted", "sha": "abc123"}


def full_evidence(gate: TwoModeLaunchGate) -> None:
    d = gate.frozen_digest
    gate.submit_evidence("learn_loop", {"kind": "tutor-loop-check", "closed": True, "assessedBy": "backend", "frozenDigest": d})
    gate.submit_evidence("build_deploy", {"kind": "build-deploy-receipt", "testDigest": "t" * 8, "explanationDigest": "e" * 8, "frozenDigest": d})
    gate.submit_evidence("launch_qualification", {"kind": "canary-receipt", "canaryPassed": True, "reviewerUid": "uid-reviewer", "frozenDigest": d})
    gate.submit_evidence("kill_switch_drill", {"kind": "hardening-drill", "failClosed": True, "recovered": True, "frozenDigest": d})


class TwoModeLaunchTest(unittest.TestCase):
    def test_all_gates_evidenced_then_separate_signoff(self):
        gate = TwoModeLaunchGate(FROZEN)
        self.assertFalse(gate.verdict()["ready"])
        full_evidence(gate)
        verdict = gate.verdict()
        self.assertTrue(verdict["ready"])
        receipt = gate.sign_off(CUSTODIAN, REVIEWER)
        self.assertEqual(receipt["frozenDigest"], gate.frozen_digest)
        self.assertEqual(receipt["reviewer"], REVIEWER)

    def test_missing_gates_block_and_prose_is_not_evidence(self):
        gate = TwoModeLaunchGate(FROZEN)
        gate.submit_evidence("learn_loop", {"kind": "tutor-loop-check", "closed": True, "assessedBy": "backend", "frozenDigest": gate.frozen_digest})
        verdict = gate.verdict()
        self.assertFalse(verdict["ready"])
        self.assertEqual(sorted(verdict["missingGates"]), ["build_deploy", "kill_switch_drill", "launch_qualification"])
        with self.assertRaises(LaunchGateError):
            gate.submit_evidence("build_deploy", {"kind": "promise", "note": "we will ship", "frozenDigest": gate.frozen_digest})
        with self.assertRaises(LaunchGateError):
            gate.sign_off(CUSTODIAN, REVIEWER)  # blocked while gates are missing

    def test_two_mode_coherence_refuses_foreign_contract_refs(self):
        gate = TwoModeLaunchGate(FROZEN)
        with self.assertRaises(LaunchGateError):
            gate.submit_evidence("learn_loop", {"kind": "tutor-loop-check", "closed": True, "assessedBy": "backend", "frozenDigest": "other-contract"})
        with self.assertRaises(LaunchGateError):
            gate.submit_evidence("launch_qualification", {"kind": "canary-receipt", "canaryPassed": True, "reviewerUid": "r", "frozenDigest": "other-contract"})

    def test_signoff_bounds(self):
        gate = TwoModeLaunchGate(FROZEN)
        full_evidence(gate)
        with self.assertRaises(LaunchGateError):
            gate.sign_off({"uid": "x", "role": "admin"}, REVIEWER)
        with self.assertRaises(LaunchGateError):
            gate.sign_off(CUSTODIAN, {"reviewerUid": "uid-custodian", "decision": "self"})  # self-signoff
        with self.assertRaises(LaunchGateError):
            gate.submit_evidence("ghost-gate", {"frozenDigest": gate.frozen_digest})

    def test_review_needs_a_separate_identity_positive_decision_and_revision(self):
        gate = TwoModeLaunchGate(FROZEN)
        full_evidence(gate)
        for decision in (
            None, {}, {"reviewerUid": "uid-reviewer", "sha": "abc123"},
            {"decision": "accepted", "sha": "abc123"},
            {"reviewerUid": "uid-reviewer", "decision": "accepted"},
            dict(REVIEWER, reviewerUid=" "), dict(REVIEWER, reviewerUid=True),
            dict(REVIEWER, reviewerUid="uid-custodian"), dict(REVIEWER, reviewerUid=" uid-custodian "),
            dict(REVIEWER, decision="rejected"), dict(REVIEWER, decision="pending"),
            dict(REVIEWER, sha=" "), dict(REVIEWER, sha=123), dict(REVIEWER, sha="unknown"),
        ):
            with self.subTest(decision=decision), self.assertRaises(LaunchGateError):
                gate.sign_off(CUSTODIAN, decision)
        for actor in (None, {"role": "release-custodian"}, dict(CUSTODIAN, uid=" ")):
            with self.subTest(actor=actor), self.assertRaises(LaunchGateError):
                gate.sign_off(actor, REVIEWER)

    def test_canary_must_pass_with_an_identified_reviewer(self):
        gate = TwoModeLaunchGate(FROZEN)
        receipt = {"kind": "canary-receipt", "canaryPassed": True, "frozenDigest": gate.frozen_digest}
        for invalid in (None, receipt, dict(receipt, reviewerUid=" "), dict(receipt, reviewerUid=True),
                        dict(receipt, reviewerUid="r", canaryPassed=False),
                        dict(receipt, reviewerUid="r", decision="rejected")):
            with self.subTest(invalid=invalid), self.assertRaises(LaunchGateError):
                gate.submit_evidence("launch_qualification", invalid)
        self.assertIn("launch_qualification", gate.verdict()["missingGates"])
        full_evidence(gate)
        gate.submit_evidence("launch_qualification", dict(receipt, reviewerUid=CUSTODIAN["uid"]))
        with self.assertRaises(LaunchGateError):
            gate.sign_off(CUSTODIAN, REVIEWER)

    def test_build_evidence_requires_both_digest_strings(self):
        gate = TwoModeLaunchGate(FROZEN)
        receipt = {"kind": "build-deploy-receipt", "testDigest": "t" * 8,
                   "explanationDigest": "e" * 8, "frozenDigest": gate.frozen_digest}
        for field in ("testDigest", "explanationDigest"):
            for invalid in (" ", True, []):
                with self.subTest(field=field, invalid=invalid), self.assertRaises(LaunchGateError):
                    gate.submit_evidence("build_deploy", {**receipt, field: invalid})

    def test_all_four_versions_must_be_pinned(self):
        versions = FROZEN["pinned"]
        for pins in (None, {}, "pinned", [], dict(versions, extra="v2")):
            with self.subTest(pins=pins), self.assertRaises(LaunchGateError):
                TwoModeLaunchGate(dict(FROZEN, pinned=pins))
        for key in versions:
            missing = versions.copy()
            del missing[key]
            for pins in (missing, *(dict(versions, **{key: v}) for v in ("", " ", False, 1, None))):
                with self.subTest(pins=pins), self.assertRaises(LaunchGateError):
                    TwoModeLaunchGate(dict(FROZEN, pinned=pins))

    def test_capabilities_cover_both_modes_once(self):
        names = FROZEN["dayOneCapabilities"]
        missing = [names[:i] + names[i + 1:] for i in range(len(names))]
        for capabilities in (None, [], "build", names[:3], names[3:], *missing,
                             names + ["check"], names + ["unknown"], names + [" "], names + [{}]):
            with self.subTest(capabilities=capabilities), self.assertRaises(LaunchGateError):
                TwoModeLaunchGate(dict(FROZEN, dayOneCapabilities=capabilities))
        gate = TwoModeLaunchGate(dict(FROZEN, dayOneCapabilities=list(reversed(names))))
        self.assertFalse(gate.verdict()["ready"])

    def test_frozen_contract_shape_refuses(self):
        for invalid in (None, dict(FROZEN, mode="build-only"), dict(FROZEN, mode="teach-learn"),
                        dict(FROZEN, override=True)):
            with self.subTest(invalid=invalid), self.assertRaises(LaunchGateError):
                TwoModeLaunchGate(invalid)
        with self.assertRaises(LaunchGateError):
            TwoModeLaunchGate({"mode": "build-only", "dayOneCapabilities": []})
        with self.assertRaises(LaunchGateError):
            TwoModeLaunchGate({"mode": "teach-learn+build"})


if __name__ == "__main__":
    unittest.main()
