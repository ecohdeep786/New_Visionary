"""VMM-CURR-01 (KAN-208) — curriculum registry + inbox manifest contracts."""
import hashlib
import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from threading import Event
from unittest.mock import patch

from vmm.curriculum import CURR_CONTRACT, USES, CurriculumError, CurriculumRegistry, FounderInboxManifest, india_source_directory

FOUNDER = {"uid": "uid_founder", "role": "founder"}
PNG = b"\x89PNG\r\n\x1a\n" + b"textbook-page" * 16
PDF_MAGIC = b"%PDF-1.4 " + b"textbook-content" * 16
VERIFIED_ON = datetime.now(timezone.utc).date().isoformat()
PROVENANCE = dict(source_version="fixture-v1", source_url="https://publisher.example/edition",
                  source_kind="textbook", last_verified_on=VERIFIED_ON)


def reviewed_seal(digest):
    return {"manifestDigest": digest, "reviewerUid": FOUNDER["uid"], "reviewerRole": "founder",
            "status": "approved", "signatureRef": "fixture-manifest-approval"}


def reviewed_original(source_id, digest):
    # Private fixtures for the signature-verified record returned by the rights owner.
    editions = {
        "src-cbse-10-sci-2024": ("NCERT", "CBSE", "ISBN-9788174505141", "founder-consent-001"),
        "src-icse-10-phy-2024": ("Evergreen", "CISCE", "ISBN-9788174509999", "founder-consent-002"),
    }
    if source_id not in editions:
        return None
    provider, board, book, consent = editions[source_id]
    return {"sourceId": source_id, "provider": provider, "edition": "2024 edition", "version": "fixture-v1",
            "board": board, "bookId": book, "language": "English",
            "sourceUrl": PROVENANCE["source_url"], "sourceKind": "textbook", "lastVerifiedOn": VERIFIED_ON,
            "sha256": digest, "license": "fixture-only", "consentRef": consent, "status": "approved",
            "reviewerUid": "fixture-reviewer", "rightsRef": "fixture-review-1", "signatureRef": "fixture-signature",
            "permissions": {"reference": True, "ocr": True}}


def registry(current_review=reviewed_original):
    r = CurriculumRegistry(current_review)
    r.register_source(
        "src-cbse-10-sci-2024", "Delhi", "CBSE", "10", "science", "English", "English",
        "Science", "2024-25", ["force-and-motion", "chemical-reactions", "life-processes"],
        "2024 edition", "NCERT", "ISBN-9788174505141", "textbooks/cbse-10-sci-2024.pdf",
        "fixture-only", "founder-consent-001", **PROVENANCE,
    )
    r.register_source(
        "src-icse-10-phy-2024", "West Bengal", "CISCE", "10", "science", "English", "English",
        "Physics", "2024-25", ["kinematics", "dynamics"], "2024 edition", "Evergreen",
        "ISBN-9788174509999", "textbooks/icse-10-phy-2024.pdf",
        "fixture-only", "founder-consent-002", rights_status="approved", **PROVENANCE,
    )
    return r


