"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  safeStorage,
  session,
  shell,
  Tray,
} = require("electron");
const {
  canInstallUpdate,
  externalHttpsUrl,
  isTrustedAppUrl,
  parseDesktopUrl,
  sanitizeDownloadName,
  validateAuthToken,
  validateNotification,
} = require("./security.cjs");
const { getOrCreateInstallationId } = require("./device-identity.cjs");

const AUTH_TOKEN_FILENAME = "auth-token.dat";
const DEVICE_ID_FILENAME = "device-installation-id.dat";
const appUserData = app.getPath("userData");
const authTokenPath = path.join(appUserData, AUTH_TOKEN_FILENAME);
const deviceIdPath = path.join(appUserData, DEVICE_ID_FILENAME);

let appUrl;
let updateFeedUrl;
let mainWindow;
let tray;
let updater;
let updateDownloaded = false;
let hasUnsyncedWork = null;
let isQuitting = false;

function readConfig() {
  const packageConfig = require(path.join(app.getAppPath(), "package.json"));
  const rawUrl =
    process.env.BRATHAMATU_DESKTOP_URL ??
    packageConfig.desktopAppUrl ??
    (!app.isPackaged ? "http://127.0.0.1:4174" : undefined);
  if (!rawUrl) {
    throw new Error(
      "Set BRATHAMATU_DESKTOP_URL to the deployed BrathaMatu HTTPS URL before packaging.",
    );
  }

  appUrl = parseDesktopUrl(rawUrl, !app.isPackaged);
  if (packageConfig.desktopUpdateFeedUrl) {
    updateFeedUrl = parseDesktopUrl(packageConfig.desktopUpdateFeedUrl).href;
  }
}

function isTrustedFrame(event) {
  return (
    event.senderFrame &&
    event.senderFrame === event.sender.mainFrame &&
    isTrustedAppUrl(event.senderFrame.url, appUrl)
  );
}

function secureStorageAvailable() {
  if (!safeStorage.isEncryptionAvailable()) return false;
  if (process.platform !== "linux" || typeof safeStorage.getSelectedStorageBackend !== "function") {
    return true;
  }
  return !["basic_text", "unknown"].includes(safeStorage.getSelectedStorageBackend());
}

function assertSecureStorageAvailable() {
  if (!secureStorageAvailable()) {
    throw new Error(
      "OS-backed credential storage is unavailable. Configure a system keychain or password manager and try again.",
    );
  }
}

function readAuthToken() {
  if (!fs.existsSync(authTokenPath)) return null;
  if (!secureStorageAvailable()) return null;
  const encoded = fs.readFileSync(authTokenPath, "utf8").trim();
  const encrypted = Buffer.from(encoded, "base64");
  if (!encoded || encrypted.length === 0 || encrypted.toString("base64") !== encoded) {
    throw new Error("The saved desktop credential is damaged. Clear it and sign in again.");
  }
  return validateAuthToken(safeStorage.decryptString(encrypted));
}

function desktopDeviceInfo() {
  const platforms = { win32: "windows", darwin: "macos", linux: "linux" };
  const platform = platforms[process.platform];
  if (!platform || !["x64", "arm64"].includes(process.arch)) {
    throw new Error("This desktop platform or architecture is not supported for device registration.");
  }

  return {
    installation_id: getOrCreateInstallationId(deviceIdPath),
    platform,
    architecture: process.arch,
    app_version: app.getVersion(),
  };
}

