"""VMM-18 (KAN-186) — shared-intelligence journey tests: commit across all
four surfaces, deterministic second-device resume, five-role sharing with
immediate revocation, and the deny paths. The journey anchors into the REAL
KAN-197 ScopedMemory."""
import unittest

from vmm.memory import MemoryError
from vmm.sharedintel import SHARE_ROLES, SURFACES, SharedIntelligenceError, SharedIntelligenceJourney

OWNER = {"uid": "uid-learner"}
OTHER = {"uid": "uid-stranger"}


def ref(kind: str, detail: str) -> dict:
    return {"kind": kind, "detail": detail, "pinned": "v1"}


class SharedIntelligenceTest(unittest.TestCase):
    def test_commit_across_all_four_surfaces_and_resume_on_a_second_device(self):
        journey = SharedIntelligenceJourney(OWNER)
        for surface in SURFACES:
            artifact = journey.commit(OWNER, surface, ref(surface, f"{surface} outcome"))
            self.assertEqual(artifact["surface"], surface)
        state = journey.resume_state()
        self.assertEqual(state["committed"], 4)
        self.assertEqual(state["perSurface"], {"learn": 1, "ask": 1, "practice": 1, "build": 1})
        # Second device rebuilds the SAME state deterministically.
        replay = SharedIntelligenceJourney(OWNER)
        for surface in SURFACES:
            replay.commit(OWNER, surface, ref(surface, f"{surface} outcome"))
        self.assertEqual(replay.resume_state(), state)

    def test_owner_reads_all_but_only_the_owner_can_commit(self):
        journey = SharedIntelligenceJourney(OWNER)
        journey.commit(OWNER, "learn", ref("loop", "check passed"))
        self.assertEqual(len(journey.read_as(OWNER, "student")), 1)
        with self.assertRaises(SharedIntelligenceError):
            journey.commit(OTHER, "learn", ref("loop", "hijack"))
        with self.assertRaises(SharedIntelligenceError):
            journey.commit(OWNER, "ghost-surface", ref("x", "y"))

    def test_role_alone_cannot_share_outcomes_with_anyone_in_that_role(self):
        journey = SharedIntelligenceJourney(OWNER)
        journey.commit(OWNER, "ask", ref("citation", "private question"))
        for role in SHARE_ROLES:
            with self.subTest(role=role), self.assertRaises(SharedIntelligenceError):
                journey.share_with(OWNER, role)
            with self.subTest(viewer=role), self.assertRaises(SharedIntelligenceError):
                journey.read_as(OTHER, role)

    def test_owner_reads_as_student_only(self):
        journey = SharedIntelligenceJourney(OWNER)
        for role in ("teacher", "unknown"):
            with self.subTest(role=role), self.assertRaises(SharedIntelligenceError):
                journey.read_as(OWNER, role)

    def test_role_sharing_grants_scoped_read_and_revocation_cuts_immediately(self):
        journey = SharedIntelligenceJourney(OWNER)
        journey.commit(OWNER, "build", ref("artifact", "revision 1"))
        with self.assertRaises(SharedIntelligenceError):
            journey.read_as({"uid": "uid-teacher"}, "teacher")  # not granted yet
        journey.share_with(OWNER, "teacher", "uid-teacher")
        granted = journey.read_as({"uid": "uid-teacher"}, "teacher")
        self.assertEqual(len(granted), 1)
        self.assertIn("refDigest", granted[0])
        self.assertNotIn("kind", granted[0])  # digest references only, no raw payload
        journey.share_with(OWNER, "company", "uid-company")
        self.assertEqual(len(journey.read_as({"uid": "uid-company"}, "company")), 1)
        journey.revoke(OWNER, "teacher", "uid-teacher")
        with self.assertRaises(SharedIntelligenceError):
            journey.read_as({"uid": "uid-teacher"}, "teacher")  # cut immediately
        self.assertEqual(len(journey.read_as({"uid": "uid-company"}, "company")), 1)

    def test_recipient_and_role_must_both_match_at_read_and_revocation(self):
        journey = SharedIntelligenceJourney(OWNER)
        artifact = journey.commit(OWNER, "practice", ref("attempt", "private"))
        teacher = {"uid": "uid-teacher"}
        journey.share_with(OWNER, "teacher", teacher["uid"])
        for viewer, role in ((OTHER, "teacher"), (teacher, "guardian"), ({}, "teacher"),
                             (dict(teacher, role="company"), "teacher")):
            with self.subTest(viewer=viewer, role=role), self.assertRaises(SharedIntelligenceError):
                journey.read_as(viewer, role)
        with self.assertRaises(SharedIntelligenceError):
            journey.revoke(OWNER, "teacher")
        with self.assertRaises(SharedIntelligenceError):
            journey.revoke(OWNER, "teacher", OTHER["uid"])
        with self.assertRaises(SharedIntelligenceError):
            journey.revoke(OWNER, "guardian", teacher["uid"])
        self.assertEqual(journey.read_as(teacher, "teacher"), [artifact])

    def test_revoking_one_pair_keeps_other_recipients_and_roles(self):
        journey = SharedIntelligenceJourney(OWNER)
        artifact = journey.commit(OWNER, "build", ref("project", "one"))
        first, second = {"uid": "t1"}, {"uid": "t2"}
        journey.share_with(OWNER, "teacher", first["uid"])
        journey.share_with(OWNER, "teacher", second["uid"])
        journey.share_with(OWNER, "guardian", first["uid"])
        with self.assertRaises(SharedIntelligenceError):
            journey.revoke(second, "teacher", first["uid"])
        self.assertEqual(journey.read_as(first, "teacher"), [artifact])
        journey.revoke(OWNER, "teacher", first["uid"])
        with self.assertRaises(SharedIntelligenceError):
            journey.read_as(first, "teacher")
        self.assertEqual(journey.read_as(second, "teacher"), [artifact])
        self.assertEqual(journey.read_as(first, "guardian"), [artifact])

    def test_grant_excludes_later_commits_until_owner_shares_again(self):
        journey = SharedIntelligenceJourney(OWNER)
        first = journey.commit(OWNER, "learn", ref("lesson", "one"))
        journey.share_with(OWNER, "professional", OTHER["uid"])
        second = journey.commit(OWNER, "build", ref("private", "two"))
        self.assertEqual(journey.read_as(OTHER, "professional"), [first])
        self.assertEqual(journey.read_as(OWNER, "student"), [first, second])
        journey.share_with(OWNER, "professional", OTHER["uid"])
        self.assertEqual(journey.read_as(OTHER, "professional"), [first, second])
        journey.revoke(OWNER, "professional", OTHER["uid"])
        journey.commit(OWNER, "practice", ref("private", "three"))
        with self.assertRaises(SharedIntelligenceError):
            journey.read_as(OTHER, "professional")

    def test_grant_on_empty_journey_cannot_expose_the_first_outcome(self):
        journey = SharedIntelligenceJourney(OWNER)
        journey.share_with(OWNER, "company", OTHER["uid"])
        journey.commit(OWNER, "ask", ref("question", "private"))
        self.assertEqual(journey.read_as(OTHER, "company"), [])

    def test_no_empty_malformed_or_self_grants(self):
        journey = SharedIntelligenceJourney(OWNER)
        for uid in (None, "", " ", " padded", "end ", True, [], OWNER["uid"]):
            with self.subTest(uid=uid), self.assertRaises(SharedIntelligenceError):
                journey.share_with(OWNER, "teacher", uid)

    def test_role_rules_refuse(self):
        journey = SharedIntelligenceJourney(OWNER)
        with self.assertRaises(SharedIntelligenceError):
            journey.share_with(OWNER, "student", OTHER["uid"])  # the student IS the owner
        with self.assertRaises(SharedIntelligenceError):
            journey.share_with(OWNER, "ghost-role", OTHER["uid"])
        with self.assertRaises(SharedIntelligenceError):
            journey.share_with(OTHER, "guardian", "uid-guardian")
        with self.assertRaises(SharedIntelligenceError):
            journey.read_as({"uid": "uid-x"}, "student")  # a student viewer must be the owner
        with self.assertRaises(SharedIntelligenceError):
            journey.read_as({"uid": "uid-guardian"}, "guardian")  # never granted
        with self.assertRaises(SharedIntelligenceError):
            journey.revoke(OTHER, "teacher", OTHER["uid"])  # non-owner revocation
        journey.share_with(OWNER, "guardian", "uid-guardian")
        with self.assertRaises(SharedIntelligenceError):
            journey.revoke(OWNER, "professional", "uid-guardian")  # no grant to revoke

    def test_every_commit_anchors_into_the_real_scoped_memory(self):
        journey = SharedIntelligenceJourney(OWNER)
        journey.commit(OWNER, "practice", ref("attempt", "correct with ocr provenance"))
        with self.assertRaises(MemoryError):
            # The memory anchor is the OWNER's: a stranger cannot remember into it.
            journey._memory.remember(OTHER, "injected", ["learn"], "external")


if __name__ == "__main__":
    unittest.main()
