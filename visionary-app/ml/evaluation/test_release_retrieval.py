"""Check the release report without a service, provider, or private learner data."""
import copy
import unittest

import release_retrieval as audit


def release(medium="en"):
    source = dict(medium=medium, sha256="d" * 64)
    chapter = dict(id="c", topics=[dict(id="t1"), dict(id="t2")])
    subject = dict(id="math", source=source, books=[dict(id="b", chapters=[chapter])])
    return dict(id="r1", status="published", current=True, revision=2, medium=medium,
                subjects=[subject])


def measurement(medium="en"):
    return dict(release="r1", revision=2, subject="math", medium=medium,
                sha256="d" * 64, query="q1", gold=["b/c/t1"], ranked=["b/c/t2", "b/c/t1"])


class Coverage(unittest.TestCase):
    def test_matches_the_curriculum_reader_default_and_language_tags(self):
        snapshot = release("mai-IN")
        del snapshot["revision"]
        result, = audit.evaluate([snapshot], [dict(measurement("mai-IN"), revision=1)])
        self.assertEqual(result["queries"], 1)
        self.assertEqual(result["segmentation"]["required"], 0)
        for tag in ("en-x", "en-123456789"):
            with self.assertRaises(ValueError):
                audit.evaluate([release(tag)], [])

    def test_missing_observations_and_withdrawn_release(self):
        old = dict(release(), id="r0", current=False)
        revoked = dict(release(), id="r2", status="withdrawn")
        rows = audit.evaluate([release(), old, revoked], [])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["queries"], 0)
        self.assertIsNone(rows[0]["metrics"])
        self.assertEqual(audit.evaluate([old, revoked], []), [])

    def test_scores_misses_deduplication_and_multiple_queries(self):
        q = measurement()
        q["ranked"].insert(0, "b/c/t2")
        rows = audit.evaluate([release()], [q, dict(q, query="q2", ranked=[])])
        self.assertEqual(rows[0]["queries"], 2)
        scores = rows[0]["metrics"]
        self.assertEqual(scores["recallAt5"], .5)
        self.assertEqual(scores["mrr"], .25)
        self.assertAlmostEqual(scores["ndcg"], .31546487678572877)

    def test_keeps_editions_apart(self):
        later = dict(release(), id="r2", revision=3)
        first, second = audit.evaluate([later, release()], [measurement()])
        self.assertEqual((first["release"], first["queries"], second["queries"]), ("r1", 1, 0))

    def test_rejects_unmatched_or_invalid_observations(self):
        for change in (dict(revision=1), dict(revision=2.0), dict(sha256="e"*64), dict(medium="hi"),
                       dict(query=" "), dict(gold=[]), dict(ranked="b/c/t1"), dict(ranked=["x/c/t1"]),
                       dict(gold=["b/c/t3"]), dict(subject="physics"), dict(answer="private")):
            with self.subTest(change=change), self.assertRaises(ValueError):
                audit.evaluate([release()], [dict(measurement(), **change)])
        with self.assertRaises(ValueError):
            audit.evaluate([release()], [measurement(), measurement()])

    def test_rejects_ambiguous_or_incompatible_catalog(self):
        subject = release()["subjects"][0]
        for bad in ([release(), release()], [dict(release(), medium="bn")],
                    [dict(release(), current=1)], [dict(release(), revision=True)],
                    [dict(release(), subjects=[subject, copy.deepcopy(subject)])]):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                audit.evaluate(bad, [])

    def test_three_letter_hindi_and_bengali_require_segmentation_without_changing_medium(self):
        for medium, short, token in [("hin-IN", "hi-IN", "नमस्ते"), ("ben-BD", "bn-BD", "ভাষা")]:
            with self.subTest(medium=medium):
                edition = release(medium)
                record = measurement(medium)
                row, = audit.evaluate([edition], [record])
                self.assertEqual(row["segmentation"], dict(required=1, checked=0, matched=0))
                observed = dict(record, expectedTokens=[token], actualTokens=[token])
                row, = audit.evaluate([edition], [observed])
                self.assertEqual(row["segmentation"], dict(required=1, checked=1, matched=1))
                self.assertEqual(row["medium"], medium)
                with self.assertRaises(ValueError):
                    audit.evaluate([edition], [measurement(short)])

    def test_segmentation_compares_observed_tokens_and_does_not_echo_them(self):
        for language, words in [("hi", ["नमस्ते", "दुनिया"]), ("bn", ["আমার", "ভাষা"])]:
            record = measurement(language)
            expected = [dict(record, query="q2", expectedTokens=words, actualTokens=["".join(words)]),
                        dict(record, query="q3", expectedTokens=words, actualTokens=words)]
            row, = audit.evaluate([release(language)], [record, *expected])
            self.assertEqual(row["segmentation"], dict(required=3, checked=2, matched=1))
            self.assertNotIn(words[0], str(row))
            for invalid in (dict(expectedTokens=words), dict(expectedTokens=["abc"], actualTokens=["abc"]),
                            dict(expectedTokens=[], actualTokens=[])):
                with self.assertRaises(ValueError):
                    audit.evaluate([release(language)], [dict(record, **invalid)])


if __name__ == "__main__":
    unittest.main()
