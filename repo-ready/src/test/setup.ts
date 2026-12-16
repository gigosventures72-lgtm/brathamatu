import "@testing-library/jest-dom/vitest";
import { beforeEach } from "vitest";
import { clearStoredToken } from "../lib/api/client";

// Bearer tokens now live in module memory on web (never localStorage), so
// storage resets alone cannot sign a test out — clear both every test.
beforeEach(() => {
  clearStoredToken();
});

// Vitest maps `window` to globalThis and does not copy storage; Node 26 defines a
// disabled `localStorage` accessor there. Bridge the real jsdom storage onto the global.
const jsdomWindow = (globalThis as typeof globalThis & { jsdom?: { window: Window } }).jsdom
  ?.window;

if (jsdomWindow) {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: jsdomWindow.localStorage,
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: jsdomWindow.sessionStorage,
  });
}

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
