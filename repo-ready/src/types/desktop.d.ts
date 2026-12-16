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
  printers?: {
    list(): Promise<
      { name: string; displayName: string; isDefault: boolean; status: number }[]
    >;
  };
  printHtml?(job: {
    title: string;
    html: string;
    deviceName?: string;
    paperWidthMm?: number;
    copies?: number;
  }): Promise<void>;
  reportSyncState(hasUnsyncedWork: boolean | null): void;
  updates: {
    check(): Promise<unknown>;
    install(): Promise<void>;
  };
}

interface Window {
  brathamatuDesktop?: BrathaMatuDesktopBridge;
}
