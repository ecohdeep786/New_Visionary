"""VMM-13 (KAN-181) — bounded tutor loop contracts (synthetic)."""
import json
import unittest
from copy import deepcopy

from vmm.teachingloop import BoundedTutorLoop, LoopError

PINNED = {
    "policyVersion": "doc03-reference-v1",
    "criteriaVersion": "rubric-v1",
    "graphVersion": "graph-v1",
    "sourceVersion": "source-v1",
}
ALLOWED = ["socratic", "worked_example", "analogy", "visual", "practice"]


def loop(**overrides):
    base = dict(loop_id="loop-1", pinned=PINNED, concept_id="newton", p_known=0.4,
                assessed_count=3, allowed_strategies=ALLOWED)
    base.update(overrides)
    return BoundedTutorLoop(**base)


class FlowContracts(unittest.TestCase):
    def test_first_miss_requires_an_explanation_before_retry_and_replays_every_step(self):
        for strategies in (ALLOWED, ["socratic"]):
            with self.subTest(strategies=strategies):
                session = loop(allowed_strategies=strategies)
                reader = loop(allowed_strategies=strategies)
                states = [session.state()]
                session.begin_check()
                states.append(session.state())
                miss = session.record_check_result(False)
                states.append(session.state())
                self.assertIsNone(miss["detail"]["previousStrategy"])
                self.assertEqual(session.failed_checks, 1)
                self.assertEqual(session.phase, "explain")
                session.attach_to_build("offline")
                states.append(session.state())
                explanation = session.explain(False, False)["detail"]
                states.append(session.state())
                self.assertIn(explanation["strategy"], strategies)
                self.assertEqual(explanation["sourceCitation"], PINNED["sourceVersion"])
                self.assertEqual(explanation["answerPolicy"], "hints_only")
                session.begin_check()
                states.append(session.state())
                session.record_check_result(True)
                states.append(session.state())
                self.assertTrue(session.closed)
                self.assertEqual(session.phase, "check_passed")
                self.assertEqual(session.failed_checks, 1)
                self.assertFalse(session.state()["masteryGranted"])
                for length, state in enumerate(states, 1):
                    resumed = reader.resume(session.events[:length])
                    resumed.pop("identicalToOriginal")
                    self.assertEqual(resumed, state)

    def test_first_miss_cannot_skip_the_explanation_in_flow_or_replay(self):
        session = loop()
        check = session.begin_check()
        session.record_check_result(False)
        before = deepcopy(session.events)
        with self.assertRaises(LoopError):
            session.begin_check()
        self.assertEqual(session.events, before)
        with self.assertRaises(LoopError):
            session.resume(before + [dict(check, seq=4)])

    def test_first_miss_counts_toward_the_three_failure_limit(self):
        session = loop()
        session.begin_check()
        session.record_check_result(False)
        first = session.explain(False, False)["detail"]["strategy"]
        session.begin_check()
        session.record_check_result(False)
        second = session.explain(False, False)["detail"]["strategy"]
        self.assertNotEqual(first, second)
        session.begin_check()
        session.record_check_result(False)
        self.assertEqual(session.failed_checks, 3)
        self.assertTrue(session.closed)
        self.assertEqual(session.phase, "review")
        self.assertEqual(loop().resume(session.events)["phase"], "review")
        with self.assertRaises(LoopError):
            session.begin_check()

    def test_real_flow_explain_doubt_check_complete(self):
        session = loop()
        session.explain(first_encounter=True, approved_visual_available=False)
        self.assertEqual(session.phase, "doubt")
        session.ask_doubt("why does the apple fall?")
        session.begin_check()
        self.assertEqual(session.phase, "check")
        event = session.record_check_result(True)
        self.assertEqual(event["kind"], "check_complete")
        self.assertTrue(session.closed)
        self.assertFalse(session.state()["masteryGranted"])

    def test_remediation_changes_strategy_and_stays_bounded(self):
        session = loop()
        session.explain(first_encounter=False, approved_visual_available=False)
        session.begin_check()
        session.record_check_result(False)
        self.assertEqual(session.phase, "explain")
        self.assertEqual(session.failed_checks, 1)
        self.assertNotEqual(session.previous_strategy, None)
        # Exhaust the bound: review at maxFailedChecks.
        for _ in range(2):
            session.explain(first_encounter=False, approved_visual_available=False)
            session.begin_check()
            session.record_check_result(False)
        self.assertEqual(session.phase, "review")
        self.assertTrue(session.closed, "correct stop behavior: review at the failure bound")

    def test_loop_is_never_unbounded(self):
        session = loop()
        steps = 0
        while not session.closed and steps < 20:
            steps += 1
            if session.phase == "explain":
                session.explain(first_encounter=False, approved_visual_available=False)
            elif session.phase == "doubt":
                session.begin_check()
            elif session.phase == "check":
                session.record_check_result(False)
        self.assertTrue(session.closed, "the loop always terminates")
        self.assertLessEqual(session.failed_checks, 3)


