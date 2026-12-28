import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Files loads the scoped Material 3 sheet after its existing Files styles', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const css = read('src/styles/files-google-material3.css');
  assert.ok(page.indexOf("import '@/styles/workspace-files.css';") >= 0);
  assert.ok(page.indexOf("import '@/styles/file-storage.css';") > page.indexOf("import '@/styles/workspace-files.css';"));
  assert.ok(page.indexOf("import '@/styles/files-google-material3.css';") > page.indexOf("import '@/styles/file-storage.css';"));
  assert.match(css, /--files-primary: #1a73e8/);
  assert.match(css, /--files-primary-strong: #0b57d0/);
  assert.match(css, /--files-surface-container: #f0f4f9/);
  assert.match(css, /--files-secondary-container: #c2e7ff/);
  assert.match(css, /--files-shape-xl: 28px/);
  assert.match(css, /body:has\(\.v-files-page\) :is\(\.files-dialog, \.files-action-menu, \.files-filter-menu\)/);
  assert.match(css, /\.v-files-page \.files-nav-item\[aria-current="page"\]/);
  assert.match(css, /\.v-files-page \.files-new-button/);
  assert.match(css, /\.v-files-page \.files-bulk-bar/);
  assert.match(css, /\.v-files-page \.files-view-toggle/);
  assert.match(css, /\.v-files-page \.files-list\[data-display="grid"\] \.files-row/);
  assert.match(css, /\.files-inspector \{/);
  assert.match(css, /\.files-viewer \{/);
});

test('Material 3 styling keeps dark, motion and accessibility contracts', () => {
  const css = read('src/styles/files-google-material3.css');
  assert.match(css, /@supports \(color: light-dark\(white, black\)\)/);
  assert.match(css, /--files-primary: light-dark\(#1a73e8, #a8c7fa\)/);
  assert.match(css, /@supports not \(color: light-dark\(white, black\)\)/);
  assert.match(css, /\.visionary-workspace\[data-dark="true"\] \.v-files-page/);
  assert.match(css, /\.v-files-page\.v-files-page \.files-viewer/);
  assert.doesNotMatch(css, /cubic-bezier\(/);
  assert.match(css, /var\(--ease-out-apple\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*outline: 2px solid Highlight/);
  assert.match(css, /@media \(min-width: 1100px\) \{\s*\.files-inspector \{ box-shadow: none; \}/);
});

test('Files renders its Drive workspace inside the shared shell without app-owned global chrome', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const layout = read('src/components/dashboard/ConnectedWorkspaceLayout.jsx');
  assert.match(layout, /<DashboardTopbar/);
  assert.match(layout, /<DashboardSidebar/);
  assert.match(layout, /<main id="main"/);
  assert.match(layout, /className="workspace-skip-link"/);
  assert.match(layout, /<Outlet/);
  assert.doesNotMatch(layout, /appRouteKey|standaloneApps|standaloneRoute|workspace-files-route|files-route-main/);
  assert.match(page, /<header className="files-topbar">/);
  assert.match(page, /t\('File'\)/);
  assert.match(page, /placeholder=\{t\('Search files and folders'\)\}/);
  assert.match(page, /<Search size=\{18\} \/>/);
  assert.match(page, /<SlidersHorizontal size=\{18\}/);
  assert.match(page, /aria-label=\{t\('Search options'\)\}/);
  assert.match(page, /aria-label=\{t\('Settings'\)\}/);
  assert.doesNotMatch(page, /VisionaryLogo|ProfileAvatar|files-app-rail/);
  assert.doesNotMatch(page, /t\('Apps'\)|t\('Account'\)|t\('Help'\)/);
  assert.doesNotMatch(page, /DashboardTopbar|DashboardSidebar/);
});

test('Files left rail follows Drive order, starts with New and omits unavailable or random entries', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const block = page.match(/const fileLocations = \[([\s\S]*?)\n\];/);
  assert.ok(block, 'fileLocations exists');
  const labels = [...block[1].matchAll(/\['(\w+)', '([^']+)'/g)].map(match => [match[1], match[2]]);
  assert.deepEqual(labels, [
    ['home', 'Home'], ['activity', 'Activity'], ['my', 'My files'], ['shared', 'Shared with me'],
    ['recent', 'Recent'], ['starred', 'Starred'], ['trash', 'Bin'], ['storage', 'Storage'],
  ]);
  const rail = page.slice(page.indexOf('<aside className="files-rail"'), page.indexOf('</aside>', page.indexOf('<aside className="files-rail"')));
  assert.ok(rail.indexOf('className="files-new-button"') >= 0, 'New button sits in the rail');
  assert.ok(rail.indexOf('className="files-new-button"') < rail.indexOf('fileLocations.map'), 'New is the first rail control');
  assert.match(rail, /\{t\(label\)\}/);
  assert.match(rail, /key === 'storage' && usage && !activeQuery\.isError && <small>\{t\('\{used\} used', \{ used: formatBytes\(usage\.usedBytes, locale\) \}\)\}<\/small>/);
  assert.doesNotMatch(rail, /FileFolderTree|files-storage|Keyboard shortcuts|Access requests|My Drive|>Trash</);
  assert.match(page, /\['activity', 'Activity', Activity\]/);
  assert.doesNotMatch(rail, /t\('Spam'\)|t\('Shared drives'\)|t\('Workspaces'\)/);
});

test('Files header, filters and sort mirror Drive labels and placement', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  assert.match(page, /<h1>\{blocked \? t\('File'\) : currentViewTitle\}<\/h1>/);
  assert.match(page, /blocked \? t\('File'\) : currentViewTitle/);
  assert.match(page, /view === 'home' \? t\('Home'\) : view === 'activity' \? t\('Activity'\) : view === 'my' \? t\('My files'\)/);
  assert.match(page, /t\('Bin'\)\);/);
  assert.match(page, /aria-label=\{t\('All locations'\)\}/);
  assert.match(page, /<div className="files-view-toggle" role="group" aria-label=\{t\('View'\)\}>/);
  assert.match(page, /aria-pressed=\{display === 'list'\} onClick=\{\(\) => updateParams\(\{ display: 'list' \}\)\}/);
  assert.match(page, /aria-pressed=\{display === 'grid'\} onClick=\{\(\) => updateParams\(\{ display: null \}\)\}/);
  assert.match(page, /className="files-icon-button files-info-button" aria-label=\{detailsOpen \? t\('Close details'\) : t\('Open details'\)\}/);
  assert.match(page, /<FilterMenu label=\{t\('Type'\)\} value=\{type\} options=\{typeOptions\} onChange=\{updateType\} t=\{t\} \/>/);
  assert.match(page, /<FilterMenu label=\{t\('People'\)\} value=\{owner\} options=\{ownerOptions\} onChange=\{updateOwner\} t=\{t\} \/>/);
  assert.match(page, /<span>\{t\('Modified'\)\}<\/span><ChevronDown size=\{14\} aria-hidden="true" \/>/);
  assert.match(page, /<FilterMenu label=\{t\('Source'\)\} value=\{sourceValue\} options=\{sourceLocations\.map\(\(\[key, label\]\) => \[key, label\]\)\} onChange=\{next => selectView\(next\)\} t=\{t\} neutral \/>/);
  assert.match(page, /function FilterMenu\(\{ label, value, options, onChange, t, neutral = false \}\)/);
  assert.match(page, /const active = !neutral && value !== options\[0\]\[0\];/);
  assert.match(page, /<div className="files-sort-row">/);
  assert.match(page, /className="files-sort-label">\{sortLabel\}<\/button>/);
  assert.match(page, /className="files-sort-direction"/);
  assert.match(page, /t\(view === 'trash' \? 'Date binned' : view === 'recent' \? 'Date opened' : 'Date modified'\)/);
  assert.match(page, /const display = params\.get\('display'\) === 'list' \? 'list' : 'grid';/);
  assert.match(page, /const sortParam = params\.get\('sort'\);/);
  assert.match(page, /const sort = sortParam === 'relevance' && !search \? 'updated' : sorts\.includes\(sortParam\) \? sortParam : 'updated';/);
  assert.doesNotMatch(page, /files-filter-toggle|files-select-all|files-active-filters|file-advanced-button|openAdvancedSearch|FileAdvancedSearch|Quick filters|Search operators|Try type:pdf/);
});

test('Files removes non-Google extras from the Drive surface', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  for (const removed of [
    'FileAppFinder', 'AppFinderSearch', 'AppFinderMatches', 'ImportAppWork', 'DeviceImport', 'deviceImportCopy',
    'FileMoveSuggestion', 'FileHomeStart', 'FileHomeContinuation', 'FileBatchSummary', 'FileBatchDetail',
    'FileAssignments', 'computerNote', 'Suggested folders', 'Suggested files', 'Not helpful', 'Suggestion dismissed',
    'HomeSections', 'educationHome', 'groupByOpen', 'recentGroups', 'openedPeriod', 'suggestionReason',
    'stageItem', 'pasteItem', "t('Paste')", "t('Cut')", 'Create in the original app', 'Hide this suggestion',
    'Hide from Shared with me', 'Manage versions', 'Copy restricted link', 'Move to trash', 'Moved to trash',
    'My Drive', 'Trash is empty', 'Visionary File', 'Files settings',
  ]) {
    assert.ok(!page.includes(removed), `Files no longer renders ${removed}`);
  }
  assert.doesNotMatch(page, /My Drive|Get answers from Drive/);
  assert.doesNotMatch(page, /t\('Move to trash'\)/);
  assert.doesNotMatch(page, /t\('Moved to trash'\)/);
  assert.doesNotMatch(page, /t\('Manage versions'\)/);
  assert.doesNotMatch(page, /t\('Copy restricted link'\)/);
  assert.doesNotMatch(page, /t\('Visionary File'\)/);
  assert.doesNotMatch(page, /t\('Files settings'\)/);
  assert.doesNotMatch(page, /useCommentPoints|AddPoint|CommentPoint|ImageWithPoints/);
  assert.doesNotMatch(page, /t\('Trash'\)/);
});

test('Files keeps the Google Drive New menu, kebab menu, details panel and share dialog copy', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  for (const piece of [
    "<FolderPlus size={16} aria-hidden=\"true\" />{t('New folder')}",
    "<UploadCloud size={16} aria-hidden=\"true\" />{t('Upload files')}",
    "<FolderInput size={16} aria-hidden=\"true\" />{t('Upload folder')}",
    "{t('Document')}", "{t('Spreadsheet')}", "{t('Presentation')}", "{t('Form')}",
    "<DropdownMenuSubTrigger className=\"files-action-subtrigger\">{t('More')}</DropdownMenuSubTrigger>",
    "{t('Note')}", "{t('Canvas')}", "{t('Project')}",
    "{t('Open')}", "{t('Preview')}", "{t('Download')}", "{t('Copy link')}", "{t('Rename')}", "{t('Share')}",
    "{t('Move to')}", "{t('Add shortcut')}",
    "{t(item.starred ? 'Remove from starred' : 'Mark as starred')}",
    "{t('Folder colour')}", "{t('Make a copy')}", "{t('Version history')}", "{t('Details')}", "{t('Move to bin')}", "{t('Restore')}", "{t('Delete forever')}",
    'className="files-inspector-empty"',
    "{t('Select an item to see the details')}",
    "<div className=\"files-inspector-tabs\" onKeyDown={tabKey} role=\"tablist\" aria-label={t('Details')}>",
    "aria-label={t('Close details')}",
    "<DialogTitle>{t('Share “{name}”', { name: dialog.item?.name || '' })}</DialogTitle>",
    "{t('Add people, groups and calendar events')}",
    "<h3>{t('General access')}</h3>",
    "t('Only people with access can open with the link')",
    "{t('Send')}",
    "{t('Empty bin')}",
    "{t('Review bin')}",
  ]) {
    assert.ok(page.includes(piece), `Files renders ${piece}`);
  }
  assert.match(page, /announce\(t\('Moved to bin'\)/);
  assert.match(page, /<DialogTitle>\{t\('Empty bin\?'\)\}<\/DialogTitle>/);
  assert.match(page, /onClose=\{\(\) => setDetailsOpen\(false\)\}/);
  assert.match(page, /const \[detailsOpen, setDetailsOpen\] = useState\(false\);/);
  assert.match(page, /!blocked && detailsOpen && <Inspector/);
  assert.match(page, /selectedId=\{selectedId\} title=\{currentViewTitle\}/);
  assert.match(page, /onClick=\{\(\) => setDetailsOpen\(value => !value\)\}/);
});

test('Files grid cards keep Drive composition with hover-only selection and honest placeholders', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const css = read('src/styles/files-google-material3.css');
  assert.match(page, /<span className="files-grid-folder-icon"><FileGlyph item=\{item\} size=\{22\} \/><\/span>/);
  assert.match(page, /<span className="files-card-head">/);
  assert.match(page, /<FileCover item=\{item\} client=\{client\} online=\{online\} \/>/);
  assert.match(css, /\.v-files-page \.files-row \.files-check \{ opacity: 0;/);
  assert.match(css, /\.v-files-page \.files-row:hover \.files-check/);
  assert.match(css, /\.v-files-page \.files-list\[data-display="grid"\] \.files-star \{ display: none; \}/);
  assert.match(css, /\.v-files-page \.files-list\[data-display="grid"\] \.files-row\[data-kind="folder"\] \.files-row-main/);
  assert.match(page, /className="files-card-cover files-card-cover-plain"/);
  assert.doesNotMatch(page, /preferences\.previewCards/);
});

test('Drive layout CSS owns the workspace grid, docked panel and responsive breakpoints', () => {
  const css = read('src/styles/files-google-material3.css');
  assert.doesNotMatch(css, /workspace-files-route|workspace-standalone-route|files-route-main|files-app-rail|--files-apprail-w/);
  assert.match(css, /grid-template-areas:\s*\n\s*"topbar topbar topbar"\s*\n\s*"rail header details"\s*\n\s*"rail canvas details";/);
  assert.match(css, /--files-rail-w: 256px/);
  assert.match(css, /--files-details-w: 320px/);
  assert.match(css, /--files-details-gap: 16px/);
  assert.match(css, /--files-rail-w: 232px/);
  assert.match(css, /--files-details-w: 340px/);
  assert.match(css, /:not\(\[data-details\]\) \{ --files-details-w: 0px; --files-details-gap: 0px; \}/);
  assert.match(css, /\.v-files-page \.files-topbar \{[\s\S]*?grid-area: topbar;/);
  assert.match(css, /\.v-files-page \.files-inspector \{[\s\S]*?grid-area: details;[\s\S]*?position: relative;/);
  assert.match(css, /\.v-files-page \.files-rail \{[\s\S]*?grid-area: rail;/);
  assert.match(css, /\.v-files-page \.files-canvas \{[\s\S]*?grid-area: canvas;/);
  assert.match(css, /@media \(max-width: 1359px\)/);
  assert.match(css, /@media \(max-width: 1023px\)/);
  assert.match(css, /\.v-files-page\[data-rail-open\] \.files-rail/);
  assert.match(css, /\.v-files-page:has\(\.files-inspector\) \.files-rail \{ display: block; \}/);
  assert.match(css, /\.v-files-page \.files-filter-row \.files-filter-chip/);
  assert.match(css, /\.v-files-page \.files-sort-direction/);
  assert.match(css, /\.v-files-page \.files-inspector-empty/);
});

test('new Files controls carry English, Hindi and Bengali copy', () => {
  const copy = { en: workspaceFilesCopy('en'), hi: workspaceFilesCopy('hi'), bn: workspaceFilesCopy('bn') };
  const keys = [
    'File', 'Search files and folders', 'Search options', 'Help', 'Settings', 'Apps', 'Account', 'Your profile', 'Sign out',
    'My files', 'Bin', 'Move to bin', 'Moved to bin', 'Mark as starred', 'Remove from starred', 'Folder colour',
    'Add shortcut', 'Select an item to see the details', 'Open details', 'Close details', 'Locations',
    'Type', 'People', 'Modified', 'Source', 'Date modified', 'Date binned', 'Version history', 'Version history for {name}',
    'Upload files', 'Upload folder', 'New folder', 'Document', 'Spreadsheet', 'Presentation', 'Form', 'More', 'Note', 'Canvas', 'Project',
    'Share “{name}”', 'Add people, groups and calendar events', 'Viewer', 'Commenter', 'Editor', 'Send',
    'General access', 'Only people with access can open with the link', 'Copy link', 'Empty bin', 'Empty bin?', 'Review bin', 'Bin is empty',
    'Files in bin still use storage.', 'Drop files here or use the “New” button', '{used} used', 'Calendar', 'Notes', 'Tasks',
  ];
  for (const key of keys) {
    assert.equal(copy.en(key), key);
    for (const locale of ['hi', 'bn']) {
      assert.notEqual(copy[locale](key), key, `${key} has ${locale} copy`);
    }
  }
});

test('Files end-to-end corrections: mobile panel, search clear, relevance reset, list markers and stacked trays', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const css = read('src/styles/files-google-material3.css');
  const access = read('src/components/dashboard/FileAccess.jsx');
  // Phones start on the file list; the full-screen Details sheet opens on demand.
  assert.match(page, /const compact = window\.matchMedia\('\(max-width: 1023px\)'\);/);
  assert.match(page, /if \(compact\.matches\) setDetailsOpen\(false\);/);
  assert.match(page, /compact\.addEventListener\('change', closeDock\);/);
  assert.match(page, /compact\.removeEventListener\('change', closeDock\);/);
  // Clearing the query also leaves relevance ordering behind.
  assert.match(page, /const sortParam = params\.get\('sort'\);/);
  assert.match(page, /sortParam === 'relevance' \|\| sort === 'relevance'\) \? \{ sort: null, direction: null \}/);
  assert.match(page, /function clearSearchInput\(\)/);
  assert.match(page, /files-search-clear" aria-label=\{t\('Clear search'\)\}/);
  // List rows keep one line; only review/shared markers render under the name.
  assert.doesNotMatch(page, /function itemSubtitle/);
  assert.match(page, /const subtitle = reviewing \? t\('Review requests'\) : \(!trashed && item\.shared \? t\('Shared'\) : binExpiry\);/);
  assert.match(page, /\{subtitle && <span className="files-row-sub"><em>\{subtitle\}<\/em><\/span>\}/);
  // Transfer cards stack instead of overlapping.
  assert.match(page, /<div className="files-float-panels">/);
  assert.match(css, /\.v-files-page \.files-float-panels \{/);
  assert.match(css, /\.v-files-page \.files-float-panels \.files-upload-panel \{[\s\S]*?position: static;/);
  // Chrome fixes verified in the browser pass.
  assert.match(css, /\.v-files-page \.files-topbar \.files-icon-button\.files-topbar-menu \{ display: none; \}/);
  assert.match(css, /\.v-files-page \.files-topbar \.files-icon-button\.files-topbar-menu \{ display: grid; \}/);
  assert.match(css, /\.v-files-page \.files-info-button\[aria-pressed="true"\] \{\s*background: var\(--files-secondary-container\);/);
  assert.match(css, /\.v-files-page \.files-new-button \{[\s\S]*?grid-area: auto;/);
  assert.match(css, /\.v-files-page \.files-list\[data-display="grid"\] \.files-row\[data-checked\] \.files-card-head \.files-glyph/);
  assert.match(css, /\.v-files-page \.files-nav \{ display: grid; grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(access, /t\(item\.shared \? 'Shared with me' : 'My files'\)/);
});

test('Files parity styling keeps Visionary naming without third-party branding', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const css = read('src/styles/files-google-material3.css');
  assert.doesNotMatch(page, /Google Drive|drive\.google\.com|Google Workspace logo|Google Docs|Google Sheets|Google Slides/i);
  assert.doesNotMatch(css, /drive\.google\.com|Google Drive|Google logo/i);
  assert.doesNotMatch(page, /Google Drive/i);
  assert.match(page, /t\('File'\)/);
  assert.match(page, /t\('Search files and folders'\)/);
  assert.doesNotMatch(page, /VisionaryLogo|ProfileAvatar|files-app-rail/);
});

test('Drive visual parity audit locks the measured 2186px layout tokens and card geometry', () => {
  const css = readFileSync(new URL('../src/styles/files-google-material3.css', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../src/pages/dashboard/WorkspaceFiles.jsx', import.meta.url), 'utf8');
  for (const rule of [
    /--files-rail-w: 256px;/,
    /--files-details-w: 320px;/,
    /--files-details-gap: 16px;/,
    /\.v-files-page \.files-topbar-search \{ flex: 1 1 834px; min-width: 0; max-width: 834px; margin-inline: 0; \}/,
    /\.v-files-page \.files-search-bar \{[\s\S]*?height: 48px;\s*[\s\S]*?background: var\(--files-surface-container-high\);/,
    /\.v-files-page \.files-new-button \{[\s\S]*?height: 56px;[\s\S]*?min-height: 56px;/,
    /\.v-files-page \.files-nav-item \{[\s\S]*?height: 32px;[\s\S]*?min-height: 32px;/,
    /\.v-files-page \.files-nav-item\[data-group-start\] \{ margin-top: 16px; \}/,
    /\.visionary-workspace \.v-page\.v-files-page > header\.files-header \{ padding: 20px 30px 0 20px; \}/,
    /\.v-files-page \.files-view-toggle \{[\s\S]*?height: 32px;[\s\S]*?border: 1px solid var\(--files-outline\);/,
    /\.v-files-page \.files-info-button \{[\s\S]*?width: 32px;\s*height: 32px;/,
    /\.v-files-page \.files-sort-direction \{[\s\S]*?width: 28px;\s*height: 28px;/,
    /grid-template-columns: repeat\(auto-fill, minmax\(210px, 1fr\)\);\s*gap: 16px;/,
    /aspect-ratio: 1 \/ 1;/,
    /\.v-files-page \.files-list\[data-display="grid"\] \.files-row\[data-kind="folder"\],[\s\S]*?height: 48px;/,
    /\.v-files-page \.files-list\[data-display="grid"\] \.files-card-head \{[\s\S]*?flex: 0 0 48px;\s*height: 48px;/,
    /\.v-files-page \.files-list\[data-display="grid"\] \.files-card-cover,\s*\.v-files-page \.files-list\[data-display="grid"\] \.files-card-cover-plain,\s*\.v-files-page \.files-list\[data-display="grid"\] \.files-card-cover\[data-visual\] \{[\s\S]*?margin: 0 8px 8px;\s*[\s\S]*?border-radius: 12px;/,
    /\.v-files-page \.files-inspector-head \{ align-items: center; min-height: 68px;/,
    /\.v-files-page \.files-inspector-tabs \{ height: 50px; min-height: 50px;/,
    /\.v-files-page \.files-inspector-tab\[aria-selected="true"\]::after \{[\s\S]*?width: 48px;\s*height: 3px;/,
    /\.v-files-page \.files-inspector-empty \{[\s\S]*?align-content: start;[\s\S]*?gap: 64px;/,
    /body:has\(\.v-files-page\) \[role="dialog"\]\.files-dialog \{\s*padding: 24px !important;[\s\S]*?border-radius: 28px !important;/,
    /:is\(\[role="menuitem"\], \[role="menuitemradio"\], \[role="menuitemcheckbox"\], \.files-action-subtrigger, \.files-filter-item\) \{\s*min-height: 40px;\s*height: 40px;/,
    /@media \(max-width: 1023px\) \{[\s\S]*?\.v-files-page \.files-rail,[\s\S]*?width: min\(280px, 86vw\);/,
    /@media \(max-width: 1023px\) \{[\s\S]*?\.v-files-page \.files-list\[data-display="grid"\] \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 12px; \}/,
  ]) assert.match(css, rule);
  assert.match(page, /MoreVertical size=\{18\}/);
  assert.doesNotMatch(page, /MoreHorizontal/);
  assert.match(page, /data-group-start=\{\['my', 'shared', 'bin'\]\.includes\(key\) \|\| undefined\}/);
  assert.match(page, /<span className="files-inspector-head-icon" aria-hidden="true">\{item \? <FileGlyph item=\{item\} size=\{18\} \/> : <FolderOpen size=\{18\} \/>\}<\/span>/);
  assert.match(page, /<strong dir="auto">\{item\?\.name \|\| title\}<\/strong>/);
  assert.match(page, /data-grid-section="folders"/);
  assert.match(page, /data-grid-section="files"/);
  assert.match(page, /const visibleItems = display === 'grid' \? \[\.\.\.items\.filter\(item => item\.kind === 'folder'\), \.\.\.items\.filter\(item => item\.kind !== 'folder'\)\] : items;/);
});
