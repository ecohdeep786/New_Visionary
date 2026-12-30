"""Measure ranked topic IDs for a snapshot of a curriculum. Never grants publication."""
import argparse
import importlib.util
import json
import re
import sys
import unicodedata
from pathlib import Path
from statistics import fmean

SOURCE = Path(__file__).resolve().parents[1] / "upstream/eval/recall_eval.py"
spec = importlib.util.spec_from_file_location("visionary_recall_metrics", SOURCE)
metrics = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = metrics
spec.loader.exec_module(metrics)

KEYS = ("release", "revision", "subject", "medium", "sha256")
SCRIPTS = {"hi": "DEVANAGARI", "hin": "DEVANAGARI", "bn": "BENGALI", "ben": "BENGALI"}


def check(ok, message="Invalid curriculum or measurement"):
    if not ok:
        raise ValueError(message)


def label(value):
    check(isinstance(value, str) and re.fullmatch(r"[\w.-]+", value))
    return value


def catalog(releases):
    """Topic keys are local to one edition and subject, never global chunk IDs."""
    slices = {}
    seen = set()
    for edition in releases:
        check(type(edition["current"]) is bool)
        if not edition["current"] or edition["status"] != "published":
            continue
        name = label(edition["id"])
        revision = 1 if edition.get("revision") is None else edition["revision"]
        check(name not in seen and type(revision) is int and 0 < revision < 2**53)
        seen.add(name)
        subjects = set()
        check(edition["subjects"])
        for subject in edition["subjects"]:
            category = label(subject["id"])
            check(category not in subjects)
            subjects.add(category)
            source = subject["source"]
            language = label(source["medium"])
            check(language == edition["medium"] and len(language) <= 35
                  and re.fullmatch(r"[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*", language))
            check(re.fullmatch("[0-9a-f]{64}", source["sha256"]))
            topics = set()
            for book in subject["books"]:
                for chapter in book["chapters"]:
                    for topic in chapter["topics"]:
                        path = "/".join(label(node["id"]) for node in (book, chapter, topic))
                        check(path not in topics)
                        topics.add(path)
            slices[name, revision, category, language, source["sha256"]] = topics
    return slices


def segmentation(language, records):
    script = SCRIPTS.get(language.split("-")[0])
    matched = checked = 0
    for row in records:
        if not {"expectedTokens", "actualTokens"}.intersection(row):
            continue
        gold, actual = row.get("expectedTokens"), row.get("actualTokens")
        check(script and isinstance(gold, list) and gold and isinstance(actual, list))
        check(all(isinstance(t, str) and t.strip() for t in gold + actual))
        check(any(unicodedata.name(c, "").startswith(script + " LETTER") for t in gold for c in t))
        checked += 1
        matched += gold == actual
    return dict(required=len(records) if script else 0, checked=checked, matched=matched)


def evaluate(releases, measurements):
    slices = catalog(releases)
    groups = {key: {} for key in slices}
    for row in measurements:
        check(isinstance(row, dict) and set(row) - set(KEYS) - {"expectedTokens", "actualTokens"}
              == {"query", "ranked", "gold"})
        key = tuple(row.get(k) for k in KEYS)
        check(type(key[1]) is int and key in groups, "Unknown edition, subject, language or source")
        queries = groups[key]
        query = label(row["query"])
        check(query not in queries, "Duplicate query")
        check(row["gold"] and all(isinstance(row[k], list) and set(row[k]) <= slices[key]
                                   for k in ("gold", "ranked")), "Missing gold or out-of-scope topic")
        queries[query] = row

    result = []
    for key, queries in sorted(groups.items()):
        records = queries.values()
        pairs = [(r["ranked"], r["gold"]) for r in records]
        scores = None if not pairs else {
            "recallAt5": fmean(metrics.calculate_recall_at_k(r, g, 5) for r, g in pairs),
            "mrr": fmean(metrics.calculate_mrr(r, g) for r, g in pairs),
            "ndcg": fmean(metrics.calculate_ndcg(r, g) for r, g in pairs),
        }
        result.append(dict(zip(KEYS, key), topics=len(slices[key]), queries=len(pairs),
                           metrics=scores, segmentation=segmentation(key[3], records)))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Current curriculum manifest directory")
    parser.add_argument("--measurements", type=Path, help="JSON array of recorded rankings")
    args = parser.parse_args()
    try:
        files = sorted(args.directory.glob("*.json"))
        check(files, "No curriculum manifests")
        releases = []
        for file in files:
            snapshot = json.loads(file.read_text(encoding="utf-8-sig"))
            check(type(snapshot["schemaVersion"]) is int and snapshot["schemaVersion"] == 1)
            check(isinstance(snapshot["releases"], list))
            releases.extend(snapshot["releases"])
        rows = json.loads(args.measurements.read_text(encoding="utf-8-sig")) if args.measurements else []
        check(isinstance(rows, list))
        result = evaluate(releases, rows)
    except (OSError, ValueError, TypeError, KeyError):
        parser.error("Invalid curriculum snapshot or measurements. Check the schema and edition pins.")
    print(json.dumps(dict(contract=metrics.METRIC_CONTRACT, releaseApproval=False, slices=result), indent=2))


if __name__ == "__main__":
    main()
