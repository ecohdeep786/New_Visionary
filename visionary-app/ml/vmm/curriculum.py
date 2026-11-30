"""VMM-CURR-01 (KAN-208) — authoritative India curriculum source registry,
rights contract and founder file-inbox manifest.

The catalog and folder/manifest contract for the founder's approved private
textbook inbox. This does NOT recreate the KAN-60-65 ingest pipeline or assume
model training rights — it defines WHAT sources exist, their rights status,
and the manifest contract for the founder's file drop.

  - CURRICULUM SOURCE REGISTRY: versioned, rights-aware catalog of
    state/UT/board/authority, class/grade, stream, medium, language, subject,
    academic year, chapter/topic, edition/publisher/book ID, and direct
    download refs. Every source carries its rights status.
  - FOUNDER FILE-INBOX MANIFEST: the contract for the founder's approved
    private folder — a manifest of files (SHA-256, format, source binding) that
    the ingest pipeline (KAN-209) will consume. The inbox manifest is
    validated BEFORE any file moves.
  - NO PARALLEL DATABASE: the registry references the existing source contract
    (KAN-29/60-65/144); it defines the CURRICULUM TAXONOMY + RIGHTS layer on
    top, never a second store for content bytes.
  - The catalog's general review status is metadata. Each use of an original
    requires a current, purpose-specific decision from the rights owner.
"""
from __future__ import annotations

import hashlib
import json
import unicodedata
from collections.abc import Callable
from copy import deepcopy
from datetime import date, datetime, timezone
from pathlib import Path, PurePosixPath
from threading import Lock
from typing import Any
from urllib.parse import urlsplit

CURR_CONTRACT = "vmm-curriculum.v2"
RIGHTS_STATUSES = ("pending", "approved", "denied", "withdrawn")
USES = frozenset({"reference", "ocr", "embedding", "retrieval", "commercial", "redistribution", "training"})
STREAMS = ("science", "commerce", "arts", "vocational", "general")
SOURCE_KINDS = ("textbook", "syllabus", "teacher-resource", "course-directory", "publisher-listing")


