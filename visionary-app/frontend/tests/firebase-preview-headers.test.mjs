import test from "node:test";
import assert from "node:assert/strict";
import configure from "../vite.config.js";

test("the local account preview permits only its emulator callback frame", () => {
  const keys = ["VITE_FIREBASE_EMULATOR_TEST_ENABLED", "VITE_FIREBASE_PROJECT_ID", "VITE_FIREBASE_AUTH_EMULATOR_URL"];
  const before = keys.map(key => process.env[key]);
  const headers = () => configure({ mode: "production" }).preview.headers["Content-Security-Policy"];
  const permissions = () => configure({ mode: "production" }).preview.headers["Permissions-Policy"];
  const devPermissions = configure({ mode: "development" }).server.headers["Permissions-Policy"];
  const expectedPermissions = "camera=(self), geolocation=(), microphone=(self), display-capture=(self)";
  try {
    assert.equal(devPermissions, expectedPermissions);
    const emulator = "http://127.0.0.1:9914";
    process.env.VITE_FIREBASE_PROJECT_ID = "demo-visionary";
    process.env.VITE_FIREBASE_AUTH_EMULATOR_URL = emulator;
    delete process.env.VITE_FIREBASE_EMULATOR_TEST_ENABLED;
    const published = headers();
    assert.equal(permissions(), expectedPermissions);
    assert.ok(!published.includes(emulator));
    assert.match(published, /img-src 'self' data: blob: /);
    assert.match(published, /media-src 'self' blob:;/);
    assert.doesNotMatch(published, /(?:frame|script|object)-src[^;]*blob:/);
    process.env.VITE_FIREBASE_EMULATOR_TEST_ENABLED = "true";
    assert.equal(permissions(), expectedPermissions);
    const frames = headers().split("; ").find(directive => directive.startsWith("frame-src ")).split(" ");
    assert.ok(frames.includes(emulator + "/emulator/auth/iframe"));
    assert.ok(!frames.includes(emulator));
    process.env.VITE_FIREBASE_PROJECT_ID = "visionary-research";
    assert.equal(headers(), published);
  } finally {
    for (const [index, key] of keys.entries()) {
      if (before[index] === undefined) delete process.env[key];
      else process.env[key] = before[index];
    }
  }
});