class AdvisoryRankingContracts(unittest.TestCase):
    def test_tiny_ranking_applied_inside_allowed_set_with_provenance(self):
        session = loop(ranker=lambda decision, allowed: "socratic" if "socratic" in allowed else None)
        event = session.explain(first_encounter=False, approved_visual_available=False)
        self.assertEqual(event["detail"]["rankedBy"], "tiny-d1-advisory")
        self.assertIn(event["detail"]["strategy"], ALLOWED)

    def test_ranking_outside_allowed_set_is_ignored_policy_decides(self):
        session = loop(ranker=lambda decision, allowed: "hypnosis")
        event = session.explain(first_encounter=False, approved_visual_available=False)
        self.assertEqual(event["detail"]["rankedBy"], "policy")
        self.assertIn(event["detail"]["strategy"], ALLOWED)

    def test_model_cannot_skip_the_assessed_check(self):
        session = loop(p_known=0.99, ranker=lambda decision, allowed: "practice")
        session.explain(first_encounter=False, approved_visual_available=False)
        session.begin_check()
        # Even at pKnown 0.99 the loop demands the backend-assessed check.
        with self.assertRaises(LoopError):
            session.record_check_result(True, assessed_by="tiny-d1")
        event = session.record_check_result(True, assessed_by="backend")
        self.assertEqual(event["detail"]["assessedBy"], "backend")


class ProtectionContracts(unittest.TestCase):
    def test_source_citations_pinned_on_explanations(self):
        session = loop()
        event = session.explain(first_encounter=False, approved_visual_available=False)
        self.assertEqual(event["detail"]["sourceCitation"], "source-v1")

    def test_protected_answers_never_stored(self):
        session = loop()
        session.explain(first_encounter=False, approved_visual_available=False)
        event = session.begin_check()
        self.assertFalse(event["detail"]["expectedAnswerStored"])
        self.assertEqual(event["detail"]["answerPolicy"], "hints_only")
        self.assertNotIn("answer", json.dumps(session.events).lower().replace("answerpolicy", "").replace("expectedanswerstored", ""))

    def test_visual_fallback_when_no_approved_visual(self):
        session = loop(ranker=lambda decision, allowed: "visual")
        event = session.explain(first_encounter=True, approved_visual_available=False)
        self.assertNotEqual(event["detail"]["strategy"], "visual", "no approved visual -> policy fallback")

    def test_unpinned_versions_refused(self):
        with self.assertRaises(LoopError):
            loop(pinned={"policyVersion": "unpinned", "criteriaVersion": "c", "graphVersion": "g", "sourceVersion": "s"})


