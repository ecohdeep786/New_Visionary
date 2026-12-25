import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { createStoredZip, crc32 } from '../src/lib/workspaceFilesZip.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Files and launcher labels have complete English, Hindi and Bengali copy', () => {
  const keys = [
    'Workspace apps', 'Open workspace apps', 'Open an app in this workspace', 'Files', 'Projects', 'Research',
    'Home', 'My files', 'Shared with me', 'Recent', 'Starred', 'Trash', 'New folder', 'Upload file',
    'Search files and folders', 'Loading files…', 'No files yet', 'This folder is empty.', 'Share', 'Rename',
    'Move to trash', 'Restore', 'Delete forever', 'Upload version', 'Open folder', 'Preview', 'View',
    '{used} of {limit} used', 'This file type is not supported yet.', 'That account is not available.',
    'Date', 'Any time', 'Today', 'Last 7 days', 'Last 30 days', 'This year', 'Owned by anyone', 'Owned by me', 'Owned by others',
    'Select {name}', 'Select all', 'Deselect all', 'Selected items', '{count} selected', 'Clear selection', 'Make a copy',
    'Copied to Files', 'Delete selected items?', 'Favorites updated', 'Items moved to trash', 'Items restored', 'Items deleted',
    'Some items could not be updated.', 'Link sharing', 'Create link', 'Share link', 'Copy link', 'Link copied', 'Link could not be copied.',
    'Link created', 'Link revoked', 'Revoke link', 'Remove link', 'Anyone with the link', 'Link access', 'Link expiry',
    'Never expires', 'Expired', 'Via link', 'Expires {date}', '1 day', '{days} days', 'Only signed-in Visionary accounts can open this link.',
    'Opening shared link…', 'Link opened', 'This link has expired or was turned off.',
    'Files settings', 'Start page', 'Density', 'Comfortable', 'Compact', 'Show preview cards', 'Help & feedback', 'Preferences saved',
    'Appearance', 'System', 'Light', 'Dark', 'Language', 'English', 'Hindi', 'Bengali', 'Search suggestions', 'Recent searches',
    'Quick filters', 'Spreadsheets', 'Canvases', 'Research notebooks', 'Shortcuts', 'PDFs', 'Images', 'Text files', 'Archives',
    'Filter by type', 'Filter by date', 'Filter by owner', 'From', 'To', 'Custom date range', 'Apply', 'Clear filters', 'Active filters',
    'Suggested folders', 'Suggested files', 'Yesterday', 'Earlier this week', 'Older', 'Not helpful', 'Suggestion dismissed',
    'Organize', 'Folder color', 'Default color', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'Gray',
    'Add shortcut', 'Add shortcut to {name}', 'Add shortcut here', 'Shortcut added', 'Suggested', 'All locations', 'Search folders',
    'Manage versions', 'Manage versions for {name}', 'Upload new version', 'Download version', 'Activity', 'Version {number}',
    'Preparing download', 'Zipping {done} of {total}', 'Download ready', 'Download failed', 'Empty bin', 'Delete all', 'Date binned',
    'Show file location', 'Undo', 'Manage storage plan', 'Storage limit is set by your workspace.', 'Largest files', 'Free up space',
    'Storage usage', 'Open preview', 'Close preview', 'Zoom in', 'Zoom out', 'Reset zoom', 'Comments', 'Add a comment…', 'Comment',
    'Posting…', 'Comment posted', 'No comments yet. Start the conversation.', 'Anyone with access can view comments.', 'Collaborator',
    'Keyboard shortcuts', 'Search shortcuts', 'Selection', 'Navigation', 'Actions', 'Move down', 'Move up', 'Select item',
    'Extend selection down', 'Extend selection up', 'Rename item', 'Show details', 'Show shortcuts', 'Close dialogs', 'Create shortcut',
    'Shortcut', 'Folder color for {name}', 'There are no versions yet.', 'Folder contents are empty.',
    'Drive', 'Get answers from Drive', 'Search options', 'Help', 'Settings', 'Apps', 'Account', 'Your profile', 'Sign out',
    'My Drive', 'Bin', 'Move to bin', 'Moved to bin', 'Mark as starred', 'Remove from starred', 'Folder colour',
    'Add shortcut to Drive', 'Select an item to see the details', 'Open details', 'Close details', 'Locations',
    'People', 'Source', 'Upload folder', 'Document', 'Spreadsheet', 'Presentation', 'Form', 'More', 'Note', 'Project',
    'Share “{name}”', 'Add people, groups and calendar events', 'Viewer', 'Commenter', 'Editor', 'Send',
    'General access', 'Only people with access can open with the link', 'Empty bin?', 'Review bin', 'Bin is empty',
    'Files in bin still use storage.', 'Drop files here or use the “New” button', '{used} used',
    'Several files have this name. Choose a file and use Version history to update it.',
    'No one can restore this version. It skips Bin. Version {number} stays current.',
  ];
  for (const key of keys) {
    assert.equal(workspaceFilesCopy('en')(key), key);
    for (const locale of ['hi', 'bn']) {
      const translated = workspaceFilesCopy(locale)(key);
      assert.ok(translated.trim(), `${key} has ${locale} copy`);
      assert.notEqual(translated, key, `${key} is translated for ${locale}`);
    }
  }
  const format = workspaceFilesCopy('en');
  assert.match(format('Uploading {percent}%', { percent: 42 }), /42%/);
  assert.match(format('{used} of {limit} used', { used: '2 MB', limit: '500 MB' }), /2 MB of 500 MB used/);
  assert.match(format('{count} selected', { count: 3 }), /^3 selected$/);
  assert.match(format('{days} days', { days: 7 }), /^7 days$/);
  assert.match(format('Expires {date}', { date: '21 Dec' }), /^Expires 21 Dec$/);
  assert.match(format('Select {name}', { name: 'lab.txt' }), /^Select lab\.txt$/);
  const source = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const used = [...source.matchAll(/\bt\('([^']+)'/g)].map(match => match[1]);
  for (const key of new Set(used)) {
    for (const locale of ['hi', 'bn']) {
      const translated = workspaceFilesCopy(locale)(key);
      assert.ok(translated.trim(), `${key} has ${locale} copy`);
      assert.notEqual(translated, key, `${key} is translated for ${locale}`);
    }
  }
});