class RegistryContracts(unittest.TestCase):
    def test_source_registered_with_full_taxonomy(self):
        r = registry()
        src = r.source("src-cbse-10-sci-2024")
        self.assertEqual(src["board"], "CBSE")
        self.assertEqual(src["classGrade"], "10")
        self.assertEqual(src["stream"], "science")
        self.assertEqual(src["medium"], "English")
        self.assertEqual(src["subject"], "Science")
        self.assertEqual(src["rights"]["status"], "pending")
        self.assertEqual(src["chapterTopics"], ["force-and-motion", "chemical-reactions", "life-processes"])

    def test_invalid_sources_fail_closed(self):
        r = CurriculumRegistry()
        for overrides in [
            {"source_id": ""}, {"board": "UNKNOWN"}, {"stream": "dance"},
            {"board": "state"}, {"board": "NCERT"}, {"board": "WB-WBBSE"},
            {"state_or_ut": "unknown"}, {"state_or_ut": "Assam", "board": "AS-SEBA"},
            {"source_url": "/unverified"}, {"source_kind": "unknown"}, {"last_verified_on": "after release"},
            {"rights_status": "maybe"}, {"chapter_topics": []},
            {"license": ""}, {"consent_ref": ""}, {"download_ref": ""},
        ]:
            with self.subTest(overrides):
                kwargs = dict(
                    source_id="s", state_or_ut="Delhi", board="CBSE", class_grade="10",
                    stream="science", medium="English", language="English", subject="Science",
                    academic_year="2024-25", chapter_topics=["ch1"], edition="e", publisher="p",
                    book_id="b", download_ref="d.pdf", license="l", consent_ref="c",
                )
                kwargs.update(overrides)
                self.assertRaises(CurriculumError, r.register_source, **kwargs)

    def test_duplicate_source_id_refused(self):
        r = registry()
        with self.assertRaises(CurriculumError):
            r.register_source(
                "src-cbse-10-sci-2024", "Delhi", "CBSE", "10", "science", "English", "English",
                "Science", "2024-25", ["ch1"], "e", "p", "b", "d.pdf", "l", "c",
            )

    def test_official_directory_covers_geography_without_registering_editions(self):
        directory = india_source_directory()
        geo = directory["geography"]
        jurisdictions = set(geo["states"] + geo["unionTerritories"])
        self.assertEqual((len(geo["states"]), len(geo["unionTerritories"]), len(jurisdictions)), (28, 8, 36))
        by_id = {row["id"]: row for row in directory["authorities"]}
        self.assertEqual(len(by_id), len(directory["authorities"]))
        self.assertEqual({row["row"] for row in by_id.values() if row["source"] == "dsel"}, set(range(1, 66)))
        for row in by_id.values():
            self.assertIn(row["source"], directory["references"])
            self.assertIn(row["jurisdiction"], jurisdictions | {None})
        self.assertEqual(by_id["WB-WBBSE"]["jurisdiction"], by_id["WB-WBCHSE"]["jurisdiction"])
        self.assertEqual(by_id["NCERT"]["type"], "publisher")
        self.assertIsNone(by_id["CBSE"]["jurisdiction"])
        self.assertEqual(by_id["AS-SEBA"]["supersededBy"], "AS-ASSEB")
        for lead in directory["sourceLeads"]:
            self.assertIn(lead["authority"], by_id)
            self.assertIsNone(lead["license"])
        self.assertEqual(CurriculumRegistry().approved_sources(), [])

    def test_rights_status_transitions(self):
        r = registry()
        r.set_rights("src-cbse-10-sci-2024", "approved")
        self.assertEqual(r.source("src-cbse-10-sci-2024")["rights"]["status"], "approved")
        r.set_rights("src-cbse-10-sci-2024", "withdrawn")
        self.assertEqual(r.source("src-cbse-10-sci-2024")["rights"]["status"], "withdrawn")

    def test_approved_sources_only_returns_approved(self):
        r = registry()
        self.assertEqual(len(r.approved_sources()), 1, "only ICSE pre-approved")
        r.set_rights("src-cbse-10-sci-2024", "approved")
        self.assertEqual(len(r.approved_sources()), 2)


