"""VOCR-03 (KAN-194) — route reviewed OCR text/layout and corrections into
the existing learning and Build surfaces.

  - ONLY REVIEWED OCR routes: raw perception (VOCR-01 hypotheses) is refused —
    routing requires a REVIEWED result (owner-reviewed or correction-backed).
  - EXACT VERSIONS SURVIVE: every routed payload pins the exact page /
    source / correction versions; downstream surfaces see those versions and
    cannot silently see newer ones.
  - WRONG OPERATOR REFUSED: only the operator who owns the upload (or an
    authorized reviewer) may route; cross-operator routing is rejected.
  - STALE TRANSCRIPT REFUSED: if the source revision has moved past the
    version the transcript was captured against, routing is refused — a stale
    transcript cannot silently affect assessment.
  - NO NEW COMPETING SOURCE STORE: routed payloads REFERENCE the existing
    source contract (sourceVersion pinned); the router persists NO text as a
    source and exposes no source-store API (contract-proven).
  - SURFACES: learn (evidence attachment), ask (context refs), practice
    (attempt provenance), build (artifact provenance without answer keys).
  - CORRECTIONS route as corrections (bound to the original transcript), never
    as new content.
"""
from __future__ import annotations

import re
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any

from vmm.ocr import MAX_PAGES, MAX_REGIONS_PER_PAGE

ROUTING_CONTRACT = "vmocr-routing.v1"
SURFACES = ("learn", "ask", "practice", "build")


class OcrRoutingError(ValueError):
    """The OCR routing operation is not admissible."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _require_untrusted(value: dict[str, Any]) -> None:
    if (type(value) is not dict or value.get("untrustedPerception") is not True
            or value.get("sourceAuthorized", False) is not False or value.get("masteryGranted", False) is not False):
        raise OcrRoutingError("Reviewed perception must remain untrusted")


def _page_counts(pages: Any) -> list[dict[str, int]]:
    """VOCR-01 emits complete one-based pages. Keep counts only, never text."""
    if type(pages) is not list or not 1 <= len(pages) <= MAX_PAGES:
        raise OcrRoutingError("Invalid page list")
    counts = []
    for number, page in enumerate(pages, start=1):
        if type(page) is not dict or type(page.get("page")) is not int or page["page"] != number:
            raise OcrRoutingError("Invalid page versions")
        regions = page.get("regions")
        if type(regions) is not list or len(regions) > MAX_REGIONS_PER_PAGE:
            raise OcrRoutingError("Invalid page regions")
        for region in regions:
            _require_untrusted(region)
        counts.append({"page": number, "regionCount": len(regions)})
    return counts


class OcrProvenanceRouter:
    """Routes REVIEWED OCR results into the four surfaces, version-pinned."""

    def __init__(self, source_revision_lookup: Any):
        """source_revision_lookup: callable(sourceVersion) -> int (the existing
        source contract's current revision). The router owns NO source store."""
        if not callable(source_revision_lookup):
            raise OcrRoutingError("A source-revision lookup into the EXISTING source contract is required")
        self._lookup = source_revision_lookup
        self._routed: list[dict[str, Any]] = []

    def route(
        self,
        operator: dict[str, Any],
        reviewed_result: dict[str, Any],
        surface: str,
        source_version: str,
        source_revision: int,
        correction_seq: int | None = None,
    ) -> dict[str, Any]:
        """Route one reviewed OCR result (or correction) to one surface."""
        if surface not in SURFACES:
            raise OcrRoutingError(f"Unknown surface: {surface}")
        if type(reviewed_result) is not dict or reviewed_result.get("contract") != "vmm-ocr.v1":
            raise OcrRoutingError("Not a VOCR-01 structural result")
        if reviewed_result.get("reviewed") is not True:
            raise OcrRoutingError("Raw perception cannot route: the result must be REVIEWED first")
        owner_uid = reviewed_result.get("ownerUid")
        if type(owner_uid) is not str or not owner_uid:
            raise OcrRoutingError("Result lacks operator identity")
        if operator.get("uid") != owner_uid and operator.get("role") != "reviewer":
            raise OcrRoutingError("Wrong operator: routing denied")
        # Snapshot the reviewed provenance before calling the external source lookup.
        _require_untrusted(reviewed_result)
        pages = _page_counts(reviewed_result.get("pages"))
        job_id, upload_sha, engine = (reviewed_result.get(key) for key in ("jobId", "uploadSha256", "engineVersion"))
        if any(type(value) is not str or not value.strip() for value in (job_id, upload_sha, engine)):
            raise OcrRoutingError("Missing capture provenance")
        if not re.fullmatch(r"[0-9a-fA-F]{64}", upload_sha):
            raise OcrRoutingError("Invalid upload digest")
        if type(source_version) is not str or not source_version.strip() or type(source_revision) is not int or source_revision < 1:
            raise OcrRoutingError("A source version and positive revision are required")
        if correction_seq is not None and (type(correction_seq) is not int or correction_seq < 1):
            raise OcrRoutingError("Invalid correction seq")
        if "correctionSeq" in reviewed_result:
            # VOCR-04 records zero on the original review, routed without a correction.
            reviewed_seq = reviewed_result["correctionSeq"]
            if type(reviewed_seq) is not int or reviewed_seq != (correction_seq or 0):
                raise OcrRoutingError("Correction does not match the reviewed sequence")
        # Stale transcript: the source revision must still be current.
        current = self._lookup(source_version)
        if type(current) is not int or current != source_revision:
            raise OcrRoutingError(
                f"Stale transcript: source revision moved ({source_revision} -> {current}); cannot silently affect assessment"
            )
        payload = {
            "contract": ROUTING_CONTRACT,
            "surface": surface,
            "jobId": job_id,
            "uploadSha256": upload_sha,
            "ownerUid": owner_uid,
            "engineVersion": engine,
            "pages": pages,
            "sourceVersion": source_version,
            "sourceRevision": source_revision,
            "correctionSeq": correction_seq,
            "routedAs": "correction" if correction_seq is not None else "reviewed-ocr",
            "untrustedPerception": True,
            "sourceAuthorized": False,
            "hiddenAnswerKeys": [] if surface == "build" else None,
            "newSourceStore": False,
            "routedAt": _now(),
        }
        self._routed.append(deepcopy(payload))
        return deepcopy(payload)

    def routed(self) -> list[dict[str, Any]]:
        return [deepcopy(r) for r in self._routed]

    @staticmethod
    def no_new_source_store() -> bool:
        """Contract proof: the router exposes no source-store mutation API."""
        return not any(hasattr(OcrProvenanceRouter, name) for name in ("store_source", "upsert_source", "write_source"))