test('folder archive helper writes a standard stored ZIP with UTF-8 names and CRC32 checksums', async () => {
  assert.equal(crc32(new TextEncoder().encode('hello')), 0x3610a686);
  const zip = createStoredZip([
    { name: 'Physics Notes/', bytes: new Uint8Array(0), directory: true },
    { name: 'Physics Notes/notes.txt', bytes: new TextEncoder().encode('Electric field lines.\n') },
  ], new Date('2026-12-21T10:00:00Z'));
  const bytes = new Uint8Array(await zip.arrayBuffer());
  assert.equal(zip.type, 'application/zip');
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const decoded = new TextDecoder().decode(bytes);
  assert.match(decoded, /Physics Notes\/notes\.txt/);
  assert.equal(bytes[bytes.length - 22], 0x50);
  assert.equal(bytes[bytes.length - 21], 0x4b);
  assert.equal(bytes[bytes.length - 20], 0x05);
  assert.equal(bytes[bytes.length - 19], 0x06);
});

test('the app launcher sits after Invite/Join class and exposes every working in-product app', () => {
  const launcher = read('src/components/dashboard/WorkspaceAppLauncher.jsx');
  const topbar = read('src/components/dashboard/DashboardTopbar.jsx');
  for (const [key, route] of [
    ['files', '/dashboard/files'], ['documents', '/dashboard/documents'], ['sheets', '/dashboard/sheets'],
    ['slides', '/dashboard/slides'], ['notes', '/dashboard/notes'], ['calendar', '/dashboard/calendar'],
    ['tasks', '/dashboard/tasks'], ['forms', '/dashboard/forms'], ['canvas', '/dashboard/canvas'],
    ['messages', '/dashboard/messages'], ['meetings', '/dashboard/meetings'],
    ['projects', '/dashboard/projects'],
  ]) {
    assert.match(launcher, new RegExp(`key: '${key}'.*?to: '${route}'.*?available: true`), `${key} is available at ${route}`);
  }
  assert.doesNotMatch(launcher, /key: 'research'|key: 'sites'|\/dashboard\/research|\/dashboard\/sites/);
  assert.equal((launcher.match(/available: true/g) || []).length, 12);
  assert.match(launcher, /key: 'books'.*?available: false/, 'Reading stays hidden until its slice ships');
  assert.match(launcher, /workspaceApps\.filter\(app => app\.available\)/);
  assert.match(launcher, /<Grip size=\{20\}/);
  assert.ok(launcher.includes("t(current.label) + ' · ' + t('Open workspace apps')"));
  assert.match(launcher, /aria-current="page"/);
  assert.ok(topbar.indexOf('<WorkspaceInvite') < topbar.indexOf('<WorkspaceAppLauncher'));
  assert.ok(topbar.indexOf('<WorkspaceAppLauncher') < topbar.indexOf('<NotificationsBell'));
  assert.ok(topbar.includes('workspaceApps.filter(app => app.available).map('));
  assert.ok(topbar.includes('label: apps(app.label), to: app.to, detail: apps(app.description)'));
  assert.doesNotMatch(topbar, /Research|Sites|\/dashboard\/research|\/dashboard\/sites/);
});