class InboxManifestContracts(unittest.TestCase):
    def test_backend_intake_fixture_is_an_exact_registry_envelope(self):
        fixture = Path(__file__).resolve().parents[3] / "backend/tests/contracts/ingestion/registry-seal.fixture.json"
        expected = json.loads(fixture.read_text(encoding="utf-8"))
        def current_review(source_id, digest):
            decision = reviewed_original(source_id, digest)
            decision["permissions"]["embedding"] = source_id in embeddable
            return decision

        embeddable = {row["sourceId"] for row in expected["files"]}
        sources = registry(current_review)
        sources.set_rights("src-cbse-10-sci-2024", "approved")
        inbox = FounderInboxManifest(sources, reviewed_seal)
        with patch("vmm.curriculum._now", return_value="2026-11-29T12:00:00+00:00"):
            for source, name in (("src-icse-10-phy-2024", "অনুশীলন.md"), ("src-cbse-10-sci-2024", "অধ্যায়.md")):
                inbox.declare_file(name, b"Disposable measure of a page.\n", source)
            self.assertEqual(inbox.seal(FOUNDER), expected)
        uses = frozenset({"reference", "embedding"})
        eligibility = json.loads(fixture.with_name("registry-eligibility.fixture.json").read_text(encoding="utf-8"))
        self.assertEqual(inbox.validate_ingest_eligibility(uses), eligibility)
        embeddable.remove("src-icse-10-phy-2024")
        changed = inbox.validate_ingest_eligibility(uses)
        self.assertFalse(changed["readyForIngest"])
        self.assertEqual(changed["unapprovedSourceIds"], ["src-icse-10-phy-2024"])

    def test_declaration_waiting_on_rights_cannot_change_a_signed_manifest(self):
        source_id = "src-icse-10-phy-2024"
        pending_digest = hashlib.sha256(PNG).hexdigest()
        started, resume = Event(), Event()

        def read_rights(source, digest):
            if digest == pending_digest:
                started.set()
                self.assertTrue(resume.wait(5))
            return reviewed_original(source, digest)

        inbox = FounderInboxManifest(registry(read_rights), reviewed_seal)
        first = inbox.declare_file("first.pdf", PDF_MAGIC, source_id)
        with ThreadPoolExecutor(max_workers=1) as executor:
            pending = executor.submit(inbox.declare_file, "second.png", PNG, source_id)
            try:
                self.assertTrue(started.wait(5))
                signed = inbox.seal(FOUNDER)
            finally:
                resume.set()
            with self.assertRaisesRegex(CurriculumError, "already sealed"):
                pending.result(timeout=5)
        self.assertEqual(signed["files"], [first])
        self.assertEqual(inbox.files(), signed["files"])
        self.assertEqual(inbox.validate_ingest_eligibility(frozenset({"reference"}))["fileCount"], 1)

    def test_new_declaration_during_founder_review_requires_a_new_signature(self):
        source_id = "src-icse-10-phy-2024"
        decision = {}

        def read_seal(digest):
            if not decision:
                decision.update(reviewed_seal(digest))
                inbox.declare_file("second.png", PNG, source_id)
            return decision

        inbox = FounderInboxManifest(registry(), read_seal)
        inbox.declare_file("first.pdf", PDF_MAGIC, source_id)
        with self.assertRaisesRegex(CurriculumError, "changed during review"):
            inbox.seal(FOUNDER)
        with self.assertRaisesRegex(CurriculumError, "not sealed"):
            inbox.validate_ingest_eligibility(frozenset({"reference"}))
        with self.assertRaisesRegex(CurriculumError, "signed founder decision"):
            inbox.seal(FOUNDER)
        decision.update(reviewed_seal(inbox.manifest_digest()))
        self.assertEqual(inbox.seal(FOUNDER)["fileCount"], 2)

    def test_withdrawal_during_rights_read_invalidates_in_flight_approval(self):
        def read_rights(source_id, digest):
            r.set_rights(source_id, "withdrawn")
            return reviewed_original(source_id, digest)

        r = registry(read_rights)
        self.assertFalse(r.permits("src-icse-10-phy-2024", hashlib.sha256(PNG).hexdigest(), frozenset({"reference"})))

    def test_withdrawal_of_an_earlier_file_invalidates_the_whole_review(self):
        earlier = "src-cbse-10-sci-2024"
        later = "src-icse-10-phy-2024"
        for operation in ("seal", "eligibility"):
            with self.subTest(operation=operation):
                withdraw = False

                def read_rights(source_id, digest):
                    if withdraw and source_id == later:
                        r.set_rights(earlier, "withdrawn")
                    return reviewed_original(source_id, digest)

                r = registry(read_rights)
                r.set_rights(earlier, "approved")
                inbox = FounderInboxManifest(r, reviewed_seal)
                inbox.declare_file("a.pdf", PDF_MAGIC, earlier)
                inbox.declare_file("b.png", PNG, later)
                if operation == "eligibility":
                    inbox.seal(FOUNDER)
                withdraw = True
                with self.assertRaisesRegex(CurriculumError, "catalog changed"):
                    if operation == "seal":
                        inbox.seal(FOUNDER)
                    else:
                        inbox.validate_ingest_eligibility(frozenset({"ocr"}))
                if operation == "eligibility":
                    result = inbox.validate_ingest_eligibility(frozenset({"ocr"}))
                    self.assertFalse(result["readyForIngest"])
                    self.assertEqual(result["unapprovedSourceIds"], [earlier])

    def test_same_filename_across_editions_does_not_overwrite_an_original(self):
        r = registry()
        r.set_rights("src-cbse-10-sci-2024", "approved")
        inbox = FounderInboxManifest(r, reviewed_seal)
        first = inbox.declare_file("original.pdf", PDF_MAGIC, "src-icse-10-phy-2024")
        second = inbox.declare_file("original.pdf", PDF_MAGIC + b" edition two", "src-cbse-10-sci-2024")
        self.assertNotEqual(first["objectName"], second["objectName"])
        self.assertEqual(len(inbox.files()), 2)
        self.assertEqual(inbox.declare_file("original.pdf", PDF_MAGIC, first["sourceId"]), first)
        with self.assertRaisesRegex(CurriculumError, "different original bytes"):
            inbox.declare_file("original.pdf", b"replacement", first["sourceId"])
        self.assertEqual(first["objectName"], "curriculum/originals/sha256/" + first["sha256"][:2] + "/" + first["sha256"])
        seal = inbox.seal(FOUNDER)
        self.assertEqual(seal["fileCount"], 2)
        self.assertEqual(inbox.seal(FOUNDER), seal)

    def test_original_filename_is_a_display_name_and_never_an_object_path(self):
        inbox = FounderInboxManifest(registry())
        for name in ["", ".", "..", "nested/file.pdf", "nested\\file.pdf", "x\ny.pdf", "a" * 121]:
            with self.subTest(name=name), self.assertRaises(CurriculumError):
                inbox.declare_file(name, PDF_MAGIC, "src-icse-10-phy-2024")
        page = inbox.declare_file("পৃষ্ঠা.PNG", PNG, "src-icse-10-phy-2024")
        self.assertEqual(page["format"], "png")

    def test_declare_file_binds_to_approved_source(self):
        r = registry()
        inbox = FounderInboxManifest(r, reviewed_seal)
        entry = inbox.declare_file("cbse-10-sci.pdf", PDF_MAGIC, "src-icse-10-phy-2024")
        self.assertTrue(entry["sha256"])
        self.assertEqual(entry["sourceId"], "src-icse-10-phy-2024")

    def test_unapproved_source_file_refused(self):
        r = registry()
        inbox = FounderInboxManifest(r, reviewed_seal)
        with self.assertRaises(CurriculumError):
            inbox.declare_file("cbse.pdf", PDF_MAGIC, "src-cbse-10-sci-2024")  # pending

    def test_unknown_source_refused(self):
        r = registry()
        inbox = FounderInboxManifest(r, reviewed_seal)
        with self.assertRaises(CurriculumError):
            inbox.declare_file("f.pdf", PDF_MAGIC, "src-ghost")

    def test_empty_file_refused(self):
        r = registry()
        inbox = FounderInboxManifest(r, reviewed_seal)
        with self.assertRaises(CurriculumError):
            inbox.declare_file("empty.pdf", b"", "src-icse-10-phy-2024")

    def test_manifest_seal_is_founder_only(self):
        r = registry()
        inbox = FounderInboxManifest(r, reviewed_seal)
        inbox.declare_file("phy.pdf", PDF_MAGIC, "src-icse-10-phy-2024")
        with self.assertRaises(CurriculumError):
            inbox.seal({"uid": "x", "role": "user"})
        seal = inbox.seal(FOUNDER)
        self.assertEqual(seal["fileCount"], 1)

    def test_sealed_manifest_refuses_new_files(self):
        r = registry()
        inbox = FounderInboxManifest(r, reviewed_seal)
        inbox.declare_file("phy.pdf", PDF_MAGIC, "src-icse-10-phy-2024")
        inbox.seal(FOUNDER)
        with self.assertRaises(CurriculumError):
            inbox.declare_file("more.pdf", PNG, "src-icse-10-phy-2024")

    def test_founder_claim_needs_a_current_decision_for_the_exact_manifest(self):
        decision = {}
        inbox = FounderInboxManifest(registry(), lambda _: decision)
        inbox.declare_file("original.pdf", PDF_MAGIC, "src-icse-10-phy-2024")
        with self.assertRaises(CurriculumError):
            inbox.seal(FOUNDER)
        decision.update(reviewed_seal("0" * 64))
        with self.assertRaises(CurriculumError):
            inbox.seal(FOUNDER)
        decision.update(reviewed_seal(inbox.manifest_digest()))
        with self.assertRaises(CurriculumError):
            inbox.seal({**FOUNDER, "uid": "somebody-else"})
        inbox.seal(FOUNDER)
        decision["status"] = "withdrawn"
        with self.assertRaises(CurriculumError):
            inbox.validate_ingest_eligibility(frozenset({"reference"}))

    def test_ingest_eligibility_check(self):
        r = registry()
        inbox = FounderInboxManifest(r, reviewed_seal)
        inbox.declare_file("phy.pdf", PDF_MAGIC, "src-icse-10-phy-2024")
        inbox.seal(FOUNDER)
        check = inbox.validate_ingest_eligibility(frozenset({"ocr"}))
        self.assertTrue(check["readyForIngest"])
        self.assertTrue(check["allSourcesApproved"])

    def test_only_the_reviewed_edition_and_bytes_can_be_used_for_each_purpose(self):
        source_id = "src-icse-10-phy-2024"
        digest = hashlib.sha256(PDF_MAGIC).hexdigest()
        decision = reviewed_original(source_id, digest)
        r = registry(lambda *_: decision)
        for field in ("sourceId", "provider", "board", "bookId", "language", "edition", "version", "sha256", "license", "consentRef", "status",
                      "reviewerUid", "rightsRef", "signatureRef"):
            with self.subTest(field=field):
                value = decision.pop(field)
                self.assertFalse(r.permits(source_id, digest, frozenset({"reference"})))
                decision[field] = value
        for purpose in USES:
            with self.subTest(purpose=purpose):
                decision["permissions"] = {purpose: True}
                for requested in USES:
                    self.assertEqual(r.permits(source_id, digest, frozenset({requested})), requested == purpose)
        decision["permissions"] = {"reference": True, "ocr": "true"}
        self.assertFalse(r.permits(source_id, digest, frozenset({"reference", "ocr"})))
        self.assertFalse(r.permits(source_id, "0" * 64, frozenset({"reference"})))
        self.assertFalse(registry(None).permits(source_id, digest, frozenset({"reference"})))
        for bad in (frozenset(), frozenset({"any"}), "ocr"):
            with self.assertRaises(CurriculumError):
                r.permits(source_id, digest, bad)

    def test_sealed_manifest_rechecks_current_permissions_and_cannot_enable_the_v1_consumer(self):
        source_id = "src-icse-10-phy-2024"
        digest = hashlib.sha256(PDF_MAGIC).hexdigest()
        decision = reviewed_original(source_id, digest)
        inbox = FounderInboxManifest(registry(lambda *_: decision), reviewed_seal)
        inbox.declare_file("original.pdf", PDF_MAGIC, source_id)
        sealed = inbox.seal(FOUNDER)
        self.assertEqual(sealed["contract"], CURR_CONTRACT)
        self.assertNotEqual(sealed["contract"], "vmm-curriculum.v1")
        self.assertEqual(sealed["files"], inbox.files())
        self.assertEqual(sealed["sealedBy"], FOUNDER["uid"])
        self.assertFalse(inbox.validate_ingest_eligibility(frozenset({"embedding", "ocr"}))["readyForIngest"])
        decision["permissions"]["ocr"] = False
        self.assertFalse(inbox.validate_ingest_eligibility(frozenset({"ocr"}))["readyForIngest"])
        decision["permissions"]["reference"] = False
        with self.assertRaises(CurriculumError):
            inbox.seal(FOUNDER)


if __name__ == "__main__":
    unittest.main()
