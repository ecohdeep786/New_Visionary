"""VMM-25 (KAN-197) — memory contracts (synthetic)."""
import unittest

from vmm.memory import MemoryAuthority, MemoryError, ScopedMemory

OWNER = {"uid": "uid_learner"}
COMPANY_MEMBER = {"uid": "uid_staff", "role": "company-member", "companyId": "company-1"}
OUTSIDER = {"uid": "uid_stranger"}


def personal_memory():
    memory = ScopedMemory("personal", "uid_learner")
    memory.remember(OWNER, "Learner prefers visual explanations", ["preference", "visual"], "tutor-loop")
    memory.remember(OWNER, "Preparing for CBSE 2027 boards", ["goal", "exam"], "goals-planner")
    return memory


class DurabilityContracts(unittest.TestCase):
    def test_entries_hash_chained_and_tamper_detected(self):
        memory = personal_memory()
        report = memory.verify_chain()
        self.assertTrue(report["ok"])
        # Tamper with an entry in place.
        memory._entries[0]["body"]["text"] = "tampered"
        broken = memory.verify_chain()
        self.assertFalse(broken["ok"])
        self.assertEqual(broken["brokenAtSeq"], 1)

    def test_long_gap_recovery_rebuilds_identically(self):
        memory = personal_memory()
        before = memory.verify_chain()
        recovered = ScopedMemory("personal", "uid_learner")
        recovered._entries = [dict(e) for e in memory._entries]
        recovered._chain_digest = memory._chain_digest
        after = recovered.verify_chain()
        self.assertEqual(after, before, "long-gap recovery verifies identically")


class CorrectionContracts(unittest.TestCase):
    def test_correction_appends_bound_to_original_never_rewrites(self):
        memory = personal_memory()
        original_count = len(memory._entries)
        correction = memory.correct(OWNER, 1, "Learner prefers worked examples")
        self.assertEqual(correction["kind"], "correction")
        self.assertEqual(correction["body"]["correctsSeq"], 1)
        self.assertEqual(len(memory._entries), original_count + 1, "append-only")
        self.assertEqual(memory._entries[0]["body"]["text"], "Learner prefers visual explanations", "original untouched")

    def test_effective_view_reflects_latest_correction(self):
        memory = personal_memory()
        memory.correct(OWNER, 1, "Learner prefers worked examples")
        retrieved = memory.retrieve(OWNER, ["preference"])
        self.assertEqual(len(retrieved), 1)
        self.assertEqual(retrieved[0]["text"], "Learner prefers worked examples", "superseded entry excluded")

    def test_disable_excludes_but_stays_inspectable(self):
        memory = personal_memory()
        memory.disable(OWNER, 2, "outdated goal")
        self.assertEqual(memory.retrieve(OWNER, ["exam"]), [], "disabled entries excluded from retrieval")
        audit = memory.inspect(OWNER)
        self.assertEqual(len(audit), 3, "disabled entries remain inspectable")

    def test_forget_drops_content_keeps_chain(self):
        memory = personal_memory()
        tombstone = memory.forget(OWNER, 1)
        self.assertTrue(tombstone["body"]["contentDropped"])
        self.assertTrue(memory.verify_chain()["ok"], "chain stays intact across a forget")
        self.assertEqual(memory.retrieve(OWNER, ["preference"]), [], "forgotten content unretrievable")
        audit = memory.inspect(OWNER)
        self.assertEqual(audit[-1]["kind"], "forget", "tombstone recorded at the chain tail")


