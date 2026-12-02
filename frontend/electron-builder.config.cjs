"use strict";

const { parseDesktopUrl } = require("./electron/security.cjs");

const target = process.env.BRATHAMATU_DESKTOP_URL;
if (!target) {
  throw new Error(
    "Set BRATHAMATU_DESKTOP_URL to the deployed BrathaMatu HTTPS URL before packaging.",
  );
}

const desktopAppUrl = parseDesktopUrl(target).href;
const desktopUpdateFeedUrl = process.env.BRATHAMATU_UPDATE_URL
  ? parseDesktopUrl(process.env.BRATHAMATU_UPDATE_URL).href
  : undefined;
const windowsPublisherName = process.env.BRATHAMATU_WINDOWS_PUBLISHER_NAME;

if (desktopUpdateFeedUrl && (!process.env.CSC_LINK || !process.env.CSC_KEY_PASSWORD)) {
  throw new Error("An update feed requires configured code-signing credentials.");
}
if (desktopUpdateFeedUrl && process.platform === "linux") {
  throw new Error(
    "Linux auto-updates are disabled until signed update-metadata verification is configured.",
  );
}
if (desktopUpdateFeedUrl && process.platform === "win32" && !windowsPublisherName) {
  throw new Error(
    "Windows updates require BRATHAMATU_WINDOWS_PUBLISHER_NAME for signer verification.",
  );
}
if (
  desktopUpdateFeedUrl &&
  process.platform === "darwin" &&
  (!process.env.APPLE_ID || !process.env.APPLE_APP_SPECIFIC_PASSWORD || !process.env.APPLE_TEAM_ID)
) {
  throw new Error("macOS update releases require Apple notarization credentials.");
}

const extraMetadata = { main: "electron/main.cjs", desktopAppUrl };
if (desktopUpdateFeedUrl) extraMetadata.desktopUpdateFeedUrl = desktopUpdateFeedUrl;

module.exports = {
  appId: "com.brathamatu.desktop",
  productName: "BrathaMatu",
  asar: true,
  directories: { output: "release" },
  electronDist: "node_modules/electron/dist",
  files: ["electron/**/*.cjs", "!electron/**/*.test.cjs", "package.json"],
  extraResources: [{ from: "public/icons/icon-192.png", to: "icons/icon-192.png" }],
  extraMetadata,
  artifactName: "${productName}-${version}-${os}-${arch}.${ext}",
  win: {
    icon: "public/favicon.ico",
    signAndEditExecutable: Boolean(process.env.CSC_LINK),
    ...(windowsPublisherName ? { publisherName: windowsPublisherName } : {}),
    target: ["nsis"],
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    shortcutName: "BrathaMatu",
  },
  mac: {
    icon: "public/icons/icon-512.png",
    category: "public.app-category.business",
    target: ["dmg", "zip"],
  },
  linux: {
    icon: "public/icons/icon-512.png",
    category: "Office",
    target: ["AppImage"],
  },
  ...(desktopUpdateFeedUrl
    ? { publish: [{ provider: "generic", url: desktopUpdateFeedUrl }] }
    : {}),
};
