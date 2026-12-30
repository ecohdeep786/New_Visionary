"""VMM-31 (KAN-203) — offline validation of two-mode launch evidence.

The four receipts must reference the same frozen Teach/Learn and Build
manifest. Signing off requires a separate acceptance. The caller must verify
receipt provenance, reviewer identities and the actual reviewed revision.
This module does not run a canary or authorize a hosted release.
"""
from __future__ import annotations

import hashlib
import json
import re
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any

LAUNCHGATE_CONTRACT = "vmm-twomode-launch.v1"
REQUIRED_GATES = ("learn_loop", "build_deploy", "launch_qualification", "kill_switch_drill")
REQUIRED_PINS = frozenset({"policy", "criteria", "graph", "source"})
DAY_ONE_CAPABILITIES = frozenset({"explain", "doubt", "check", "build-generate", "build-deploy"})


class LaunchGateError(ValueError):
    """The launch-acceptance operation is not admissible."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _identifier(value: Any) -> bool:
    return type(value) is str and bool(value) and value.isprintable() and not any(c.isspace() for c in value)


class TwoModeLaunchGate:
    def __init__(self, frozen_contract: dict[str, Any]):
        required_keys = {"mode", "pinned", "dayOneCapabilities"}
        if (type(frozen_contract) is not dict or set(frozen_contract) != required_keys
                or frozen_contract["mode"] != "teach-learn+build"):
            raise LaunchGateError("The frozen contract must declare the two connected modes with pinned versions")
        pins = frozen_contract["pinned"]
        if type(pins) is not dict or set(pins) != REQUIRED_PINS or not all(map(_identifier, pins.values())):
            raise LaunchGateError("Pin the policy, criteria, graph and source versions")
        capabilities = frozen_contract["dayOneCapabilities"]
        if (type(capabilities) is not list or len(capabilities) != len(DAY_ONE_CAPABILITIES)
                or not all(map(_identifier, capabilities)) or set(capabilities) != DAY_ONE_CAPABILITIES):
            raise LaunchGateError("Declare each day-one Learn and Build capability exactly once")
        self._frozen = deepcopy(frozen_contract)
        self._digest = hashlib.sha256(json.dumps(self._frozen, sort_keys=True).encode()).hexdigest()[:16]
        self._evidence: dict[str, dict[str, Any]] = {}

    @property
    def frozen_digest(self) -> str:
        return self._digest

    def submit_evidence(self, gate: str, evidence: dict[str, Any]) -> dict[str, Any]:
        if gate not in REQUIRED_GATES:
            raise LaunchGateError(f"Unknown gate: {gate}")
        if type(evidence) is not dict or evidence.get("frozenDigest") != self._digest:
            raise LaunchGateError("Evidence must reference the FROZEN contract digest (two-mode coherence)")
        checks = {
            "learn_loop": lambda e: e.get("kind") == "tutor-loop-check" and e.get("closed") is True and e.get("assessedBy") == "backend",
            "build_deploy": lambda e: (e.get("kind") == "build-deploy-receipt"
                                       and _identifier(e.get("testDigest")) and _identifier(e.get("explanationDigest"))),
            "launch_qualification": lambda e: (e.get("kind") == "canary-receipt" and e.get("canaryPassed") is True
                                               and _identifier(e.get("reviewerUid"))
                                               and ("decision" not in e or e["decision"] == "accepted")),
            "kill_switch_drill": lambda e: e.get("kind") == "hardening-drill" and e.get("failClosed") is True and e.get("recovered") is True,
        }
        if not checks[gate](evidence):
            raise LaunchGateError(f"{gate} evidence does not meet the day-one bar (promises are not evidence)")
        self._evidence[gate] = {**deepcopy(evidence), "receivedAt": _now()}
        return deepcopy(self._evidence[gate])

    def verdict(self) -> dict[str, Any]:
        missing = [g for g in REQUIRED_GATES if g not in self._evidence]
        return {"contract": LAUNCHGATE_CONTRACT, "frozenDigest": self._digest, "ready": not missing, "missingGates": missing, "evidenced": sorted(self._evidence)}

    def sign_off(self, actor: dict[str, Any], reviewer_decision: dict[str, Any]) -> dict[str, Any]:
        verdict = self.verdict()
        if not verdict["ready"]:
            raise LaunchGateError(f"Launch blocked; missing gates: {verdict['missingGates']}")
        if type(actor) is not dict or actor.get("role") != "release-custodian" or not _identifier(actor.get("uid")):
            raise LaunchGateError("Only the release custodian signs off")
        if type(reviewer_decision) is not dict or reviewer_decision.get("decision") != "accepted":
            raise LaunchGateError("An accepted reviewer decision is required")
        reviewer = reviewer_decision.get("reviewerUid")
        if not _identifier(reviewer) or actor["uid"] in (reviewer, self._evidence["launch_qualification"]["reviewerUid"]):
            raise LaunchGateError("The custodian cannot review the canary or the launch")
        # The offline contract permits abbreviated Git revisions.
        sha = reviewer_decision.get("sha")
        if type(sha) is not str or not re.fullmatch(r"[0-9a-fA-F]{4,40}", sha):
            raise LaunchGateError("A reviewed Git revision is required")
        receipt = {"contract": LAUNCHGATE_CONTRACT, "frozenDigest": self._digest, "gates": sorted(self._evidence), "reviewer": deepcopy(reviewer_decision), "signedAt": _now()}
        return receipt
