import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workspaceGrants = [
  ['project-api/curriculum-grants.sql', 'PROJECT_ROLE'],
  ['reading-position-grants.sql', 'WORKSPACE_ROLE'],
  ...[
    'account-preferences', 'account-updates', 'career', 'classroom', 'consent', 'guardian-reports',
    'local-migration', 'organization', 'organization-analytics', 'organization-cohorts',
    'organization-curriculum', 'organization-notifications', 'organization-report-exports',
    'organization-seats', 'plan-deferrals', 'role-home', 'student-admission', 'workspace-settings', 'guide',
  ].map(directory => [directory + '/grants.sql', 'WORKSPACE_ROLE']),
  ...[
    'guardian-reports/view-grants.sql', 'organization/invitation-grants.sql',
    'guide/device-transfer-grants.sql', 'local-migration/study-grants.sql', 'local-migration/submission-history-grants.sql', 'local-migration/stage-grants.sql',
    'local-migration/curriculum-draft-grants.sql', 'local-migration/mentor-history-grants.sql',
  ].map(file => [file, 'WORKSPACE_ROLE']),
];
const projectGrants = [
  'project-api/grants.sql', 'project-api/continuity-grants.sql', 'project-source-editor/grants.sql',
  'build-worker/grants.sql', 'build-deployments/grants.sql', 'build-deployments/app-grants.sql',
  'project-api/upload-intent-grants.sql', 'project-api/upload-transfer-grants.sql', 'project-api/download-grants.sql',
].map(file => [file, 'PROJECT_ROLE']);

function identifier(name) {
  assert.ok(typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name), 'Unexpected identifier in grant receipt');
  return '"' + name + '"';
}

function privilege(value) {
  assert.ok(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'USAGE'].includes(value), 'Unexpected privilege in grant receipt');
  return value;
}

async function applyTemplates(tx, schema, role, templates) {
  for (const [file, recipient] of templates) {
    const source = await readFile(new URL('../../infrastructure/gcp/' + file, import.meta.url), 'utf8');
    const statements = source.replace(/^--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
    let applied = 0;
    for (const statement of statements) {
      const grant = /^((?:GRANT|REVOKE)\s+[\s\S]+?\s+(?:TO|FROM)\s+)([A-Z_]+(?:\s*,\s*[A-Z_]+)*)$/.exec(statement);
      assert.ok(grant, 'Unsupported SQL in ' + file);
      if (!grant[2].split(/\s*,\s*/).includes(recipient)) continue;
      const scope = grant[1].replace(/\bON SCHEMA product\b/g, 'ON SCHEMA ' + schema)
        .replace(/\bproduct\./g, schema + '.');
      await tx.$executeRawUnsafe(scope + role);
      applied++;
    }
    assert.ok(applied > 0, 'Missing runtime grants in ' + file);
  }
}

export async function provisionReleaseGrants(fixture, receipt) {
  const { admin, schema, runtimeRole, projectsRole } = fixture;
  assert.match(schema, /^data02_[a-f0-9]{32}$/);
  assert.match(runtimeRole, /^data02r_[a-f0-9]{32}$/);
  assert.match(projectsRole, /^data02p_[a-f0-9]{32}$/);
  assert.equal(receipt.event, 'visionary.staging.app-role-grants');
  assert.equal(receipt.readonly, true);

  const roles = new Map([
    ['visionary_staging_projects', identifier(projectsRole)],
    ['visionary_staging_runtime', identifier(runtimeRole)],
  ]);
  assert.deepEqual(receipt.roles.map(row => row.role).sort(), [...roles.keys()]);
  assert.ok(receipt.roles.every(row => row.schemaUsage === true && row.privileged === false));
  const localSchema = identifier(schema);
  const roleFor = label => {
    assert.ok(roles.has(label), 'Unexpected role in grant receipt');
    return roles.get(label);
  };
  await admin.$transaction(async tx => {
    for (const row of receipt.tables) {
      assert.ok(['S', 'r'].includes(row.kind), 'Unexpected relation kind in grant receipt');
      const object = row.kind === 'S' ? 'SEQUENCE' : 'TABLE';
      const rights = row.privileges.map(privilege).join(', ');
      await tx.$executeRawUnsafe('GRANT ' + rights + ' ON ' + object + ' '
        + localSchema + '.' + identifier(row.relation) + ' TO ' + roleFor(row.role));
    }
    for (const row of receipt.columns) {
      const columns = row.columns.map(identifier).join(', ');
      await tx.$executeRawUnsafe('GRANT ' + privilege(row.privilege) + ' (' + columns + ') ON '
        + localSchema + '.' + identifier(row.relation) + ' TO ' + roleFor(row.role));
    }
    await applyTemplates(tx, localSchema, roles.get('visionary_staging_runtime'), workspaceGrants);
    await applyTemplates(tx, localSchema, roles.get('visionary_staging_projects'), projectGrants);
  }, { timeout: 20_000 });
}
