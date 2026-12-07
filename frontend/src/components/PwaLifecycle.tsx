import { Link } from "@tanstack/react-router";
import { Download, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "./ui/button";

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
  const [swRegistration, setSwRegistration] = useState<ServiceWorkerRegistration | null>(null);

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
            .filter(
              (serviceWorkerRegistration) =>
                new URL(serviceWorkerRegistration.scope).pathname === "/pos/",
            )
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
        setSwRegistration(serviceWorkerRegistration);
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

  const applyUpdate = () => {
    const waitingWorker = swRegistration?.waiting;
    if (!waitingWorker) return;
    navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), {
      once: true,
    });
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  };

  const showInstall = !installed && !updateReady && !registrationError;
  const title = updateReady
    ? "Update ready"
    : registrationError
      ? "Offline features unavailable"
      : "Install BrathaMatu";
  const description = updateReady
    ? "A new version of BrathaMatu is ready. Reload now to apply it, or it will install automatically after all BrathaMatu tabs close."
    : registrationError
      ? "BrathaMatu could not enable app installation or offline fallback in this browser. You can keep working online."
      : installPrompt
        ? "Add BrathaMatu to your device for one-tap access, faster launch and offline stock counts."
        : "Install BrathaMatu from your browser menu for quick access, offline stock counts and a faster workspace.";

  return (
    <aside
      aria-label="App installation and updates"
      aria-live="polite"
      className="fixed inset-x-4 bottom-4 z-[100] mx-auto w-auto max-w-xl"
    >
      <div className="flex items-start gap-3.5 rounded-2xl border border-border/80 bg-card/95 p-4 shadow-2xl ring-1 ring-foreground/5 backdrop-blur">
        <img
          src="/icons/icon-192.png"
          alt=""
          aria-hidden="true"
          className="h-11 w-11 shrink-0 rounded-xl shadow-sm ring-1 ring-border"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-card-foreground">{title}</p>
              <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{description}</p>
            </div>
            {showInstall && (
              <button
                type="button"
                aria-label="Dismiss app install banner"
                onClick={dismissInstallBanner}
                className="-mr-1 -mt-1 shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {installPrompt && !installed && (
              <Button type="button" size="sm" onClick={() => void install()}>
                <Download className="h-3.5 w-3.5" />
                Install app
              </Button>
            )}
            {updateReady && (
              <Button type="button" size="sm" onClick={applyUpdate}>
                <RefreshCw className="h-3.5 w-3.5" />
                Reload to update
              </Button>
            )}
            {showInstall && (
              <Button asChild variant="outline" size="sm">
                <Link to="/pwa-install">Install &amp; offline help</Link>
              </Button>
            )}
            {registrationError && (
              <Button asChild variant="outline" size="sm">
                <Link to="/pwa-install">Installation help</Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
