import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Download,
  Laptop,
  MonitorSmartphone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  WifiOff,
} from "lucide-react";
import posImage from "@/assets/home/pos.webp";
import { SiteFooter } from "@/features/home/SiteFooter";
import { SiteHeader } from "@/features/home/SiteHeader";
import { useHasSession } from "@/features/home/useHasSession";

export const Route = createFileRoute("/pwa-install")({
  component: PwaInstallPage,
});

const benefits = [
  {
    icon: MonitorSmartphone,
    title: "Its own app window",
    description:
      "BrathaMatu opens in a dedicated window — no browser tabs or address bar in the way at the till.",
  },
  {
    icon: WifiOff,
    title: "Keeps working offline",
    description:
      "Stocktake counts are saved to the device's encrypted offline queue and sync when you reconnect.",
  },
  {
    icon: RefreshCw,
    title: "Always up to date",
    description:
      "New versions download in the background and activate when you reload — your data is never cleared.",
  },
];

function PwaInstallPage() {
  const hasSession = useHasSession();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader hasSession={hasSession} />
      <main className="container-site min-h-[65vh] py-12 sm:py-16">
        <div className="mx-auto max-w-4xl">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to BrathaMatu
          </Link>

          <header className="mt-8 flex flex-col gap-6 sm:flex-row sm:items-center">
            <img
              src="/icons/icon-192.png"
              alt="BrathaMatu app icon"
              width={88}
              height={88}
              className="h-20 w-20 shrink-0 rounded-2xl shadow-card ring-1 ring-border sm:h-24 sm:w-24"
            />
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-primary">
                App guide
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                Install BrathaMatu
              </h1>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
                Add BrathaMatu to your phone, tablet or computer for a dedicated app window, a
                home-screen icon and offline stocktake support. Installation options depend on your
                browser and operating system.
              </p>
            </div>
          </header>

          <section className="mt-8 overflow-hidden rounded-2xl border border-border bg-card shadow-card">
            <div className="grid gap-0 sm:grid-cols-[1.1fr_1fr]">
              <div className="p-6 sm:p-8">
                <h2 className="text-xl font-semibold">Why install the app?</h2>
                <ul className="mt-5 space-y-4">
                  {benefits.map((benefit) => (
                    <li key={benefit.title} className="flex gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <benefit.icon className="h-4.5 w-4.5" aria-hidden="true" />
                      </span>
                      <span>
                        <span className="block text-sm font-semibold text-foreground">
                          {benefit.title}
                        </span>
                        <span className="mt-0.5 block text-sm leading-relaxed text-muted-foreground">
                          {benefit.description}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="relative min-h-48 bg-night sm:min-h-full">
                <img
                  src={posImage}
                  alt="BrathaMatu point of sale running on a tablet at a retail counter"
                  className="absolute inset-0 h-full w-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-night/80 via-night/20 to-transparent" />
                <p className="absolute bottom-4 left-5 right-5 text-sm font-medium text-night-foreground">
                  One install covers stock-taking, POS and inventory across every branch.
                </p>
              </div>
            </div>
          </section>

          <section className="mt-8 rounded-2xl border border-border bg-card p-5 shadow-card">
            <h2 className="text-sm font-semibold text-foreground">
              Get the download for your device
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {(
                [
                  {
                    label: "Windows",
                    search: { app: "desktop", os: "windows" } as const,
                  },
                  {
                    label: "macOS",
                    search: { app: "desktop", os: "macos" } as const,
                  },
                  {
                    label: "Linux",
                    search: { app: "desktop", os: "linux" } as const,
                  },
                  { label: "Android", search: { app: "android" } as const },
                  { label: "iPhone & iPad", search: { app: "web" } as const },
                ] as const
              ).map((device) => (
                <Link
                  key={device.label}
                  to="/download"
                  search={device.search}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {device.label}
                </Link>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Desktop links open the signed installer downloads. Android opens the native APK
              download; iPhone and iPad use the web app install — follow the matching guide below.
            </p>
          </section>

          <h2 className="mt-12 text-xl font-semibold tracking-tight">Choose your device</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <section className="rounded-2xl border border-border bg-card p-6 shadow-card">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Laptop className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="text-lg font-semibold">Desktop — Chrome or Edge</h3>
              </div>
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>Open BrathaMatu in Chrome or Edge over HTTPS.</li>
                <li>
                  Select the <strong>install icon</strong> in the address bar, or open the browser
                  menu and choose <strong>Install BrathaMatu</strong> or <strong>Apps</strong>.
                </li>
                <li>Confirm — BrathaMatu opens in its own window with its own taskbar icon.</li>
              </ol>
              <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                If the install option is missing, update the browser to its latest version and make
                sure you are signed in to BrathaMatu.
              </p>
              <Link
                to="/download"
                search={{ app: "desktop" }}
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Prefer a native app? Get desktop downloads
              </Link>
            </section>

            <section className="rounded-2xl border border-border bg-card p-6 shadow-card">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Smartphone className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="text-lg font-semibold">Android</h3>
              </div>
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>Open BrathaMatu in Chrome.</li>
                <li>
                  Open the browser menu (⋮) and choose <strong>Install app</strong> or{" "}
                  <strong>Add to Home screen</strong>.
                </li>
                <li>
                  Tap <strong>Install</strong> — the BrathaMatu icon appears on your home screen.
                </li>
              </ol>
              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                Ideal for counters and stockrooms — the installed app keeps counting sessions and
                syncs them automatically when the connection returns. A signed Android APK installer
                is being prepared for the download centre; this web app install gives you the same
                full experience today.
              </p>
              <Link
                to="/download"
                search={{ app: "android" }}
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Check Android APK availability
              </Link>
            </section>

            <section className="rounded-2xl border border-border bg-card p-6 shadow-card sm:col-span-2">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Download className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="text-lg font-semibold">iPhone and iPad</h3>
              </div>
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground sm:columns-2 sm:gap-8">
                <li>
                  Open BrathaMatu in <strong>Safari</strong> — other browsers cannot install web
                  apps on iOS.
                </li>
                <li>
                  Tap the <strong>Share</strong> button (square with arrow).
                </li>
                <li>
                  Scroll down and choose <strong>Add to Home Screen</strong>, then tap{" "}
                  <strong>Add</strong>.
                </li>
              </ol>
              <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                iOS does not offer the automatic install prompt used on Android, and some offline
                and background capabilities differ by iOS version — keep Safari updated for the best
                experience.
              </p>
              <Link
                to="/download"
                search={{ app: "web" }}
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Open the download centre for iPhone &amp; iPad
              </Link>
            </section>
          </div>

          <section className="mt-6 rounded-2xl border border-border bg-muted/40 p-6">
            <h2 className="text-lg font-semibold">Offline use and updates</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              The installed app caches the workspace so pages open quickly, and stocktake entries
              saved to the offline queue remain on this device — encrypted — until they sync. This
              does not make every screen or API available offline, so keep a connection for payments
              and approvals. App updates wait for open BrathaMatu tabs to close and never clear the
              stocktake database.
            </p>
          </section>

          <p className="mt-6 text-sm text-muted-foreground">
            Need help?{" "}
            <Link to="/support" className="font-medium text-primary underline">
              Contact support
            </Link>
            .
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