function writeAuthToken(token) {
  validateAuthToken(token);
  assertSecureStorageAvailable();
  fs.mkdirSync(appUserData, { recursive: true });
  const encrypted = safeStorage.encryptString(token).toString("base64");
  const temporaryPath = `${authTokenPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temporaryPath, encrypted, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporaryPath, authTokenPath);
}

function sendSyncResult(event, callback) {
  if (!isTrustedFrame(event)) {
    event.returnValue = { ok: false, error: "Access denied." };
    return;
  }

  try {
    event.returnValue = { ok: true, value: callback() };
  } catch (error) {
    console.error("Desktop secure-storage operation failed:", error);
    event.returnValue = {
      ok: false,
      error: error instanceof Error ? error.message : "Desktop secure storage failed.",
    };
  }
}

function registerAuthHandlers() {
  ipcMain.on("desktop:auth:available", (event) => {
    sendSyncResult(event, secureStorageAvailable);
  });
  ipcMain.on("desktop:auth:get", (event) => {
    sendSyncResult(event, readAuthToken);
  });
  ipcMain.on("desktop:auth:set", (event, token) => {
    sendSyncResult(event, () => {
      writeAuthToken(token);
      return undefined;
    });
  });
  ipcMain.on("desktop:auth:clear", (event) => {
    sendSyncResult(event, () => {
      if (fs.existsSync(authTokenPath)) fs.unlinkSync(authTokenPath);
      return undefined;
    });
  });
}

async function reportDesktopDeviceEvent(event, failureCode) {
  try {
    const token = readAuthToken();
    if (!token || !appUrl) return;

    const response = await fetch(new URL("/api/v1/desktop-devices/telemetry", appUrl), {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ event, ...(failureCode ? { failure_code: failureCode } : {}) }),
    });
    await response.body?.cancel();
    if (!response.ok) console.warn("Desktop device telemetry was rejected by the server.");
  } catch {
    console.warn("Desktop device telemetry could not reach the server.");
  }
}

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showUpdateError(message) {
  if (mainWindow) {
    void dialog.showMessageBox(mainWindow, {
      type: "error",
      title: "Desktop update unavailable",
      message,
    });
  }
}

function printWindow() {
  if (!mainWindow) throw new Error("The BrathaMatu window is not available.");
  return new Promise((resolve, reject) => {
    mainWindow.webContents.print({ printBackground: true }, (success, failureReason) => {
      if (!success) {
        reject(new Error(failureReason || "Printing did not complete."));
        return;
      }
      resolve();
    });
  });
}

function printHtmlDocument(input) {
  const html = typeof input?.html === "string" ? input.html : "";
  if (html === "" || html.length > 512 * 1024) {
    throw new Error("Invalid print job.");
  }
  const deviceName =
    typeof input?.deviceName === "string" && input.deviceName !== ""
      ? input.deviceName
      : undefined;
  const paperWidthMm = input?.paperWidthMm === 58 ? 58 : 80;
  const copies = Math.min(3, Math.max(1, Number(input?.copies) || 1));

  return new Promise((resolve, reject) => {
    const printWindow = new BrowserWindow({
      show: false,
      width: 480,
      height: 720,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const fail = (error) => {
      if (!printWindow.isDestroyed()) printWindow.destroy();
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    printWindow.webContents.once("did-finish-load", () => {
      // Measure the rendered receipt so the page height matches the content
      // exactly — a fixed oversized page makes thermal printers feed blank
      // paper long after the receipt has finished.
      void printWindow.webContents
        .executeJavaScript(
          "Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))",
          true,
        )
        .then((contentHeightPx) => {
          // CSS px → microns at 96dpi, plus ~10mm of slack for descenders and
          // feed margin. Clamped so a measurement failure can never produce
          // an endless or paper-thin page.
          const pxToMicrons = 25400 / 96;
          const measured = Number(contentHeightPx);
          const contentMicrons = Number.isFinite(measured) && measured > 0
            ? Math.round(measured * pxToMicrons) + 10000
            : 297000;
          const pageHeightMicrons = Math.min(2000000, Math.max(120000, contentMicrons));
          printWindow.webContents.print(
            {
              silent: true,
              deviceName,
              copies,
              printBackground: true,
              margins: { marginType: "none" },
              // Thermal roll width in microns; the height is measured from the
              // receipt itself so printing stops right after the last line.
              pageSize: { width: paperWidthMm * 1000, height: pageHeightMicrons },
            },
            (success, failureReason) => {
              if (!printWindow.isDestroyed()) printWindow.destroy();
              if (success) {
                resolve({ printed: true });
              } else {
                reject(new Error(failureReason || "Printing did not complete."));
              }
            },
          );
        })
        .catch((error) => fail(error));
    });
    printWindow.webContents.once("did-fail-load", (_event, code, description) => {
      fail(new Error(`Could not load the receipt for printing (${code}: ${description}).`));
    });
    // Strip page chrome and body margins so only the document contents reach
    // the paper — receipts already hide their action button under @media print.
    const printableHtml = /<\/head>/i.test(html)
      ? html.replace(
          /<\/head>/i,
          "<style>@media print{html,body{margin:0!important;padding:0!important}button{display:none!important}}</style></head>",
        )
      : `<style>@media print{html,body{margin:0!important;padding:0!important}button{display:none!important}}</style>${html}`;
    void printWindow
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(printableHtml)}`)
      .catch(fail);
  });
}

function showPrintError(error) {
  console.error("Desktop printing failed:", error);
  dialog.showErrorBox("Printing failed", "The page could not be sent to the printer.");
}

