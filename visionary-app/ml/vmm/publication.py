"""BUILD-LAUNCH-03 (KAN-134) — user-approved app publication, storage and
scoped connectors.

  - EXPLICIT APPROVAL REQUIRED: publication requires an explicit owner request
    PLUS a custodian approval bound to the exact artifact digest and revision.
    No self-publication, no model-initiated publication.
  - CREDENTIAL REFS STAY PRIVATE: connector credentials are stored as REFS
    (pointers to the credential vault) — never as values inside the published
    artifact. The published payload contains credential REFS only.
  - STALE / REVOKED APPROVALS FAIL SAFELY: an approval that has been revoked
    (or was issued for a different digest/revision) refuses publication; a
    previously published artifact whose approval is later revoked is marked
    REVOKED and stops serving.
  - DUPLICATE PUBLICATION REFUSED: the same artifact digest + revision cannot
    be published twice — a duplicate is refused as an idempotent no-op.
  - SCOPED CONNECTORS: published artifacts may declare scoped connectors
    (storage, database) — each connector is access-controlled and its
    credential ref stays private.
  - ROLLBACK: deterministic rollback to an earlier published revision.
"""
from __future__ import annotations

import hashlib
import re
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

PUBLICATION_CONTRACT = "vmm-publication.v1"


class PublicationError(ValueError):
    """The publication operation is not admissible."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _actor_uid(actor: dict[str, Any], role: str) -> str:
    uid = actor.get("uid") if isinstance(actor, dict) else None
    if type(uid) is not str or not uid or not uid.isprintable() or uid != uid.strip() or actor.get("role") != role:
        raise PublicationError(f"An identified {role} is required")
    return uid


def _publication_key(artifact_digest: str, revision: int) -> str:
    if type(artifact_digest) is not str or not re.fullmatch(r"[a-f0-9]{64}", artifact_digest):
        raise PublicationError("Invalid artifact digest")
    if type(revision) is not int or revision < 1:
        raise PublicationError("Invalid revision")
    return f"{artifact_digest}:{revision}"


class PublicationAuthority:
    """Explicit-approval publication with scoped connectors and rollback."""

    def __init__(self):
        self._requests: dict[str, dict[str, Any]] = {}
        self._approvals: dict[str, dict[str, Any]] = {}
        self._published: dict[str, dict[str, Any]] = {}
        self._revoked: set[str] = set()
        self._connectors: dict[str, dict[str, Any]] = {}

    # ---- owner: request publication ------------------------------------------

    def request_publication(
        self,
        owner: dict[str, Any],
        artifact_digest: str,
        revision: int,
        connector_refs: list[str] | None = None,
    ) -> dict[str, Any]:
        """Owner requests publication of an exact artifact revision."""
        requester = _actor_uid(owner, "owner")
        pub_key = _publication_key(artifact_digest, revision)
        if pub_key in self._published:
            raise PublicationError("Duplicate publication: this artifact+revision is already published")
        if pub_key in self._requests:
            raise PublicationError("Publication already requested for this artifact+revision")
        if connector_refs is not None and not isinstance(connector_refs, list):
            raise PublicationError("Invalid connector refs")
        for ref in connector_refs or []:
            # An unresolved ID may be registered later. Check ownership again at publication.
            self._lookup_connector(ref, requester)
        request = {
            "publicationKey": pub_key,
            "artifactDigest": artifact_digest,
            "revision": revision,
            "connectorRefs": sorted(set(connector_refs or [])),
            "requestedBy": requester,
            "requestedAt": _now(),
        }
        self._requests[pub_key] = request
        return deepcopy(request)

    # ---- custodian: approve / revoke -----------------------------------------

    def approve(self, custodian: dict[str, Any], artifact_digest: str, revision: int) -> dict[str, Any]:
        """Custodian approves the publication request (bound to exact digest+revision)."""
        approver = _actor_uid(custodian, "custodian")
        pub_key = _publication_key(artifact_digest, revision)
        request = self._requests.get(pub_key)
        if request is None:
            raise PublicationError("No publication request for this artifact+revision")
        if request["requestedBy"] == approver:
            raise PublicationError("The requester cannot approve their own publication")
        if pub_key in self._revoked:
            raise PublicationError("Approval has been revoked for this artifact")
        approval = {
            "publicationKey": pub_key,
            "approvedBy": approver,
            "artifactDigest": artifact_digest,
            "revision": revision,
            "approvedAt": _now(),
        }
        self._approvals[pub_key] = approval
        return deepcopy(approval)

    def revoke_approval(self, custodian: dict[str, Any], artifact_digest: str, revision: int) -> dict[str, Any]:
        """Revoke an approval; a previously published artifact stops serving."""
        _actor_uid(custodian, "custodian")
        pub_key = _publication_key(artifact_digest, revision)
        if pub_key not in self._approvals:
            raise PublicationError("No approval to revoke")
        self._revoked.add(pub_key)
        del self._approvals[pub_key]
        if pub_key in self._published:
            self._published[pub_key]["status"] = "revoked"
        return {"revoked": pub_key, "at": _now()}

    # ---- publication ----------------------------------------------------------

    def publish(self, owner: dict[str, Any], artifact_digest: str, revision: int, artifact_bytes: bytes) -> dict[str, Any]:
        """Publish an approved artifact. Duplicate publication refused."""
        publisher = _actor_uid(owner, "owner")
        pub_key = _publication_key(artifact_digest, revision)
        if pub_key in self._revoked:
            raise PublicationError("Approval has been revoked; publication refused")
        approval = self._approvals.get(pub_key)
        if approval is None:
            raise PublicationError("No approved publication request for this artifact+revision")
        if pub_key in self._published:
            raise PublicationError("Duplicate publication: this artifact+revision is already published")
        request = self._requests[pub_key]
        if request["requestedBy"] != publisher:
            raise PublicationError("Only the requesting owner may publish")
        if type(artifact_bytes) is not bytes or hashlib.sha256(artifact_bytes).hexdigest() != artifact_digest:
            raise PublicationError("Artifact bytes do not match the approved digest")
        # Credential refs stay private — only refs, never values.
        connector_refs = request.get("connectorRefs", [])
        for ref in connector_refs:
            if self._lookup_connector(ref, publisher) is None:
                raise PublicationError(f"Connector '{ref}' is not registered")

        # UUID publication ids (the lane's counter-collision law): the record
        # itself keys on artifactDigest:revision, so the security laws are
        # unaffected — the id is a receipt label that must still never collide.
        published = {
            "publicationId": f"pub_{uuid4()}",
            "artifactDigest": artifact_digest,
            "revision": revision,
            "status": "published",
            "connectorRefs": connector_refs,
            "credentialValuesExposed": False,
            "publishedBy": publisher,
            "publishedAt": _now(),
        }
        self._published[pub_key] = published
        return deepcopy(published)

    # ---- scoped connectors ------------------------------------------------------

    def _lookup_connector(self, connector_id: str, owner_uid: str | None) -> dict[str, Any] | None:
        """Only an identified reviewer reads without an owner filter."""
        if type(connector_id) is not str or not connector_id:
            raise PublicationError("Invalid connector id")
        connector = self._connectors.get(connector_id)
        if connector is not None and owner_uid is not None and connector["ownerUid"] != owner_uid:
            raise PublicationError("Connector is not owned by the requester")
        return connector

    def register_connector(self, owner: dict[str, Any], connector_id: str, kind: str, credential_ref: str) -> dict[str, Any]:
        """Register a scoped connector with a PRIVATE credential ref (never a value)."""
        requester = _actor_uid(owner, "owner")
        existing = self._lookup_connector(connector_id, requester)
        if kind not in ("storage", "database", "api"):
            raise PublicationError("Invalid connector kind")
        if type(credential_ref) is not str or not credential_ref.startswith("vault:"):
            raise PublicationError("Credential must be a vault REF (starts with 'vault:'), never a value")
        binding = {"ownerUid": requester, "kind": kind, "credentialRef": credential_ref}
        if existing is not None and existing != binding and any(
            request["requestedBy"] == requester and connector_id in request["connectorRefs"]
            for request in self._requests.values()
        ):
            raise PublicationError("Cannot change a connector referenced by a publication request")
        self._connectors[connector_id] = binding
        return {"registered": True, "connectorId": connector_id, "kind": kind, "credentialRef": credential_ref}

    def connector_credential_ref(self, actor: dict[str, Any], connector_id: str) -> str:
        """Only the registering owner or an identified reviewer may read the vault ref."""
        if isinstance(actor, dict) and actor.get("role") == "reviewer":
            _actor_uid(actor, "reviewer")
            connector = self._lookup_connector(connector_id, None)
        else:
            connector = self._lookup_connector(connector_id, _actor_uid(actor, "owner"))
        if connector is None:
            raise PublicationError("Unknown connector")
        return connector["credentialRef"]

    # ---- rollback ------------------------------------------------------------

    def rollback(self, owner: dict[str, Any], artifact_digest: str, from_revision: int, to_revision: int) -> dict[str, Any]:
        """Deterministic rollback to an earlier PUBLISHED revision."""
        requester = _actor_uid(owner, "owner")
        to_key = _publication_key(artifact_digest, to_revision)
        if type(from_revision) is not int or to_revision >= from_revision:
            raise PublicationError("Rollback must target an EARLIER revision")
        target = self._published.get(to_key)
        if not target or target["status"] != "published" or target["publishedBy"] != requester:
            raise PublicationError("Rollback requires a published revision owned by the requester")
        return {
            "rolledBackFrom": from_revision,
            "rolledBackTo": to_revision,
            "userRecordsChanged": False,
            "at": _now(),
        }
