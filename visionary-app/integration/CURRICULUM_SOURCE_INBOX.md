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

The private worker uses `createCurriculumIngestion` and `startFromOriginal` to submit a reviewed text original to the existing ingestion service. Its configured bucket and the verified SHA-256 determine the object name. Cloud Storage reads use the exact generation string and a generation precondition. The worker streams within the verified size, checks the digest and rechecks the current decision before committing a job. A resumed parser repeats the generation read. [Google Cloud Storage object reads](https://docs.cloud.google.com/storage/docs/json_api/v1/objects/get)

Use `PostgresIngestionStore` with `GcsIngestionArtifactStorage` for the durable worker. PostgreSQL commits attempts, event cursors and object references together. The private output bucket holds parsed, chunked, embedded and evaluated output under `curriculum/ingestion-output/`. Output reads pin a generation and verify SHA-256. A cancelled or superseded attempt can leave an unreferenced object; the worker deployment needs scoped retention for those objects.

Supply the qualified embedding adapter, private worker identity and current evidence from authenticated file, catalog, workspace and rights owners. The evidence reader must verify signatures, catalog provenance, use-specific rights and the workspace grant together. The worker checks those records against the signed v2 file list, founder, edition, digest and scanned generation each time the ingestion service checks admission. Only plain text and Markdown have an accepted parser. Scanned books still require approved OCR, reviewed page mapping and independent publication.

The shared synthetic envelope in `backend/tests/contracts/ingestion/registry-seal.fixture.json` is regenerated in the Python registry tests and consumed by the backend contract tests. Hosted intake still requires connected owners, durable worker infrastructure and an approved original.
