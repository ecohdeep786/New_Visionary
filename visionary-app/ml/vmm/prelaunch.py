"""VMM-32 (KAN-204) — prelaunch learning, market-update and operations
readiness: the go/no-go checklist that must be green BEFORE launch, composed
with the real chain evidence shapes (two-mode launch receipt, hardening
drill, deployment-ops ledger, launch qualification).

  - THREE READINESS CATEGORIES: learning (all released surfaces verified),
    market-update (staged update pipeline with frozen source pointers),
    operations (runbooks, kill-switch drill, rollback drill, decision ledger).
  - EVIDENCE-REFERENCED ITEMS: each item needs its own typed receipt reference.
    This simulation checks structure only. It cannot verify issuer authenticity.
  - GO/NO-GO: the verdict reports exactly which items block; the recorded
    go decision requires ALL items green plus a verbatim SEPARATE reviewer
    (self-approval refused). A recorded NO-GO is a first-class outcome.
"""
from __future__ import annotations

import re
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any

PRELAUNCH_CONTRACT = "vmm-prelaunch.v1"
CATEGORIES = ("learning", "market_update", "operations")
RECEIPT_KINDS = {
    "learning": {"two_mode_launch_receipt": "launchgate", "impact_evaluation_reference": "impact"},
    "market_update": {"staged_update_pointer": "pointer", "rollback_pointer": "pointer"},
    "operations": {"runbook_reference": "runbook", "kill_switch_drill": "hardening", "deploy_decision_ledger": "ops"},
}
REQUIRED_ITEMS = {category: tuple(items) for category, items in RECEIPT_KINDS.items()}


class PrelaunchError(ValueError):
    """The prelaunch operation is not admissible."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid(actor: dict[str, Any], key: str = "uid") -> str:
    uid = actor.get(key) if type(actor) is dict else None
    if type(uid) is not str or not uid or uid.strip() != uid:
        raise PrelaunchError("A named actor is required")
    return uid


class PrelaunchReadiness:
    def __init__(self) -> None:
        self._items: dict[str, dict[str, Any]] = {}
        self._decisions: list[dict[str, Any]] = []

    def close_item(self, actor: dict[str, Any], category: str, item: str, receipt_ref: dict[str, Any]) -> dict[str, Any]:
        operator = _uid(actor)
        if actor.get("role") != "ml-operator":
            raise PrelaunchError("Only the ml-operator closes checklist items")
        if category not in CATEGORIES or item not in REQUIRED_ITEMS[category]:
            raise PrelaunchError(f"Unknown checklist item: {category}/{item}")
        if type(receipt_ref) is not dict or receipt_ref.get("kind") != RECEIPT_KINDS[category][item]:
            raise PrelaunchError("Receipt type does not match the checklist item")
        digest = receipt_ref.get("digest")
        if type(digest) is not str or not re.fullmatch(r"[a-f0-9]{64}", digest):
            raise PrelaunchError("A full receipt digest is required")
        key = f"{category}/{item}"
        if any(k != key and entry["receiptRef"]["digest"] == digest for k, entry in self._items.items()):
            raise PrelaunchError("Another checklist item already uses this evidence")
        self._items[key] = {"receiptRef": deepcopy(receipt_ref), "operator": operator, "closedAt": _now()}
        return {"category": category, "item": item, "closed": True}

    def verdict(self) -> dict[str, Any]:
        missing = [f"{c}/{i}" for c in REQUIRED_ITEMS for i in REQUIRED_ITEMS[c] if f"{c}/{i}" not in self._items]
        return {"contract": PRELAUNCH_CONTRACT, "ready": not missing, "missingItems": missing, "closedItems": sorted(self._items)}

    def decide(self, actor: dict[str, Any], decision: str, reviewer_decision: dict[str, Any]) -> dict[str, Any]:
        if decision not in ("go", "no-go"):
            raise PrelaunchError("Decision is go or no-go")
        custodian = _uid(actor)
        if actor.get("role") != "release-custodian":
            raise PrelaunchError("Only the release custodian records the launch decision")
        reviewer = _uid(reviewer_decision, "reviewerUid")
        if reviewer == custodian or any(item["operator"] == reviewer for item in self._items.values()):
            raise PrelaunchError("A SEPARATE reviewer decision is required (never the custodian's own)")
        sha = reviewer_decision.get("sha")
        approval = reviewer_decision.get("decision")
        if type(sha) is not str or not re.fullmatch(r"[0-9a-f]{4,40}", sha):
            raise PrelaunchError("A reviewed revision is required")
        if approval not in ("accepted", "rejected") or (decision == "go" and approval != "accepted"):
            raise PrelaunchError("A go decision requires an accepted review")
        verdict = self.verdict()
        if decision == "go" and not verdict["ready"]:
            raise PrelaunchError(f"GO refused; blocking items: {verdict['missingItems']}")
        record = {"contract": PRELAUNCH_CONTRACT, "decision": decision, "verdict": verdict,
                  "evidence": {key: deepcopy(item["receiptRef"]) for key, item in self._items.items()},
                  "custodian": custodian, "reviewer": deepcopy(reviewer_decision), "at": _now()}
        self._decisions.append(record)
        return deepcopy(record)

    def decisions(self) -> list[dict[str, Any]]:
        return deepcopy(self._decisions)
