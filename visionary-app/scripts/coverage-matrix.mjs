import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverageReport, validateCoverage, verifySchoolEvidence } from './lib/launch-coverage.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const flags = process.argv.slice(2);
const compare = flags.length === 2 && flags[0] === '--verify-product' && flags[1] && !flags[1].startsWith('-');
if (flags.length && !compare && !(flags.length === 1 && flags[0] === '--write')) {
  throw Error('Use no flags to check, --verify-product <visionary-app> to compare sources, or --write to regenerate the report.');
}
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const matrix = JSON.parse(read('integration/contracts/launch-coverage.v1.json'));
const checked = validateCoverage(matrix, read), report = coverageReport(matrix);
if (compare) {
  const { activeSetup, ...schoolEvidence } = verifySchoolEvidence(matrix, file => fs.readFileSync(path.resolve(flags[1], file), 'utf8'));
  Object.assign(checked, { activeSetup, schoolEvidence });
}
const file = path.join(root, 'docs/architecture/LAUNCH_COVERAGE_MATRIX.md');
if (flags.includes('--write')) fs.writeFileSync(file, report);
else if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== report) throw Error('Launch coverage report drift; review source and regenerate explicitly.');
console.log(JSON.stringify(checked));
