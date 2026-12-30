"""VMM-21 (KAN-189) — impact evaluation tests: verified backend outcomes only,
strict separation from benchmark/fluency scores, retention/transfer kinds,
stakeholder usefulness as a separate ledger, and honest uncertainty bounds."""
import unittest

from vmm.impact import MIN_COHORT, ImpactError, LearningImpactEvaluator


def backend_actor() -> dict:
    return {"assessedBy": "backend"}


def seeded(protocol="protocol-2026-11") -> LearningImpactEvaluator:
    ev = LearningImpactEvaluator(protocol)
    for i in range(MIN_COHORT):
        ev.record_assessment(backend_actor(), f"uid-{i}", "tutoring", 0.2, 0.2 + 0.03 + (i % 5) * 0.01)
    return ev


class ImpactTest(unittest.TestCase):
    def test_one_backend_receipt_cannot_satisfy_the_cohort_by_replay(self):
        ev = LearningImpactEvaluator("synthetic")
        actor = dict(backend_actor(), receiptId="r1")
        args = ("uid-x", "build", 0.125, 0.75)
        first = ev.record_assessment(actor, *args)
        first["gain"] = 99
        for _ in range(MIN_COHORT - 1):
            ev.record_assessment(actor.copy(), *args)
        self.assertEqual(len(ev.impacts()), 1)
        self.assertEqual(ev.record_assessment(actor, *args), ev.impacts()[0])
        self.assertEqual(ev.impacts()[0]["gain"], 0.625)
        self.assertNotIn("receiptId", ev.impacts()[0])
        with self.assertRaises(ImpactError):
            ev.evaluate()

    def test_receipt_retry_preserves_estimate_and_separate_ledgers(self):
        ev = seeded()
        actor = dict(backend_actor(), receiptId="r1")
        args = ("uid-x", "retention", 0.75, 0.5, 7)
        first = ev.record_assessment(actor, *args)
        ev.ingest_benchmark("fluency", 0.95)
        ev.record_stakeholder_feedback("teacher", 4, "artifact")
        before = ev.evaluate()
        replay = ev.record_assessment(actor, *args)
        self.assertEqual(ev.evaluate(), before)
        self.assertEqual(replay, first)
        self.assertIsNot(replay, first)

    def test_conflicting_or_unauthorized_receipt_reuse_leaves_original_intact(self):
        ev = LearningImpactEvaluator("synthetic")
        actor = dict(backend_actor(), receiptId="r1", workspaceId="ws1", conceptId="c1")
        args = ("uid-x", "retention", 0.25, 0.5, 7)
        first = ev.record_assessment(actor, *args)
        for changed in [
            ("uid-y", "retention", 0.25, 0.5, 7),
            ("uid-x", "transfer", 0.25, 0.5, 7),
            ("uid-x", "retention", 0.5, 0.75, 7),
            ("uid-x", "retention", 0.25, 0.5000001, 7),
            ("uid-x", "retention", 0.25, 0.5, 8),
        ]:
            with self.subTest(changed=changed), self.assertRaises(ImpactError):
                ev.record_assessment(actor, *changed)
        for override in ({"assessedBy": "frontend"}, {"workspaceId": "ws2"}, {"conceptId": "c2"}):
            with self.subTest(override=override), self.assertRaises(ImpactError):
                ev.record_assessment({**actor, **override}, *args)
        self.assertEqual(ev.impacts(), [first])

    def test_invalid_explicit_receipt_cannot_fall_back_to_unkeyed_recording(self):
        ev = LearningImpactEvaluator("synthetic")
        for invalid in (None, True, 1, [], "", "  ", "x" * 81):
            with self.subTest(invalid=invalid), self.assertRaises(ImpactError):
                ev.record_assessment(dict(backend_actor(), receiptId=invalid), "uid-x", "transfer", 0.5, 0.75)
        self.assertEqual(ev.impacts(), [])

    def test_equal_scores_remain_distinct_without_a_shared_receipt(self):
        ev = LearningImpactEvaluator("synthetic")
        for actor in (backend_actor(), backend_actor(), dict(backend_actor(), receiptId="r1"),
                      dict(backend_actor(), receiptId="r2")):
            ev.record_assessment(actor, "uid-x", "tutoring", 0.25, 0.5)
        self.assertEqual(len(ev.impacts()), 4)

    def test_verified_gains_evaluate_with_honest_uncertainty(self):
        ev = seeded()
        verdict = ev.evaluate()
        self.assertEqual(verdict["cohort"], MIN_COHORT)
        self.assertGreater(verdict["meanGain"], 0.0)
        self.assertTrue(verdict["ci95"][0] < verdict["meanGain"] < verdict["ci95"][1])
        self.assertGreater(verdict["standardError"], 0.0)
        self.assertEqual(verdict["separateLedgers"], {"benchmarks": 0, "stakeholder": 0})

    def test_self_assessed_and_frontend_outcomes_are_refused(self):
        ev = LearningImpactEvaluator("protocol-2026-11")
        with self.assertRaises(ImpactError):
            ev.record_assessment({"assessedBy": "self"}, "uid-x", "tutoring", 0.2, 0.5)
        with self.assertRaises(ImpactError):
            ev.record_assessment({"assessedBy": "frontend"}, "uid-x", "build", 0.2, 0.9)
        with self.assertRaises(ImpactError):
            ev.record_assessment(backend_actor(), "uid-x", "fluency", 0.2, 0.9)
        with self.assertRaises(ImpactError):
            ev.record_assessment(backend_actor(), "uid-x", "tutoring", 1.2, 0.9)

    def test_benchmarks_never_enter_or_decorate_the_impact_ledger(self):
        ev = seeded()
        before = len(ev.impacts())
        entry = ev.ingest_benchmark("mmlu-mini", 0.87)
        self.assertFalse(entry["entersImpactLedger"])
        self.assertEqual(len(ev.impacts()), before, "the impact ledger is untouched")
        verdict = ev.evaluate()
        self.assertIsNone(verdict.get("benchmarkMean"), "benchmark scores do not decorate the impact verdict")
        for record in ev.impacts():
            self.assertIsNone(record["benchmarkScore"])
            self.assertIsNone(record["mlClassificationRef"])
        with self.assertRaises(ImpactError):
            ev.impact_from_benchmarks()

    def test_retention_transfer_and_stakeholder_ledgers(self):
        ev = seeded()
        ev.record_assessment(backend_actor(), "uid-r", "retention", 0.6, 0.55, delay_days=30)
        ev.record_assessment(backend_actor(), "uid-t", "transfer", 0.5, 0.62, delay_days=7)
        ev.record_stakeholder_feedback("teacher", 4, "art_1")
        ev.record_stakeholder_feedback("guardian", 5, "art_1")
        verdict = ev.evaluate()
        self.assertEqual(verdict["retentionRecords"], 1)
        self.assertEqual(verdict["transferRecords"], 1)
        self.assertEqual(verdict["stakeholderMean"], 4.5)
        with self.assertRaises(ImpactError):
            ev.record_stakeholder_feedback("company", 4, "art_1")
        with self.assertRaises(ImpactError):
            ev.record_stakeholder_feedback("teacher", 9, "art_1")

    def test_uncertainty_honesty_refuses_tiny_cohorts_and_unpinned_protocols(self):
        ev = LearningImpactEvaluator("protocol-2026-11")
        for i in range(MIN_COHORT - 1):
            ev.record_assessment(backend_actor(), f"uid-{i}", "tutoring", 0.2, 0.5)
        with self.assertRaises(ImpactError):
            ev.evaluate()
        with self.assertRaises(ImpactError):
            LearningImpactEvaluator("")
        with self.assertRaises(ImpactError):
            LearningImpactEvaluator(None)


if __name__ == "__main__":
    unittest.main()
