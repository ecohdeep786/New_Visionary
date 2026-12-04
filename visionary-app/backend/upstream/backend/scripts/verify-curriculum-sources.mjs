import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* Read-only official-document verification. Source bytes are streamed into the
 * digest and discarded; they are never persisted or uploaded by this command. */
const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const product = resolve(backend, '../../..');
const require = createRequire(resolve(backend, 'package.json'));
const { normalizeCurriculumBundle } = require('./dist/src/learning/curriculum-bundle.js');
const names = ['cbse-secondary-2026-27.json', 'cisce-mathematics-2027.json'];
const output = resolve(product, 'integration/evidence/curriculum-source-review.json');
const write = process.argv.includes('--write');
const limitations = [
  'These releases contain only the named subjects and source-backed outline nodes; they are not complete CBSE or CISCE curricula.',
  'English is the official document language and release-selection medium. The documents do not establish exclusive instructional-medium applicability for schools.',
  'Outline pointNumber values and normalized titles are application-derived organization aids unless expressly matched to the cited section; they are not official assessment identifiers.',
  'No teaching concepts are published. Outline presence does not establish teaching coverage, mastery, enrollment, translation, or assessment applicability.',
  'The 2027 CISCE label is an examination edition, not a Class 9 academic-session label. Only the direct official PDF is checked, not a current CISCE index listing.',
  'CBSE Class 10 Science has inline notices and a Note for Teachers whose assessment applicability requires separate review; this verifier does not resolve that mapping.',
  'CBSE Class 10 Social Science map-work coverage is not represented, and chapters with empty topic arrays remain visibly incomplete.',
];
const releaseNotes = {
  'cbse-class9-2026-27-en-r2': ['Selected Mathematics, Science and Social Science outlines only.'],
  'cbse-class10-2026-27-en-r2': ['Selected Mathematics, Science and Social Science outlines only.', 'No year-end/formative assessment mapping is inferred by this check.'],
  'cisce-class9-2027-en-r2': ['Mathematics only.', 'ICSE Year 2027 is an examination edition.'],
  'cisce-class10-2027-en-r2': ['Mathematics only.', 'ICSE Year 2027 is an examination edition.'],
};

async function digestResponse(source) {
  const response = await fetch(source.officialUrl, {
    headers: { Accept: 'application/pdf' }, redirect: 'follow', signal: AbortSignal.timeout(45_000),
  });
  const hash = createHash('sha256');
  let byteCount = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      byteCount += chunk.length;
      if (byteCount > 64 * 1024 * 1024) {
        await response.body.cancel();
        throw new Error(`Source exceeds the 64 MiB verification budget: ${source.officialUrl}`);
      }
      hash.update(chunk);
    }
  }
  const actual = hash.digest('hex');
  return {
    officialUrl: source.officialUrl, finalUrl: response.url, status: response.status,
    contentType: response.headers.get('content-type'), byteCount,
    expectedSha256: source.sha256, actualSha256: actual,
    digestMatched: response.status === 200 && actual === source.sha256,
    pdfContentType: (response.headers.get('content-type') || '').toLowerCase().includes('application/pdf'),
  };
}

const releases = [], checks = [];
const totals = { releases: 0, subjects: 0, books: 0, chapters: 0, topics: 0, concepts: 0 };
for (const name of names) {
  const bundle = JSON.parse(await readFile(resolve(backend, 'prisma/curriculum', name), 'utf8'));
  const normalized = normalizeCurriculumBundle(bundle, new Date());
  for (const key of Object.keys(totals)) totals[key] += normalized.counts[key];
  for (const release of normalized.releases) {
    releases.push({
      id: release.id, board: release.board, classLevel: release.classLevel, academicYear: release.academicYear,
      medium: release.medium, manifestDigest: release.manifestDigest,
      subjects: release.subjects.map(subject => subject.name), notes: releaseNotes[release.id] || [],
    });
    const uniqueSources = new Map(release.subjects.map(subject => [subject.source.officialUrl, subject.source]));
    for (const source of uniqueSources.values()) {
      const check = await digestResponse(source);
      checks.push({ releaseId: release.id, provider: source.provider, ...check });
      console.log(`${check.digestMatched && check.pdfContentType ? 'PASS' : 'FAIL'} ${release.id} ${check.status} ${check.contentType} ${check.actualSha256}`);
    }
  }
}
const report = {
  schemaVersion: 1, generatedAt: new Date().toISOString(),
  method: 'Read-only HTTPS GET; streamed SHA-256; source bytes discarded; bundle schema and freshness validation.',
  scope: 'Official document identity and selected outline coverage only. Transcription, rights and publication approval remain separately gated.',
  limitations, totals, releases, checks,
  passed: totals.concepts === 0 && checks.every(check => check.status === 200 && check.digestMatched && check.pdfContentType),
};
if (write) {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Wrote ${output}`);
}
console.log(JSON.stringify({ passed: report.passed, totals, documents: checks.length, output: write ? output : null }, null, 2));
if (!report.passed) process.exitCode = 1;
