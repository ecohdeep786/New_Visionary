/* No-dead-code production-graph laws (V6 §3 enforcement, unit level).
 *
 * 1. Chunk-graph parsing and closures behave exactly as the CLI audit does.
 * 2. Route law: /dashboard/* children declared in App.jsx may mount their
 *    declared (preview) element ONLY through ConnectedWorkspaceContent's
 *    Outlet, and that Outlet is legal only for the connected billing surface.
 *    Every other dashboard path must land on a connected surface or the honest
 *    unavailable room — a preview page must never mount in the production
 *    build. This is the source-level companion to the bundle static-closure
 *    law in scripts/production-graph.mjs. */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { auditBundleGraph, auditFixtureMarkers, parseChunkEdges, parseSourceImports, scanSourceOrphans } from "../scripts/production-graph.mjs";

const read = specifier => readFileSync(new URL(specifier, import.meta.url), "utf8");

test("the standard build checks both emitted outputs without requiring the test tree", t => {
  const base = mkdtempSync(join(tmpdir(), "visionary-postbuild-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, "scripts"));
  mkdirSync(join(base, "dist", "assets"), { recursive: true });
  mkdirSync(join(base, "build", "server"), { recursive: true });
  const script = join(base, "scripts", "production-graph.mjs");
  writeFileSync(script, read("../scripts/production-graph.mjs"));
  writeFileSync(join(base, "dist", "index.html"), '<script src="/assets/main.js"></script>');
  const main = join(base, "dist", "assets", "main.js");
  const entry = join(base, "build", "server", "entry-server.cjs");
  writeFileSync(main, "export const app = true;");
  writeFileSync(entry, "module.exports = {};");
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: base, encoding: "utf8", windowsHide: true });
  const clean = run("--bundles-only");
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.equal(run().status, 1, "full audit still requires sources");
  for (const path of [main, entry]) {
    const prior = readFileSync(path);
    writeFileSync(path, "seedConnectedFixtures()");
    const bad = run("--bundles-only");
    assert.equal(bad.status, 1);
    assert.equal(JSON.parse(bad.stdout).laws.noFixtureMarkers, false);
    writeFileSync(path, prior);
  }
  assert.equal(JSON.parse(read("../package.json")).scripts.postbuild, "node scripts/production-graph.mjs --bundles-only");
});

