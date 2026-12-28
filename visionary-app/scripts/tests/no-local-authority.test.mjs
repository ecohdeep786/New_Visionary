import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url));
const sourceRoot = join(frontend, 'src');
const legacyRoot = join(frontend, 'legacy');
const require = createRequire(join(frontend, 'package.json'));
const ts = require('typescript');
const cache = 'services/continuityCache.ts';
const migration = 'services/localMigrationService.ts';
const isSource = file => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !file.endsWith('.d.ts');
const slash = path => path.split(sep).join('/');
const files = readdirSync(sourceRoot, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && isSource(entry.name))
  .map(entry => join(entry.parentPath, entry.name)).sort();
const program = ts.createProgram(files, { allowJs: true, jsx: ts.JsxEmit.Preserve, noResolve: true, noLib: true });
const symbols = program.getTypeChecker();
const workspaceRoute = /^(?:App\.jsx|(?:pages|components)\/dashboard\/.+\.[jt]sx?)$/;
const writes = new Set(['setItem', 'removeItem', 'clear']);
const cleanupKeys = new Map([
  ['removeConfirmedDeviceLessons', 'learningKey'],
  ['removeConfirmedDeviceProjects', ['projectEditorKey', 'workspaceKey']],
  ['removeConfirmedDeviceGuide', 'workspaceKey'],
  ['removeConfirmedDeviceClasswork', 'classworkKey'],
  ['removeConfirmedDeviceClassworkStudies', 'studyKey'],
  ['removeConfirmedTeacherReviews', 'reviewKey'],
  ['removeConfirmedPreparationDrafts', ['resourceEditorKey', 'workspaceKey']],
  ['removeConfirmedDeviceSeatRequests', 'seatKey'],
  ['removeConfirmedDevicePlanDeferrals', 'planDeferralKey'],
  ['removeConfirmedDeviceStages', ['stageHistoryKey', 'draftKey']],
  ['removeConfirmedMentorRecords', 'mentorKey'],
  ['removeConfirmedCurriculumDrafts', 'curriculumKey'],
  ['removeConfirmedCareerDirections', ['resourceEditorKey', 'workspaceKey']],
  ['removeConfirmedDeviceClassroomSubmissions', 'earlierSubmissionKey'],
]);

function property(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
}

function storage(node, seen = new Set()) {
  if (!node || seen.has(node)) return false;
  seen.add(node);
  if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) || ts.isAsExpression(node)) {
    return storage(node.expression, seen);
  }
  if (ts.isIdentifier(node)) {
    if (node.text === 'localStorage') return true;
    const declaration = symbols.getSymbolAtLocation(node)?.valueDeclaration;
    if (declaration && ts.isVariableDeclaration(declaration)) return storage(declaration.initializer, seen);
  }
  return property(node) === 'localStorage';
}

function authorityViolations(source, name) {
  const rows = [];
  const report = (node, message) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    rows.push(name + ':' + (line + 1) + ' ' + message);
  };
  function visit(node) {
    const method = property(node);
    if (method && storage(node.expression)) {
      const call = node.parent;
      let enclosing = call.parent;
      while (enclosing && !ts.isFunctionDeclaration(enclosing)) enclosing = enclosing.parent;
      const cleanupKey = cleanupKeys.get(enclosing?.name?.text);
      const verifiedCleanup = name === migration && (method === 'setItem' || method === 'removeItem') &&
        cleanupKey !== undefined && ts.isCallExpression(call) &&
        call.arguments[0] && ts.isIdentifier(call.arguments[0]) && [cleanupKey].flat().includes(call.arguments[0].text);
      if (writes.has(method) && name !== cache && !verifiedCleanup) report(node, 'localStorage.' + method + ' outside the read-through cache or confirmed transfer cleanup');
      // The migration reader and read-through cache own reads. Treating other
      // reads as violations also catches a legacy key hidden in a constant.
      if ((method === 'getItem' || method === 'key') && name !== migration && name !== cache) {
        report(node, 'localStorage.' + method + ' outside the migration reader or cache');
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return rows;
}

function localModule(from, specifier) {
  const base = specifier.startsWith('@/') ? join(sourceRoot, specifier.slice(2))
    : specifier.startsWith('.') ? resolve(from, '..', specifier) : undefined;
  if (!base) return undefined;
  return ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.js'].map(ext => base + ext)
    .find(candidate => isSource(candidate) && existsSync(candidate));
}

test('production source keeps browser storage inside the continuity and migration boundary', () => {
  const problems = files.flatMap(file => authorityViolations(program.getSourceFile(file), slash(relative(sourceRoot, file))));
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('workspace routes and components do not directly import local authority services', () => {
  const localServices = new Set(files.filter(file => {
    const name = slash(relative(sourceRoot, file));
    return /^(?:services|api)\//.test(name) && authorityViolations(program.getSourceFile(file), name).length;
  }));
  const problems = [];
  for (const file of files) {
    const name = slash(relative(sourceRoot, file));
    if (!workspaceRoute.test(name)) continue;
    const { importedFiles } = ts.preProcessFile(program.getSourceFile(file).text, true, true);
    for (const imported of importedFiles) {
      if (localServices.has(localModule(file, imported.fileName))) {
        problems.push(name + ' imports ' + imported.fileName);
      }
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('product source has no dependency on the legacy workspace prototype', () => {
  const problems = [];
  for (const file of files) {
    const name = slash(relative(sourceRoot, file));
    const { importedFiles } = ts.preProcessFile(program.getSourceFile(file).text, true, true);
    for (const imported of importedFiles) {
      const target = localModule(file, imported.fileName);
      if (target?.startsWith(legacyRoot + sep) || imported.fileName === '@/api/base44Client') {
        problems.push(name + ' imports ' + imported.fileName);
      }
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});
