"""BUILD-LAUNCH-03 (KAN-134) — publication contracts (synthetic)."""
import hashlib
import unittest

from vmm.publication import PublicationAuthority, PublicationError

OWNER = {"uid": "uid_builder", "role": "owner"}
CUSTODIAN = {"uid": "uid_custodian", "role": "custodian"}
STRANGER = {"uid": "uid_stranger", "role": "user"}

DIGEST = hashlib.sha256(b"artifact").hexdigest()
DIGEST_V2 = hashlib.sha256(b"v2").hexdigest()


class PublicationContracts(unittest.TestCase):
    def test_approved_digest_must_match_the_bytes_and_a_refusal_preserves_the_request(self):
        for changed in (b"Artifact", b"", "artifact", None):
            with self.subTest(changed=changed):
                pub = PublicationAuthority()
                pub.request_publication(OWNER, DIGEST, 1)
                pub.approve(CUSTODIAN, DIGEST, 1)
                with self.assertRaises(PublicationError):
                    pub.publish(OWNER, DIGEST, 1, changed)
                self.assertEqual(pub.publish(OWNER, DIGEST, 1, b"artifact")["artifactDigest"], DIGEST)

    def test_request_needs_an_identified_owner_and_a_sha256_digest(self):
        for uid in (None, "", "   ", " uid_builder", 42):
            with self.subTest(uid=uid), self.assertRaises(PublicationError):
                PublicationAuthority().request_publication({**OWNER, "uid": uid}, DIGEST, 1)
        with self.assertRaises(PublicationError):
            PublicationAuthority().request_publication(OWNER, "x" * 64, 1)

    def test_only_a_separate_identified_custodian_can_approve(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, 1)
        for uid in (None, "", "  ", OWNER["uid"], OWNER["uid"] + " "):
            with self.subTest(uid=uid), self.assertRaises(PublicationError):
                pub.approve({**CUSTODIAN, "uid": uid}, DIGEST, 1)
        with self.assertRaises(PublicationError):
            pub.publish(OWNER, DIGEST, 1, b"artifact")

    def test_another_owner_cannot_use_the_requesters_approval(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, 1)
        pub.approve(CUSTODIAN, DIGEST, 1)
        with self.assertRaises(PublicationError):
            pub.publish({"uid": "another", "role": "owner"}, DIGEST, 1, b"artifact")
        self.assertEqual(pub.publish(OWNER, DIGEST, 1, b"artifact")["publishedBy"], OWNER["uid"])

    def test_text_revisions_cannot_alias_integer_approval_keys(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, 1)
        with self.assertRaises(PublicationError):
            pub.approve(CUSTODIAN, DIGEST, "1")
        pub.approve(CUSTODIAN, DIGEST, 1)
        with self.assertRaises(PublicationError):
            pub.revoke_approval(CUSTODIAN, DIGEST, "1")
        with self.assertRaises(PublicationError):
            pub.publish(OWNER, DIGEST, "1", b"artifact")
        self.assertEqual(pub.publish(OWNER, DIGEST, 1, b"artifact")["revision"], 1)

    def test_owner_requests_custodian_approves_then_publishes(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, revision=1)
        pub.approve(CUSTODIAN, DIGEST, revision=1)
        published = pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")
        self.assertEqual(published["status"], "published")
        self.assertFalse(published["credentialValuesExposed"])

    def test_duplicate_publication_refused(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, revision=1)
        pub.approve(CUSTODIAN, DIGEST, revision=1)
        pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")
        with self.assertRaises(PublicationError):
            pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")

    def test_publication_without_approval_refused(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, revision=1)
        with self.assertRaises(PublicationError):
            pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")

    def test_publication_without_request_refused(self):
        pub = PublicationAuthority()
        with self.assertRaises(PublicationError):
            pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")

    def test_non_owner_cannot_request_or_publish(self):
        pub = PublicationAuthority()
        with self.assertRaises(PublicationError):
            pub.request_publication(STRANGER, DIGEST, revision=1)
        with self.assertRaises(PublicationError):
            pub.publish(STRANGER, DIGEST, revision=1, artifact_bytes=b"artifact")


