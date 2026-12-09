import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { importCurriculumBundle } from './curriculum-import';
import { CurriculumBundleError } from '../src/learning/curriculum-bundle';
import { quoteIdentifier } from '../src/data/migration-identities';

const prisma = new PrismaClient();
const directory = join(__dirname, 'curriculum');
const apply = process.env.CURRICULUM_IMPORT_APPLY === 'true';
const target = process.env.CURRICULUM_IMPORT_TARGET || 'synthetic';
const reviewedBundle = process.env.CURRICULUM_REVIEWED_BUNDLE_PATH;

async function main() {
  if (apply && !['synthetic', 'development', 'staging'].includes(target)) {
    throw new Error('Curriculum import requires an explicit synthetic, development, or staging target.');
  }
  const files = reviewedBundle ? ['reviewed-release.json'] : readdirSync(directory).filter(name => name.endsWith('.json')).sort();
  if (!files.length) throw new Error('No verified curriculum bundles were found.');
  for (const name of files) {
    const path = reviewedBundle || join(directory, name);
    if (statSync(path).size > 5_000_000) throw new Error(`${name} exceeds the curriculum bundle size limit.`);
    const bytes = readFileSync(path);
    if (reviewedBundle && createHash('sha256').update(bytes).digest('hex') !== process.env.CURRICULUM_REVIEWED_BUNDLE_SHA256) {
      throw new Error('The reviewed curriculum bundle digest could not be confirmed.');
    }
    let bundle: unknown;
    try { bundle = JSON.parse(bytes.toString('utf8')); }
    catch { throw new Error(`${name} must contain valid JSON.`); }
    const result = await importCurriculumBundle(prisma, bundle, { dryRun: !apply }).catch(error => {
      if (error instanceof CurriculumBundleError) throw error;
      const code = error instanceof Prisma.PrismaClientKnownRequestError ? ` (${error.code})` : '';
      throw new Error(`Curriculum publication transaction failed${code}.`);
    });
    console.log(JSON.stringify({ file: name, target, dryRun: result.dryRun, manifestDigest: result.manifestDigest, counts: result.counts }));
  }
  const runtimeRole = process.env.CURRICULUM_RUNTIME_ROLE;
  const grantsPath = process.env.CURRICULUM_GRANTS_PATH;
  if (apply && runtimeRole && grantsPath) {
    const role = quoteIdentifier(runtimeRole);
    const template = readFileSync(grantsPath, 'utf8');
    const executable = template.replaceAll('PROJECT_ROLE', role);
    const withoutComments = executable.replace(/--.*$/gm, '');
    if (/\b(?:DELETE|DROP|TRUNCATE|ALTER)\b/i.test(withoutComments)) throw new Error('Curriculum runtime grants must remain non-destructive.');
    const statements = withoutComments.split(';').map(statement => statement.trim()).filter(Boolean);
    if (!statements.length) throw new Error('Curriculum runtime grants are empty.');
    for (const statement of statements) {
      if (!/^GRANT\s+(?:SELECT|INSERT|UPDATE)(?:\s*,\s*(?:SELECT|INSERT|UPDATE))*\s+ON\s+product\.[a-z_][a-z0-9_]*\s+TO\s+"[a-zA-Z_][a-zA-Z0-9_.@-]{0,62}"$/i.test(statement)) {
        throw new Error('Curriculum runtime grants must contain only bounded table GRANT statements.');
      }
      await prisma.$executeRawUnsafe(statement);
    }
    console.log(JSON.stringify({ target, runtimeGrants: 'applied', statements: statements.length }));
  }
}

main()
  .catch(error => { console.error(error instanceof Error ? error.message : 'Curriculum import failed.'); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