function updateMenu() {
  const checkItem = {
    label: "Check for Updates…",
    enabled: Boolean(updater && app.isPackaged),
    click: () => {
      void checkForUpdates().catch((error) => {
        console.error("Desktop update check could not start:", error);
        showUpdateError("The update could not be checked. Try again later.");
      });
    },
  };
  const installItem = {
    label: "Install Downloaded Update…",
    enabled: updateDownloaded && canInstallUpdate(hasUnsyncedWork),
    click: () => {
      try {
        void installUpdate();
      } catch (error) {
        console.error("Could not install the desktop update:", error);
        showUpdateError(
          error instanceof Error ? error.message : "The update could not be installed.",
        );
      }
    },
  };
  const template = [
    ...(process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { ...checkItem },
              { ...installItem },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Print",
          accelerator: "CmdOrCtrl+P",
          click: () => {
            void printWindow().catch(showPrintError);
          },
        },
        { type: "separator" },
        { ...checkItem },
        { ...installItem },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "copy" },
        { role: "paste" },
      ],
    },
    {
      label: "Window",
      submenu: [{ role: "minimize" }, { role: "close" }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  if (tray) {
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Show BrathaMatu", click: showWindow },
        { ...checkItem },
        { ...installItem },
        { type: "separator" },
        { label: "Quit", click: () => app.quit() },
      ]),
    );
  }
}

function setupTray() {
  const iconPath = path.join(process.resourcesPath, "icons", "icon-192.png");
  const icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) throw new Error(`The desktop tray icon could not be loaded: ${iconPath}`);
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip("BrathaMatu");
  tray.on("click", showWindow);
  updateMenu();
}

function reportSyncState(event, value) {
  if (!isTrustedFrame(event)) return;
  hasUnsyncedWork = typeof value === "boolean" ? value : null;
  updateMenu();
}

function configurePermissions() {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(permission === "notifications" && isTrustedAppUrl(webContents.getURL(), appUrl));
  });
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    return permission === "notifications" && isTrustedAppUrl(webContents.getURL(), appUrl);
  });
}

function configureDownloads() {
  session.defaultSession.on("will-download", (event, item, webContents) => {
    if (!isTrustedAppUrl(webContents.getURL(), appUrl)) {
      item.cancel();
      return;
    }

    let defaultName;
    try {
      defaultName = sanitizeDownloadName(item.getFilename());
    } catch (error) {
      item.cancel();
      console.error("Rejected desktop download filename:", error);
      return;
    }

    try {
      const filePath = dialog.showSaveDialogSync(mainWindow, { defaultPath: defaultName });
      if (!filePath) {
        item.cancel();
        return;
      }
      item.setSavePath(filePath);
    } catch (error) {
      item.cancel();
      console.error("Desktop file export failed:", error);
      dialog.showErrorBox("File export failed", "The selected file could not be saved.");
    }
  });
}

function installUpdate() {
  if (!updateDownloaded || !updater) {
    throw new Error("No downloaded update is ready to install.");
  }
  if (!canInstallUpdate(hasUnsyncedWork)) {
    throw new Error("Sync or resolve all offline work before installing an update.");
  }
  void dialog
    .showMessageBox(mainWindow, {
      type: "warning",
      title: "Install BrathaMatu update",
      message:
        "BrathaMatu will close to install the update. Your local app data will be preserved.",
      buttons: ["Install and restart", "Later"],
      defaultId: 1,
      cancelId: 1,
    })
    .then(({ response }) => {
      if (response === 0 && canInstallUpdate(hasUnsyncedWork)) updater.quitAndInstall(false, true);
    });
}

async function checkForUpdates() {
  if (process.platform === "linux") {
    throw new Error(
      "Linux auto-updates are disabled until signed update-metadata verification is configured.",
    );
  }
  if (!app.isPackaged || !updateFeedUrl || !updater) {
    throw new Error("Desktop updates are not configured for this installation.");
  }
  return updater.checkForUpdates();
}

