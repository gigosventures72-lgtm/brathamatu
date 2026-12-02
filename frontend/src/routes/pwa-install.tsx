import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Download, Laptop, Smartphone } from "lucide-react";

export const Route = createFileRoute("/pwa-install")({
  component: PwaInstallPage,
});

function PwaInstallPage() {
  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:px-6">
      <div className="mx-auto max-w-3xl">
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to BrathaMatu
        </Link>

        <header className="mt-8">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">App guide</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Install BrathaMatu</h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Add BrathaMatu to your device for a dedicated app window and quick access. Installation
            options depend on your browser and operating system.
          </p>
        </header>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-5">
            <div className="flex items-center gap-3">
              <Laptop className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="text-lg font-semibold">Desktop browsers</h2>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              In Chrome or Edge, select the install icon in the address bar, or open the browser
              menu and choose <strong>Install BrathaMatu</strong> or <strong>Apps</strong>. If the
              option is not shown, use the browser’s latest version and open this site over HTTPS.
            </p>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <div className="flex items-center gap-3">
              <Smartphone className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="text-lg font-semibold">Android</h2>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              In Chrome, open the menu and choose <strong>Install app</strong> or{" "}
              <strong>Add to Home screen</strong>, then follow the confirmation.
            </p>
          </section>

          <section className="rounded-xl border border-border bg-card p-5 sm:col-span-2">
            <div className="flex items-center gap-3">
              <Download className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="text-lg font-semibold">iPhone and iPad</h2>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Open BrathaMatu in Safari, tap <strong>Share</strong>, then choose{" "}
              <strong>Add to Home Screen</strong>. iOS does not provide the same automatic install
              prompt as Chrome; some background and offline capabilities also differ by iOS version.
            </p>
          </section>
        </div>

        <section className="mt-6 rounded-xl border border-border bg-muted/40 p-5">
          <h2 className="text-lg font-semibold">Offline use and updates</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            BrathaMatu provides a basic offline page and caches versioned application assets. This
            does not make every screen or API available offline. Stocktake entries already saved to
            the offline queue remain on this device until synchronization; keep the browser data
            intact and reconnect to sync them. App updates wait for open BrathaMatu tabs to close
            and do not clear the stocktake database.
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
  );
}
