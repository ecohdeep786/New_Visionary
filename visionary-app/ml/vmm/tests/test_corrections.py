"""VMM-26 (KAN-198) — verified scoped corrections contracts (synthetic)."""
import unittest

from vmm.corrections import CorrectionAuthority, CorrectionError, owned_ref

UID = "uid_learner"
REF = owned_ref(UID, "mem-entry-1")
DIGEST = "a" * 64
ACTOR = {"uid": UID}
STRANGER = {"uid": "uid_stranger"}
REVIEWER = {"uid": "uid_reviewer", "role": "reviewer"}


def confirm_memory(actor, ref, digest, fix):
    return "confirmed_error"


def refute_memory(actor, ref, digest, fix):
    return "false_correction"


def preference_memory(actor, ref, digest, fix):
    return "valid_preference"


class ClassificationContracts(unittest.TestCase):
    def test_confirmed_error_repairable(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        record = authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix the retained note")
        self.assertEqual(record["classification"], "confirmed_error")

    def test_false_correction_recorded_and_refused_repair(self):
        authority = CorrectionAuthority({"memory": refute_memory})
        record = authority.report_correction(ACTOR, "memory", REF, DIGEST, "I think this is wrong")
        self.assertEqual(record["classification"], "false_correction")
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=2)

    def test_valid_preference_recorded_no_repair(self):
        authority = CorrectionAuthority({"memory": preference_memory})
        record = authority.report_correction(ACTOR, "memory", REF, DIGEST, "I simply prefer the other wording")
        self.assertEqual(record["classification"], "valid_preference")
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=2)
        self.assertFalse(authority.is_stale("memory", REF, 2))