function configureUpdater() {
  if (process.platform === "linux" || !app.isPackaged || !updateFeedUrl) return;

  const { autoUpdater } = require("electron-updater");
  updater = autoUpdater;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.on("update-available", (info) => {
    updateDownloaded = false;
    updateMenu();
    void dialog
      .showMessageBox(mainWindow, {
        type: "info",
        title: "BrathaMatu update available",
        message: `Version ${info.version} is available. Download it now?`,
        buttons: ["Download update", "Later"],
        defaultId: 1,
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response === 0) return updater.downloadUpdate();
        return undefined;
      })
      .catch((error) => {
        console.error("Could not download the desktop update:", error);
        showUpdateError("The update could not be downloaded. Try again later.");
      });
  });
  updater.on("update-not-available", () => updateMenu());
  updater.on("update-downloaded", () => {
    updateDownloaded = true;
    updateMenu();
    if (hasUnsyncedWork !== false) {
      void dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "BrathaMatu update ready",
        message:
          "An update is ready. Sync or resolve offline work first; the update will not restart the app automatically.",
        buttons: ["OK"],
      });
    }
  });
  updater.on("error", (error) => {
    console.error("Desktop update check failed:", error);
    void reportDesktopDeviceEvent("update_failed", "update_error");
    showUpdateError("The update could not be checked or downloaded. Try again later.");
  });
  updateMenu();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#0f1f1a",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const externalUrl = externalHttpsUrl(url, appUrl);
    if (externalUrl) {
      void shell.openExternal(externalUrl).catch((error) => {
        console.error("Could not open the external HTTPS link:", error);
        dialog.showErrorBox("Link could not be opened", "Try opening the link from your browser.");
      });
    }
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isTrustedAppUrl(url, appUrl)) event.preventDefault();
  });
  mainWindow.webContents.on("will-redirect", (event, url) => {
    if (!isTrustedAppUrl(url, appUrl)) event.preventDefault();
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());
  mainWindow.webContents.on("before-input-event", (event, input) => {
    const devToolsShortcut =
      input.key === "F12" || (input.control && input.shift && input.key.toLowerCase() === "i");
    if (app.isPackaged && devToolsShortcut) event.preventDefault();
  });
  mainWindow.on("close", (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(appUrl.href).catch((error) => {
    console.error("Could not load the BrathaMatu app URL:", error);
    dialog.showErrorBox(
      "BrathaMatu could not be opened",
      "Check the desktop deployment URL and your internet connection, then restart the app.",
    );
  });
}

ipcMain.handle("desktop:notify", async (event, input) => {
  if (!isTrustedFrame(event)) throw new Error("Access denied.");
  const { title, body } = validateNotification(input);
  if (!Notification.isSupported()) return { supported: false };
  new Notification({ title, body }).show();
  return { supported: true };
});

ipcMain.on("desktop:device:info", (event) => {
  sendSyncResult(event, desktopDeviceInfo);
});

ipcMain.handle("desktop:print", async (event) => {
  if (!isTrustedFrame(event)) throw new Error("Access denied.");
  return printWindow();
});

ipcMain.handle("desktop:printers:list", async (event) => {
  if (!isTrustedFrame(event)) throw new Error("Access denied.");
  if (!mainWindow) return [];
  const printers = await mainWindow.webContents.getPrintersAsync();
  return printers.map((printer) => ({
    name: printer.name,
    displayName: printer.displayName,
    isDefault: printer.isDefault === true,
    status: printer.status ?? 0,
  }));
});

ipcMain.handle("desktop:print-html", async (event, input) => {
  if (!isTrustedFrame(event)) throw new Error("Access denied.");
  return printHtmlDocument(input);
});

ipcMain.handle("desktop:update:check", async (event) => {
  if (!isTrustedFrame(event)) throw new Error("Access denied.");
  return checkForUpdates();
});

ipcMain.handle("desktop:update:install", async (event) => {
  if (!isTrustedFrame(event)) throw new Error("Access denied.");
  return installUpdate();
});

ipcMain.on("desktop:sync-state", reportSyncState);

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("second-instance", showWindow);
app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !tray) app.quit();
});
app.on("activate", () => {
  if (!mainWindow) createWindow();
  else showWindow();
});

app.whenReady().then(() => {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  try {
    app.setAppUserModelId("com.brathamatu.desktop");
    readConfig();
    registerAuthHandlers();
    configurePermissions();
    configureDownloads();
    configureUpdater();
    try {
      setupTray();
    } catch (error) {
      tray = null;
      console.error(
        "System tray is unavailable; the desktop window will remain in the taskbar:",
        error,
      );
      updateMenu();
    }
    createWindow();
  } catch (error) {
    console.error("BrathaMatu desktop startup failed:", error);
    dialog.showErrorBox(
      "BrathaMatu desktop configuration error",
      error instanceof Error ? error.message : "The desktop app could not be configured.",
    );
    app.quit();
  }
});
