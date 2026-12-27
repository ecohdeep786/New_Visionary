"""VMM-32 (KAN-204) — prelaunch readiness tests: evidence-referenced items,
honest blocked verdicts, go/no-go with a separate reviewer, and a recorded
NO-GO as a first-class outcome."""
import hashlib
import unittest

from vmm.prelaunch import PrelaunchError, PrelaunchReadiness

OPERATOR = {"uid": "uid-ops", "role": "ml-operator"}
CUSTODIAN = {"uid": "uid-custodian", "role": "release-custodian"}
REVIEWER = {"reviewerUid": "uid-reviewer", "decision": "accepted", "sha": "abc123"}


def ref(kind: str, version: str = "current") -> dict:
    digest = hashlib.sha256(f"fixture/{kind}/{version}".encode()).hexdigest()
    return {"kind": kind, "digest": digest, "at": "2026-11-05"}


def fully_closed() -> PrelaunchReadiness:
    board = PrelaunchReadiness()
    board.close_item(OPERATOR, "learning", "two_mode_launch_receipt", ref("launchgate"))
    board.close_item(OPERATOR, "learning", "impact_evaluation_reference", ref("impact"))
    board.close_item(OPERATOR, "market_update", "staged_update_pointer", ref("pointer"))
    board.close_item(OPERATOR, "market_update", "rollback_pointer", ref("pointer", "previous"))
    board.close_item(OPERATOR, "operations", "runbook_reference", ref("runbook"))
    board.close_item(OPERATOR, "operations", "kill_switch_drill", ref("hardening"))
    board.close_item(OPERATOR, "operations", "deploy_decision_ledger", ref("ops"))
    return board


class PrelaunchTest(unittest.TestCase):
    def test_refuses_a_single_placeholder_or_wrong_item_type(self):
        board = PrelaunchReadiness()
        for invalid in ({"kind": "placeholder", "digest": "x"}, ref("pointer"),
                        dict(ref("impact"), digest="not-a-digest"), dict(ref("impact"), digest=True)):
            with self.subTest(invalid=invalid), self.assertRaises(PrelaunchError):
                board.close_item(OPERATOR, "learning", "impact_evaluation_reference", invalid)
        board.close_item(OPERATOR, "market_update", "staged_update_pointer", ref("pointer"))
        with self.assertRaises(PrelaunchError):
            board.close_item(OPERATOR, "market_update", "rollback_pointer", ref("pointer"))
        self.assertIn("market_update/rollback_pointer", board.verdict()["missingItems"])

    def test_relabelling_an_existing_reference_does_not_count(self):
        board = fully_closed()
        with self.assertRaises(PrelaunchError):
            board.close_item(OPERATOR, "operations", "runbook_reference", dict(ref("impact"), kind="runbook"))
        self.assertEqual(board.decide(CUSTODIAN, "go", REVIEWER)["evidence"]["operations/runbook_reference"],
                         ref("runbook"))

    def test_unnamed_actor_or_missing_independent_review_cannot_issue_go(self):
        board = fully_closed()
        for reviewer in ({}, dict(REVIEWER, decision="rejected"), dict(REVIEWER, decision="pending"),
                         dict(REVIEWER, reviewerUid=" "), dict(REVIEWER, sha="bad"),
                         dict(REVIEWER, reviewerUid="uid-custodian "), dict(REVIEWER, reviewerUid="uid-custodian"),
                         dict(REVIEWER, reviewerUid="uid-ops")):
            with self.subTest(reviewer=reviewer), self.assertRaises(PrelaunchError):
                board.decide(CUSTODIAN, "go", reviewer)
        with self.assertRaises(PrelaunchError):
            board.decide({"role": "release-custodian"}, "go", REVIEWER)
        with self.assertRaises(PrelaunchError):
            board.close_item({"role": "ml-operator"}, "learning", "impact_evaluation_reference", ref("impact"))
        self.assertEqual(board.decisions(), [])
        self.assertEqual(board.decide(CUSTODIAN, "no-go", dict(REVIEWER, decision="rejected"))["decision"], "no-go")

    def test_decision_keeps_an_immutable_snapshot_after_replacement(self):
        board = fully_closed()
        record = board.decide(CUSTODIAN, "go", REVIEWER)
        board.close_item(OPERATOR, "operations", "runbook_reference", ref("runbook", "revised"))
        record["evidence"].clear()
        self.assertEqual(board.decisions()[0]["evidence"]["operations/runbook_reference"], ref("runbook"))

    def test_all_items_closed_then_go_with_separate_reviewer(self):
        board = fully_closed()
        verdict = board.verdict()
        self.assertTrue(verdict["ready"])
        record = board.decide(CUSTODIAN, "go", REVIEWER)
        self.assertEqual(record["decision"], "go")
        self.assertEqual(len(board.decisions()), 1)

    def test_blocked_verdict_names_items_and_go_refuses(self):
        board = PrelaunchReadiness()
        board.close_item(OPERATOR, "learning", "two_mode_launch_receipt", ref("launchgate"))
        verdict = board.verdict()
        self.assertFalse(verdict["ready"])
        self.assertIn("operations/runbook_reference", verdict["missingItems"])
        with self.assertRaises(PrelaunchError):
            board.decide(CUSTODIAN, "go", REVIEWER)
        record = board.decide(CUSTODIAN, "no-go", REVIEWER)  # a NO-GO is always recordable
        self.assertEqual(record["decision"], "no-go")

    def test_prose_and_unknown_items_refuse(self):
        board = PrelaunchReadiness()
        with self.assertRaises(PrelaunchError):
            board.close_item(OPERATOR, "learning", "two_mode_launch_receipt", {"note": "looks fine"})
        with self.assertRaises(PrelaunchError):
            board.close_item(OPERATOR, "learning", "ghost_item", ref("x"))
        with self.assertRaises(PrelaunchError):
            board.close_item(OPERATOR, "unknown_category", "runbook_reference", ref("x"))
        with self.assertRaises(PrelaunchError):
            board.close_item({"uid": "z", "role": "admin"}, "learning", "two_mode_launch_receipt", ref("x"))

    def test_decision_bounds(self):
        board = fully_closed()
        with self.assertRaises(PrelaunchError):
            board.decide({"uid": "x", "role": "admin"}, "go", REVIEWER)
        with self.assertRaises(PrelaunchError):
            board.decide(CUSTODIAN, "go", {"reviewerUid": "uid-custodian"})  # self-approval
        with self.assertRaises(PrelaunchError):
            board.decide(CUSTODIAN, "maybe", REVIEWER)


if __name__ == "__main__":
    unittest.main()
