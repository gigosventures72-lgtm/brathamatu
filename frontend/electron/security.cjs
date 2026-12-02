"use strict";

function parseDesktopUrl(value, allowLocalHttp = false) {
  if (typeof value !== "string" || value.length > 2048) {
    throw new Error("BRATHAMATU_DESKTOP_URL must be a valid HTTPS URL.");
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("BRATHAMATU_DESKTOP_URL must be a valid HTTPS URL.");
  }

  const isLocalHttp =
    allowLocalHttp && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !isLocalHttp) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "The desktop app URL must use HTTPS and cannot include credentials or query data.",
    );
  }

  return url;
}

function isTrustedAppUrl(candidate, appUrl) {
  try {
    return new URL(candidate).origin === appUrl.origin;
  } catch {
    return false;
  }
}

function externalHttpsUrl(candidate, appUrl) {
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password || url.origin === appUrl.origin) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function validateAuthToken(token) {
  if (typeof token !== "string" || token.length === 0 || token.length > 16_384) {
    throw new Error("The authentication token is invalid.");
  }
  return token;
}

function canInstallUpdate(hasUnsyncedWork) {
  return hasUnsyncedWork === false;
}

function sanitizeDownloadName(value) {
  if (typeof value !== "string") throw new Error("The download filename is invalid.");

  const basename = value.replace(/\\/g, "/").split("/").pop() ?? "";
  const sanitized = basename
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 128);

  if (!sanitized || sanitized === "." || sanitized === "..") {
    throw new Error("The download filename is invalid.");
  }
  return sanitized;
}

function validateNotification(input) {
  if (
    !input ||
    typeof input !== "object" ||
    typeof input.title !== "string" ||
    typeof input.body !== "string" ||
    input.title.length < 1 ||
    input.title.length > 120 ||
    input.body.length > 500
  ) {
    throw new Error("The notification content is invalid.");
  }
  return { title: input.title, body: input.body };
}

module.exports = {
  canInstallUpdate,
  externalHttpsUrl,
  isTrustedAppUrl,
  parseDesktopUrl,
  sanitizeDownloadName,
  validateAuthToken,
  validateNotification,
};
