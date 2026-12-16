"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readInstallationId(filePath) {
  const installationId = fs.readFileSync(filePath, "utf8").trim();
  if (!UUID_PATTERN.test(installationId)) {
    throw new Error("The saved desktop installation identity is damaged.");
  }
  return installationId;
}

function getOrCreateInstallationId(filePath) {
  if (fs.existsSync(filePath)) return readInstallationId(filePath);

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const installationId = crypto.randomUUID();
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  let descriptor;

  try {
    descriptor = fs.openSync(temporaryPath, "wx", 0o600);
    fs.writeFileSync(descriptor, `${installationId}\n`, "utf8");
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(temporaryPath, filePath);
    return installationId;
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    if (fs.existsSync(filePath)) return readInstallationId(filePath);
    throw error;
  }
}

module.exports = { getOrCreateInstallationId };
