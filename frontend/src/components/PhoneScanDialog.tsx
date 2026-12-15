import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { QrCode, Smartphone } from "lucide-react";
import { Alert, Button } from "./ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { ApiError, getStoredTenantId } from "../lib/api/client";
import { useCurrentUser } from "../lib/auth/hooks";
import {
  createScanSession,
  fetchScanEvents,
  revokeScanSession,
  type ScanSession,
} from "../lib/api/scanRelay";

const POLL_MS = 1500;
const MAX_RECENT = 8;

/** Render a QR code as inline SVG (crisp at any size, no image request). */
function qrCodeSvg(text: string, pixelSize: number): string {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const count = qr.modules.size;
  const cells: string[] = [];
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.modules.get(row, col)) {
        cells.push(`<rect x="${col}" y="${row}" width="1" height="1"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${count} ${count}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges"><rect width="${count}" height="${count}" fill="#ffffff"/><g fill="#000000">${cells.join("")}</g></svg>`;
}

/**
 * Shows a QR code that turns any phone into a barcode scanner for this
 * screen. The phone relays each scanned code back here via a short-lived,
 * token-gated session — no login needed on the phone.
 */
export function PhoneScanDialog({
  open,
  onOpenChange,
  mode,
  tenantId,
  onScan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "pos" | "stocktake";
  tenantId?: string | null;
  onScan: (barcode: string) => void;
}) {
  const { data: user } = useCurrentUser();
  const effectiveTenantId =
    tenantId ?? user?.current_tenant?.id ?? getStoredTenantId() ?? null;

  const [session, setSession] = useState<ScanSession | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [scanUrl, setScanUrl] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [scanCount, setScanCount] = useState(0);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const lastIdRef = useRef(0);
  const sessionRef = useRef<ScanSession | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const close = useCallback(
    (next: boolean) => {
      if (!next && sessionRef.current && effectiveTenantId) {
        void revokeScanSession(effectiveTenantId, sessionRef.current.id).catch(() => {});
      }
      if (!next) {
        sessionRef.current = null;
        setSession(null);
        setQrSvg(null);
        setScanUrl(null);
        setRecent([]);
        setScanCount(0);
        setEnded(false);
        setError(null);
        lastIdRef.current = 0;
      }
      onOpenChange(next);
    },
    [effectiveTenantId, onOpenChange],
  );

  // Create a fresh session each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    if (!effectiveTenantId) {
      setError("No active business session — sign in to a business first.");
      return;
    }
    let cancelled = false;
    setCreating(true);
    setError(null);
    createScanSession(effectiveTenantId, {
      mode,
      label: mode === "stocktake" ? "Stocktake count" : "POS terminal",
    })
      .then((created) => {
        if (cancelled) return;
        sessionRef.current = created;
        setSession(created);
        const url = `${window.location.origin}/scan/${created.token}`;
        setScanUrl(url);
        setQrSvg(qrCodeSvg(url, 180));
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError ? err.message : "Could not start the phone scanner session.",
        );
      })
      .finally(() => {
        if (!cancelled) setCreating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, effectiveTenantId, mode]);

  // Poll for scans relayed by the phone.
  useEffect(() => {
    if (!open || !session || ended) return;
    const timer = window.setInterval(() => {
      const current = sessionRef.current;
      const tenant = effectiveTenantId;
      if (!current || !tenant) return;
      fetchScanEvents(tenant, current.id, lastIdRef.current)
        .then((result) => {
          if (!result.active) {
            setEnded(true);
            return;
          }
          for (const event of result.events) {
            lastIdRef.current = Math.max(lastIdRef.current, event.id);
            onScanRef.current(event.barcode);
            setRecent((list) => [event.barcode, ...list].slice(0, MAX_RECENT));
            setScanCount((count) => count + 1);
          }
        })
        .catch(() => {
          // Transient poll failures are ignored — the next tick retries.
        });
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [open, session, ended, effectiveTenantId]);

  const modeLabel = mode === "stocktake" ? "stocktake count" : "POS sale";

  return (
    <Dialog open={open} onOpenChange={(next) => close(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
            Scan with your phone
          </DialogTitle>
          <DialogDescription>
            Point your phone's camera at the code, allow camera access, then scan barcodes —
            each one is sent straight to this {modeLabel} screen.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          {ended && (
            <Alert kind="info">
              This scanner session has ended. Close and reopen to get a fresh code.
            </Alert>
          )}

          {creating && !session && (
            <p className="py-8 text-center text-sm text-ws-muted">Preparing scanner…</p>
          )}

          {session && qrSvg && !ended && (
            <div className="rounded-xl border border-ws-line bg-white p-4">
              <div className="mx-auto w-fit rounded-lg border border-ws-line bg-white p-2">
                <div dangerouslySetInnerHTML={{ __html: qrSvg }} />
              </div>
              <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-xs text-ws-muted">
                <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                {scanUrl}
              </p>
            </div>
          )}

          {session && (
            <div className="rounded-xl border border-ws-line bg-ws-sunken/50 p-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-ws-text">
                  {scanCount} barcode{scanCount === 1 ? "" : "s"} received
                </span>
                <span className="flex items-center gap-1.5 text-xs text-ws-muted">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  Listening…
                </span>
              </div>
              {recent.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {recent.map((code, index) => (
                    <li
                      key={`${code}-${index}`}
                      className="truncate font-mono text-xs text-ws-muted"
                    >
                      {code}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <ol className="list-decimal space-y-1 pl-5 text-xs text-ws-muted">
            <li>Scan the QR code with your phone's camera app.</li>
            <li>Tap the link, allow camera access when asked.</li>
            <li>Point at each product barcode — scans appear here instantly.</li>
            <li>Keep this window open; closing it stops the scanner.</li>
          </ol>

          <Button variant="secondary" className="w-full" onClick={() => close(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