class RevocationContracts(unittest.TestCase):
    def test_revocation_needs_an_identified_custodian(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, 1)
        pub.approve(CUSTODIAN, DIGEST, 1)
        with self.assertRaises(PublicationError):
            pub.revoke_approval({"role": "custodian"}, DIGEST, 1)
        self.assertEqual(pub.publish(OWNER, DIGEST, 1, b"artifact")["status"], "published")

    def test_revoked_approval_refuses_publication(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, revision=1)
        pub.approve(CUSTODIAN, DIGEST, revision=1)
        pub.revoke_approval(CUSTODIAN, DIGEST, revision=1)
        with self.assertRaises(PublicationError):
            pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")

    def test_revoked_after_publication_stops_serving(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, revision=1)
        pub.approve(CUSTODIAN, DIGEST, revision=1)
        pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")
        pub.revoke_approval(CUSTODIAN, DIGEST, revision=1)
        status = pub._published.get(f"{DIGEST}:1", {})
        self.assertEqual(status.get("status"), "revoked", "published artifact stops serving after revocation")

    def test_wrong_digest_or_revision_approval_refused(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, revision=1)
        with self.assertRaises(PublicationError):
            pub.approve(CUSTODIAN, "b" * 64, revision=1)  # wrong digest
        with self.assertRaises(PublicationError):
            pub.approve(CUSTODIAN, DIGEST, revision=2)  # wrong revision


class ConnectorContracts(unittest.TestCase):
    def test_connector_registration_and_reads_require_identified_actors(self):
        pub = PublicationAuthority()
        with self.assertRaises(PublicationError):
            pub.register_connector({"role": "owner"}, "samples", "storage", "vault:sample")
        receipt = pub.register_connector(OWNER, "samples", "storage", "vault:sample")
        self.assertNotIn(OWNER["uid"], repr(receipt))
        for actor in ({"role": "owner"}, {"role": "reviewer"}, {"role": "reviewer", "uid": " "}):
            with self.subTest(actor=actor), self.assertRaises(PublicationError):
                pub.connector_credential_ref(actor, "samples")
        reviewer = {"role": "reviewer", "uid": "uid_review"}
        self.assertEqual(pub.connector_credential_ref(reviewer, "samples"), "vault:sample")

    def test_another_owner_cannot_read_or_replace_a_connector(self):
        pub = PublicationAuthority()
        pub.register_connector(OWNER, "samples", "storage", "vault:sample")
        other = {"role": "owner", "uid": "another"}
        with self.assertRaises(PublicationError):
            pub.connector_credential_ref(other, "samples")
        with self.assertRaises(PublicationError):
            pub.register_connector(other, "samples", "api", "vault:other")
        self.assertEqual(pub.connector_credential_ref(OWNER, "samples"), "vault:sample")

    def test_request_rejects_a_foreign_connector_without_consuming_the_revision(self):
        pub = PublicationAuthority()
        other = {"role": "owner", "uid": "another"}
        pub.register_connector(OWNER, "samples", "storage", "vault:sample")
        pub.register_connector(other, "other", "api", "vault:other")
        with self.assertRaises(PublicationError):
            pub.request_publication(other, DIGEST, 1, ["other", "samples"])
        request = pub.request_publication(other, DIGEST, 1, ["other"])
        self.assertEqual(request["connectorRefs"], ["other"])
        self.assertNotIn("vault:", repr(request))

    def test_a_late_foreign_registration_cannot_satisfy_an_approved_request(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, 1, ["samples"])
        pub.approve(CUSTODIAN, DIGEST, 1)
        pub.register_connector({"role": "owner", "uid": "another"}, "samples", "storage", "vault:other")
        with self.assertRaises(PublicationError):
            pub.publish(OWNER, DIGEST, 1, b"artifact")

    def test_requested_connector_cannot_be_rebound_and_an_exact_retry_is_safe(self):
        pub = PublicationAuthority()
        original = pub.register_connector(OWNER, "samples", "storage", "vault:sample")
        pub.request_publication(OWNER, DIGEST, 1, ["samples"])
        with self.assertRaises(PublicationError):
            pub.register_connector(OWNER, "samples", "api", "vault:sample")
        pub.approve(CUSTODIAN, DIGEST, 1)
        with self.assertRaises(PublicationError):
            pub.register_connector(OWNER, "samples", "storage", "vault:changed")
        self.assertEqual(pub.register_connector(OWNER, "samples", "storage", "vault:sample"), original)
        published = pub.publish(OWNER, DIGEST, 1, b"artifact")
        self.assertEqual(published["connectorRefs"], ["samples"])
        self.assertNotIn("vault:", repr(published))

    def test_credential_refs_stay_private_never_values(self):
        pub = PublicationAuthority()
        pub.register_connector(OWNER, "conn-storage", "storage", "vault:secret/storage-key")
        ref = pub.connector_credential_ref(OWNER, "conn-storage")
        self.assertTrue(ref.startswith("vault:"), "credential is a REF, not a value")
        self.assertNotIn("secret/storage-key", ref.replace("vault:secret/storage-key", ""), "no raw credential value")

    def test_non_owner_cannot_read_credential_refs(self):
        pub = PublicationAuthority()
        pub.register_connector(OWNER, "conn-db", "database", "vault:secret/db-key")
        with self.assertRaises(PublicationError):
            pub.connector_credential_ref(STRANGER, "conn-db")

    def test_credential_must_be_a_vault_ref_never_a_value(self):
        pub = PublicationAuthority()
        with self.assertRaises(PublicationError):
            pub.register_connector(OWNER, "conn-x", "storage", "sk-live-1234567890")  # raw value, not a ref

    def test_publication_with_unregistered_connector_refused(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, revision=1, connector_refs=["conn-ghost"])
        pub.approve(CUSTODIAN, DIGEST, revision=1)
        with self.assertRaises(PublicationError):
            pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")

    def test_publication_with_registered_connectors(self):
        pub = PublicationAuthority()
        pub.register_connector(OWNER, "conn-storage", "storage", "vault:secret/storage-key")
        pub.request_publication(OWNER, DIGEST, revision=1, connector_refs=["conn-storage"])
        pub.approve(CUSTODIAN, DIGEST, revision=1)
        published = pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")
        self.assertEqual(published["connectorRefs"], ["conn-storage"])
        self.assertFalse(published["credentialValuesExposed"])


