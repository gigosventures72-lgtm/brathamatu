import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { AppWindow, Download, Globe, MonitorDown, ShieldCheck, Smartphone } from "lucide-react";
import { usePublicDesktopRelease } from "../../lib/releases/hooks";
import { useHasSession } from "../home/useHasSession";
import { SiteFooter } from "../home/SiteFooter";
import { SiteHeader } from "../home/SiteHeader";

type DesktopPlatform = "windows" | "macos" | "linux";
type AppType = "desktop" | "web" | "android";

function detectPlatform(): DesktopPlatform | null {
  if (typeof navigator === "undefined") return null;
  const agent = navigator.userAgent.toLowerCase();
  if (agent.includes("windows")) return "windows";
  if (agent.includes("macintosh") || agent.includes("mac os")) return "macos";
  if (agent.includes("linux")) return "linux";
  return null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function installInstructions(platform: DesktopPlatform, format: string): string[] {
  if (platform === "windows") {
    return [
      `Open the downloaded ${format.toUpperCase()} installer and follow its setup prompts.`,
      "Launch BrathaMatu from the Start menu or the installed desktop shortcut.",
    ];
  }
  if (platform === "macos" && format === "dmg") {
    return [
      "Open the DMG and drag BrathaMatu into Applications.",
      "Launch it from Applications only after macOS confirms the developer signature.",
    ];
  }
  if (platform === "macos" && format === "pkg") {
    return [
      "Open the PKG and follow the macOS installer prompts.",
      "Launch BrathaMatu from Applications only after macOS confirms the developer signature.",
    ];
  }
  if (platform === "macos") {
    return [
      "Extract the ZIP and move BrathaMatu into Applications.",
      "Launch it only after macOS confirms the developer signature.",
    ];
  }
  if (format === "appimage") {
    return [
      "Save the AppImage, mark it executable in your file manager, then open it.",
      "If your Linux desktop asks to trust the application, verify the published signature first.",
    ];
  }
  if (format === "deb") {
    return [
      "Open the DEB package with your Linux package installer and follow its prompts.",
      "Launch BrathaMatu from your applications menu.",
    ];
  }
  return [
    "Open the RPM package with your Linux package installer and follow its prompts.",
    "Launch BrathaMatu from your applications menu.",
  ];
}

export function DownloadCenterPage({
  initialAppType,
  initialPlatform,
}: {
  initialAppType?: AppType;
  initialPlatform?: DesktopPlatform;
}) {
  const hasSession = useHasSession();
  const releases = usePublicDesktopRelease();
  const detectedPlatform = detectPlatform();
  const [appType, setAppType] = useState<AppType>(
    initialAppType ?? (detectedPlatform ? "desktop" : "web"),
  );
  const [selectedPlatform, setSelectedPlatform] = useState<DesktopPlatform>(
    initialPlatform ?? detectedPlatform ?? "windows",
  );
  const release = releases.data?.release;
  const platformArtifacts =
    release?.artifacts.filter((artifact) => artifact.platform === selectedPlatform) ?? [];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader hasSession={hasSession} />
      <main className="container-site min-h-[65vh] py-16 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <div className="flex items-center gap-4">
            <img
              src="/icons/icon-192.png"
              alt="BrathaMatu app icon"
              width={64}
              height={64}
              className="h-16 w-16 shrink-0 rounded-2xl shadow-card ring-1 ring-border"
            />
            <div>
              <p className="eyebrow">BrathaMatu applications</p>
              <h1 className="headline mt-1 text-4xl text-foreground sm:text-5xl">Downloads</h1>
            </div>
          </div>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground">
            Get the latest approved BrathaMatu desktop release or install the web app as a PWA — a
            dedicated app window with offline stocktake support. Always verify the published
            checksum and operating-system signature before installing.
          </p>

          <fieldset className="mt-8">
            <legend className="text-sm font-semibold text-foreground">Choose your app type</legend>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-4 rounded-2xl border bg-card p-5 transition-all ${
                  appType === "desktop"
                    ? "border-primary ring-2 ring-primary/20"
                    : "border-border hover:border-primary/40"
                }`}
              >
                <input
                  type="radio"
                  name="app-type"
                  value="desktop"
                  checked={appType === "desktop"}
                  onChange={() => setAppType("desktop")}
                  className="mt-1"
                />
                <span>
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <AppWindow className="h-4 w-4 text-primary" aria-hidden="true" />
                    Desktop app
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                    A native BrathaMatu window for Windows, macOS and Linux — built for tills, back
                    offices and stockrooms.
                  </span>
                </span>
              </label>
              <label
                className={`flex cursor-pointer items-start gap-4 rounded-2xl border bg-card p-5 transition-all ${
                  appType === "web"
                    ? "border-primary ring-2 ring-primary/20"
                    : "border-border hover:border-primary/40"
                }`}
              >
                <input
                  type="radio"
                  name="app-type"
                  value="web"
                  checked={appType === "web"}
                  onChange={() => setAppType("web")}
                  className="mt-1"
                />
                <span>
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Globe className="h-4 w-4 text-primary" aria-hidden="true" />
                    Web app (PWA)
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                    Install BrathaMatu from your browser on any device — dedicated window,
                    home-screen icon and offline counting.
                  </span>
                </span>
              </label>
              <label
                className={`flex cursor-pointer items-start gap-4 rounded-2xl border bg-card p-5 transition-all sm:col-span-2 ${
                  appType === "android"
                    ? "border-primary ring-2 ring-primary/20"
                    : "border-border hover:border-primary/40"
                }`}
              >
                <input
                  type="radio"
                  name="app-type"
                  value="android"
                  checked={appType === "android"}
                  onChange={() => setAppType("android")}
                  className="mt-1"
                />
                <span>
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Smartphone className="h-4 w-4 text-primary" aria-hidden="true" />
                    Android app (APK)
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                    A native installable package for Android phones and tablets — sideload the APK
                    or install it from the Play Store once published.
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Jump to a device:</span>
            {(
              [
                { label: "Windows", platform: "windows" as const },
                { label: "macOS", platform: "macos" as const },
                { label: "Linux", platform: "linux" as const },
              ] as const
            ).map((device) => (
              <button
                key={device.label}
                type="button"
                onClick={() => {
                  setAppType("desktop");
                  setSelectedPlatform(device.platform);
                }}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  appType === "desktop" && selectedPlatform === device.platform
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-foreground/80 hover:border-primary/40"
                }`}
              >
                {device.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAppType("android")}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                appType === "android"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-foreground/80 hover:border-primary/40"
              }`}
            >
              Android (APK)
            </button>
            <button
              type="button"
              onClick={() => setAppType("web")}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                appType === "web"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-foreground/80 hover:border-primary/40"
              }`}
            >
              iPhone &amp; iPad
            </button>
          </div>

          {appType === "web" && (
            <section
              aria-labelledby="pwa-download"
              className="mt-6 overflow-hidden rounded-2xl border border-primary/30 bg-primary/5"
            >
              <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:p-7">
                <img
                  src="/icons/icon-192.png"
                  alt="BrathaMatu app icon"
                  width={72}
                  height={72}
                  className="h-16 w-16 shrink-0 rounded-2xl shadow-card ring-1 ring-border"
                />
                <div className="flex-1">
                  <h2 id="pwa-download" className="text-xl font-semibold text-foreground">
                    Install the web app
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Add BrathaMatu to your device from any supported browser — it opens in its own
                    window with a home-screen icon, keeps stocktake counts safe offline, and updates
                    itself in the background.
                  </p>
                  <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs font-medium text-foreground/80">
                    <li className="flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                      Works on phones, tablets and computers
                    </li>
                    <li className="flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                      Offline stocktake queue included
                    </li>
                  </ul>
                </div>
                <Link
                  to="/pwa-install"
                  className="inline-flex shrink-0 items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Install the web app
                </Link>
              </div>
            </section>
          )}

          {appType === "android" && (
            <section
              aria-labelledby="android-download"
              className="mt-6 rounded-2xl border border-border bg-card p-6 sm:p-7"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Smartphone className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 id="android-download" className="text-xl font-semibold text-foreground">
                  BrathaMatu for Android
                </h2>
              </div>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                The Android app is packaged as a signed APK built on the Trusted Web Activity
                wrapper — it runs the full BrathaMatu workspace natively on Android phones and
                tablets. The first signed release is being prepared; it will appear here for
                download as soon as it is published.
              </p>
              <ul className="mt-4 grid gap-2 text-sm text-foreground/80 sm:grid-cols-2">
                <li className="flex items-start gap-2">
                  <ShieldCheck
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  Full workspace: POS, stock-taking, inventory and reports
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  Offline counting with automatic sync
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  Home-screen icon and app shortcuts for POS and stock-taking
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  Always runs the latest published version of the web app
                </li>
              </ul>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  to="/pwa-install"
                  className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Install the web app now
                </Link>
                <button
                  type="button"
                  onClick={() => setAppType("web")}
                  className="inline-flex items-center gap-2 rounded-full border border-border px-5 py-3 text-sm font-semibold text-foreground hover:border-primary/40"
                >
                  How PWA install works
                </button>
              </div>
              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                Until the signed APK is published you can install BrathaMatu on Android today from
                Chrome — it adds a home-screen icon and keeps counting offline, exactly like the
                native package will.
              </p>
            </section>
          )}

          {appType === "desktop" && releases.isLoading && (
            <p
              className="mt-10 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground"
              role="status"
            >
              Checking for an approved desktop release…
            </p>
          )}
          {appType === "desktop" && releases.isError && (
            <div
              role="alert"
              className="mt-10 rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive"
            >
              <p>
                {releases.error instanceof Error
                  ? releases.error.message
                  : "Release information is temporarily unavailable."}
              </p>
              <button
                type="button"
                onClick={() => void releases.refetch()}
                className="mt-3 rounded-full border border-destructive/40 px-4 py-2 font-medium hover:bg-destructive/10"
              >
                Retry release check
              </button>
            </div>
          )}
          {appType === "desktop" && !releases.isLoading && !releases.isError && !release && (
            <div className="mt-10 rounded-2xl border border-border bg-card p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <AppWindow className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="text-xl font-semibold text-foreground">
                  No desktop release is available yet
                </h2>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Desktop downloads will appear here after a signed release has been reviewed and
                published. You can use BrathaMatu in your browser or install the PWA in the
                meantime.
              </p>
              <Link
                to="/pwa-install"
                className="mt-5 inline-flex rounded-full bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Install the web app
              </Link>
            </div>
          )}
          {appType === "desktop" && release && (
            <section aria-labelledby="latest-release" className="mt-10 space-y-6">
              <div className="rounded-2xl border border-border bg-card p-6">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
                  Latest stable release
                </p>
                <h2 id="latest-release" className="mt-2 text-2xl font-semibold text-foreground">
                  BrathaMatu {release.version}
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  {release.released_at
                    ? `Released ${new Date(release.released_at).toLocaleDateString()}`
                    : "Release date unavailable"}
                  {release.minimum_supported_version
                    ? ` · Minimum supported version ${release.minimum_supported_version}`
                    : ""}
                </p>
                <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-foreground/80">
                  {release.release_notes}
                </p>
              </div>

              <label
                className="block max-w-sm text-sm font-medium text-foreground"
                htmlFor="download-platform"
              >
                Choose your operating system
                <select
                  id="download-platform"
                  value={selectedPlatform}
                  onChange={(event) => setSelectedPlatform(event.target.value as DesktopPlatform)}
                  className="mt-2 block w-full rounded-xl border border-border bg-card px-3 py-2.5 text-foreground"
                >
                  <option value="windows">Windows</option>
                  <option value="macos">macOS</option>
                  <option value="linux">Linux</option>
                </select>
              </label>

              {platformArtifacts.length === 0 ? (
                <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
                  No desktop installer is published for {selectedPlatform} yet. Choose another
                  operating system or use the web app (PWA).
                </p>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {platformArtifacts.map((artifact, index) => (
                    <article
                      key={artifact.id}
                      className="rounded-2xl border border-border bg-card p-5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-semibold capitalize text-foreground">
                          {artifact.platform} · {artifact.architecture} ·{" "}
                          {artifact.format.toUpperCase()}
                        </h3>
                        <MonitorDown className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                      </div>
                      {artifact.platform === detectedPlatform && index === 0 && (
                        <p className="mt-1 text-xs font-semibold text-primary">
                          Recommended for this device
                        </p>
                      )}
                      <p className="mt-1 text-sm text-muted-foreground">
                        {formatBytes(artifact.file_size_bytes)} · Native desktop window for tills,
                        back offices and stockrooms
                      </p>
                      <p className="mt-4 text-xs font-medium text-muted-foreground">
                        SHA-256 checksum
                      </p>
                      <code className="mt-1 block break-all rounded-lg bg-muted p-2 text-xs text-foreground">
                        {artifact.sha256}
                      </code>
                      <p className="mt-3 text-xs text-muted-foreground">
                        Signature identity: {artifact.signer}
                        {artifact.signature_fingerprint
                          ? ` · ${artifact.signature_fingerprint}`
                          : ""}
                      </p>
                      <ol className="mt-4 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
                        {installInstructions(artifact.platform, artifact.format).map(
                          (instruction) => (
                            <li key={instruction}>{instruction}</li>
                          ),
                        )}
                      </ol>
                      <a
                        href={artifact.download_url}
                        className="mt-4 inline-flex text-sm font-semibold text-primary underline-offset-4 hover:underline"
                        rel="noopener noreferrer"
                      >
                        Download {artifact.format.toUpperCase()} for {artifact.platform}
                      </a>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {appType === "desktop" && (
            <p className="mt-10 text-xs leading-relaxed text-muted-foreground">
              BrathaMatu will not restart the desktop app while unsynced work is detected. Do not
              install an artifact unless its checksum and signature match the release information
              above.
            </p>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