class CurriculumError(ValueError):
    """The curriculum operation is not admissible."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _digest(payload: Any) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()


def india_source_directory() -> dict[str, Any]:
    """Research metadata. A directory entry cannot create a source or grant rights."""
    return json.loads(Path(__file__).with_name("india-curriculum-directory.json").read_text(encoding="utf-8"))


def _requested_uses(purposes: frozenset[str]) -> frozenset[str]:
    if not isinstance(purposes, frozenset) or not purposes or not purposes <= USES:
        raise CurriculumError("Specify the intended uses of this original")
    return purposes


def _current_provenance(source: dict[str, Any]) -> bool:
    if not source["sourceUrl"] or not source["sourceKind"] or not source["lastVerifiedOn"]:
        return False
    today = datetime.now(timezone.utc).date()
    try:
        year_ago = today.replace(year=today.year - 1)
    except ValueError:  # On February 29, the previous year ends February on the 28th.
        year_ago = today.replace(year=today.year - 1, day=28)
    return year_ago <= date.fromisoformat(source["lastVerifiedOn"]) <= today


class CurriculumRegistry:
    """Versioned, rights-aware curriculum source catalog."""

    def __init__(self, current_review: Callable[[str, str], dict | None] | None = None):
        # Inject the rights owner's authenticated read, never a decision from an
        # uploaded file. The owner resolves revocation and verifies the signature.
        self._current_review = current_review
        directory = india_source_directory()
        self._jurisdictions = set(directory["geography"]["states"] + directory["geography"]["unionTerritories"])
        self._boards = {row["id"]: row for row in directory["authorities"] if row["type"] == "board"}
        self._sources: dict[str, dict[str, Any]] = {}
        self._lock = Lock()
        self._version = 1

    def register_source(
        self,
        source_id: str,
        state_or_ut: str,
        board: str,
        class_grade: str,
        stream: str,
        medium: str,
        language: str,
        subject: str,
        academic_year: str,
        chapter_topics: list[str],
        edition: str,
        publisher: str,
        book_id: str,
        download_ref: str,
        license: str,
        consent_ref: str,
        rights_status: str = "pending",
        *,
        source_version: str | None = None,
        source_url: str | None = None,
        source_kind: str | None = None,
        last_verified_on: str | None = None,
    ) -> dict[str, Any]:
        """Register one curriculum source with full taxonomy + rights."""
        for name, value, max_len in [
            ("source_id", source_id, 80), ("state_or_ut", state_or_ut, 60),
            ("class_grade", class_grade, 20), ("medium", medium, 40),
            ("language", language, 40), ("subject", subject, 80),
            ("academic_year", academic_year, 20), ("edition", edition, 60),
            ("publisher", publisher, 120), ("book_id", book_id, 80),
            ("download_ref", download_ref, 200), ("license", license, 100),
            ("consent_ref", consent_ref, 120),
        ]:
            if type(value) is not str or not value.strip() or len(value) > max_len:
                raise CurriculumError(f"Invalid {name}")
        if state_or_ut not in self._jurisdictions:
            raise CurriculumError(f"Unknown jurisdiction: {state_or_ut}")
        authority = self._boards.get(board)
        if not authority or authority.get("supersededBy") or authority["jurisdiction"] not in (None, state_or_ut):
            raise CurriculumError(f"Board is unavailable for this jurisdiction: {board}")
        if stream not in STREAMS:
            raise CurriculumError(f"Invalid stream: {stream}")
        if rights_status not in RIGHTS_STATUSES:
            raise CurriculumError(f"Invalid rights status: {rights_status}")
        if source_version is not None and (type(source_version) is not str or not source_version.strip() or len(source_version) > 120):
            raise CurriculumError("Invalid catalog source version")
        if source_url is not None:
            try:
                url = urlsplit(source_url)
                if url.scheme not in ("http", "https") or not url.hostname or url.username is not None or url.password is not None:
                    raise ValueError()
            except (ValueError, TypeError, AttributeError) as exc:
                raise CurriculumError("Invalid official source URL") from exc
        if source_kind is not None and source_kind not in SOURCE_KINDS:
            raise CurriculumError("Unknown source kind")
        if last_verified_on is not None:
            try:
                if date.fromisoformat(last_verified_on).isoformat() != last_verified_on:
                    raise ValueError()
            except (TypeError, ValueError) as exc:
                raise CurriculumError("Use a verification date in YYYY-MM-DD form") from exc
        if not isinstance(chapter_topics, list) or not chapter_topics or any(type(c) is not str or not c.strip() for c in chapter_topics):
            raise CurriculumError("Invalid chapter topics")
        source = {
            "contract": CURR_CONTRACT,
            "sourceId": source_id,
            "stateOrUt": state_or_ut,
            "board": board,
            "classGrade": class_grade,
            "stream": stream,
            "medium": medium,
            "language": language,
            "subject": subject,
            "academicYear": academic_year,
            "chapterTopics": list(chapter_topics),
            "edition": edition,
            "publisher": publisher,
            "sourceVersion": source_version,
            "sourceUrl": source_url,
            "sourceKind": source_kind,
            "lastVerifiedOn": last_verified_on,
            "bookId": book_id,
            "downloadRef": download_ref,
            "rights": {"license": license, "consentRef": consent_ref, "status": rights_status},
            "registeredAt": _now(),
        }
        with self._lock:
            if source_id in self._sources:
                raise CurriculumError(f"Duplicate source id: {source_id}")
            self._sources[source_id] = source
            self._version += 1
        return deepcopy(source)

    def set_rights(self, source_id: str, rights_status: str) -> dict[str, Any]:
        """Update rights status (founder decision)."""
        if rights_status not in RIGHTS_STATUSES:
            raise CurriculumError(f"Invalid rights status: {rights_status}")
        with self._lock:
            source = self._sources.get(source_id)
            if source is None:
                raise CurriculumError(f"Unknown source: {source_id}")
            if source["rights"]["status"] != rights_status:
                self._sources[source_id] = {**source, "rights": {**source["rights"], "status": rights_status}}
                self._version += 1
        return {"sourceId": source_id, "rightsStatus": rights_status}

    def source(self, source_id: str) -> dict[str, Any]:
        with self._lock:
            src = self._sources.get(source_id)
        if src is None:
            raise CurriculumError(f"Unknown source: {source_id}")
        return deepcopy(src)

    def approved_sources(self) -> list[dict[str, Any]]:
        """List records with an approved catalog review. Use permits() for operations."""
        with self._lock:
            return [deepcopy(s) for s in self._sources.values() if s["rights"]["status"] == "approved"]

    def permits(self, source_id: str, digest: str, purposes: frozenset[str]) -> bool:
        """Check the current decision for these bytes, edition and exact uses."""
        _requested_uses(purposes)
        with self._lock:
            source = self._sources.get(source_id)
        if source is None:
            raise CurriculumError(f"Unknown source: {source_id}")
        rights = source["rights"]
        if (rights["status"] != "approved" or not source["sourceVersion"] or self._current_review is None
                or not _current_provenance(source)):
            return False
        if not isinstance(digest, str) or len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
            return False
        review = self._current_review(source_id, digest)
        if not isinstance(review, dict):
            return False
        binding = {"sourceId": source_id, "provider": source["publisher"], "edition": source["edition"],
                   "board": source["board"], "bookId": source["bookId"], "language": source["language"],
                   "sourceUrl": source["sourceUrl"], "sourceKind": source["sourceKind"],
                   "lastVerifiedOn": source["lastVerifiedOn"],
                   "version": source["sourceVersion"], "sha256": digest, "license": rights["license"],
                   "consentRef": rights["consentRef"], "status": "approved"}
        if any(review.get(key) != value for key, value in binding.items()):
            return False
        if any(not isinstance(review.get(key), str) or not review[key].strip()
               for key in ("reviewerUid", "signatureRef", "rightsRef")):
            return False
        grants = review.get("permissions")
        if not isinstance(grants, dict) or not all(grants.get(purpose) is True for purpose in purposes):
            return False
        with self._lock:
            return self._sources[source_id] is source

    def registry_version(self) -> int:
        with self._lock:
            return self._version


class FounderInboxManifest:
    """The founder's private textbook folder manifest contract.

    The founder drops textbook files into an approved private folder. This
    manifest validates the DROP before any ingest — each file must bind to a
    registered, APPROVED curriculum source with a matching SHA-256 digest.
    """

    def __init__(self, curriculum_registry: CurriculumRegistry,
                 current_seal: Callable[[str], dict | None] | None = None):
        self.registry = curriculum_registry
        self._files: dict[tuple[str, str], dict[str, Any]] = {}
        self._seal: dict[str, Any] | None = None
        self._current_seal = current_seal
        self._lock = Lock()

    def declare_file(self, filename: str, content: bytes, source_id: str) -> dict[str, Any]:
        """Declare one inbox file bound to a registered, APPROVED source."""
        with self._lock:
            if self._seal is not None:
                raise CurriculumError("Manifest already sealed")
        if type(content) is not bytes or len(content) == 0:
            raise CurriculumError("Empty file")
        if not isinstance(filename, str):
            raise CurriculumError("Invalid original filename")
        filename = unicodedata.normalize("NFC", filename)
        if (not filename.strip() or len(filename) > 120 or filename in (".", "..")
                or "/" in filename or "\\" in filename
                or any(unicodedata.category(char) == "Cc" for char in filename)):
            raise CurriculumError("Invalid original filename")
        sha256 = hashlib.sha256(content).hexdigest()
        if not self.registry.permits(source_id, sha256, frozenset({"reference"})):
            raise CurriculumError("Reference permission required for this original")
        key = (source_id, filename)
        entry = {
            "filename": filename,
            "sourceId": source_id,
            "sha256": sha256,
            "objectName": f"curriculum/originals/sha256/{sha256[:2]}/{sha256}",
            "sizeBytes": len(content),
            "format": PurePosixPath(filename).suffix.lower().lstrip(".") or "unknown",
            "declaredAt": _now(),
        }
        with self._lock:
            if self._seal is not None:
                raise CurriculumError("Manifest already sealed")
            existing = self._files.get(key)
            if existing is not None:
                if existing["sha256"] != sha256:
                    raise CurriculumError("This edition already declares different original bytes")
                return deepcopy(existing)
            self._files[key] = entry
        return deepcopy(entry)

    def manifest_digest(self) -> str:
        """Digest reviewed by the founder before the owning service records a decision."""
        return _digest({"contract": CURR_CONTRACT, "files": self.files()})

    def _founder_decision(self, digest: str, uid: str) -> dict:
        # This read belongs to the authenticated rights service, outside the object inbox.
        decision = self._current_seal(digest) if self._current_seal else None
        if (not isinstance(decision, dict) or decision.get("manifestDigest") != digest
                or decision.get("reviewerUid") != uid or decision.get("reviewerRole") != "founder"
                or decision.get("status") != "approved" or not isinstance(decision.get("signatureRef"), str)
                or not decision["signatureRef"].strip()):
            raise CurriculumError("A current signed founder decision is required for this manifest")
        return decision

    def seal(self, founder: dict[str, Any]) -> dict[str, Any]:
        """Founder seals the manifest — no more files can be declared."""
        if not isinstance(founder, dict) or founder.get("role") != "founder" or not isinstance(founder.get("uid"), str) or not founder["uid"].strip():
            raise CurriculumError("Only the founder may seal the inbox manifest")
        files = self.files()
        if not files:
            raise CurriculumError("Cannot seal an empty manifest")
        catalog_version = self.registry.registry_version()
        if any(not self.registry.permits(row["sourceId"], row["sha256"], frozenset({"reference"})) for row in files):
            raise CurriculumError("Reference permission is no longer current")
        manifest_digest = _digest({"contract": CURR_CONTRACT, "files": files})
        decision = self._founder_decision(manifest_digest, founder["uid"])
        seal = {
            "contract": CURR_CONTRACT,
            "fileCount": len(files),
            "files": files,
            "sealedBy": founder["uid"],
            "signatureRef": decision["signatureRef"],
            "manifestDigest": manifest_digest,
            "sealedAt": _now(),
        }
        with self._lock:
            # Declarations are append-only. A larger draft needs a fresh founder review.
            if len(self._files) != len(files):
                raise CurriculumError("The manifest changed during review")
            if self.registry.registry_version() != catalog_version:
                raise CurriculumError("The catalog changed during review")
            if self._seal is None:
                self._seal = seal
            elif self._seal["sealedBy"] != seal["sealedBy"] or self._seal["signatureRef"] != seal["signatureRef"]:
                raise CurriculumError("The recorded founder decision has changed")
            return deepcopy(self._seal)

    def files(self) -> list[dict[str, Any]]:
        with self._lock:
            return [deepcopy(self._files[key]) for key in sorted(self._files)]

    def validate_ingest_eligibility(self, purposes: frozenset[str]) -> dict[str, Any]:
        """Check today's permissions for the caller's actual operation on each file."""
        with self._lock:
            seal = self._seal
        if seal is None:
            raise CurriculumError("Manifest not sealed")
        decision = self._founder_decision(seal["manifestDigest"], seal["sealedBy"])
        if decision["signatureRef"] != seal["signatureRef"]:
            raise CurriculumError("The recorded founder decision has changed")
        required = _requested_uses(purposes) | {"reference"}
        catalog_version = self.registry.registry_version()
        unapproved = sorted({row["sourceId"] for row in seal["files"]
                             if not self.registry.permits(row["sourceId"], row["sha256"], required)})
        if self.registry.registry_version() != catalog_version:
            raise CurriculumError("The catalog changed during review")
        return {
            "contract": CURR_CONTRACT,
            "manifestDigest": seal["manifestDigest"],
            "registryVersion": catalog_version,
            "fileCount": seal["fileCount"],
            "requiredUses": sorted(required),
            "allSourcesApproved": not unapproved,
            "unapprovedSourceIds": unapproved,
            "readyForIngest": not unapproved,
        }