class ForgetContracts(unittest.TestCase):
    def test_forgetting_any_revision_removes_the_whole_family_from_inspection(self):
        for target in (1, 3, 4, 5):
            with self.subTest(target=target):
                memory = ScopedMemory("personal", OWNER["uid"])
                memory.remember(OWNER, "private-original", ["private-tag"], "private-source")
                unrelated = memory.remember(OWNER, "keep", ["retained"], "other")
                memory.correct(OWNER, 1, "private-first")
                memory.correct(OWNER, 3, "private-nested")
                memory.correct(OWNER, 1, "private-sibling")
                memory.disable(OWNER, 4, "private-reason")
                memory.forget(OWNER, target)
                self.assertNotIn("private-", repr(memory.inspect(OWNER)))
                self.assertNotIn("private-", repr(memory._entries))
                self.assertEqual(memory.inspect(OWNER)[1], unrelated)
                self.assertEqual([e["text"] for e in memory.retrieve(OWNER, [])], ["keep"])
                self.assertTrue(memory.verify_chain()["ok"])

    def test_forgotten_correction_cannot_supply_the_original_tags_or_source(self):
        memory = personal_memory()
        memory.correct(OWNER, 1, "private correction")
        memory.forget(OWNER, 1)
        self.assertEqual(memory.retrieve(OWNER, ["preference"]), [])
        self.assertEqual([row["seq"] for row in memory.retrieve(OWNER, [])], [2])

    def test_forgotten_revisions_cannot_be_corrected_or_annotated_again(self):
        memory = personal_memory()
        memory.correct(OWNER, 1, "replacement")
        memory.forget(OWNER, 3)
        before = memory.inspect(OWNER)
        for seq in (1, 3):
            with self.subTest(seq=seq):
                with self.assertRaises(MemoryError):
                    memory.correct(OWNER, seq, "restore")
                with self.assertRaises(MemoryError):
                    memory.disable(OWNER, seq, "new reason")
        self.assertEqual(memory.inspect(OWNER), before)
        memory.correct(OWNER, 2, "still available")
        self.assertEqual(memory.retrieve(OWNER, ["goal"])[0]["text"], "still available")

    def test_forget_survives_recovery_and_keeps_company_and_personal_logs_separate(self):
        authority = MemoryAuthority(OWNER["uid"], COMPANY_MEMBER["companyId"])
        authority.personal.remember(OWNER, "retained", ["same"], "personal")
        company = authority.company
        company.remember(COMPANY_MEMBER, "private-note", ["same"], "private-source")
        company.correct(COMPANY_MEMBER, 1, "private-correction")
        with self.assertRaises(MemoryError):
            company.forget(OWNER, 1)
        company.forget(COMPANY_MEMBER, 1)
        recovered = ScopedMemory("company", COMPANY_MEMBER["companyId"])
        recovered._entries = company.inspect(COMPANY_MEMBER)
        recovered._chain_digest = company.verify_chain()["chainDigest"]
        self.assertNotIn("private-", repr(recovered.inspect(COMPANY_MEMBER)))
        self.assertEqual(recovered.retrieve(COMPANY_MEMBER, []), [])
        self.assertEqual(authority.personal.retrieve(OWNER, ["same"])[0]["text"], "retained")
        self.assertTrue(recovered.verify_chain()["ok"])
        recovered._entries[0]["body"]["text"] = "restored"
        self.assertFalse(recovered.verify_chain()["ok"])

    def test_forget_refuses_to_certify_a_damaged_log(self):
        memory = personal_memory()
        memory._entries[0]["body"]["source"] = "tampered"
        with self.assertRaises(MemoryError):
            memory.forget(OWNER, 1)
        self.assertFalse(memory.verify_chain()["ok"])

    def test_kept_records_still_require_their_own_chain_positions(self):
        memory = personal_memory()
        memory.forget(OWNER, 1)
        memory._entries[1]["seq"] = 1
        self.assertFalse(memory.verify_chain()["ok"])

    def test_legacy_tombstones_are_filtered_without_rewriting_an_unrelated_history(self):
        memory = personal_memory()
        memory.correct(OWNER, 1, "private correction")
        # Older checkpoints recorded the request without erasing any bodies.
        memory._append("forget", {"forgottenSeq": 1, "contentDropped": True})
        self.assertNotIn("private correction", repr(memory.inspect(OWNER)))
        self.assertEqual(memory.retrieve(OWNER, ["preference"]), [])
        with self.assertRaises(MemoryError):
            memory.correct(OWNER, 3, "restore")
        receipt = memory.forget(OWNER, 2)
        self.assertEqual(receipt["body"]["droppedSeqs"], [2])
        self.assertTrue(memory.verify_chain()["ok"])

    def test_repeated_forget_preserves_the_original_receipt_and_rejects_new_annotations(self):
        memory = personal_memory()
        memory.correct(OWNER, 1, "new information")
        receipt = memory.forget(OWNER, 1)
        self.assertEqual(memory.forget(OWNER, 3), receipt)
        with self.assertRaises(MemoryError):
            memory.disable(OWNER, receipt["seq"], "private reason")
        memory.forget(OWNER, 2)
        self.assertEqual(memory.retrieve(OWNER, []), [])
        self.assertTrue(memory.verify_chain()["ok"])


