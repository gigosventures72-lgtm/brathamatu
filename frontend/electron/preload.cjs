"use strict";

const { contextBridge, ipcRenderer } = require("electron");

let authTokenLoaded = false;
let cachedAuthToken = null;

function secureAuthCall(channel, token) {
  const result = ipcRenderer.sendSync(channel, token);
  if (!result || result.ok !== true) {
    throw new Error(result?.error ?? "Secure desktop storage is unavailable.");
  }
  return result.value;
}

contextBridge.exposeInMainWorld("brathamatuDesktop", {
  auth: {
    isAvailable: () => secureAuthCall("desktop:auth:available"),
    getToken: () => {
      if (!authTokenLoaded) {
        cachedAuthToken = secureAuthCall("desktop:auth:get");
        authTokenLoaded = true;
      }
      return cachedAuthToken;
    },
    setToken: (token) => {
      secureAuthCall("desktop:auth:set", token);
      cachedAuthToken = token;
      authTokenLoaded = true;
    },
    clearToken: () => {
      secureAuthCall("desktop:auth:clear");
      cachedAuthToken = null;
      authTokenLoaded = true;
    },
  },
  isDesktop: true,
  device: {
    getInfo: () => secureAuthCall("desktop:device:info"),
  },
  notify: (notification) => ipcRenderer.invoke("desktop:notify", notification),
  print: () => ipcRenderer.invoke("desktop:print"),
  printers: {
    list: () => ipcRenderer.invoke("desktop:printers:list"),
  },
  printHtml: (job) => ipcRenderer.invoke("desktop:print-html", job),
  reportSyncState: (hasUnsyncedWork) => ipcRenderer.send("desktop:sync-state", hasUnsyncedWork),
  updates: {
    check: () => ipcRenderer.invoke("desktop:update:check"),
    install: () => ipcRenderer.invoke("desktop:update:install"),
  },
});
