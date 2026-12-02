import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const installBannerDismissedKey = "brathamatu.pwa.install-banner-dismissed";

function isInstalled() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function PwaLifecycle() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [registrationError, setRegistrationError] = useState(false);
  const [desktopShell, setDesktopShell] = useState(false);
  const [installBannerDismissed, setInstallBannerDismissed] = useState(false);

  useEffect(() => {
    setDesktopShell(Boolean(window.brathamatuDesktop));
    try {
      setInstallBannerDismissed(window.sessionStorage.getItem(installBannerDismissedKey) === "1");
    } catch (error) {
      console.error("Failed to restore the BrathaMatu install banner preference", error);
    }
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

    let active = true;
    let registration: ServiceWorkerRegistration | null = null;
    let updateInterval: number | undefined;

    setInstalled(isInstalled());

    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    const onFocus = () => {
      if (registration) {
        void registration.update().catch((error: unknown) => {
          console.error("Failed to check for a BrathaMatu PWA update", error);
        });
      }
    };

    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("focus", onFocus);

    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) =>
        Promise.all(
          registrations
            .filter((serviceWorkerRegistration) => new URL(serviceWorkerRegistration.scope).pathname === "/pos/")
            .map((serviceWorkerRegistration) => serviceWorkerRegistration.unregister()),
        ),
      )
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Failed to remove the legacy POS service worker", error);
      });

    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((serviceWorkerRegistration) => {
        if (!active) return;
        registration = serviceWorkerRegistration;
        const checkWaiting = () => {
          setUpdateReady(
            Boolean(serviceWorkerRegistration.waiting && navigator.serviceWorker.controller),
          );
        };
        const onUpdateFound = () => {
          const installing = serviceWorkerRegistration.installing;
          installing?.addEventListener("statechange", checkWaiting);
        };

        checkWaiting();
        serviceWorkerRegistration.addEventListener("updatefound", onUpdateFound);
        updateInterval = window.setInterval(
          () => {
            void serviceWorkerRegistration.update().catch((error: unknown) => {
              console.error("Failed to check for a BrathaMatu PWA update", error);
            });
          },
          60 * 60 * 1000,
        );
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Failed to register the BrathaMatu service worker", error);
        setRegistrationError(true);
      });

    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("focus", onFocus);
      if (updateInterval !== undefined) window.clearInterval(updateInterval);
    };
  }, []);

  const install = async () => {
    if (!installPrompt) return;

    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      setInstallPrompt(null);
    } catch (error) {
      console.error("Failed to show the BrathaMatu install prompt", error);
      setRegistrationError(true);
      setInstallPrompt(null);
    }
  };

  const dismissInstallBanner = () => {
    setInstallBannerDismissed(true);
    try {
      window.sessionStorage.setItem(installBannerDismissedKey, "1");
    } catch (error) {
      console.error("Failed to save the BrathaMatu install banner preference", error);
    }
  };

  if (
    desktopShell ||
    (installed && !updateReady && !registrationError) ||
    (installBannerDismissed && !updateReady && !registrationError)
  ) {
    return null;
  }

  return (
    <aside
      aria-label="App installation and updates"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 z-[100] mx-auto flex max-w-3xl flex-col gap-3 rounded-xl border border-border bg-background p-4 text-sm text-foreground shadow-lg sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-1">
        {!installed && (
          <p>
            <strong>Install BrathaMatu</strong>{" "}
            {installPrompt
              ? "for quick access from your device."
              : "from your browser menu for quick access from your device."}
          </p>
        )}
        {updateReady && (
          <p>
            <strong>Update ready.</strong> It will apply after all BrathaMatu tabs close, so this
            session and saved offline counts are not interrupted.
          </p>
        )}
        {registrationError && (
          <p role="status">
            App installation or offline fallback could not be initialized. You can continue using
            BrathaMatu in this browser.
          </p>
        )}
        <Link to="/pwa-install" className="font-medium text-primary underline underline-offset-2">
          Install and offline help
        </Link>
      </div>
      {installPrompt && !installed && (
        <button
          type="button"
          onClick={() => void install()}
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          Install app
        </button>
      )}
      {!installed && !updateReady && !registrationError && (
        <button
          type="button"
          aria-label="Dismiss app install banner"
          onClick={dismissInstallBanner}
          className="shrink-0 rounded-md px-2 py-1 font-medium underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Dismiss
        </button>
      )}
    </aside>
  );
}
