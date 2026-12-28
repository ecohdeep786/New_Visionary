"""VMM-26 (KAN-198) — verified, scoped corrections across memory, OCR,
explanations and Build artifacts.

  - CLASSIFIED, NOT ASSUMED: every reported correction is VERIFIED through a
    domain verifier seam and classified as `confirmed_error` (repair),
    `false_correction` (the original was right — the report is refuted and
    recorded) or `valid_preference` (taste — recorded, nothing repaired).
  - SCOPED REPAIR: a repair is bound to (domain, ref) and its exact artifact
    digest; it invalidates ONLY the affected revision — other domains/scopes are
    untouched. Repairs APPEND (never rewrite) and stay inspectable.
  - UNAUTHORIZED EDITS REJECTED: only the owner of the scope (or an authorized
    reviewer) may report/repair; cross-owner edits are refused.
  - RECURRENCE TESTED: repeated confirmed errors on the same ref increment the
    recurrence counter and escalate — after the pre-declared bound the loop
    escalates to human review and CLOSES (never unbounded).
  - INVALIDATION: a repair marks the affected revision stale so dependent
    artifacts (e.g. routed provenance) fail closed until regenerated.
"""
from __future__ import annotations

import json
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any

CORRECTIONS_CONTRACT = "vmm-corrections.v1"
DOMAINS = ("memory", "ocr", "explanation", "build")
MAX_RECURRENCE = 3