class SeparationContracts(unittest.TestCase):
    def test_personal_company_separation(self):
        authority = MemoryAuthority("uid_learner", company_id="company-1")
        authority.personal.remember(OWNER, "personal note", ["personal"], "tutor-loop")
        authority.company.remember(COMPANY_MEMBER, "company curriculum note", ["company"], "company-planner")
        with self.assertRaises(MemoryError):
            authority.company.remember(OWNER, "sneaky", ["x"], "y")  # personal uid cannot write company scope
        with self.assertRaises(MemoryError):
            authority.personal.remember(COMPANY_MEMBER, "sneaky", ["x"], "y")

    def test_company_scope_demands_company_role(self):
        authority = MemoryAuthority("uid_learner", company_id="company-1")
        with self.assertRaises(MemoryError):
            authority.scope_for(OUTSIDER, "company")
        member = authority.scope_for(COMPANY_MEMBER, "company")
        self.assertEqual(member.scope, "company")

    def test_canonical_records_untouched(self):
        authority = MemoryAuthority("uid_learner")
        self.assertTrue(authority.canonical_records_untouched(), "no project/assessment mutation API exists")


class RetrievalContracts(unittest.TestCase):
    def test_nested_correction_retains_original_tags_and_source_with_the_latest_text(self):
        memory = ScopedMemory("personal", OWNER["uid"])
        memory.remember(OWNER, "v1", ["topic"], "lesson")
        memory.correct(OWNER, 1, "v2")
        memory.correct(OWNER, 2, "v3")
        rows = memory.retrieve(OWNER, ["topic"])
        self.assertEqual([(r["seq"], r["text"], r["tags"], r["source"]) for r in rows],
                         [(3, "v3", ["topic"], "lesson")])

    def test_only_the_most_recent_sibling_or_descendant_is_retrieved(self):
        memory = personal_memory()
        memory.correct(OWNER, 1, "first")
        memory.correct(OWNER, 1, "sibling")
        self.assertEqual([r["text"] for r in memory.retrieve(OWNER, ["visual"])], ["sibling"])
        memory.correct(OWNER, 3, "later correction of first")
        self.assertEqual([r["text"] for r in memory.retrieve(OWNER, ["visual"])], ["later correction of first"])
        self.assertEqual([r["seq"] for r in memory.retrieve(OWNER, ["goal"])], [2])

    def test_disabling_any_revision_hides_all_related_text_but_preserves_inspection(self):
        for target in (1, 3, 4, 5):
            with self.subTest(target=target):
                memory = personal_memory()
                memory.correct(OWNER, 1, "first")
                memory.correct(OWNER, 3, "nested")
                memory.correct(OWNER, 1, "sibling")
                history = memory.inspect(OWNER)
                memory.disable(OWNER, target, "pause")
                self.assertEqual(memory.retrieve(OWNER, ["visual"]), [])
                self.assertEqual([r["seq"] for r in memory.retrieve(OWNER, [])], [2])
                self.assertEqual(memory.inspect(OWNER)[:-1], history)
                self.assertEqual(memory.inspect(OWNER)[-1]["body"]["reason"], "pause")
                memory.correct(OWNER, 4, "newer")
                self.assertEqual(memory.retrieve(OWNER, ["visual"]), [])
                self.assertEqual(memory.inspect(OWNER)[-1]["body"]["text"], "newer")
                self.assertTrue(memory.verify_chain()["ok"])

    def test_relevance_ranking_deterministic_with_freshness(self):
        memory = personal_memory()
        memory.remember(OWNER, "Visual preference also applies to physics", ["preference", "physics"], "tutor-loop")
        retrieved = memory.retrieve(OWNER, ["preference"])
        self.assertEqual(len(retrieved), 2)
        self.assertEqual(retrieved[0]["matches"], retrieved[1]["matches"], "deterministic ranking")
        self.assertTrue(all("ageDays" in r for r in retrieved))
        self.assertFalse(any(r["stale"] for r in retrieved), "fresh entries are not stale")

    def test_stale_entries_flagged(self):
        memory = ScopedMemory("personal", "uid_learner")
        memory.remember(OWNER, "old note", ["old"], "legacy")
        memory._entries[0]["capturedAt"] = "2025-01-01T00:00:00+00:00"  # ~300 days old
        retrieved = memory.retrieve(OWNER, ["old"])
        self.assertTrue(retrieved[0]["stale"])

    def test_cross_owner_access_denied(self):
        memory = personal_memory()
        for operation in (
            lambda: memory.remember(OUTSIDER, "x", ["t"], "s"),
            lambda: memory.correct(OUTSIDER, 1, "x"),
            lambda: memory.disable(OUTSIDER, 1, "x"),
            lambda: memory.forget(OUTSIDER, 1),
            lambda: memory.inspect(OUTSIDER),
            lambda: memory.retrieve(OUTSIDER, ["preference"]),
        ):
            with self.assertRaises(MemoryError):
                operation()


if __name__ == "__main__":
    unittest.main()