class BuildAndResumeContracts(unittest.TestCase):
    def test_rejected_event_at_capacity_leaves_state_replayable(self):
        for action in ("pass", "fail", "review", "doubt", "begin", "explain"):
            with self.subTest(action=action):
                session = loop()
                if action == "review":
                    for _ in range(2):
                        session.explain(False, False)
                        session.begin_check()
                        session.record_check_result(False)
                for _ in range((63 - len(session.events)) // 2):
                    session.explain(False, False)
                    session.ask_doubt("ref")
                if action in ("pass", "fail", "review"):
                    session.begin_check()
                elif action == "doubt":
                    session.explain(False, False)
                else:
                    session.attach_to_build("offline")
                self.assertEqual(len(session.events), 64)
                events, state, count = deepcopy(session.events), session.state(), session.assessed_count
                with self.assertRaisesRegex(LoopError, "event bound"):
                    if action == "doubt":
                        session.ask_doubt("ref")
                    elif action == "begin":
                        session.begin_check()
                    elif action == "explain":
                        session.explain(False, False)
                    else:
                        session.record_check_result(action == "pass")
                self.assertEqual(session.events, events)
                self.assertEqual(session.state(), state)
                self.assertEqual(session.assessed_count, count)
                resumed = session.resume(session.events)
                self.assertTrue(resumed.pop("identicalToOriginal"))
                self.assertEqual(resumed, session.state())

    def test_prefixes_reconstruct_the_same_state_on_fresh_and_later_receivers(self):
        source = loop()
        prefixes = []

        def remember():
            prefixes.append((deepcopy(source.events), source.state()))

        remember()
        source.explain(False, False)
        remember()
        source.ask_doubt("doubt-ref")
        remember()
        source.attach_to_build("test-run")
        remember()
        for _ in range(3):
            source.explain(False, False)
            remember()
            source.begin_check()
            remember()
            source.record_check_result(False)
            remember()
        fresh = loop(ranker=lambda *_: self.fail("replay must not invoke a ranker"))
        for receiver in (fresh, source):
            original = receiver.state()
            for events, expected in prefixes:
                with self.subTest(closed=receiver.closed, prefix=len(events)):
                    before = deepcopy(events)
                    resumed = receiver.resume(events)
                    self.assertEqual(resumed.pop("identicalToOriginal"), events == receiver.events)
                    self.assertEqual(resumed, expected)
                    self.assertEqual(events, before)
                    self.assertEqual(receiver.state(), original)

    def test_explanation_records_the_next_phase_and_replays_older_explanation_events(self):
        source = loop()
        explained = source.explain(False, False)
        self.assertEqual(explained["detail"]["phaseAfter"], source.phase)
        legacy = deepcopy(source.events)
        legacy[-1]["detail"]["phaseAfter"] = "explain"
        with self.assertRaises(LoopError):
            loop().resume(legacy)
        legacy[0]["detail"].pop("loopId", None)
        with self.assertRaises(LoopError):
            loop().resume(legacy)
        legacy[0]["detail"].pop("conceptId", None)
        self.assertEqual(loop().resume(legacy)["phase"], "doubt")

    def test_replay_of_assessed_success_stays_closed_without_granting_mastery(self):
        source = loop()
        source.begin_check()
        source.record_check_result(True)
        result = loop().resume(source.events)
        self.assertEqual(result["phase"], "check_passed")
        self.assertTrue(result["closed"])
        self.assertFalse(result["masteryGranted"])

    def test_replay_refuses_broken_order_versions_scope_and_unassessed_completion(self):
        source = loop()
        source.begin_check()
        source.record_check_result(True)
        for receiver in (loop(loop_id="other"), loop(concept_id="other"),
                         loop(pinned={**PINNED, "sourceVersion": "other"})):
            with self.subTest(scope=receiver.loop_id), self.assertRaises(LoopError):
                receiver.resume(source.events)
        for change in ("skip", "counter", "unassessed", "terminal", "phase"):
            events = deepcopy(source.events)
            if change == "skip":
                del events[1]
                events[1]["seq"] = 2
            elif change == "counter":
                events[1]["seq"] = 5
            elif change == "unassessed":
                events[-1]["detail"]["assessedBy"] = "advisory"
            elif change == "terminal":
                events.append({**events[1], "seq": 4})
            else:
                events[-1]["detail"]["phaseAfter"] = "explain"
            with self.subTest(change=change), self.assertRaises(LoopError):
                loop().resume(events)

    def test_optional_teaching_during_build_never_advances_acceptance(self):
        session = loop()
        session.explain(first_encounter=False, approved_visual_available=False)
        event = session.attach_to_build("run-9")
        self.assertFalse(event["detail"]["advancesBuildAcceptance"])

    def test_second_device_resume_identical(self):
        session = loop()
        session.explain(first_encounter=False, approved_visual_available=False)
        session.begin_check()
        resumed = session.resume(session.events)
        self.assertTrue(resumed["identicalToOriginal"])
        self.assertEqual(resumed["phase"], "check")

    def test_pinned_versions_enforced_and_mastery_never_granted(self):
        session = loop()
        session.explain(first_encounter=False, approved_visual_available=False)
        session.begin_check()
        session.record_check_result(True)
        self.assertFalse(session.state()["masteryGranted"])


if __name__ == "__main__":
    unittest.main()
