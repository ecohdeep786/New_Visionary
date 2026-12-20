"""Build a personal-curriculum bundle from the pinned Cloud curriculum snapshot."""

import argparse
import csv
import hashlib
import io
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile


# IDs used by the student onboarding selector. The snapshot has outlines for
# these boards. Other authorities are still present in the coverage receipt.
AUTHORITIES = {
    "CBSE": ("CBSE", None),
    "CISCE": ("CISCE", None),
    "HP-BOSE": ("HP-BOSE", "Himachal Pradesh"),
    "OD-BSE": ("OD-BSE", "Odisha"),
    "WB-WBBSE": ("WBBSE", "West Bengal"),
    "WB-WBCHSE": ("WB-WBCHSE", "West Bengal"),
}
IDENTIFIER = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
CHECKSUM = re.compile(r"[a-f0-9]{64}")
# Several legacy PDF fonts in the snapshot were extracted as accented Latin
# glyphs and graphic symbols. These aren't readable chapter or topic titles.
BROKEN_TEXT = re.compile(r"[�¤ûòùðÀÿ‰ß§~^_\\\x00-\x1f]")
ODIA = re.compile(r"[\u0b01-\u0b63]")
# The Odisha PDFs mix legacy-encoded curricular subjects with readable
# language-course outlines. Science in Class 10 also has an Odia extraction.
ODISHA_LEGACY = {"hindi", "mathematics", "sanskrit", "science", "social-science"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


class Snapshot:
    def __init__(self, archive):
        self.archive = archive
        manifests = [name for name in archive.namelist()
                     if name.count("/") == 1 and name.endswith("/MANIFEST.sha256")]
        if len(manifests) != 1:
            raise ValueError("Expected exactly one root curriculum manifest")
        self.root = manifests[0].split("/")[0] + "/"
        self.hashes = {}
        for line in archive.read(manifests[0]).decode().splitlines():
            checksum, name = line.split("  ", 1)
            if name in self.hashes or not CHECKSUM.fullmatch(checksum):
                raise ValueError("Invalid or repeated manifest entry")
            self.hashes[name] = checksum

    def read(self, name):
        data = self.archive.read(self.root + name)
        if self.hashes.get(name) != digest(data):
            raise ValueError(f"Cloud archive checksum mismatch for {name}")
        return data

    def json(self, name):
        return json.loads(self.read(name))


def heading(value, limit):
    if not isinstance(value, str) or len(value) > limit or BROKEN_TEXT.search(value):
        return None
    value = " ".join(value.split()).strip(" .:–-")
    if len(value) < 3 or not any(letter.isalpha() for letter in value):
        return None
    if re.fullmatch(r"(?i)(?:(?:\d+|hrs?|marks?|unit|total|practical)\W*)+", value):
        return None
    return value


def make_subject(row, record, sources, outline, snapshot_date, position, medium):
    if len(outline) != int(row["chapterCount"]):
        raise ValueError(f"Chapter count differs from the Cloud index for {row['folder']}")
    # The current curriculum format has one official source per subject. Keep
    # the selected source's chapters together and report alternate source files.
    def chapter_title(item):
        title = heading(item["title"], 240)
        return title if title and (medium != "or" or ODIA.search(title)) else None

    source_counts = Counter(item["source"]["label"] for item in outline if chapter_title(item))
    if not source_counts:
        return None, "unreadable-extraction", 0
    label = source_counts.most_common(1)[0][0]
    source = next((item for item in sources if item["label"] == label), None)
    if (not source or not CHECKSUM.fullmatch(source.get("sha256", ""))
            or not source.get("url", "").startswith("https://")):
        return None, "source-document-unavailable", 0
    slug = record["subjectSlug"]
    chapters = []
    skipped = 0
    for i, item in enumerate(outline, 1):
        title = chapter_title(item)
        if not title or item["source"]["label"] != label:
            skipped += 1
            continue
        topics = {}
        for text in item.get("topics", []):
            topic = heading(text, 140)
            if topic and (medium != "or" or ODIA.search(topic)) and topic.casefold() != title.casefold():
                topics.setdefault(topic.casefold(), topic)
        pages = item["source"].get("pages", [])
        section = "Source PDF, p. " + ", ".join(map(str, pages)) if pages else None
        chapters.append({
            "id": f"{slug}-chapter-{i}",
            "title": title,
            "sourceSection": section,
            "sortOrder": i,
            "topics": [
                {"id": f"{slug}-chapter-{i}-topic-{j}", "title": topic,
                 "pointNumber": f"{i}.{j}", "sortOrder": j, "concepts": []}
                for j, topic in enumerate(topics.values(), 1)
            ],
        })
    offerings = [item for item in record["offerings"] if item.get("sourceDocLabel") == label]
    cycle = next((item["cycle"] for item in offerings if item.get("cycle")), None)
    edition = str(source.get("publishedYear") or cycle or snapshot_date)
    qualifier = " · edition needs confirmation" if source.get("caveat") else ""
    return {
        "id": slug,
        "name": row["subject"],
        "sortOrder": position,
        "source": {
            "provider": record["boardName"],
            "officialUrl": source["url"],
            "kind": "syllabus",
            "version": f"{edition[:105]} · Archive extraction, review pending{qualifier}",
            "verifiedOn": snapshot_date,
            "sha256": source["sha256"],
            "medium": medium,
        },
        "books": [{"id": f"{slug}-outline", "title": f"{row['subject']} syllabus outline",
                   "sortOrder": 1, "chapters": chapters}],
    }, None, skipped


def build(snapshot, reviewed_bundles):
    metadata = snapshot.json("index/boards.json")
    date = metadata["generatedAt"]
    rows = list(csv.DictReader(io.StringIO(snapshot.read("index/subjects.csv").decode("utf-8-sig"))))
    reviewed = {
        (release["board"], release["state"], release["classLevel"], release["medium"]): release
        for bundle in reviewed_bundles for release in bundle["releases"]
    }
    candidates = {}
    fingerprints = defaultdict(set)
    for row in rows:
        board_id, grade = row["boardId"], int(row["classLevel"])
        if row["status"] != "parsed-official-syllabus" or board_id not in AUTHORITIES:
            continue
        folder = row["folder"]
        record = snapshot.json(folder + "/subject.json")
        outline = snapshot.json(folder + "/chapters.json")
        slug = record["subjectSlug"]
        if (not IDENTIFIER.fullmatch(slug) or folder != f"boards/{board_id}/Class-{grade}/{slug}"
                or any(doc["boardId"] != board_id or doc["classLevel"] != grade
                       or doc["subject"] != row["subject"] for doc in (record, outline))):
            raise ValueError(f"Cloud index and outline disagree for {folder}")
        chapters = outline["chapters"]
        sources = snapshot.json(folder + "/sources.json")["sources"]
        key = (board_id, slug, tuple((c["source"]["label"], c["title"]) for c in chapters))
        fingerprints[key].add(grade)
        candidates[folder] = (record, chapters, sources, key)

    groups = defaultdict(list)
    outcomes = Counter()
    coverage = defaultdict(Counter)
    gaps = []
    skipped_chapters = 0
    for row in rows:
        board_id, grade = row["boardId"], int(row["classLevel"])
        counts = coverage[board_id]
        counts["catalogSubjects"] += 1
        candidate = candidates.get(row["folder"])
        if not candidate:
            outcome = row["status"]
        else:
            record, chapters, sources, key = candidate
            board, state = AUTHORITIES[board_id]
            odia_science = board_id == "OD-BSE" and grade == 10 and record["subjectSlug"] == "science"
            medium = "or" if odia_science else "en"
            scope = (board, state, f"Class {grade}", medium)
            approved = reviewed.get(scope)
            existing = next((s for s in approved["subjects"]
                             if s["name"].casefold() == row["subject"].casefold()), None) if approved else None
            if existing:
                outcome = "reviewed"
            elif board_id == "OD-BSE" and record["subjectSlug"] in ODISHA_LEGACY and not odia_science:
                outcome = "legacy-font-needs-decoding"
            elif len(fingerprints[key]) > 1:
                outcome = "identical-outline-across-classes"
            else:
                subject, gap, skipped = make_subject(
                    row, record, sources, chapters, date, len(groups[scope]) + 1, medium,
                )
                skipped_chapters += skipped
                outcome = gap or "archive-outline"
                if subject:
                    groups[scope].append(subject)
        counts[outcome] += 1
        outcomes[outcome] += 1
        if outcome not in {"archive-outline", "reviewed"}:
            gaps.append({
                "board": board_id,
                "classLevel": grade,
                "subject": row["subject"],
                "reason": row["gapReason"] or outcome,
            })

    releases = []
    for (board, state, class_level, medium), subjects in sorted(groups.items()):
        if not subjects:
            continue
        approved = reviewed.get((board, state, class_level, medium))
        existing = approved["subjects"] if approved else []
        first_new = max((s["sortOrder"] for s in existing), default=0)
        for offset, subject in enumerate(subjects, 1):
            subject["sortOrder"] = first_new + offset
        release_id = f"{board.lower()}-{class_level.lower().replace(' ', '')}-{date}-{medium}"
        # The English Odisha edition corrects a prior import that included
        # legacy-font artifacts. The existing loader keeps revisions immutable.
        revised_odisha = board == "OD-BSE" and medium == "en"
        if revised_odisha:
            release_id += "-r2"
        releases.append({
            "id": release_id,
            "kind": "school",
            "board": board,
            "state": state,
            "classLevel": class_level,
            "exam": None,
            "academicYear": approved["academicYear"] if approved else date,
            "revision": approved["revision"] + 1 if approved else 2 if revised_odisha else 1,
            "medium": medium,
            "status": "published",
            "current": True,
            "subjects": existing + subjects,
        })

    receipt = {
        "snapshot": date,
        "authorities": len(metadata["boards"]),
        "outcomes": outcomes,
        "skippedChaptersFromImportedSubjects": skipped_chapters,
        "byAuthority": {row["id"]: coverage[row["id"]] for row in metadata["boards"]},
        "gaps": gaps,
        "releases": [{k: r[k] for k in ("id", "board", "state", "classLevel", "medium")} |
                     {"subjects": len(r["subjects"])} for r in releases],
    }
    return {"schemaVersion": 1, "releases": releases}, receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--sha256", required=True, help="SHA-256 of the downloaded Cloud object")
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--coverage", type=Path, required=True)
    args = parser.parse_args()
    if digest(args.archive.read_bytes()) != args.sha256:
        raise SystemExit("Cloud archive SHA-256 mismatch")
    reviewed_dir = Path(__file__).resolve().parents[1] / "backend/upstream/backend/prisma/curriculum"
    reviewed = [json.loads(path.read_text(encoding="utf-8")) for path in sorted(reviewed_dir.glob("*.json"))]
    with ZipFile(args.archive) as archive:
        bundle, coverage = build(Snapshot(archive), reviewed)
    args.bundle.write_text(json.dumps(bundle, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    args.coverage.write_text(json.dumps(coverage, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"outcomes": coverage["outcomes"], "releases": len(coverage["releases"])}))


if __name__ == "__main__":
    main()
