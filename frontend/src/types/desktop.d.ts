interface BrathaMatuDesktopBridge {
  isDesktop: true;
  device: {
    getInfo(): {
      installation_id: string;
      platform: "windows" | "macos" | "linux";
      architecture: "x64" | "arm64";
      app_version: string;
    };
  };
  auth: {
    isAvailable(): boolean;
    getToken(): string | null;
    setToken(token: string): void;
    clearToken(): void;
  };
  notify(notification: { title: string; body: string }): Promise<{ supported: boolean }>;
  print(): Promise<void>;
  reportSyncState(hasUnsyncedWork: boolean | null): void;
  updates: {
    check(): Promise<unknown>;
    install(): Promise<void>;
  };
}

interface Window {
  brathamatuDesktop?: BrathaMatuDesktopBridge;
}