class CorrectionError(ValueError):
    """The correction operation is not admissible."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class CorrectionAuthority:
    """Verified, scoped corrections with recurrence escalation."""

    def __init__(self, verifiers: dict[str, Any], max_recurrence: int = MAX_RECURRENCE):
        """verifiers: {domain: callable(owner, ref, artifactDigest, claimedFix) ->
        'confirmed_error' | 'false_correction' | 'valid_preference'}"""
        if not verifiers or any(d not in DOMAINS for d in verifiers):
            raise CorrectionError("Verifiers must cover known domains")
        if type(max_recurrence) is not int or max_recurrence < 1:
            raise CorrectionError("Invalid max_recurrence")
        self._verifiers = deepcopy(verifiers)
        self._max_recurrence = max_recurrence
        self._records: list[dict[str, Any]] = []
        self._repairs: dict[tuple[str, str, int], dict[str, Any]] = {}
        self._invalidated: dict[tuple[str, str], set[int]] = {}
        self._recurrence: dict[tuple[str, str], int] = {}

    def report_correction(
        self,
        actor: dict[str, Any],
        domain: str,
        ref: str,
        artifact_digest: str,
        claimed_fix: str,
        *,
        affected_revision: int | None = None,
    ) -> dict[str, Any]:
        """Report + VERIFY a correction; classify through the domain verifier."""
        if domain not in DOMAINS:
            raise CorrectionError("Unknown domain")
        if not self._owns(actor, domain, ref):
            raise CorrectionError("Unauthorized edit: actor does not own this scope")
        for value in (ref, artifact_digest, claimed_fix):
            if type(value) is not str or not value:
                raise CorrectionError("Invalid correction fields")
        if affected_revision is not None and (type(affected_revision) is not int or affected_revision < 1):
            raise CorrectionError("Invalid affected revision")
        verifier = self._verifiers[domain]
        classification = verifier(actor, ref, artifact_digest, claimed_fix)
        if classification not in ("confirmed_error", "false_correction", "valid_preference"):
            raise CorrectionError("Verifier returned an unknown classification")
        record = {
            "contract": CORRECTIONS_CONTRACT,
            "domain": domain,
            "ref": ref,
            "artifactDigest": artifact_digest,
            "affectedRevision": affected_revision,
            "claimedFix": claimed_fix[:400],
            "classification": classification,
            "reportedBy": actor.get("uid"),
            "reportedAt": _now(),
        }
        self._records.append(record)
        return deepcopy(record)

    def apply_repair(
        self,
        actor: dict[str, Any],
        domain: str,
        ref: str,
        artifact_digest: str,
        new_revision: int,
        *,
        affected_revision: int | None = None,
    ) -> dict[str, Any]:
        """Use the verified report's revision, or require an explicit one for legacy reports."""
        if domain not in DOMAINS:
            raise CorrectionError("Unknown domain")
        if not self._owns(actor, domain, ref):
            raise CorrectionError("Unauthorized edit: actor does not own this scope")
        confirmed = [
            r for r in self._records
            if r.get("kind") is None  # classification records only
            and r["domain"] == domain and r["ref"] == ref
            and r["artifactDigest"] == artifact_digest and r["classification"] == "confirmed_error"
        ]
        if not confirmed:
            raise CorrectionError("Repair requires a VERIFIED confirmed error for this exact digest")
        if type(new_revision) is not int or new_revision < 1:
            raise CorrectionError("Invalid replacement revision")
        if affected_revision is not None and (type(affected_revision) is not int or affected_revision < 1):
            raise CorrectionError("Invalid affected revision")
        # A replacement uniquely identifies its original repair even if the
        # same content digest is later reported for another revision.
        key = (domain, ref)
        repair_key = (domain, ref, new_revision)
        previous = self._repairs.get(repair_key)
        if previous is not None:
            if previous["repairedDigest"] != artifact_digest or affected_revision not in (None, previous["affectedRevision"]):
                raise CorrectionError("Conflicting repair for an existing replacement")
            return deepcopy(previous)

        reported = {r["affectedRevision"] for r in confirmed if r.get("affectedRevision") is not None}
        if affected_revision is None and len(reported) == 1:
            affected_revision = next(iter(reported))
        if affected_revision is None:
            raise CorrectionError("An explicit affected revision is required")
        if new_revision <= affected_revision:
            raise CorrectionError("The replacement must be a later revision")
        if reported and affected_revision not in reported:
            raise CorrectionError("Revision differs from the verified report")
        if self.is_stale(domain, ref, affected_revision) or self.is_stale(domain, ref, new_revision):
            raise CorrectionError("Revision already superseded")
        if self._recurrence.get(key, 0) >= self._max_recurrence:
            raise CorrectionError("Repair loop closed for human review")
        if not reported and any(
            (d, r) == key and repair["repairedDigest"] == artifact_digest
            for (d, r, _), repair in self._repairs.items()
        ):
            raise CorrectionError("Legacy report already bound to another revision")

        invalidated = self._invalidated.setdefault(key, set())
        invalidated.add(affected_revision)
        recurrence = self._recurrence.get(key, 0) + 1
        self._recurrence[key] = recurrence
        escalated = recurrence >= self._max_recurrence
        receipt = {
            "repaired": True,
            "domain": domain,
            "ref": ref,
            "repairedDigest": artifact_digest,
            "affectedRevision": affected_revision,
            "newRevision": new_revision,
            "invalidatedRevisions": sorted(invalidated),
            "recurrenceCount": recurrence,
            "escalatedToReview": escalated,
            "repairCount": sum(r.get("affectedRevision") in (None, affected_revision) for r in confirmed),
            "at": _now(),
        }
        self._repairs[repair_key] = receipt
        self._records.append({"contract": CORRECTIONS_CONTRACT, "kind": "repair", **receipt})
        return deepcopy(receipt)

    def recurrence_status(self, domain: str, ref: str) -> dict[str, Any]:
        _scope_owner(ref)
        key = (domain, ref)
        return {
            "recurrenceCount": self._recurrence.get(key, 0),
            "maxRecurrence": self._max_recurrence,
            "escalatedToReview": self._recurrence.get(key, 0) >= self._max_recurrence,
            "loopClosed": self._recurrence.get(key, 0) >= self._max_recurrence,
        }

    def is_stale(self, domain: str, ref: str, revision: int) -> bool:
        """Dependent artifacts fail closed against an invalidated revision."""
        _scope_owner(ref)
        return revision in self._invalidated.get((domain, ref), set())

    def history(self, actor: dict[str, Any], domain: str, ref: str) -> list[dict[str, Any]]:
        if not self._owns(actor, domain, ref):
            raise CorrectionError("Unauthorized edit: actor does not own this scope")
        return [deepcopy(r) for r in self._records if r.get("domain") == domain and r.get("ref") == ref]

    def _owns(self, actor: dict[str, Any], domain: str, ref: str) -> bool:
        owner = _scope_owner(ref)
        uid = actor.get("uid")
        return actor.get("role") == "reviewer" or (type(uid) is str and uid == owner)


def owned_ref(uid: str, ref: str) -> str:
    if type(uid) is not str or not uid or type(ref) is not str or not ref:
        raise CorrectionError("Invalid correction scope")
    if ":" not in uid and ":" not in ref:
        return f"{uid}:{ref}"
    # Legacy keys always contain a colon. Use a disjoint encoding for names
    # containing separators, and never percent-decode a legacy principal.
    return f"v1.{uid.encode().hex()}.{ref.encode().hex()}"


def _scope_owner(scope: str) -> str:
    if type(scope) is not str:
        raise CorrectionError("Invalid correction scope")
    if ":" in scope:
        uid, _, ref = scope.partition(":")
        if not uid or not ref or ":" in ref:
            raise CorrectionError("Ambiguous correction scope")
        return uid
    try:
        version, encoded_uid, encoded_ref = scope.split(".")
        uid = bytes.fromhex(encoded_uid).decode()
        ref = bytes.fromhex(encoded_ref).decode()
    except ValueError as exc:
        raise CorrectionError("Invalid correction scope") from exc
    if version != "v1" or owned_ref(uid, ref) != scope:
        raise CorrectionError("Invalid correction scope")
    return uid