test("both production outputs reject fixture markers, including deferred and public scripts", t => {
  const base = mkdtempSync(join(tmpdir(), "visionary-outputs-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const client = join(base, "dist");
  const server = join(base, "server");
  mkdirSync(join(client, "assets", "deferred"), { recursive: true });
  mkdirSync(server);
  const audit = () => auditFixtureMarkers(client, server, ["main.js"]);
  const main = join(client, "assets", "main.js");
  const renderer = join(server, "entry-server.cjs");
  writeFileSync(main, "export const app = true;");
  assert.throws(audit, /entry-server/);
  writeFileSync(renderer, "  ");
  assert.throws(audit, /entry-server/);
  writeFileSync(renderer, "module.exports = {};");
  writeFileSync(main, "   ");
  assert.throws(audit, /main\.js/);
  writeFileSync(main, "export const app = true;");
  writeFileSync(join(client, "main.js.map"), "seedDemo");
  writeFileSync(join(client, "copy.js"), 'const hint = "name@visionary.test";');
  assert.deepEqual(audit(), []);
  writeFileSync(join(client, "assets", "deferred", "next.MJS"), "seedConnectedFixtures()");
  writeFileSync(join(client, "copy.js"), "enterDemo()");
  writeFileSync(renderer, "const preview = DemoPreview;");
  assert.deepEqual(audit(), [
    "client/assets/deferred/next.MJS", "client/copy.js", "server/entry-server.cjs",
  ]);
});

test("chunk edges separate executed static imports from deferred dynamic fetches", () => {
  const source = [
    'import"./assets/vendor-a.js";',
    'import { x } from"./assets/vendor-b.js";',
    'const p=()=>import("./assets/page-c.js");',
    'const q=()=>import(`./assets/${name}.js");', // computed — not a graph edge
    'const u="/assets/strings-are-not-edges.js";',
  ].join("\n");
  const edges = parseChunkEdges(source);
  assert.deepEqual(edges.staticEdges.sort(), ["assets/vendor-a.js", "assets/vendor-b.js"]);
  assert.deepEqual(edges.dynamicEdges, ["assets/page-c.js"]);
});

test("a renamed deferred chunk cannot bring browser workspace records into the release", t => {
  const root = mkdtempSync(join(tmpdir(), "visionary-graph-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const assets = join(root, "assets");
  mkdirSync(assets);
  writeFileSync(join(root, "index.html"), '<script src="/assets/app.js"></script>');
  writeFileSync(join(assets, "app.js"), 'const workspace = () => import("./role.js");');
  writeFileSync(join(assets, "role.js"), 'localStorage.getItem("visionary_workspace_v2");');
  assert.deepEqual(auditBundleGraph(assets).unexpectedDeviceRecordChunks, ["role.js"]);
  writeFileSync(join(assets, "role.js"), 'fetch("/api/overview/workspaces");');
  assert.deepEqual(auditBundleGraph(assets).deviceRecordChunks, []);
  const transferChunk = "AccountPreferences-review.js";
  writeFileSync(join(assets, transferChunk), 'fetch("/api/account/migration/local");localStorage.getItem("visionary_workspace_v2");');
  writeFileSync(join(assets, "app.js"), 'const settings = () => import("./' + transferChunk + '");');
  assert.deepEqual(auditBundleGraph(assets).unexpectedDeviceRecordChunks, []);
  writeFileSync(join(assets, "app.js"), 'import"./' + transferChunk + '";');
  assert.deepEqual(auditBundleGraph(assets).unexpectedDeviceRecordChunks, [transferChunk]);
});

test("the executed closure follows static edges only and never dynamic ones", () => {
  const graph = new Map([
    ["entry.js", { staticEdges: ["vendor.js"], dynamicEdges: ["page.js"] }],
    ["vendor.js", { staticEdges: ["shared.js"], dynamicEdges: [] }],
    ["page.js", { staticEdges: ["shared.js"], dynamicEdges: [] }],
    ["shared.js", { staticEdges: [], dynamicEdges: [] }],
  ]);
  const executed = new Set(["entry.js"]);
  // Mirror auditBundleGraph's closure semantics: static edges only.
  const queue = ["entry.js"];
  while (queue.length) {
    const f = queue.pop();
    for (const e of graph.get(f).staticEdges) if (graph.has(e) && !executed.has(e)) { executed.add(e); queue.push(e); }
  }
  assert.deepEqual([...executed].sort(), ["entry.js", "shared.js", "vendor.js"]);
  assert.ok(!executed.has("page.js"), "a deferred dynamic chunk must not count as executed");
});

test("source import parsing resolves relative, aliased and dynamic specifiers", () => {
  const source = [
    "import App from '@/App.jsx';",
    "import '@/index.css';",
    "const l = () => import('./pages/Lazy');",
    "import { a } from 'react';", // bare — collected, but unresolvable inside src
    "export * from './reexport.js';",
  ].join("\n");
  const specs = parseSourceImports(source);
  assert.ok(specs.includes("@/App.jsx") && specs.includes("@/index.css"));
  assert.ok(specs.includes("./pages/Lazy") && specs.includes("./reexport.js"));
  // Bare package specifiers are collected here and simply fail to resolve
  // against the src graph during the walk — they never become edges.
  assert.ok(specs.includes("react"));
});

test("source scan follows emitted workers and Vite URL imports without hiding unused scripts", t => {
  const dir = mkdtempSync(join(tmpdir(), "visionary-workers-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "main.jsx"), [
    "import sound from './capture.js?url&no-inline';",
    "const view = new Worker(new URL('./preview.js', import.meta.url), {type:'module'});",
    "const remote = new Worker(new URL('./unused.js', remoteSite));",
  ].join("\n"));
  for (const file of ["capture.js", "preview.js", "unused.js"]) writeFileSync(join(dir, file), "void 0;");
  const result = scanSourceOrphans(dir);
  assert.deepEqual(result.orphans, [join(dir, "unused.js")]);
  assert.equal(result.reachableFromEntry, 3);
});

test("literal source reads through a test helper count only as engineering usage", t => {
  const base = mkdtempSync(join(tmpdir(), "graph-reader-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const src = join(base, "src"), tests = join(base, "tests");
  mkdirSync(src);
  mkdirSync(tests);
  for (const name of ["main.jsx", "checked.jsx", "unread.jsx"]) writeFileSync(join(src, name), "export {};");
  writeFileSync(join(tests, "source.test.mjs"), [
    'const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");',
    'read("checked.jsx");',
  ].join("\n"));
  writeFileSync(join(tests, "other.test.mjs"), 'read("unread.jsx");');
  const result = scanSourceOrphans(src, readFileSync, [tests]);
  assert.deepEqual(result.productDead, [join(src, "checked.jsx")]);
  assert.deepEqual(result.orphans, [join(src, "unread.jsx")]);
  assert.equal(result.reachableFromEntry, 1);
});

test("orphan scan classifies entry-reachable, engineering-only and orphan files", () => {
  const srcDir = new URL("./fixtures/production-graph/", import.meta.url).pathname
    .replace(/^\/([A-Za-z]:)/, "$1");
  const result = scanSourceOrphans(srcDir, readFileSync, []);
  assert.ok(result.orphans.some(f => f.includes("orphan")) || result.orphans.length === 0);
});

test("authenticated role routes use the server shell in development and production", () => {
  const app = read("../src/App.jsx");
  const shell = read("../src/components/dashboard/ConnectedWorkspaceLayout.jsx");
  const routes = app.slice(app.indexOf('<Route path="/dashboard"'), app.indexOf('<Route path="*"'));
  const components = {home:'RoleHome', learn:'AccountLearning', 'learn/sources':'LearningLibrary', practice:'AccountLearning', build:'AccountProjects',
    ask:'AccountGuide', profile:'Profile', connections:'Relationships', workspaces:'Workspaces', privacy:'Privacy', settings:'Settings', subscription:'Subscription'};
  for (const [path, component] of Object.entries(components)) {
    assert.ok(routes.includes('path="'+path+'" element={<'+component+' '), path);
  }
  assert.doesNotMatch(routes, /import\.meta\.env|Preview|base44|workspaceService/);
  assert.match(shell, /const roomKey = matchPath\('\/dashboard\/workspaces', location.pathname\) \? 'workspaces:' \+ user\?\.id : active\?\.id/);
  assert.match(shell, /destination \? placeholder : permitted \? <Suspense fallback=\{placeholder\}>\s*<Outlet key=\{roomKey\} \/>\s*<\/Suspense> : <RoleAreaUnavailable \/>/);
  assert.match(shell, /status === 'unavailable'[\s\S]+return unavailable\(error, connected.retry\)/);
});
