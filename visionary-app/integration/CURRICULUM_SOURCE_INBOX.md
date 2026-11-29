# Curriculum source inbox

The KAN-208 registry prepares metadata for review before an original enters ingestion. The approved development prefix is `gs://visionary-product-dev-174851-curriculum-inbox/curriculum/`. The registry holds no source bytes across requests. The catalog owns source-version identity, the rights service owns current decisions, and Cloud Storage owns the immutable original.

## Discover an official source

`india_source_directory()` returns the jurisdiction inventory, its references, the authority named in each ministry directory row, and sampled publisher leads. The geography comes from the [Government of India's state and UT list](https://napccindia.moef.gov.in/). The board rows come from the [Department of School Education and Literacy's directory](https://www.dsel-education.gov.in/static/uploads/2025/12/e07a33b433b727c5925f0f106acabc17.pdf).

A national board has a null jurisdiction. A publisher has its own authority type. A jurisdiction with no board row in this directory has unknown local coverage. A listed name records what the ministry published. Confirm the current issuing authority, board, edition, medium and intended-use rights before admission. The two former Assam boards retain historical identifiers alongside their successor. [Assam State School Education Board](https://asseb.in/)

Each sampled URL identifies the kind of source, the verification status and the fields the publisher actually supplies. A syllabus is a different resource from a textbook. An indexed lead still requires direct verification. The public listing supplies no permission for any of the seven uses.

## Review and seal an original

1. Register the source with the catalog's provider, edition and version. Retain the official URL, source kind, last verification date and publisher order. Missing legacy provenance leaves the record available for research. Operational checks require a verification date within the previous calendar year.
2. Resolve the current rights decision from the authenticated owning service. It must bind the original SHA-256, catalog identity, language, board, license and consent reference. The reviewer UID, rights reference and reference to the verified signature travel with the decision. Each use has its own boolean grant. The default registry has no authority connection and denies all operations.
3. Declare the original under its source and display filename. The object name uses its SHA-256. The same filename can occur across editions. Changed bytes for a previously declared source and filename require a new original identity. An object-store writer must use a create-only generation precondition when uploading the approved bytes.
4. Inspect the files and `manifest_digest()`. The founder reviews that digest. The seal reader must resolve the current signed decision from the owning service using the digest, including the authenticated founder UID. Passing an asserted role alone fails.
5. The consumer must check the seal and the complete purpose set for its own operation at execution time. Reference permission allows declaring a file. An OCR and embedding job requests both purposes. A search or paid distribution surface requests its own applicable purposes. Publication, workspace grants and training have separate owners.

## Disposable manifest example

The executable example is `ml/vmm/tests/test_curriculum.py`. It operates on private fixture bytes. A sealed result contains `contract`, `manifestDigest`, `sealedAt`, `sealedBy`, `signatureRef`, `fileCount` and `files`. Each file contains the source ID, display filename, digest, content-addressed object name, size, declared format and declaration time. Filename format is descriptive metadata. The downstream scanner inspects the actual object.

The v2 envelope deliberately fails the old v1 ingestion adapter's contract check. KAN-209 needs to verify the v2 envelope and immutable object generation, recheck current purpose-specific decisions and use the canonical ingestion store before it processes content. The registry performs no storage writes, publication, OCR or training.
