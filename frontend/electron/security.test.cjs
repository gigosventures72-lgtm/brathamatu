"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { getOrCreateInstallationId } = require("./device-identity.cjs");
const {
  canInstallUpdate,
  externalHttpsUrl,
  isTrustedAppUrl,
  parseDesktopUrl,
  sanitizeDownloadName,
  validateAuthToken,
  validateNotification,
} = require("./security.cjs");

test("requires a clean HTTPS deployment URL outside local development", () => {
  assert.equal(parseDesktopUrl("https://app.example.test").origin, "https://app.example.test");
  assert.throws(() => parseDesktopUrl("http://app.example.test"));
  assert.throws(() => parseDesktopUrl("https://user:pass@app.example.test"));
  assert.throws(() => parseDesktopUrl("https://app.example.test?tenant=1"));
  assert.equal(parseDesktopUrl("http://127.0.0.1:4174", true).origin, "http://127.0.0.1:4174");
});

test("locks app navigation to its origin and only opens external HTTPS links", () => {
  const appUrl = parseDesktopUrl("https://app.example.test");
  assert.equal(isTrustedAppUrl("https://app.example.test/business", appUrl), true);
  assert.equal(isTrustedAppUrl("https://attacker.example.test", appUrl), false);
  assert.equal(isTrustedAppUrl("javascript:alert(1)", appUrl), false);
  assert.equal(externalHttpsUrl("https://help.example.test", appUrl), "https://help.example.test/");
  assert.equal(externalHttpsUrl("http://help.example.test", appUrl), null);
  assert.equal(externalHttpsUrl("file:///etc/passwd", appUrl), null);
});

test("validates credentials, native notifications, and safe download names", () => {
  assert.equal(validateAuthToken("opaque-token"), "opaque-token");
  assert.throws(() => validateAuthToken(""));
  assert.throws(() => validateAuthToken("x".repeat(16_385)));
  assert.deepEqual(validateNotification({ title: "Ready", body: "Sync complete" }), {
    title: "Ready",
    body: "Sync complete",
  });
  assert.throws(() => validateNotification({ title: "x".repeat(121), body: "" }));
  assert.equal(sanitizeDownloadName("..\\reports\\stock.csv"), "stock.csv");
  assert.throws(() => sanitizeDownloadName("..."));
});

test("blocks update installation until offline-work state is confirmed clear", () => {
  assert.equal(canInstallUpdate(false), true);
  assert.equal(canInstallUpdate(true), false);
  assert.equal(canInstallUpdate(null), false);
});

test("persists one installation identity and refuses to replace damaged identity data", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "brathamatu-device-"));
  const identityPath = path.join(directory, "device-id.dat");

  try {
    const first = getOrCreateInstallationId(identityPath);
    assert.match(first, /^[0-9a-f-]{36}$/i);
    assert.equal(getOrCreateInstallationId(identityPath), first);

    fs.writeFileSync(identityPath, "not-a-uuid");
    assert.throws(() => getOrCreateInstallationId(identityPath), /identity is damaged/);
    assert.equal(fs.readFileSync(identityPath, "utf8"), "not-a-uuid");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
