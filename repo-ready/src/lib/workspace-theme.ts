import { useEffect, useSyncExternalStore } from "react";

/*
 * Workspace look. "original" is the emerald/paper palette the app shipped with;
 * the other three follow the navy / blue-grey / light reference designs. The
 * choice is stored per browser and applied as html[data-ws-theme] only while a
 * workspace shell is mounted, so the public site keeps its own palette.
 */
export const WORKSPACE_THEMES = ["midnight", "dusk", "day", "original"] as const;
export type WorkspaceTheme = (typeof WORKSPACE_THEMES)[number];

export const DEFAULT_WORKSPACE_THEME: WorkspaceTheme = "midnight";
const STORAGE_KEY = "brathamatu.workspace-theme";
const listeners = new Set<() => void>();

export function parseWorkspaceTheme(value: unknown): WorkspaceTheme {
  return (WORKSPACE_THEMES as readonly unknown[]).includes(value)
    ? (value as WorkspaceTheme)
    : DEFAULT_WORKSPACE_THEME;
}

function read(): WorkspaceTheme {
  try {
    return parseWorkspaceTheme(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_WORKSPACE_THEME;
  }
}

export function setWorkspaceTheme(theme: WorkspaceTheme) {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage can be unavailable (private mode); the choice then lasts for this visit only.
  }
  document.documentElement.dataset.wsTheme = theme;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useWorkspaceTheme(): WorkspaceTheme {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_WORKSPACE_THEME);
}

/** Applies the chosen look to the document while the workspace is on screen. */
export function useApplyWorkspaceTheme(): WorkspaceTheme {
  const theme = useWorkspaceTheme();
  useEffect(() => {
    document.documentElement.dataset.wsTheme = theme;
    return () => {
      delete document.documentElement.dataset.wsTheme;
    };
  }, [theme]);
  return theme;
}