test('Files and every Workspace app are guarded routes available to every signed-in role and keep the product shell', () => {
  const app = read('src/App.jsx');
  const navigation = read('src/lib/dashboardNavigation.js');
  const layout = read('src/components/dashboard/ConnectedWorkspaceLayout.jsx');
  const policy = read('src/services/organizationPolicy.js');
  assert.match(app, /const WorkspaceFiles = page\(import\.meta\.glob\('\/src\/pages\/dashboard\/WorkspaceFiles\.jsx'\)\)/);
  assert.match(app, /<Route path="files" element=\{<WorkspaceFiles \/>\} \/>/);
  for (const section of ['documents', 'notes', 'sheets', 'slides', 'calendar', 'tasks', 'forms', 'canvas', 'messages', 'meetings', 'projects']) {
    assert.match(app, new RegExp(`<Route path="${section}" element=\\{<Workspace${section[0].toUpperCase() + section.slice(1)} \\/>\\} \\/>`));
    assert.ok(navigation.includes(`'${section}'`), `${section} is guarded for every role`);
    assert.ok(policy.includes(`'${section}'`), `${section} is available in organization workspaces`);
    assert.ok(layout.includes(`|${section}|`), `${section} keeps directory semantics`);
  }
  assert.match(navigation, /'progress','subscription','files'/);
  assert.match(layout, /\|files\|documents\|notes\|sheets\|slides\|calendar\|tasks\|forms\|canvas\|messages\|meetings\|projects\|notifications\|connections/);
  assert.match(layout, /<DashboardTopbar/);
  assert.match(layout, /<DashboardSidebar/);
  assert.match(layout, /<main id="main"/);
  assert.match(layout, /className="workspace-skip-link"/);
  assert.match(layout, /<MobileWorkspaceNavigation/);
  assert.doesNotMatch(layout, /appRouteKey|standaloneApps|standaloneRoute|workspace-files-route|files-route-main/);
  assert.doesNotMatch(app, /WorkspaceResearch|WorkspaceSites|PublishedSite|path="research"|path="sites"/);
});

test('Files uses the server-authoritative client for upload, preview, share, link and version commands', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const client = read('src/services/workspaceFilesClient.js');
  const css = read('src/styles/workspace-files.css');
  assert.match(client, /createAuthTransport\(\{ basePath: '\/api' \}\)/);
  assert.match(client, /const uuid = /);
  assert.match(client, /crypto\.subtle\.digest\('SHA-256'/);
  assert.match(client, /parts\/' \+ offset/);
  assert.match(client, /\/complete/);
  assert.match(client, /readResponse: async response/);
  assert.match(client, /duplicate\(id, parentId = null, signal, expectedUpdatedAt, audience = null, commandId\)/);
  assert.match(client, /\/links\/redeem/);
  assert.match(client, /createLink\(id, capability, expires, signal\)/);
  assert.match(client, /expiresAt: expires/);
  assert.match(client, /updateLink\(id, linkId, change, signal\)/);
  assert.match(client, /revokeLink\(id, linkId, signal\)/);
  assert.match(client, /emptyBin\(signal\)/);
  assert.match(client, /activity\(after = null, signal\)/);
  assert.match(client, /shortcut\(id, parentId = null, signal\)/);
  assert.match(client, /color\(id, color, signal\)/);
  assert.match(client, /comments\(id, signal\)/);
  assert.match(client, /addComment\(id, body, signal, parentId = null\)/);
  assert.match(page, /role="progressbar"/);
  assert.match(page, /FilterMenu label=\{t\('Type'\)\}/);
  assert.match(page, /FilterMenu label=\{t\('People'\)\}/);
  assert.match(page, /t\('Modified'\)/);
  assert.match(page, /FilterMenu label=\{t\('Source'\)\}/);
  assert.match(page, /Sort by/);
  assert.match(page, /aria-pressed=\{display === 'grid'\}/);
  assert.match(page, /onDragEnter=/);
  assert.match(page, /Version history/);
  assert.match(page, /restoreVersion\(/);
  assert.match(page, /files-inspector/);
  assert.match(page, /useInfiniteQuery/);
  assert.match(page, /fetchNextPage\(\)/);
  assert.match(page, /files-bulk-bar/);
  assert.match(page, /runBulk\('trash'\)/);
  assert.match(page, /Make a copy/);
  assert.match(page, /Link sharing/);
  assert.match(page, /redeemLink\(linkToken\)/);
  assert.match(page, /Opening shared link/);
  assert.match(page, /collectFolderArchive/);
  assert.match(page, /Folder colour/);
  assert.match(page, /Add shortcut to Drive/);
  assert.match(page, /PreviewViewer/);
  assert.match(page, /copyItemLink/);
  assert.match(page, /FilesSettingsDialog/);
  assert.match(page, /KeyboardShortcutsDialog/);
  assert.match(page, /files-empty/);
  assert.match(page, /Empty bin/);
  assert.match(page, /Storage usage/);
  assert.ok(css.includes('[data-role="parent"]') && css.includes('[data-role="professional"]') && css.includes('[data-role="organization"]'));
  assert.match(css, /files-check/);
  assert.match(css, /files-bulk-bar/);
  assert.match(css, /files-link-controls/);
  assert.match(css, /files-viewer/);
  assert.match(css, /files-filter-chip/);
  assert.match(css, /files-card-cover/);
});
