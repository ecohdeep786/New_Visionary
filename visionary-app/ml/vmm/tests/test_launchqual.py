"""VMM-22 (KAN-190) — canary/launch-qualification tests over the REAL VMM-20
kill switch: candidate declaration, canary auto-abort + rollback, promotion
gates (passed canary + SEPARATE reviewer), and the deny paths."""
import unittest

from vmm.hardening import IndependentHardening
from vmm.launchqual import MAX_REFUSAL_RATE, LaunchError, LaunchQualification

CUSTODIAN = {"uid": "uid-custodian", "role": "release-custodian"}
REVIEWER = {"reviewerUid": "uid-reviewer", "decision": "accepted", "sha": "abc123"}


def make(candidate: bool = True) -> LaunchQualification:
    lq = LaunchQualification(IndependentHardening())
    if candidate:
        lq.declare_candidate(CUSTODIAN, "tiny-d1-v3", 4, ["provider-alpha"])
    return lq


def healthy_canary(lq: LaunchQualification, candidate_id: str = "cand_1") -> None:
    lq.start_canary(candidate_id, 10)
    for _ in range(20):
        lq.record_sample(candidate_id, refused=False, latency_ms=900)


def promote_new(lq: LaunchQualification, model: str) -> str:
    cid = lq.declare_candidate(CUSTODIAN, model, 4, ["provider-alpha"])["candidateId"]
    healthy_canary(lq, cid)
    lq.promote(CUSTODIAN, cid, REVIEWER)
    return cid


def abort_canary(lq: LaunchQualification, cid: str) -> None:
    lq.record_sample(cid, True, 900)
    lq.record_sample(cid, True, 900)