class RollbackContracts(unittest.TestCase):
    def test_rollback_requires_the_owner_of_the_published_target(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, 1)
        pub.approve(CUSTODIAN, DIGEST, 1)
        pub.publish(OWNER, DIGEST, 1, b"artifact")
        pub.request_publication(OWNER, DIGEST_V2, 2)
        pub.approve(CUSTODIAN, DIGEST_V2, 2)
        pub.publish(OWNER, DIGEST_V2, 2, b"v2")
        for actor in (STRANGER, CUSTODIAN, {"uid": "another", "role": "owner"}):
            with self.subTest(actor=actor), self.assertRaises(PublicationError):
                pub.rollback(actor, DIGEST, 2, 1)

    def test_rollback_to_earlier_published_revision(self):
        pub = PublicationAuthority()
        pub.request_publication(OWNER, DIGEST, revision=1)
        pub.approve(CUSTODIAN, DIGEST, revision=1)
        pub.publish(OWNER, DIGEST, revision=1, artifact_bytes=b"artifact")
        pub.request_publication(OWNER, DIGEST_V2, revision=2)
        pub.approve(CUSTODIAN, DIGEST_V2, revision=2)
        pub.publish(OWNER, DIGEST_V2, revision=2, artifact_bytes=b"v2")
        # Rollback uses the TARGET revision's own digest to find the published entry.
        receipt = pub.rollback(OWNER, DIGEST, from_revision=2, to_revision=1)
        self.assertEqual(receipt["rolledBackTo"], 1)
        self.assertFalse(receipt["userRecordsChanged"])
        with self.assertRaises(PublicationError):
            pub.rollback(OWNER, DIGEST, from_revision=1, to_revision=2)  # forward refused


if __name__ == "__main__":
    unittest.main()
