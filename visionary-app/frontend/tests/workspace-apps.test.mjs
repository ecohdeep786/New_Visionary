import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import { workspaceAppsRows } from '../src/lib/workspaceAppsCopyData.js';
import { createWorkspaceAppsClient } from '../src/services/workspaceAppsClient.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const pages = [
  'WorkspaceDocuments', 'WorkspaceNotes', 'WorkspaceSheets', 'WorkspaceSlides', 'WorkspaceCalendar', 'WorkspaceTasks',
  'WorkspaceForms', 'WorkspaceCanvas', 'WorkspaceMessages', 'WorkspaceMeetings', 'WorkspaceProjects',
];

test('every Workspace app string has English, Hindi and Bengali copy with matching placeholders', () => {
  const untranslatedTokens = new Set(['CSV', 'JSON', 'SVG', 'my-project', 'name@example.com', 'name@example.com, colleague@example.com', 'name@example.com, reviewer@example.com']);
  const placeholders = value => [...String(value).matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
  const seen = new Set();
  for (const row of workspaceAppsRows) {
    const parts = row.split('|');
    assert.equal(parts.length, 3, `row is key|hi|bn: ${row.slice(0, 80)}`);
    const [key, hi, bn] = parts;
    assert.ok(key && hi && bn, `complete row for ${key}`);
    assert.equal(seen.has(key), false, `unique key ${key}`);
    seen.add(key);
    assert.equal(workspaceAppsCopy('en')(key), key);
    assert.deepEqual(placeholders(hi), placeholders(key), `Hindi placeholders for ${key}`);
    assert.deepEqual(placeholders(bn), placeholders(key), `Bengali placeholders for ${key}`);
    if (!untranslatedTokens.has(key)) {
      assert.notEqual(hi, key, `${key} is translated in Hindi`);
      assert.notEqual(bn, key, `${key} is translated in Bengali`);
    }
  }
  for (const dynamic of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Light', 'Dark', 'Warm', 'High', 'Medium', 'Low', 'None', 'Upcoming', 'Assigned to me', 'Saving…', 'Spam', 'Harassment', 'Unsafe content', 'Other', 'Saving failed']) {
    assert.ok(seen.has(dynamic) || workspaceAppsCopy('hi')(dynamic) !== dynamic, `${dynamic} has Hindi copy`);
    assert.ok(seen.has(dynamic) || workspaceAppsCopy('bn')(dynamic) !== dynamic, `${dynamic} has Bengali copy`);
  }
  const format = workspaceAppsCopy('en');
  assert.equal(format('CSV imported: {count} rows.', { count: 12 }), 'CSV imported: 12 rows.');
  assert.equal(format('Version {number}', { number: 3 }), 'Version 3');
  assert.equal(format('{done} of {total} milestones complete', { done: 1, total: 4 }), '1 of 4 milestones complete');
  assert.equal(format('Ask a question about the sources above…'), 'Ask a question about the sources above…');
  assert.ok(workspaceAppsCopy('hi')('Version {number}', { number: 4 }).includes('4'));
  assert.ok(workspaceAppsCopy('bn')('Version {number}', { number: 4 }).includes('4'));
  assert.equal(workspaceAppsCopy('fr')('Calendar'), 'Calendar');
});

test('all 12 approved Workspace apps have guarded routes and role policy while Research and Sites are removed', () => {
  const app = read('src/App.jsx');
  const navigation = read('src/lib/dashboardNavigation.js');
  const policy = read('src/services/organizationPolicy.js');
  const layout = read('src/components/dashboard/ConnectedWorkspaceLayout.jsx');
  const topbar = read('src/components/dashboard/DashboardTopbar.jsx');
  const registry = read('src/components/dashboard/WorkspaceAppLauncher.jsx');
  const meta = read('src/lib/routeMeta.js');
  assert.doesNotMatch(app, /<Route path="\/published\/:slug"/);
  assert.doesNotMatch(meta, /"\/published\/:slug"/);
  assert.doesNotMatch(app, /const WorkspaceResearch|const WorkspaceSites|const PublishedSite|path="research"|path="sites"|\/published\/:slug/);
  for (const section of pages) {
    const route = section.replace('Workspace', '').toLowerCase();
    assert.match(app, new RegExp(`const ${section} = page\\(import\\.meta\\.glob\\('/src/pages/dashboard/${section}\\.jsx'\\)\\)`));
    assert.match(app, new RegExp(`<Route path="${route}" element=\\{<${section} \\/>\\} \\/>`));
    assert.ok(navigation.includes(`'${route}'`), `${route} is accessible to every role`);
    assert.ok(policy.includes(`'${route}'`), `${route} is allowed in organization workspaces`);
    assert.ok(layout.includes(`|${route}|`), `${route} is part of directory semantics`);
    assert.ok(registry.includes(`/dashboard/${route}`) && topbar.includes('workspaceApps.filter(app => app.available)'), `${route} is searchable from the top bar`);
  }
  for (const removed of ['research', 'sites']) {
    assert.equal(navigation.includes(`'${removed}'`), false, `${removed} removed from navigation`);
    assert.equal(policy.includes(`'${removed}'`), false, `${removed} removed from organization policy`);
    assert.equal((topbar + registry).includes(`/dashboard/${removed}`), false, `${removed} removed from top bar`);
    assert.equal(layout.includes(`|${removed}|`), false, `${removed} removed from directory semantics`);
  }
  assert.match(policy, /const commonSections=\['ask','build','files','documents'/);
});

test('the launcher exposes all 12 approved apps and keeps unbuilt Reading hidden', () => {
  const launcher = read('src/components/dashboard/WorkspaceAppLauncher.jsx');
  const routes = {
    files: '/dashboard/files', documents: '/dashboard/documents', sheets: '/dashboard/sheets', slides: '/dashboard/slides',
    notes: '/dashboard/notes', calendar: '/dashboard/calendar', tasks: '/dashboard/tasks', forms: '/dashboard/forms',
    canvas: '/dashboard/canvas', messages: '/dashboard/messages', meetings: '/dashboard/meetings',
    projects: '/dashboard/projects',
  };
  for (const [key, route] of Object.entries(routes)) {
    assert.match(launcher, new RegExp(`key: '${key}'.*?to: '${route}'.*?available: true`));
  }
  assert.doesNotMatch(launcher, /key: 'research'|key: 'sites'|\/dashboard\/research|\/dashboard\/sites/);
  assert.equal((launcher.match(/available: true/g) || []).length, 12);
  assert.match(launcher, /key: 'books'.*?available: false/);
  assert.match(launcher, /workspaceAppsCopy\(locale\)/);
  assert.match(launcher, /workspaceApps\.filter\(app => app\.available\)/);
});

test('the app launcher uses the original Visionary icon family in a product-consistent HIG popover', () => {
  const launcher = read('src/components/dashboard/WorkspaceAppLauncher.jsx');
  const logos = read('src/components/dashboard/WorkspaceAppLogos.jsx');
  const css = read('src/styles/workspace-app-launcher.css');
  const files = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const filesCss = read('src/styles/workspace-files.css');
  const iconFiles = {
    files: 'visionary-files.svg', documents: 'visionary-docs.svg', sheets: 'visionary-sheets.svg', slides: 'visionary-slides.svg',
    notes: 'visionary-notes.svg', calendar: 'visionary-calendar.svg', tasks: 'visionary-tasks.svg', forms: 'visionary-forms.svg',
    canvas: 'visionary-canvas.svg', messages: 'visionary-messages.svg', meetings: 'visionary-meetings.svg', projects: 'visionary-projects.svg',
  };
  for (const [key, file] of Object.entries(iconFiles)) {
    assert.match(logos, new RegExp(`${key}: [a-zA-Z]+Logo,`), `${key} is mapped to its logo import`);
    assert.ok(logos.includes(`@/assets/workspace-apps/${file}`), `${key} imports ${file}`);
    const svg = read(`src/assets/workspace-apps/${file}`);
    const tile = key === 'documents' ? 'documents' : key;
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1024" height="1024" viewBox="0 0 128 128" role="img" aria-label="Visionary /, `${file} keeps the 1024px 128-viewBox icon format`);
    assert.match(svg, /<title>Visionary /, `${file} carries an accessible title`);
    assert.match(svg, new RegExp(`<linearGradient id="${tile}-tile"`), `${file} uses its own color tile gradient`);
    assert.equal((svg.match(/<linearGradient /g) || []).length, 1, `${file} uses one matte tile gradient`);
    assert.equal((svg.match(/<stop /g) || []).length, 3, `${file} keeps the three-stop Apple-family color ramp`);
    assert.match(svg, /<clipPath id="[^"]+-clip"><path d="M/, `${file} clips its glyph to the continuous squircle`);
    assert.doesNotMatch(svg, /#121317|#0071e3|rx="30"|#f5f5f7|fill-opacity|stroke-opacity|<filter|feGaussian/, `${file} keeps the clean Apple-family language without glass effects`);
  }
  assert.doesNotMatch(logos, /research|sites/i);
  assert.match(launcher, /import \{ WorkspaceAppLogo \} from '@\/components\/dashboard\/WorkspaceAppLogos'/);
  assert.match(launcher, /<WorkspaceAppLogo app=\{app\.key\} className="workspace-app-logo" \/>/);
  assert.match(launcher, /sideOffset=\{8\}/);
  assert.ok(launcher.includes('<Link to={destination(app)} state={state} aria-label={guide ? undefined : t(app.label)} aria-describedby={guide ? undefined : hint} className="workspace-app-link">'));
  assert.ok(launcher.includes("app.key === 'files' && validId(resumeId) ? app.to + '?item=' + resumeId : app.to"));
  assert.match(launcher, /resume\?\.scope === scope/);
  assert.doesNotMatch(launcher, /data-color=|from 'lucide-react'.*ClipboardList/);
  // Spacious app-library popover on the product's semantic surface: 23rem, 16px padding, 24px card radius, hairline border, sheet shadow and viewport-capped scroll.
  assert.match(css, /width: min\(23rem, calc\(100vw - 24px\)\);/);
  assert.match(css, /max-height: min\(var\(--radix-dropdown-menu-content-available-height, 80dvh\), calc\(100dvh - 24px\)\);/);
  assert.match(css, /padding: 16px;/);
  assert.match(css, /border: 1px solid var\(--v-border\);/);
  assert.match(css, /border-radius: 24px;/);
  assert.match(css, /background: var\(--v-surface\);/);
  assert.match(css, /box-shadow: 0 24px 64px -16px rgba\(0, 0, 0, \.26\), 0 2px 6px rgba\(0, 0, 0, \.06\);/);
  assert.match(css, /animation-duration: var\(--motion-duration-fast\);/);
  assert.doesNotMatch(css, /backdrop-filter/, 'The launcher must not use one-off glass blur.');
  // Balanced 3-column app grid, 52px flat logos, 15px labels and 44px+ tiles.
  assert.match(css, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  assert.match(css, /gap: 6px 4px;/);
  assert.match(css, /font-size: 1\.25rem;/);
  assert.match(css, /font-size: \.9375rem;/);
  assert.match(css, /width: 52px;\s+height: 52px;/);
  assert.match(css, /min-height: 96px;/);
  assert.match(css, /box-shadow: 0 0 0 1px color-mix\(in srgb, var\(--v-text\) 7%, transparent\);/);
  assert.match(css, /outline-offset: -3px;/);
  assert.match(css, /@media \(max-width: 400px\)[\s\S]*width: min\(22rem, calc\(100vw - 24px\)\)/);
  assert.match(css, /@media \(max-width: 400px\)[\s\S]*width: 48px;\s+height: 48px;/);
  assert.match(css, /@media \(max-width: 400px\)[\s\S]*min-height: 88px;/);
  assert.match(css, /@media \(max-width: 400px\)[\s\S]*font-size: \.8125rem;/);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*CanvasText/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(files, /<WorkspaceAppLogo app="documents" className="files-new-app-logo" \/>/);
  assert.match(filesCss, /\.files-action-menu \.files-new-app-logo \{[\s\S]*box-shadow: 0 0 0 1px color-mix\(in srgb, var\(--v-text\) 8%, transparent\);/);
});

test('Workspace app clients bind account, workspace and idempotent commands', () => {
  const client = read('src/services/workspaceAppsClient.js');
  assert.match(client, /createAuthTransport\(\{ basePath: '\/api' \}\)/);
  assert.match(client, /const uuid = /);
  assert.match(client, /const command = fields => \(\{ version: 1, commandId: crypto\.randomUUID\(\), \.\.\.fields \}\);/);
  assert.match(client, /const guard = \(\) => \{ if \(!workspaceId \|\| !getAccountId\(\)\)/);
  assert.match(client, /beforeSend: guard/);
  assert.match(client, /appCreate\(app, name, content = null, signal, parentId = null\)/);
  assert.match(client, /command\(\{ name, content, \.\.\.\(parentId \? \{ parentId \} : \{\}\) \}\)/);
  assert.match(client, /evaluateSheets\(sheets, signal\)/);
  assert.match(client, /publishForm\(id, published, signal\)/);
  assert.match(client, /submitForm\(id, answers, signal\)/);
  assert.doesNotMatch(client, /ResearchSource|researchSearch|researchAsk|researchExport|publishSite|unpublishSite|rollbackSite|sitePublications|createPublishedSitesClient/);
  assert.match(client, /calendarIcs\(params, signal\)/);
  assert.match(client, /createTaskList\(name, color, signal\)/);
  assert.match(client, /completeTask\(id, completed, signal\)/);
  assert.match(client, /createConversation\(\{ kind, title = '', memberEmails = \[\] \}, signal\)/);
  assert.match(client, /reportMessage\(messageId, reason, note = '', signal\)/);
  assert.match(client, /admitMeetingParticipant\(id, uid, signal\)/);
  assert.match(client, /endMeeting\(id, signal\)/);
  assert.match(client, /sendMeetingMessage\(id, body, signal\)/);
  assert.match(client, /setMeetingHand\(id, raised, signal\)/);
});

test('every native app is a real server-authoritative editor with sharing, history and comments', () => {
  for (const page of pages) {
    const source = read(`src/pages/dashboard/${page}.jsx`);
    assert.match(source, /workspaceAppsCopy/, `${page} uses translated copy`);
    assert.match(source, /createWorkspaceAppsClient/, `${page} uses the server API client`);
    assert.match(source, /@\/styles\/workspace-apps\.css/, `${page} uses the shared app design system`);
    if (['WorkspaceForms', 'WorkspaceCalendar', 'WorkspaceTasks', 'WorkspaceMessages', 'WorkspaceMeetings'].includes(page)) {
      assert.match(source, /useQuery/, `${page} loads server-authoritative domain data`);
    } else {
      assert.match(source, /useNativeItem|NativeAppLibrary/, `${page} uses the shared native library/editor query`);
    }
  }
  for (const page of ['WorkspaceDocuments', 'WorkspaceSheets', 'WorkspaceSlides', 'WorkspaceCanvas', 'WorkspaceProjects']) {
    const source = read(`src/pages/dashboard/${page}.jsx`);
    assert.match(source, /ResourceShareDialog/, `${page} exposes native sharing`);
  }
  for (const page of ['WorkspaceDocuments', 'WorkspaceSheets', 'WorkspaceSlides', 'WorkspaceCanvas', 'WorkspaceProjects']) {
    const source = read(`src/pages/dashboard/${page}.jsx`);
    assert.match(source, /VersionHistoryPanel/, `${page} exposes version history`);
  }
  for (const page of ['WorkspaceDocuments', 'WorkspaceSlides', 'WorkspaceCanvas']) {
    const source = read(`src/pages/dashboard/${page}.jsx`);
    assert.match(source, /CommentsPanel/, `${page} exposes comments`);
  }
  const notes = read('src/pages/dashboard/WorkspaceNotes.jsx');
  assert.match(notes, /client\.appCreate\('documents'/);
  assert.match(notes, /client\.renameItem\(id, title\)/);
  assert.match(notes, /client\.appList\('notes', \{ trash: 1 \}, signal\)/);
  assert.match(notes, /client\.trashItem\(/);
  assert.match(notes, /client\.restoreItem\(/);
  assert.match(notes, /client\.deleteItemForever\(/);
  assert.match(notes, /client\.emptyTrash\('notes'\)/);
  assert.match(notes, /CollaboratorDialog/);
  assert.match(notes, /VersionHistoryDialog/);
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  assert.match(forms, /visibleQuestions/);
  assert.match(forms, /branchTo/);
  assert.match(forms, /Score: \{score\}/);
  const meetings = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  assert.match(meetings, /Audio and video are unavailable/);
  assert.match(meetings, /Enter a code or nickname/);
  assert.match(meetings, /t\('Join now'\)/);
  assert.match(meetings, /Hand raise/);
});

test('Documents exposes tabs, page setup, building blocks, suggestions and present mode on the server contract', () => {
  const documents = read('src/pages/dashboard/WorkspaceDocuments.jsx');
  const format = read('src/lib/documentFormat.js');
  const shared = read('src/components/dashboard/WorkspaceAppsShared.jsx');
  const css = read('src/styles/workspace-apps.css');
  for (const token of ['doc-tabs-rail', 'doc-outline', 'data-pageless', 'doc-quick-start', 'doc-code-block', 'doc-chips-row', 'doc-bookmark-block', 'doc-signature-block', 'doc-insert-dialog', 'doc-present']) {
    assert.ok(css.includes(token) || documents.includes(token), `Documents exposes ${token}`);
  }
  for (const token of ['normalizeDocumentContent', 'documentToMarkdown', 'documentToHtml', 'parseImportedDocument', 'contentWithActiveBlocks']) {
    assert.match(format, new RegExp(`export (function|const) ${token}`), `${token} is implemented`);
  }
  assert.match(documents, /Save as reusable block/);
  assert.match(documents, /Typed sign-off only; this is not a legally binding eSignature service\./);
  assert.match(documents, /Suggesting: select a block, then add a suggested replacement in Comments\./);
  assert.match(documents, /Accept/);
  assert.match(documents, /onAcceptSuggestion/);
  assert.match(documents, /<FilesPickerDialog[\s\S]*?<DeviceImport app="documents"/);
  assert.match(documents, /filesClient\.content\(file\.id\)/);
  assert.match(shared, /apps-comment-filters/);
  assert.match(shared, /apps-comment-replies/);
  const backendContract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  for (const type of ['code', 'chips', 'bookmark', 'signature']) assert.ok(backendContract.includes(`'${type}'`), `backend validates ${type} document blocks`);
  assert.match(backendContract, /A document needs between 1 and 50 tabs/);
});

test('Sheets exposes range workflows, formatting, clipboard, filters, charts and formula help', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const format = read('src/lib/sheetFormat.js');
  const formula = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-sheet-formula.ts'), 'utf8');
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  for (const token of ['onGridKeyDown', 'copySelection', 'pasteSelection', 'formatSelection', 'sortActiveColumn', 'setFilterFromSelected', 'duplicateSheet', 'sheet-functions-dialog', 'sheet-formula-hints', 'sheet-error-help', 'sheet-filter-bar', 'pie', '<DeviceImport app="sheets"', 'filesClient.content(file.id)']) {
    assert.ok(sheets.includes(token) || format.includes(token), `Sheets exposes ${token}`);
  }
  for (const token of ['SUMIF', 'AVERAGEIF', 'COUNTIF', 'VLOOKUP', 'INDEX', 'MATCH', 'ROUNDUP', 'ROUNDDOWN', 'MEDIAN', 'PRODUCT', 'TRIM', 'LEFT', 'RIGHT', 'MID', 'VALUE', 'TODAY', 'NOW', 'DATE', 'COUNTBLANK']) {
    assert.ok(formula.includes(`'${token}'`), `formula engine implements ${token}`);
  }
  assert.match(contract, /Unsupported chart type/);
  assert.match(contract, /Check the worksheet filter/);
  assert.match(format, /export function formatCellValue/);
  assert.match(format, /export function parseClipboardTable/);
  assert.match(format, /export function sortSheetRows/);
});

test('Slides exposes hidden slides, presenter notes, element tools, backgrounds and undo safeguards', () => {
  const slides = read('src/pages/dashboard/WorkspaceSlides.jsx');
  const format = read('src/lib/slideFormat.js');
  const commands = read('src/lib/slideCommands.js');
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  for (const token of ['Skip slide', 'slide-present-notes', 'slide-bg-swatches', 'Apply to all slides', 'Upload from computer', 'Alt text', 'Chart type', 'Duplicate', 'normalizeSlideDeck']) {
    assert.ok(slides.includes(token) || format.includes(token) || commands.includes(token) || contract.includes(token), `Slides exposes ${token}`);
  }
  for (const token of ['presentStartIndex', 'stepPresentIndex', 'presentPosition', 'visibleSlideIndexes', 'duplicateElementData', 'shapeClipPath', 'parseChartElement']) {
    assert.match(format, new RegExp(`export function ${token}`), `${token} is implemented`);
  }
  assert.match(contract, /A deck needs between 1 and 120 slides/);
  assert.match(contract, /Unsupported slide chart type/);
  assert.match(contract, /Unsupported slide shape/);
  assert.match(slides, /setRedoStack\(stack => \[\.\.\.stack, current\]\)/);
});

test('Notes exposes reminders, linked notes, multi-attachments, export and stable editing', () => {
  const notes = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const format = read('src/lib/noteFormat.js');
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  for (const token of ['Remind me', 'Copy to Docs', 'Show checkboxes', 'Hide checkboxes', 'Label note', 'Edit labels', 'Select date and time', 'Add collaborator', 'note-list-items', 'note-format-bar', 'normalizeNote']) {
    assert.ok(notes.includes(token) || format.includes(token), `Notes exposes ${token}`);
  }
  for (const token of ['noteMarkdown', 'notePlainText', 'normalizeNote', 'noteWordCount', 'checklistProgress', 'toDateTimeLocal', 'fromDateTimeLocal']) {
    assert.match(format, new RegExp(`export function ${token}`), `${token} is implemented`);
  }
  assert.match(contract, /A note can have up to 20 attachments/);
  assert.match(contract, /Check the note reminder/);
  assert.match(contract, /Too many linked notes/);
});

test('Calendar exposes event colors, drag-to-move, duplicate and world clocks with migration-backed persistence', () => {
  const calendar = read('src/pages/dashboard/WorkspaceCalendar.jsx');
  const format = read('src/lib/calendarFormat.js');
  const service = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-calendar.service.ts'), 'utf8');
  const migration = readFileSync(join(root, '../backend/upstream/backend/prisma/migrations/20261221000095_calendar_flows/migration.sql'), 'utf8');
  for (const token of ['Create', 'Schedule', '4 days', 'My calendars', 'World clock', 'cal-world-zone', 'duplicateEvent', 'dropEventOnDay', 'startEventDrag', 'REMINDER_OPTIONS']) {
    assert.ok(calendar.includes(token) || format.includes(token), `Calendar exposes ${token}`);
  }
  for (const token of ['EVENT_COLORS', 'REMINDER_OPTIONS', 'addWorldZone', 'removeWorldZone', 'duplicatePayload', 'shiftIsoDays', 'eventMatchesSearch']) {
    assert.ok(format.includes(token), `${token} is implemented`);
  }
  assert.match(service, /normalizeEventColor/);
  assert.match(service, /COLOR:\$\{event\.color\}/);
  assert.match(migration, /ADD COLUMN "color" TEXT/);
  assert.match(read('src/services/workspaceAppsClient.js'), /if \(fields\.color != null && fields\.color !== ''\) payload\.color = fields\.color;/);
});

test('Tasks exposes quick add, stars/labels, board drag priorities and yearly recurrence', () => {
  const tasks = read('src/pages/dashboard/WorkspaceTasks.jsx');
  const format = read('src/lib/taskFormat.js');
  const service = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-tasks.service.ts'), 'utf8');
  const migration = readFileSync(join(root, '../backend/upstream/backend/prisma/migrations/20261221000096_task_flows/migration.sql'), 'utf8');
  const client = read('src/services/workspaceAppsClient.js');
  for (const token of ['Add a task', 'List options', 'Task options', 'Starred tasks', 'Create a new list', 'Rename list', 'Delete list', 'Delete all completed tasks', 'Print list', 'My order', 'Completed', 'yearly', 'starred']) {
    assert.ok(tasks.includes(token) || format.includes(token), `Tasks exposes ${token}`);
  }
  for (const token of ['sortTasks', 'relativeDueLabel', 'recurrenceUnitKey', 'taskCreateFields', 'taskUpdateFields', 'dateKeyLocal']) {
    assert.match(format, new RegExp(`export function ${token}`), `${token} is implemented`);
  }
  assert.match(service, /'starred'/);
  assert.match(service, /normalizeLabels/);
  assert.match(service, /'yearly'/);
  assert.match(migration, /ADD COLUMN "starred" BOOLEAN/);
  assert.match(migration, /ADD COLUMN "labels" JSONB/);
  assert.match(client, /if \(Array\.isArray\(fields\.labels\) && fields\.labels\.length\) payload\.labels = fields\.labels;/);
});

test('Workspace app clients omit optional fields at defaults for older backends', async () => {
  const calls = [];
  const client = createWorkspaceAppsClient({
    getAccountId: () => 'account-test', workspaceId: 'workspace-test',
    request: async (path, options) => { calls.push({ path, options }); return {}; },
  });
  await client.createTask({ listItemId: 'list-1', title: 'Minimal task' });
  const minimalTask = calls.at(-1).options.body;
  assert.equal(minimalTask.version, 1);
  assert.equal(minimalTask.listItemId, 'list-1');
  assert.equal('starred' in minimalTask, false);
  assert.equal('labels' in minimalTask, false);
  await client.createTask({ listItemId: 'list-1', title: 'Starred task', starred: true, labels: ['Work'] });
  const richTask = calls.at(-1).options.body;
  assert.equal(richTask.starred, true);
  assert.deepEqual(richTask.labels, ['Work']);
  await client.createEvent({ title: 'No colour', startsAt: '2026-12-23T10:00:00.000Z', endsAt: '2026-12-23T11:00:00.000Z' });
  assert.equal('color' in calls.at(-1).options.body, false);
  await client.createEvent({ title: 'Colour', startsAt: '2026-12-23T10:00:00.000Z', endsAt: '2026-12-23T11:00:00.000Z', color: '#039be5' });
  assert.equal(calls.at(-1).options.body.color, '#039be5');
});

test('Forms exposes rating and picture questions, welcome/confirmation screens, themes and summary bars on the server contract', () => {
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  const format = read('src/lib/formFormat.js');
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  const native = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-native.service.ts'), 'utf8');
  for (const token of ['forms-rating', 'forms-picture-choice', 'forms-welcome', 'forms-swatches', 'forms-style-toggle', 'forms-summary-bars', 'forms-picture-options', 'Rating scale', 'Picture choice']) {
    assert.ok(forms.includes(token) || format.includes(token), `Forms exposes ${token}`);
  }
  for (const token of ['createBlankForm', 'createFormQuestion', 'ratingValues', 'ratingScaleKey', 'ratingScaleFor', 'ensureOptionImages', 'withOptionImage', 'normalizeFormTheme', 'summaryCountRows', 'welcomeContent', 'confirmationContent']) {
    assert.match(format, new RegExp(`export function ${token}`), `${token} is implemented`);
  }
  assert.match(contract, /'short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'file_upload'/);
  assert.match(contract, /'star_rating', 'multiple_choice_grid', 'checkbox_grid'/);
  assert.match(contract, /Choose a rating on the scale\./);
  assert.match(contract, /q\.type === 'picture_choice'/);
  assert.match(contract, /Check the form theme color\./);
  assert.match(native, /\['multiple_choice', 'dropdown', 'checkboxes', 'picture_choice', 'rating', 'star_rating'/);
  assert.match(native, /\['number', 'rating', 'star_rating'\]/);
});

test('Canvas exposes inline editing, note grids, voting, connector labels/styles and fit on the server contract', () => {
  const canvas = read('src/pages/dashboard/WorkspaceCanvas.jsx');
  const format = read('src/lib/canvasFormat.js');
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  for (const token of ['canvas-node-editor', 'canvas-node-votes', 'canvas-vote-btn', 'canvas-edge-style', 'canvas-edge-label', 'canvas-grid-dialog', 'addNoteGrid', 'fitView', 'commitEditing', 'toggleVote', 'Brainstorm', 'Flowchart', 'Note grid']) {
    assert.ok(canvas.includes(token) || format.includes(token), `Canvas exposes ${token}`);
  }
  for (const token of ['blankBoard', 'createBoardNode', 'mindMapTemplate', 'brainstormTemplate', 'flowchartTemplate', 'noteGridNodes', 'noteGridStart', 'toggleNodeVote', 'voteCount', 'fitViewport']) {
    assert.match(format, new RegExp(`export function ${token}`), `${token} is implemented`);
  }
  assert.match(contract, /Check the board connector endpoints\./);
  assert.match(contract, /Check the connector style\./);
  assert.match(contract, /Check the board votes\./);
  assert.match(contract, /Check the board view\./);
});

test('Messages exposes stars, editable conversation details, threads and markup formatting on the server contract', () => {
  const messages = read('src/pages/dashboard/WorkspaceMessages.jsx');
  const format = read('src/lib/messageFormat.js');
  const service = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-messages.service.ts'), 'utf8');
  const controller = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.controller.ts'), 'utf8');
  const migration = readFileSync(join(root, '../backend/upstream/backend/prisma/migrations/20261221000097_message_flows/migration.sql'), 'utf8');
  const client = read('src/services/workspaceAppsClient.js');
  for (const token of ['messages-thread-panel', 'messages-thread-composer', 'messages-format-bar', 'messages-edit-dialog', 'saveConversation', 'sendThreadReply', 'applyFormat', 'MessageBody', 'restoreMenuFocus', 'Quote in reply', 'Select a conversation to view']) {
    assert.ok(messages.includes(token), `Messages exposes ${token}`);
  }
  for (const token of ['parseMessageMarkup', 'wrapMessageSelection', 'collectThread', 'threadReplyCount', 'sortConversations']) {
    assert.match(format, new RegExp(`export function ${token}`), `${token} is implemented`);
  }
  assert.match(service, /async updateConversation/);
  assert.match(service, /ORDER BY m\.pinned DESC, c\.updated_at DESC/);
  assert.match(service, /async pinnedMessages/);
  assert.match(service, /async forwardMessage/);
  assert.match(service, /MESSAGE_FEATURES/);
  assert.match(service, /conversation_owner_required/);
  assert.match(controller, /@Patch\('messages\/conversations\/:conversationId'\)/);
  assert.match(controller, /@Get\('messages\/starred'\)/);
  assert.match(controller, /@Post\('messages\/messages\/:messageId\/forward'\)/);
  assert.match(migration, /ADD COLUMN "description" TEXT/);
  assert.match(migration, /ADD COLUMN "starred" BOOLEAN/);
  assert.match(client, /updateConversation\(conversationId, fields, signal\)/);
  assert.match(client, /starMessage\(messageId, starred, signal\)/);
  assert.match(client, /forwardMessage\(messageId, conversationId, signal\)/);
});

test('Meetings adds honest room chat and raised hands on top of the blocked-media room', () => {
  const meetings = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const format = read('src/lib/meetingFormat.js');
  const service = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-meetings.service.ts'), 'utf8');
  const controller = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.controller.ts'), 'utf8');
  const migration = readFileSync(join(root, '../backend/upstream/backend/prisma/migrations/20261221000098_meeting_flows/migration.sql'), 'utf8');
  const client = read('src/services/workspaceAppsClient.js');
  for (const token of ['meeting-live-body', 'meeting-chat', 'meeting-chat-composer', 'meeting-hand-control', 'meeting-hand-badge', 'Chat', 'Hand raise', 'Lower hand', 'sendMeetingMessage', 'setMeetingHand', 'toggleHand']) {
    assert.ok(meetings.includes(token), `Meetings exposes ${token}`);
  }
  for (const token of ['meetingSelf', 'meetingPresence', 'canJoinMeeting', 'meetingChatView']) {
    assert.match(format, new RegExp(`export function ${token}`), `${token} is implemented`);
  }
  assert.match(service, /Audio and video transport is blocked/);
  assert.match(service, /sendChat\(actor/);
  assert.match(service, /setHand\(actor/);
  assert.match(service, /not_in_room/);
  assert.match(controller, /@Post\('meetings\/:meetingId\/messages'\)/);
  assert.match(controller, /@Post\('meetings\/:meetingId\/hand'\)/);
  assert.match(migration, /ADD COLUMN "hand_raised" BOOLEAN/);
  assert.match(migration, /CREATE TABLE "workspace_meeting_messages"/);
  assert.match(client, /sendMeetingMessage\(id, body, signal\)/);
  assert.match(client, /setMeetingHand\(id, raised, signal\)/);
});

test('Research and Sites apps are removed from the frontend and backend workspace surface', () => {
  for (const file of ['src/pages/dashboard/WorkspaceResearch.jsx', 'src/pages/dashboard/WorkspaceSites.jsx', 'src/pages/PublishedSite.jsx', 'src/lib/researchFormat.js', 'src/lib/siteFormat.js']) {
    assert.throws(() => read(file), `${file} was removed`);
  }
  const app = read('src/App.jsx');
  const files = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const shared = read('src/components/dashboard/WorkspaceAppsShared.jsx');
  const projects = read('src/pages/dashboard/WorkspaceProjects.jsx');
  const messages = read('src/pages/dashboard/WorkspaceMessages.jsx');
  const client = read('src/services/workspaceAppsClient.js');
  assert.doesNotMatch(app, /WorkspaceResearch|WorkspaceSites|PublishedSite|\/published\/:slug/);
  assert.doesNotMatch(files, /createNativeResource\('research'\)|createNativeResource\('sites'\)|New research notebook|New site|Research notebooks|<Globe|BookOpenCheck/);
  assert.doesNotMatch(projects, /site:|research:|'site'|'research'/);
  assert.doesNotMatch(messages, /site:|research:|'site'|'research'/);
  assert.doesNotMatch(client, /ResearchSource|publishSite|rollbackSite|createPublishedSitesClient/);
  assert.match(shared, /kinds = \['file'\]/);
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  const controller = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.controller.ts'), 'utf8');
  const native = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-native.service.ts'), 'utf8');
  assert.doesNotMatch(contract, /sites: 'site'|research: 'research'|app === 'sites'|app === 'research'/);
  assert.doesNotMatch(controller, /addResearchSource|researchSearch|researchAsk|researchExport|publishSite|rollbackSite|WorkspaceSitesService|published-sites/);
  assert.doesNotMatch(native, /addResearchSource|researchSearch|researchAsk|researchExport/);
  const module = readFileSync(join(root, '../backend/upstream/backend/src/auth/firebase-product/firebase-product.module.ts'), 'utf8');
  assert.doesNotMatch(module, /WorkspaceSitesService|PublishedSitesController/);
  assert.throws(() => readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-sites.service.ts'), 'utf8'));
  assert.throws(() => readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/published-sites.controller.ts'), 'utf8'));
});

test('the Workspace top bar stays free of a visible search bar and keeps only the quiet keyboard page finder', () => {
  const topbar = read('src/components/dashboard/DashboardTopbar.jsx');
  const launcherCss = read('src/styles/workspace-app-launcher.css');
  assert.doesNotMatch(topbar, /className="workspace-search-open"/);
  assert.doesNotMatch(topbar, /workspace-search-open-label/);
  assert.doesNotMatch(topbar, /createWorkspaceFilesClient|createWorkspaceAppsClient/);
  assert.doesNotMatch(topbar, /workspace-search.*recent|workspace-search.*items|workspace-search.*tasks|workspace-search.*messages/);
  assert.doesNotMatch(launcherCss, /\.workspace-search-open/);
  assert.match(topbar, /shouldOpenWorkspaceSearch/);
  assert.match(topbar, /<WorkspaceAppLauncher/);
  assert.ok(topbar.includes('workspaceApps.filter(app => app.available).map('));
  assert.ok(topbar.includes('label: apps(app.label), to: app.to, detail: apps(app.description)'));
  assert.doesNotMatch(topbar, /Research|Sites|\/dashboard\/research|\/dashboard\/sites/);
});

test('new-app creation, native message attachments, task deep links and anonymous forms are integrated across apps', () => {
  const files = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const messages = read('src/pages/dashboard/WorkspaceMessages.jsx');
  const tasks = read('src/pages/dashboard/WorkspaceTasks.jsx');
  const forms = read('src/pages/dashboard/WorkspaceForms.jsx');
  assert.match(files, /const nativeSingular = /);
  assert.match(files, /createNativeResource\('canvas'\)/);
  assert.match(files, /createNativeResource\('projects'\)/);
  assert.doesNotMatch(files, /createNativeResource\('research'\)|createNativeResource\('sites'\)|New research notebook|New site/);
  assert.match(messages, /const nativeRoutes = /);
  assert.match(messages, /async function openAttachment\(message, attachment = messageAttachmentList\(message\)\[0\]/);
  assert.match(messages, /navigate\(route \+ '\?item=' \+ encodeURIComponent\(attachment\.id\)\)/);
  assert.match(messages, /kinds=\{\['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project'\]\}/);
  assert.match(messages, /Attach a file or Workspace item/);
  assert.match(tasks, /const deepTaskId = params\.get\('task'\)/);
  assert.match(tasks, /if \(deepTaskId\) setSelectedTaskId\(deepTaskId\)/);
  assert.match(forms, /row\.respondentEmail \|\| t\('Anonymous'\)/);
  const css = read('src/styles/workspace-apps.css');
  assert.match(css, /\.cal-month \.cal-event-chip span \{ display: none; \}/);
});

test('resource pickers support native Workspace items and no published-site route remains', () => {
  const shared = read('src/components/dashboard/WorkspaceAppsShared.jsx');
  const projects = read('src/pages/dashboard/WorkspaceProjects.jsx');
  const app = read('src/App.jsx');
  assert.doesNotMatch(app, /PublishedSite|\/published\/:slug/);
  assert.match(shared, /kinds = \['file'\]/);
  assert.match(shared, /const acceptsNative = kinds\.some\(kind => kind !== 'file'\)/);
  assert.match(shared, /type: acceptsNative \? 'all' : 'file'/);
  assert.match(projects, /kinds=\{\['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project'\]\}/);
  const css = read('src/styles/workspace-apps.css');
  assert.ok(css.includes('[data-role="student"]') && css.includes('[data-role="parent"]') && css.includes('[data-role="professional"]') && css.includes('[data-role="organization"]'));
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /forced-colors: active/);
  assert.match(css, /@media print/);
  assert.match(css, /@media \(max-width: 1180px\)/);
  assert.match(css, /@media \(max-width: 980px\)/);
  assert.match(css, /@media \(max-width: 767px\)/);
});