class LaunchQualificationTest(unittest.TestCase):
    def test_invalid_share_cannot_restart_or_remove_a_rollback_window(self):
        for share in (True, False, 1.5, 10.0, "10", None, 0, 51):
            with self.subTest(share=share):
                lq = make(candidate=False)
                a = promote_new(lq, "a")
                b = promote_new(lq, "b")
                original = lq.canary_verdict(a)
                with self.assertRaises(LaunchError):
                    lq.start_canary(a, share)
                self.assertEqual(lq.canary_verdict(a), original)
                self.assertEqual(lq.served, b)
                self.assertEqual(lq.rollback()["served"], a)

    def test_malformed_samples_do_not_count_toward_qualification(self):
        lq = make()
        lq.start_canary("cand_1", 1)
        for _ in range(19):
            lq.record_sample("cand_1", False, 0)
        original = lq.canary_verdict("cand_1")
        for refused, latency in (
            (False, -1), (False, 4000.9), (False, True), (False, "1"), (False, None),
            (False, float("nan")), (False, float("inf")), (None, 1), (0, 1), ("false", 1),
        ):
            with self.subTest(refused=refused, latency=latency):
                with self.assertRaises(LaunchError):
                    lq.record_sample("cand_1", refused, latency)
                self.assertEqual(lq.canary_verdict("cand_1"), original)
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", REVIEWER)
        lq.record_sample("cand_1", True, 0)
        self.assertTrue(lq.canary_verdict("cand_1")["passed"])

    def test_integer_share_and_latency_boundaries(self):
        lq = make()
        for share, latency, passes in ((1, 0, True), (50, 4000, True), (50, 4001, False)):
            with self.subTest(share=share, latency=latency):
                lq.start_canary("cand_1", share)
                for _ in range(20):
                    lq.record_sample("cand_1", False, latency)
                verdict = lq.canary_verdict("cand_1")
                self.assertEqual(verdict["p95Ms"], latency)
                self.assertEqual(verdict["passed"], passes)

    def test_canary_pass_then_promotion_records_the_separate_reviewer(self):
        lq = make()
        healthy_canary(lq)
        verdict = lq.canary_verdict("cand_1")
        self.assertTrue(verdict["passed"])
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", {"reviewerUid": "uid-custodian", "decision": "self-approved"})  # self-approval refused
        receipt = lq.promote(CUSTODIAN, "cand_1", REVIEWER)
        self.assertEqual(receipt["candidateId"], "cand_1")
        self.assertEqual(receipt["reviewer"], REVIEWER)
        self.assertEqual(lq.served, "cand_1")

    def test_promotion_rechecks_samples_after_a_pass(self):
        lq = make()
        healthy_canary(lq)
        self.assertTrue(lq.canary_verdict("cand_1")["passed"])
        lq.record_sample("cand_1", False, 1000)
        receipt = lq.promote(CUSTODIAN, "cand_1", REVIEWER)
        self.assertEqual(receipt["canary"]["samples"], 21)
        for _ in range(3):
            lq.record_sample("cand_1", False, 5000)
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", REVIEWER)

    def test_restarted_canary_requires_its_own_samples(self):
        lq = make()
        healthy_canary(lq)
        self.assertTrue(lq.canary_verdict("cand_1")["passed"])
        lq.start_canary("cand_1", 5)
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", REVIEWER)
        self.assertIsNone(lq.served)
        for _ in range(20):
            lq.record_sample("cand_1", False, 800)
        receipt = lq.promote(CUSTODIAN, "cand_1", REVIEWER)
        self.assertEqual(receipt["canary"]["p95Ms"], 800)

    def test_p95_uses_the_nearest_rank_for_22_samples(self):
        lq = make()
        healthy_canary(lq)
        lq.record_sample("cand_1", False, 5000)
        self.assertEqual(lq.canary_verdict("cand_1")["p95Ms"], 900)
        lq.record_sample("cand_1", False, 5000)
        verdict = lq.canary_verdict("cand_1")
        self.assertEqual(verdict["p95Ms"], 5000)
        self.assertFalse(verdict["passed"])
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", REVIEWER)

    def test_abort_overrides_a_previous_pass(self):
        lq = make()
        healthy_canary(lq)
        self.assertTrue(lq.canary_verdict("cand_1")["passed"])
        lq.record_sample("cand_1", True, 900)
        lq.record_sample("cand_1", True, 900)
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", REVIEWER)
        self.assertIsNone(lq.served)

    def test_promotion_requires_an_identified_custodian_and_separate_acceptance(self):
        lq = make()
        healthy_canary(lq)
        for decision in (
            {}, {"reviewerUid": "uid-reviewer", "sha": "abc123"},
            {"decision": "accepted", "sha": "abc123"},
            {"reviewerUid": "uid-reviewer", "decision": "accepted"},
            dict(REVIEWER, reviewerUid=" "), dict(REVIEWER, reviewerUid=1),
            dict(REVIEWER, reviewerUid=" uid-custodian "), dict(REVIEWER, reviewerUid="uid-custodian"),
            dict(REVIEWER, sha=" "), dict(REVIEWER, sha=True), dict(REVIEWER, sha="unknown"),
            dict(REVIEWER, decision="rejected"), dict(REVIEWER, decision="pending"),
        ):
            with self.subTest(decision=decision):
                with self.assertRaises(LaunchError):
                    lq.promote(CUSTODIAN, "cand_1", decision)
                self.assertIsNone(lq.served)
        with self.assertRaises(LaunchError):
            lq.promote({"role": "release-custodian"}, "cand_1", REVIEWER)

    def test_refusal_breach_auto_aborts_and_rolls_back(self):
        lq = make()
        lq.declare_candidate(CUSTODIAN, "tiny-d1-v4", 4, ["provider-alpha"])
        healthy_canary(lq)
        lq.promote(CUSTODIAN, "cand_1", REVIEWER)
        lq.start_canary("cand_2", 10)
        for _ in range(5):
            lq.record_sample("cand_2", refused=True, latency_ms=900)
        self.assertTrue(lq._candidates["cand_2"]["canary"]["aborted"])
        self.assertEqual(lq.served, "cand_1")
        with self.assertRaises(LaunchError):
            lq.record_sample("cand_2", False, 100)  # aborted canary accepts nothing further

    def test_aborting_the_served_candidate_still_rolls_back(self):
        lq = make(candidate=False)
        a = promote_new(lq, "a")
        b = promote_new(lq, "b")
        c = promote_new(lq, "c")
        abort_canary(lq, c)
        self.assertEqual(lq.served, b)
        self.assertEqual(lq.rollback()["served"], a)
        self.assertIsNone(lq.rollback()["served"])

    def test_rollback_never_restores_an_aborted_canary(self):
        lq = make(candidate=False)
        a = promote_new(lq, "a")
        b = promote_new(lq, "b")
        abort_canary(lq, a)
        self.assertEqual(lq.served, b)
        abort_canary(lq, b)
        self.assertIsNone(lq.served)
        self.assertIsNone(lq.rollback()["served"])

    def test_rollback_skips_failed_and_restarted_windows_without_new_approval(self):
        lq = make(candidate=False)
        a = promote_new(lq, "a")
        b = promote_new(lq, "b")
        c = promote_new(lq, "c")
        d = promote_new(lq, "d")
        healthy_canary(lq, c)
        for _ in range(2):
            lq.record_sample(b, False, 5000)
        abort_canary(lq, d)
        self.assertEqual(lq.served, a)
        self.assertIsNone(lq.rollback()["served"])

    def test_rollback_tracks_promotion_order_including_repeat_promotions(self):
        lq = make(candidate=False)
        a = promote_new(lq, "a")
        b = promote_new(lq, "b")
        lq.promote(CUSTODIAN, a, REVIEWER)
        c = promote_new(lq, "c")
        abort_canary(lq, c)
        self.assertEqual(lq.served, a)
        self.assertEqual(lq.rollback()["served"], b)
        self.assertIsNone(lq.rollback()["served"])

    def test_rollback_cannot_restore_a_release_during_a_kill_switch(self):
        hardening = IndependentHardening()
        lq = LaunchQualification(hardening)
        promote_new(lq, "a")
        b = promote_new(lq, "b")
        hardening.engage_kill_switch("incident")
        abort_canary(lq, b)
        self.assertIsNone(lq.served)
        self.assertIsNone(lq.rollback()["served"])

    def test_promotion_gates_refuse(self):
        lq = make()
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", REVIEWER)  # no canary at all
        lq.start_canary("cand_1", 10)
        for _ in range(19):  # below the sample bound
            lq.record_sample("cand_1", False, 500)
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", REVIEWER)
        lq.record_sample("cand_1", False, 500)  # exactly 20 now
        verdict = lq.canary_verdict("cand_1")
        self.assertTrue(verdict["passed"])
        with self.assertRaises(LaunchError):
            lq.start_canary("cand_1", 60)  # traffic bound

    def test_kill_switch_blocks_canary_and_promotion(self):
        hardening = IndependentHardening()
        lq = LaunchQualification(hardening)
        lq.declare_candidate(CUSTODIAN, "tiny-d1-v3", 4, ["provider-alpha"])
        healthy_canary(lq)  # canary passes BEFORE the incident
        hardening.engage_kill_switch("incident")
        lq.declare_candidate(CUSTODIAN, "tiny-d1-v4", 5, ["provider-alpha"])
        with self.assertRaises(LaunchError):
            lq.start_canary("cand_2", 10)  # no canary starts while engaged
        with self.assertRaises(LaunchError):
            lq.promote(CUSTODIAN, "cand_1", REVIEWER)  # promotion blocked too

    def test_declaration_and_bounds_refuse(self):
        lq = LaunchQualification(IndependentHardening())
        with self.assertRaises(LaunchError):
            lq.declare_candidate({"uid": "x", "role": "admin"}, "m", 1, ["p"])  # not the custodian
        with self.assertRaises(LaunchError):
            lq.start_canary("ghost", 10)
        self.assertLessEqual(MAX_REFUSAL_RATE, 0.05)


if __name__ == "__main__":
    unittest.main()
