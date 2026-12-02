import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { usePublicDesktopRelease } from "../../lib/releases/hooks";
import { useHasSession } from "../home/useHasSession";
import { SiteFooter } from "../home/SiteFooter";
import { SiteHeader } from "../home/SiteHeader";

type DesktopPlatform = "windows" | "macos" | "linux";
type AppType = "desktop" | "web";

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

export function DownloadCenterPage() {
  const hasSession = useHasSession();
  const releases = usePublicDesktopRelease();
  const detectedPlatform = detectPlatform();
  const [appType, setAppType] = useState<AppType>(detectedPlatform ? "desktop" : "web");
  const [selectedPlatform, setSelectedPlatform] = useState<DesktopPlatform>(
    detectedPlatform ?? "windows",
  );
  const release = releases.data?.release;
  const platformArtifacts =
    release?.artifacts.filter((artifact) => artifact.platform === selectedPlatform) ?? [];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader hasSession={hasSession} />
      <main className="container-site min-h-[65vh] py-16 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <p className="eyebrow">BrathaMatu applications</p>
          <h1 className="headline mt-3 text-4xl text-foreground sm:text-5xl">Downloads</h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground">
            Get the latest approved BrathaMatu desktop release or install the web app as a PWA.
            Always verify the published checksum and operating-system signature before installing.
          </p>

          <fieldset className="mt-8 rounded-2xl border border-border bg-card p-5">
            <legend className="px-2 text-sm font-semibold text-foreground">
              Choose your app type
            </legend>
            <div className="flex flex-wrap gap-6">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <input
                  type="radio"
                  name="app-type"
                  value="desktop"
                  checked={appType === "desktop"}
                  onChange={() => setAppType("desktop")}
                />
                Desktop app
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <input
                  type="radio"
                  name="app-type"
                  value="web"
                  checked={appType === "web"}
                  onChange={() => setAppType("web")}
                />
                Web app (PWA)
              </label>
            </div>
          </fieldset>

          {appType === "web" && (
            <section
              aria-labelledby="pwa-download"
              className="mt-6 rounded-2xl border border-primary/30 bg-primary/5 p-6"
            >
              <h2 id="pwa-download" className="text-xl font-semibold text-foreground">
                Install the web app
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Use BrathaMatu in a supported browser and add it to your device from the
                installation guide.
              </p>
              <Link
                to="/pwa-install"
                className="mt-5 inline-flex rounded-full bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Install the web app
              </Link>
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
              <h2 className="text-xl font-semibold text-foreground">
                No desktop release is available yet
              </h2>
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
                      <h3 className="font-semibold capitalize text-foreground">
                        {artifact.platform} · {artifact.architecture} ·{" "}
                        {artifact.format.toUpperCase()}
                      </h3>
                      {artifact.platform === detectedPlatform && index === 0 && (
                        <p className="mt-1 text-xs font-semibold text-primary">
                          Recommended for this device
                        </p>
                      )}
                      <p className="mt-1 text-sm text-muted-foreground">
                        {formatBytes(artifact.file_size_bytes)}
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
