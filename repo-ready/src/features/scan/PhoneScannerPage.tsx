import { useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { Camera, CheckCircle2, TriangleAlert } from "lucide-react";
import { ApiError } from "../../lib/api/client";
import {
  fetchPublicScanSession,
  submitPublicScan,
  type PublicScanSession,
} from "../../lib/api/scanRelay";

const VIDEO_ID = "phone-scan-view";
const SCAN_OPTIONS = {
  delayBetweenScanAttempts: 120,
  delayBetweenScanSuccess: 1200,
  tryPlayVideoTimeout: 8000,
} as const;

type CamPhase = "idle" | "starting" | "scanning" | "denied" | "error";

function endedMessage(err: unknown): string | null {
  if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
    return err.message;
  }
  return null;
}

/**
 * Public page a phone lands on after scanning the till's QR code. Uses the
 * phone camera to read barcodes and relays each code to the waiting till —
 * no login required, gated only by the unguessable session token.
 */
export function PhoneScannerPage() {
  const { token } = useParams({ strict: false }) as { token: string };
  const [manualCode, setManualCode] = useState("");
  const [scanCount, setScanCount] = useState(0);
  const [lastCode, setLastCode] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sessionEnded, setSessionEnded] = useState<string | null>(null);
  const [phase, setPhase] = useState<CamPhase>("idle");
  const [camError, setCamError] = useState<string | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const sessionQuery = useQuery({
    queryKey: ["public-scan-session", token],
    queryFn: () => fetchPublicScanSession(token),
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data as PublicScanSession | undefined;
      return data && !data.active ? false : 30_000;
    },
  });

  const session = sessionQuery.data;

  const stopCamera = useCallback(() => {
    controlsRef.current?.stop();
    controlsRef.current = null;
    const stream = videoRef.current?.srcObject;
    if (stream instanceof MediaStream) {
      stream.getTracks().forEach((track) => track.stop());
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const sendCode = useCallback(
    async (raw: string) => {
      const code = raw.trim();
      if (code === "" || sessionEnded) return;
      setSendError(null);
      try {
        await submitPublicScan(token, code);
        setLastCode(code);
        setScanCount((count) => count + 1);
      } catch (err) {
        const ended = endedMessage(err);
        if (ended) {
          setSessionEnded(ended);
          stopCamera();
          setPhase("idle");
        } else {
          setSendError(err instanceof ApiError ? err.message : "Could not send the code.");
        }
      }
    },
    [token, sessionEnded, stopCamera],
  );

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase("error");
      setCamError("This browser cannot access the camera. Type the code below instead.");
      return;
    }
    setPhase("starting");
    setCamError(null);
    try {
      const reader = new BrowserMultiFormatReader(undefined, SCAN_OPTIONS);
      const controls = await reader.decodeFromVideoDevice(undefined, VIDEO_ID, (result) => {
        const text = result?.getText?.().trim();
        if (text) void sendCode(text);
      });
      controlsRef.current = controls;
      setPhase("scanning");
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      setPhase(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "error");
      setCamError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera access was blocked. Allow camera permission for this site, then try again — or type the code below."
          : "The camera could not be started. Type the code below instead.",
      );
    }
  }, [sendCode]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Auto-start the camera once the session is confirmed active.
  useEffect(() => {
    if (session?.active && phase === "idle" && !sessionEnded) {
      void startCamera();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.active, sessionEnded]);

  function handleManual(e: FormEvent) {
    e.preventDefault();
    void sendCode(manualCode);
    setManualCode("");
  }

  const modeLabel = session?.mode === "stocktake" ? "stocktake count" : "POS sale";

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col bg-slate-50 px-4 py-8">
      <header className="mb-6 text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
          BrathaMatu scanner
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          {session?.business ?? "Phone scanner"}
        </h1>
        {session && (
          <p className="mt-1 text-sm text-slate-500">
            Scanning for: <span className="font-medium text-slate-700">{modeLabel}</span>
            {session.label ? ` · ${session.label}` : ""}
          </p>
        )}
      </header>

      {sessionQuery.isLoading && (
        <p className="py-16 text-center text-sm text-slate-500">Checking scanner link…</p>
      )}

      {sessionQuery.isError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-center">
          <TriangleAlert className="mx-auto mb-2 h-8 w-8 text-red-500" aria-hidden="true" />
          <p className="font-semibold text-red-800">Scanner link unavailable</p>
          <p className="mt-1 text-sm text-red-700">
            {endedMessage(sessionQuery.error) ??
              "This link is invalid or the scanner has ended. Ask the till to show a new QR code."}
          </p>
        </div>
      )}

      {sessionEnded && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center">
          <TriangleAlert className="mx-auto mb-2 h-8 w-8 text-amber-500" aria-hidden="true" />
          <p className="font-semibold text-amber-800">Scanner session ended</p>
          <p className="mt-1 text-sm text-amber-700">{sessionEnded}</p>
        </div>
      )}

      {session?.active && !sessionEnded && (
        <>
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video
              id={VIDEO_ID}
              ref={videoRef}
              className="aspect-[4/3] w-full object-cover"
              playsInline
              muted
              autoPlay
            />
            {(phase === "scanning" || phase === "starting") && (
              <>
                <div className="pointer-events-none absolute inset-x-10 top-1/2 h-0.5 -translate-y-1/2 bg-red-500" />
                <p className="absolute inset-x-0 bottom-2 text-center text-xs font-medium text-white/90">
                  Align the barcode inside the line
                </p>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setPhase("idle");
                  }}
                  className="absolute right-2 top-2 rounded-lg bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800"
                >
                  Stop
                </button>
              </>
            )}
            {phase === "idle" && (
              <button
                type="button"
                onClick={() => void startCamera()}
                className="absolute inset-0 flex items-center justify-center gap-2 bg-slate-900/70 text-sm font-semibold text-white"
              >
                <Camera className="h-5 w-5" aria-hidden="true" />
                Start camera
              </button>
            )}
          </div>

          {camError && <p className="mt-3 text-center text-sm text-red-600">{camError}</p>}

          <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 text-center">
            <p className="text-3xl font-bold text-slate-900">{scanCount}</p>
            <p className="text-xs uppercase tracking-wide text-slate-400">codes sent</p>
            {lastCode && (
              <p className="mt-2 flex items-center justify-center gap-1.5 font-mono text-sm text-emerald-700">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {lastCode}
              </p>
            )}
            {sendError && <p className="mt-2 text-sm text-red-600">{sendError}</p>}
          </div>

          <form onSubmit={handleManual} className="mt-4 flex gap-2">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Or type a barcode…"
              inputMode="numeric"
              className="min-w-0 flex-1 rounded-xl border border-slate-300 px-4 py-3 text-base focus:border-brand-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700"
            >
              Send
            </button>
          </form>

          <p className="mt-6 text-center text-xs leading-relaxed text-slate-400">
            Keep this page open while scanning. Each barcode is sent to the till instantly —
            you can keep scanning without tapping anything.
          </p>
        </>
      )}
    </div>
  );
}
