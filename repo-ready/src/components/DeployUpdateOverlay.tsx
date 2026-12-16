import { useEffect, useRef, useState } from "react";
import { ArrowUpCircle, CheckCircle2 } from "lucide-react";
import { fetchDeployStatus, type DeployStatus } from "../lib/api/deploy";

const POLL_MS = 8000;
const RELOAD_DELAY_MS = 1500;
const DONE_FLAG_PREFIX = "brathamatu-deploy-finished:";

function doneFlagKey(finishedAt: string): string {
  return `${DONE_FLAG_PREFIX}${finishedAt}`;
}

/**
 * Blocks the whole app while a deployment is in progress. Polls the public
 * deploy-status endpoint; when the flag flips back to idle (or a deploy that
 * finished while the tab was away is detected via finished_at), it briefly
 * shows "complete" and reloads so users pick up the new bundle.
 */
export function DeployUpdateOverlay() {
  const [status, setStatus] = useState<DeployStatus | null>(null);
  const [finishing, setFinishing] = useState(false);
  const finishingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let reloadTimer: number | undefined;

    const finish = () => {
      if (finishingRef.current) return;
      finishingRef.current = true;
      setFinishing(true);
      reloadTimer = window.setTimeout(() => window.location.reload(), RELOAD_DELAY_MS);
    };

    const poll = async () => {
      try {
        const next = await fetchDeployStatus();
        if (cancelled) return;
        setStatus(next);

        if (next.active) return;

        // Reload once per completed deploy — keyed on finished_at so a deploy
        // that finished while the tab was closed/hidden still triggers it.
        if (next.finished_at) {
          const key = doneFlagKey(next.finished_at);
          if (window.localStorage.getItem(key) !== "1") {
            window.localStorage.setItem(key, "1");
            finish();
          }
        }
      } catch {
        // Status endpoint unreachable (e.g. mid-deploy blip) — keep last state.
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void poll();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearTimeout(reloadTimer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const visible = Boolean(status?.active) || finishing;
  if (!visible) return null;

  const progress =
    status?.progress !== null && status?.progress !== undefined
      ? Math.max(0, Math.min(100, status.progress))
      : null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-live="polite"
      aria-label="BrathaMatu update in progress"
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xl">
        {finishing ? (
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" aria-hidden="true" />
        ) : (
          <ArrowUpCircle className="mx-auto h-10 w-10 animate-pulse text-amber-500" aria-hidden="true" />
        )}
        <h2 className="mt-3 text-base font-semibold text-slate-900">
          {finishing ? "Update complete" : "Updating BrathaMatu"}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {finishing
            ? "Reloading to the latest version…"
            : (status?.message ?? "A new version is being deployed. Please wait — do not close this page.")}
        </p>
        {!finishing && (
          <div className="mt-4">
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress ?? undefined}
              aria-label="Deployment progress"
            >
              {progress !== null ? (
                <div
                  className="h-full rounded-full bg-amber-500 transition-[width] duration-700 ease-out"
                  style={{ width: `${progress}%` }}
                />
              ) : (
                <div className="h-full w-1/3 animate-[deploy-indeterminate_1.2s_ease-in-out_infinite] rounded-full bg-amber-500" />
              )}
            </div>
            <p className="mt-2 text-xs font-medium text-slate-400">
              {progress !== null ? `${progress}% complete` : "Working…"}
            </p>
          </div>
        )}
      </div>
      <style>{`@keyframes deploy-indeterminate{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}`}</style>
    </div>
  );
}
