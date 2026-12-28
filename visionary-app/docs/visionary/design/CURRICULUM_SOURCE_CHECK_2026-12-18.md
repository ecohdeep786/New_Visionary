# Curriculum source check · 18 December 2026

[Board coverage on 5197](http://student.localhost:5197/artifacts/premium-gate-0-20261218/board-coverage.html) · [Published selections](http://student.localhost:5197/artifacts/premium-gate-0-20261218/cloud.html) · [Learn review](./GATE_1_2_STUDENT_LEARN_2026-12-18.md)

## What the student can open

Staging has 138 verified combinations of board or programme, class and medium. These releases contain 1,000 subjects and 13,969 chapters or units. The published release count includes material reviewed separately from the December 10 archive. A folder, subject name or PDF link alone cannot determine a student's syllabus.

The submitted Drive folder was checked directly. All 54 board folders were enumerated, along with 119 class folders and 2,288 unique subject folders. All 2,288 board, class and subject paths matched the Cloud Storage archive exactly in both directions. All 11,459 files listed in its manifest passed SHA-256 verification. This was a structural comparison against Drive and a byte check of the Cloud Storage snapshot. Individual live Drive files were not downloaded and compared byte for byte.

Only 481 subject folders in that snapshot had chapter rows. The remaining 1,807 had no chapter rows. The board mappings use `IN-CA` for Cambridge and `WB-WBBSE` for WBBSE. The staging coverage check counted the board aliases once. Published subjects in other reviewed releases can exceed the source archive's own chapter coverage.

## Gaps in the source

- 31 boards or programmes have published material. This does not certify every class or medium for those boards.
- Ten have 279 subject folders and no archived chapter lists across those folders. They are AP-BIE, GJ-GSEB, IN-IB, JK-BOSE, KA-PUE, KL-HSE, MN-BOSEM, MN-COHSEM, WB-WBBME and WB-WBCROS.
- Thirteen have no class folders. The archive records the gaps for AP-OSS, BR-BBOSE, BR-BSMEB, CG-SOS, DL-DBSE, JH-JAC, KL-VHSE, MH-SOS, MP-SOS, OD-CHSE, RJ-RSOS, TG-TOSS and WB-TECH.
- All 451 entries in the PDF report refer to at least one confirmed Drive subject path. Of these, 422 URLs occur directly in the archived sources and the others were associated via their reported subject folders. 106 PDFs are published sources. 267 need an exact edition, course, medium or outline match. Another 71 recovered PDFs also need review. Seven are unsuitable or unavailable.
- Only three report entries refer to the ten boards with registrations alone. Kerala's linked document is an admissions prospectus. The West Bengal open school Urdu link is an archived examination paper. A fresh direct download of the Manipur document failed. The [board's available scheme of studies](https://www.bsem.nic.in/curriculum/IX-X.pdf) did not establish current chapter lists. The separate [revised syllabus](https://www.bsem.nic.in/downloads/RevisedCurriculumSyllabusClass9n10.pdf) identifies the 2020–21 school year. No historical syllabus was substituted.
- In the in-app browser the Uttarakhand entry showed verified English selections from classes 9 through 12. The student's own Home retained Physics with 14 chapters and the link to Electric Charges and Fields. Details for each entry are visible in the local engineering review. That review is separate from the student interface.

## Correction and reproducibility

The original report contained an incorrect character in the Drive folder link. A fresh Drive lookup confirmed the submitted link resolves to the boards folder. A byte-preserving replacement changed only `originalDrive`. A structural comparison confirmed equality of all other fields, including each PDF disposition. A new object was uploaded to the development curriculum bucket with a create-only precondition. Downloading it again confirmed its SHA-256. The original object remains intact. No database rows, policies, model settings or production services changed during this correction.

| Evidence | SHA-256 |
| --- | --- |
| Cloud Storage ZIP | `ad1679dbd675bcb0859a5859c6f40f3bfb4d911739cfec52f81abeeed724bebd` |
| MANIFEST.sha256 | `06dd862649484353afeff7b7ea7e2c3d04138584c7b30a742982799feb322093` |
| Original report | `2f25b3598ffbb7fbb4d9855208270ca46547eea661e8b1627ce118cf0de2db54` |
| Corrected report | `e0ce104c7164e628de5ce092bbde549c01c36218a54af781333c9047a7a60937` |

The report key is `curriculum/reports/20261218/<report SHA-256>/drive-pdf-reconciliation-status-updated-20261218.json`. The snapshot key is `drive-source/curriculum-library-2026-12-10/<manifest SHA-256>/curriculum-library-2026-12-10.zip`. The local review renders aggregate counts and available classes and media. It keeps private Drive identifiers and access credentials out of the page.
