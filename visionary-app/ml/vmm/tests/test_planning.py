"""VMM-27 (KAN-199) — typed planning contracts (synthetic)."""
import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from vmm.planning import PlanningError, TypedPlanner

BACKEND = {"kind": "backend-service", "serviceId": "backend-product"}
OWNER = {"uid": "uid_owner", "role": "owner"}

BOUNDS = {"deadlineMs": 5000, "maxRetries": 2, "maxStepCostUsd": 0.05}


def passing_verifier(step):
    return True


def failing_verifier(step):
    return False


class DeadlineContracts(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        clock = patch("vmm.planning._now", side_effect=lambda: self.now.isoformat())
        clock.start()
        self.addCleanup(clock.stop)
        ticks = patch("vmm.planning.monotonic_ns", return_value=0)
        self.ticks = ticks.start()
        self.addCleanup(ticks.stop)
        self.verifiers = {"check": passing_verifier}
        self.plan = TypedPlanner("p", 0.03, self.verifiers)
        self.plan.add_step("s", "delegation", BOUNDS, verifier="check")

    def advance(self, ms):
        self.now += timedelta(milliseconds=ms)

    def restore(self):
        checkpoint = json.loads(json.dumps(self.plan.checkpoint()))
        self.plan = TypedPlanner.restore(checkpoint, self.verifiers)

    def assert_expired(self, action):
        with self.assertRaisesRegex(PlanningError, "[Dd]eadline"):
            action()
        state = self.plan.checkpoint()
        self.assertEqual(state["steps"]["s"]["status"], "failed")
        self.assertEqual(state["events"][-1]["kind"], "step_failed")
        self.assertEqual(state["events"][-1]["detail"]["reason"], "deadline_exceeded")
        self.assertNotIn("step_completed", [event["kind"] for event in state["events"]])
        with self.assertRaises(PlanningError):
            action()
        self.assertEqual(self.plan.checkpoint(), state)

    def test_expiry_at_first_delegation(self):
        self.advance(5000)
        self.assert_expired(lambda: self.plan.delegate(BACKEND, "s", "worker"))

    def test_monotonic_time_expires_a_step_even_if_the_wall_clock_stalls(self):
        self.ticks.return_value = 5_000_000_000
        self.assert_expired(lambda: self.plan.delegate(BACKEND, "s", "worker"))

    def test_retry_does_not_reset_deadline_or_reuse_previous_claim(self):
        self.plan.delegate(BACKEND, "s", "first")
        self.plan.record_outcome("s", True, 0.01)
        self.advance(4999)
        self.plan.delegate(BACKEND, "s", "second")
        self.assertNotIn("lastClaim", self.plan.checkpoint()["steps"]["s"])
        self.advance(1)
        self.assert_expired(lambda: self.plan.record_outcome("s", True, 0.01))
        self.assertEqual(self.plan.checkpoint()["costSpent"], 0.01)

    def test_expired_while_checkpointed_cannot_return_an_outcome(self):
        self.plan.delegate(BACKEND, "s", "worker")
        checkpoint = json.loads(json.dumps(self.plan.checkpoint()))
        self.advance(5001)
        self.plan = TypedPlanner.restore(checkpoint, self.verifiers)
        self.assert_expired(lambda: self.plan.record_outcome("s", True, 0.01))
        self.assertEqual(self.plan.checkpoint()["costSpent"], 0.0)

    def test_expired_claim_cannot_invoke_verifier(self):
        self.plan.delegate(BACKEND, "s", "worker")
        self.plan.record_outcome("s", True, 0.01)
        self.plan.verifiers["check"] = lambda step: self.fail("late verifier ran")
        self.advance(5000)
        self.assert_expired(lambda: self.plan.verify_step(BACKEND, "s"))

    def test_verifier_finishing_late_cannot_change_deadline(self):
        def slow_check(step):
            step["bounds"]["deadlineMs"] = 60000
            self.advance(5001)
            return True
        self.plan.verifiers["check"] = slow_check
        self.plan.delegate(BACKEND, "s", "worker")
        self.plan.record_outcome("s", True, 0.01)
        self.assert_expired(lambda: self.plan.verify_step(BACKEND, "s"))

    def test_verified_step_expires_after_restore(self):
        self.plan.delegate(BACKEND, "s", "worker")
        self.plan.record_outcome("s", True, 0.01)
        self.plan.verify_step(BACKEND, "s")
        self.advance(4999)
        self.restore()
        self.advance(1)
        self.assert_expired(lambda: self.plan.complete_step(OWNER, "s"))

    def test_replan_cannot_reopen_elapsed_steps(self):
        self.advance(5001)
        self.plan.replan(BACKEND, {"deadlineMs": 10000})
        with self.assertRaises(PlanningError):
            self.plan.delegate(BACKEND, "s", "worker")
        self.assertEqual(self.plan.checkpoint()["steps"]["s"]["status"], "failed")

    def test_replan_validates_deadline_and_measures_from_step_creation(self):
        for invalid in (0, -1, True, "5000"):
            with self.assertRaises(PlanningError):
                self.plan.replan(BACKEND, {"deadlineMs": invalid})
        self.assertEqual(self.plan.revision, 1)
        self.advance(900)
        self.plan.replan(BACKEND, {"deadlineMs": 1000})
        self.advance(100)
        self.assert_expired(lambda: self.plan.delegate(BACKEND, "s", "worker"))

    def test_restored_completion_and_budget_are_preserved(self):
        self.plan.delegate(BACKEND, "s", "worker")
        self.plan.record_outcome("s", True, 0.01)
        self.plan.verify_step(BACKEND, "s")
        self.advance(4999)
        self.plan.complete_step(OWNER, "s")
        self.restore()
        self.assertEqual(self.plan.max_total_cost_usd, 0.03)
        self.assertEqual(self.plan._effects, {"s@1"})
        saved = self.plan.checkpoint()
        with self.assertRaises(PlanningError):
            self.plan.complete_step(OWNER, "s")
        with self.assertRaises(PlanningError):
            self.plan.record_outcome("s", True, 0.01)
        self.assertEqual(self.plan.checkpoint(), saved)


class DurabilityContracts(unittest.TestCase):
    def test_checkpoint_replays_identically_across_context_reset(self):
        verifiers = {"policy-check": passing_verifier}
        planner = TypedPlanner("plan-1", max_total_cost_usd=1.0, verifiers=verifiers)
        planner.add_step("s1", "delegation", BOUNDS, verifier="policy-check")
        planner.add_step("s2", "approval", BOUNDS)
        planner.delegate(BACKEND, "s1", "tiny-d1-worker")
        checkpoint = planner.checkpoint()
        self.assertNotIn("callable", json.dumps(checkpoint), "callables never serialize")
        # Context reset: a fresh planner restores from the checkpoint.
        restored = TypedPlanner.restore(checkpoint, verifiers=verifiers)
        self.assertTrue(planner.identical_state(restored))
        # The restored planner continues seamlessly.
        restored.record_outcome("s1", True, 0.01)
        restored.verify_step(BACKEND, "s1")
        restored.complete_step(OWNER, "s1")
        self.assertEqual(restored._steps["s1"]["status"], "completed")


class BoundedDelegationContracts(unittest.TestCase):
    def test_retry_bound_exceeded_fails_closed(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        planner.add_step("s", "delegation", {**BOUNDS, "maxRetries": 1}, verifier="policy-check")
        planner.delegate(BACKEND, "s", "worker-a")
        planner.record_outcome("s", False, 0.0)
        planner.delegate(BACKEND, "s", "worker-b")
        planner.record_outcome("s", False, 0.0)
        with self.assertRaises(PlanningError):
            planner.delegate(BACKEND, "s", "worker-c")  # retry bound exceeded
        self.assertEqual(planner._steps["s"]["status"], "failed")

    def test_cost_budget_enforced(self):
        planner = TypedPlanner("p", max_total_cost_usd=0.05, verifiers={"policy-check": passing_verifier})
        planner.add_step("s", "delegation", {**BOUNDS, "maxStepCostUsd": 0.04}, verifier="policy-check")
        planner.delegate(BACKEND, "s", "worker")
        with self.assertRaises(PlanningError):
            planner.record_outcome("s", True, 0.05)  # exceeds step + total budget
        self.assertEqual(planner._steps["s"]["status"], "failed")

    def test_delegation_requires_independent_verifier_at_add_time(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        with self.assertRaises(PlanningError):
            planner.add_step("s", "delegation", BOUNDS, verifier=None)


class IndependentVerificationContracts(unittest.TestCase):
    def test_model_self_reported_success_is_never_completion(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        planner.add_step("s", "delegation", BOUNDS, verifier="policy-check")
        planner.delegate(BACKEND, "s", "worker")
        planner.record_outcome("s", True, 0.01)
        # Even with a claimed success, the step cannot complete unverified.
        with self.assertRaises(PlanningError):
            planner.complete_step(OWNER, "s")

    def test_independent_check_gates_completion(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        planner.add_step("s-fail", "delegation", BOUNDS, verifier="policy-check-fail")
        planner.add_step("s-pass", "delegation", BOUNDS, verifier="policy-check")
        for sid in ("s-fail", "s-pass"):
            planner.delegate(BACKEND, sid, "worker")
            planner.record_outcome(sid, True, 0.01)
        with self.assertRaises(PlanningError):
            planner.verify_step(BACKEND, "s-fail")
        self.assertEqual(planner._steps["s-fail"]["status"], "failed")
        planner.verify_step(BACKEND, "s-pass")
        planner.complete_step(OWNER, "s-pass")
        self.assertEqual(planner._steps["s-pass"]["status"], "completed")


class EffectContracts(unittest.TestCase):
    def test_no_duplicate_effects(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        planner.add_step("s", "tool", BOUNDS)
        planner.verify_step(BACKEND, "s")
        planner.complete_step(OWNER, "s")
        with self.assertRaises(PlanningError):
            planner.complete_step(OWNER, "s")  # duplicate effect refused

    def test_approval_steps_require_an_explicit_approver_model_cannot_approve(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        planner.add_step("a", "approval", BOUNDS)
        planner.verify_step(BACKEND, "a")
        with self.assertRaises(PlanningError):
            planner.complete_step({"kind": "model", "uid": "tiny-d1"}, "a")
        planner.complete_step(OWNER, "a")
        self.assertEqual(planner._steps["a"]["status"], "completed")


class AdaptiveReplanContracts(unittest.TestCase):
    def test_replan_new_revision_and_late_effects_refused(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        planner.add_step("s", "tool", BOUNDS)
        planner.verify_step(BACKEND, "s")
        planner.replan(BACKEND, new_bounds={"deadlineMs": 1000})
        self.assertEqual(planner.revision, 2)
        # Late effect against the OLD revision refused.
        with self.assertRaises(PlanningError):
            planner.complete_step(OWNER, "s", effect_revision=1)
        planner.complete_step(OWNER, "s", effect_revision=2)

    def test_replan_is_backend_authorized(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        with self.assertRaises(PlanningError):
            planner.replan({"kind": "user", "uid": "x"})

    def test_delegation_steps_require_backend_caller(self):
        planner = TypedPlanner("p", max_total_cost_usd=1.0, verifiers={"policy-check": passing_verifier, "policy-check-fail": failing_verifier})
        planner.add_step("s", "delegation", BOUNDS, verifier="policy-check")
        with self.assertRaises(PlanningError):
            planner.delegate({"kind": "user", "uid": "x"}, "s", "worker")


if __name__ == "__main__":
    unittest.main()
