"""VMM-16 (KAN-184) — add OCR to the fixed VATS L1 teaching loop.

Binds the VOCR chain (private capture -> owner review/repair -> provenance
routing) into the existing bounded L1 tutor loop WITHOUT changing the loop's
contract:

  - ADMISSION BY ROUTING: a capture is usable in the L1 session only after it
    routes successfully into the `learn` surface through the REAL acceptance
    harness + provenance router — that single gate enforces ownership, review,
    non-staleness, revocation/expiry and the rollout switch (fail closed).
  - UNTRUSTED VISUAL ONLY: the reviewed capture may set the loop's
    `approved_visual_available` input; it NEVER authorizes a source and NEVER
    grants mastery by itself — every attempt record keeps untrustedPerception
    and sourceAuthorized: False, and the mastery decision stays with the
    loop's own backend-assessed check.
  - FEATURE VISIBILITY: the OCR feature is served only when the rollout matrix
    is release-ready; otherwise `feature_status` reports available: False and
    the loop still works with the visual input forced off (visible fallback,
    never a hidden failure).
  - CORRECTIONS REBIND: after a user repair the NEW correction sequence is
    what routes; the old transcript cannot re-enter the session.
"""
from __future__ import annotations

from copy import deepcopy
from typing import Any

from vmm.ocracceptance import OcrAcceptanceError, OcrAcceptanceHarness
from vmm.ocrouting import OcrProvenanceRouter


class L1OcrIntegrationError(ValueError):
    """The OCR-to-L1 operation is not admissible."""


class L1OcrIntegration:
    def __init__(self, harness: OcrAcceptanceHarness, router: OcrProvenanceRouter):
        self._harness = harness
        self._router = router
        self._captures: dict[str, tuple[dict[str, Any], str]] = {}  # routed payload and admitted review digest
        self._attempts: list[dict[str, Any]] = []

    def feature_status(self) -> dict[str, Any]:
        verdict = self._harness.rollout.release_ready()
        return {
            "available": bool(verdict["ready"]),
            "blockedBy": verdict["blockedBy"],
            "version": verdict["version"],
        }

    def attach_capture(self, actor: dict[str, Any], reviewed_result: dict[str, Any], source_version: str, source_revision: int) -> dict[str, Any]:
        """Route the reviewed capture into learn; success = the session may use it."""
        if not self.feature_status()["available"]:
            raise L1OcrIntegrationError("OCR feature is not available for the launch locale")
        if type(reviewed_result) is not dict:
            raise OcrAcceptanceError("A reviewed capture is required")
        digest = self._harness.current_review_digest(reviewed_result.get("jobId"), reviewed_result)
        if digest is None:
            raise OcrAcceptanceError("The capture does not match a current usable review")
        payload = self._harness.route(actor, reviewed_result, "learn", source_version, source_revision, self._router)
        self._captures[payload["jobId"]] = (payload, digest)
        return deepcopy(payload)

    def _current_capture(self, uid: str, job_id: str) -> dict[str, Any]:
        if type(job_id) is not str or job_id not in self._captures:
            raise L1OcrIntegrationError("Capture was never admitted to this session")
        capture, digest = self._captures[job_id]
        if capture["ownerUid"] != uid:
            raise L1OcrIntegrationError("Cross-user capture use denied")
        if self._harness.current_review_digest(job_id) != digest:
            raise L1OcrIntegrationError("Capture was revoked, expired or superseded")
        return capture

    def explain_with_capture(self, loop: Any, actor: dict[str, Any], job_id: str, first_encounter: bool) -> dict[str, Any]:
        """Run the L1 explain step; the capture may only enable the visual input."""
        capture = self._current_capture(actor.get("uid"), job_id)
        status = self.feature_status()
        available = bool(status["available"])
        loop_result = loop.explain(first_encounter, available)
        return {
            "loop": loop_result,
            "ocr": {
                "jobId": job_id,
                "uploadSha256": capture["uploadSha256"],
                "correctionSeq": capture["correctionSeq"],
                "visualAvailable": available,
                "untrustedPerception": True,
                "sourceAuthorized": False,
                "featureStatus": status,
            },
        }

    def record_attempt(self, actor: dict[str, Any], job_id: str | None, correct: bool, assessed_by: str = "backend") -> dict[str, Any]:
        """One practice/check attempt; OCR provenance rides along, never decides."""
        if type(assessed_by) is not str or assessed_by != "backend":
            raise L1OcrIntegrationError("Only backend assessment may record an attempt")
        if type(correct) is not bool:
            raise L1OcrIntegrationError("The backend verdict must be a boolean")
        uid = actor.get("uid") if isinstance(actor, dict) else None
        if type(uid) is not str or not uid or not uid.isprintable() or uid != uid.strip():
            raise L1OcrIntegrationError("An identified learner is required")
        capture = None if job_id is None else self._current_capture(uid, job_id)
        attempt = {
            "actorUid": uid,
            "correct": correct,
            "assessedBy": assessed_by,
            "ocr": None if capture is None else {
                "jobId": capture["jobId"],
                "uploadSha256": capture["uploadSha256"],
                "correctionSeq": capture["correctionSeq"],
                "untrustedPerception": True,
                "sourceAuthorized": False,
                "masteryFromOcrAlone": False,
            },
        }
        self._attempts.append(attempt)
        return deepcopy(attempt)

    def attempts(self) -> list[dict[str, Any]]:
        return deepcopy(self._attempts)