class ScopedRepairContracts(unittest.TestCase):
    def test_owner_and_reference_separators_cannot_alias_a_different_principal(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        tenant = {"uid": "tenant"}
        learner = {"uid": "tenant:learner"}
        literal = {"uid": "tenant%3Alearner"}
        ref = owned_ref(learner["uid"], "thing")
        sibling = owned_ref(tenant["uid"], "learner:thing")
        escaped = owned_ref(literal["uid"], "thing")
        self.assertEqual(owned_ref("tenant", "thing"), "tenant:thing")
        self.assertEqual(escaped, "tenant%3Alearner:thing")
        authority.report_correction(learner, "memory", ref, DIGEST, "private", affected_revision=2)
        for actor in (tenant, literal):
            with self.subTest(actor=actor), self.assertRaises(CorrectionError):
                authority.history(actor, "memory", ref)
            with self.subTest(actor=actor), self.assertRaises(CorrectionError):
                authority.apply_repair(actor, "memory", ref, DIGEST, 5)
        self.assertEqual(len({ref, sibling, escaped}), 3)
        self.assertEqual(authority.history(tenant, "memory", sibling), [])
        self.assertEqual(authority.history(literal, "memory", escaped), [])
        with self.assertRaises(CorrectionError):
            authority.history(learner, "memory", escaped)
        authority.apply_repair(learner, "memory", ref, DIGEST, 5)
        self.assertEqual(len(authority.history(REVIEWER, "memory", ref)), 2)
        self.assertFalse(authority.is_stale("memory", sibling, 2))

    def test_ambiguous_legacy_scope_is_unavailable_even_to_a_reviewer(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        legacy = "tenant:learner:thing"
        for actor in ({"uid": "tenant"}, {"uid": "tenant:learner"}, REVIEWER):
            with self.subTest(actor=actor), self.assertRaises(CorrectionError):
                authority.report_correction(actor, "memory", legacy, DIGEST, "fix", affected_revision=1)
            with self.subTest(actor=actor), self.assertRaises(CorrectionError):
                authority.history(actor, "memory", legacy)
        with self.assertRaises(CorrectionError):
            authority.recurrence_status("memory", legacy)
        with self.assertRaises(CorrectionError):
            authority.is_stale("memory", legacy, 1)

    def test_repair_invalidates_only_the_affected_revision(self):
        authority = CorrectionAuthority({"memory": confirm_memory, "ocr": confirm_memory})
        report = authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix", affected_revision=2)
        self.assertEqual(report["affectedRevision"], 2)
        receipt = authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=5)
        self.assertEqual(receipt["invalidatedRevisions"], [2])
        self.assertEqual(receipt["affectedRevision"], 2)
        self.assertTrue(authority.is_stale("memory", REF, 2))
        self.assertFalse(authority.is_stale("memory", REF, 1), "earlier revision untouched")
        self.assertFalse(authority.is_stale("memory", REF, 4), "do not infer the previous number")
        self.assertFalse(authority.is_stale("memory", REF, 5), "the replacement is current")
        self.assertFalse(authority.is_stale("ocr", REF, 2), "other domains untouched")

    def test_unbound_report_needs_an_explicit_affected_revision_and_cannot_be_rebound(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix")
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=7)
        receipt = authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=7, affected_revision=2)
        self.assertEqual(receipt["invalidatedRevisions"], [2])
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=8, affected_revision=3)

    def test_conflicting_or_invalid_revision_numbers_do_not_mutate_history(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        for number in (True, 1.0, 0, -1):
            with self.subTest(number=number), self.assertRaises(CorrectionError):
                authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix", affected_revision=number)
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix", affected_revision=3)
        for number in (False, 4.0, 0, 2, 3):
            with self.subTest(number=number), self.assertRaises(CorrectionError):
                authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=number)
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=6, affected_revision=4)
        self.assertEqual(len(authority.history(ACTOR, "memory", REF)), 1)
        self.assertEqual(authority.recurrence_status("memory", REF)["recurrenceCount"], 0)

    def test_repair_requires_exact_digest_match(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix")
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, "b" * 64, new_revision=2)

    def test_unauthorized_edits_rejected(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        with self.assertRaises(CorrectionError):
            authority.report_correction(STRANGER, "memory", REF, DIGEST, "fix")
        # A reviewer may act on any ref.
        record = authority.report_correction(REVIEWER, "memory", REF, DIGEST, "reviewer-confirmed fix")
        self.assertEqual(record["classification"], "confirmed_error")
        with self.assertRaises(CorrectionError):
            authority.apply_repair(STRANGER, "memory", REF, DIGEST, new_revision=2)

    def test_repair_history_append_only_and_inspectable(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix", affected_revision=1)
        authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=2)
        history = authority.history(ACTOR, "memory", REF)
        kinds = [(r.get("classification"), r.get("kind")) for r in history]
        self.assertIn(("confirmed_error", None), kinds)
        self.assertIn((None, "repair"), kinds)
        with self.assertRaises(CorrectionError):
            authority.history(STRANGER, "memory", REF)


class RecurrenceContracts(unittest.TestCase):
    def test_same_digest_reported_on_another_revision_does_not_change_previous_receipt(self):
        authority = CorrectionAuthority({"memory": confirm_memory})
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix", affected_revision=2)
        first = authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=5)
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "another occurrence", affected_revision=5)
        self.assertEqual(authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=5), first)
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=8)
        second = authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=8, affected_revision=5)
        self.assertEqual(second["invalidatedRevisions"], [2, 5])

    def test_exact_retry_after_escalation_returns_original_receipt_without_another_repair(self):
        authority = CorrectionAuthority({"memory": confirm_memory}, max_recurrence=2)
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix", affected_revision=2)
        original = authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=5)
        expected = dict(original, invalidatedRevisions=[2])
        original["invalidatedRevisions"].append(99)
        authority.report_correction(ACTOR, "memory", REF, "b" * 64, "fix again", affected_revision=5)
        authority.apply_repair(ACTOR, "memory", REF, "b" * 64, new_revision=6)
        self.assertTrue(authority.recurrence_status("memory", REF)["loopClosed"])
        authority.report_correction(ACTOR, "memory", REF, "c" * 64, "new report", affected_revision=6)
        before = authority.history(ACTOR, "memory", REF)
        self.assertEqual(authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=5), expected)
        with self.assertRaises(CorrectionError):
            authority.apply_repair(STRANGER, "memory", REF, DIGEST, new_revision=5)
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, "c" * 64, new_revision=7)
        self.assertEqual(authority.history(ACTOR, "memory", REF), before)
        self.assertEqual(authority.recurrence_status("memory", REF)["recurrenceCount"], 2)
        self.assertFalse(authority.is_stale("memory", REF, 6))

    def test_retry_or_conflict_cannot_consume_another_recurrence(self):
        authority = CorrectionAuthority({"memory": confirm_memory}, max_recurrence=2)
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix", affected_revision=1)
        receipt = authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=3)
        self.assertEqual(authority.apply_repair(REVIEWER, "memory", REF, DIGEST, new_revision=3), receipt)
        with self.assertRaises(CorrectionError):
            authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=4)
        self.assertEqual(authority.recurrence_status("memory", REF)["recurrenceCount"], 1)
        self.assertFalse(authority.recurrence_status("memory", REF)["loopClosed"])
        self.assertEqual(len(authority.history(ACTOR, "memory", REF)), 2)

    def test_recurrence_escalates_and_closes_the_loop(self):
        authority = CorrectionAuthority({"memory": confirm_memory}, max_recurrence=3)
        for i in range(3):
            digest = f"{i:064x}"
            authority.report_correction(ACTOR, "memory", REF, digest, f"fix {i}", affected_revision=9 + i)
            receipt = authority.apply_repair(ACTOR, "memory", REF, digest, new_revision=10 + i)
            status = authority.recurrence_status("memory", REF)
            self.assertEqual(receipt["escalatedToReview"], status["escalatedToReview"])
        self.assertTrue(authority.recurrence_status("memory", REF)["loopClosed"], "never unbounded")

    def test_below_bound_does_not_escalate(self):
        authority = CorrectionAuthority({"memory": confirm_memory}, max_recurrence=3)
        authority.report_correction(ACTOR, "memory", REF, DIGEST, "fix", affected_revision=1)
        authority.apply_repair(ACTOR, "memory", REF, DIGEST, new_revision=2)
        self.assertFalse(authority.recurrence_status("memory", REF)["escalatedToReview"])


if __name__ == "__main__":
    unittest.main()
