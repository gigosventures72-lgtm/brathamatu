import { useCallback, useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import {
  Camera,
  Flashlight,
  FlashlightOff,
  Keyboard,
  RefreshCcw,
  ScanLine,
  Usb,
} from "lucide-react";
import { Alert, Button, Field } from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";

type ScanPhase = "idle" | "starting" | "scanning" | "denied" | "error";

// ZXing defaults to 500ms between decode attempts — too sluggish for a till.
// ~120ms keeps scans feeling instant while leaving headroom for decode time
// on low-end phones.
const SCAN_VIDEO_ID = "pos-barcode-view";

const SCAN_OPTIONS = {
  delayBetweenScanAttempts: 120,
  delayBetweenScanSuccess: 250,
  tryPlayVideoTimeout: 8000,
} as const;

function deviceLabel(device: MediaDeviceInfo, index: number): string {
  const label = device.label.trim();
  if (label === "") return `Camera ${index + 1}`;
  const lower = label.toLowerCase();
  if (lower.includes("back") || lower.includes("rear") || lower.includes("environment")) {
    return "Back camera";
  }
  if (lower.includes("front") || lower.includes("user") || lower.includes("facetime")) {
    return "Front camera";
  }
  return label;
}

async function listCameras(): Promise<MediaDeviceInfo[]> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((device) => device.kind === "videoinput");
  } catch {
    return [];
  }
}

/**
 * Barcode entry for the POS terminal: live camera scanning (any phone or
 * tablet with a rear camera), USB/Bluetooth scanner-gun instructions, and a
 * manual fallback. Detected codes are handed to the parent which performs
 * the catalogue lookup.
 */
export function BarcodeScanDialog({
  open,
  onOpenChange,
  onCode,
  busy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCode: (code: string) => void;
  busy?: boolean;
}) {
  const [manualCode, setManualCode] = useState("");
  const [phase, setPhase] = useState<ScanPhase>("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastScanned, setLastScanned] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const detectedRef = useRef(false);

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
    setTorchAvailable(false);
    setTorchOn(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setPhase("idle");
      setCameraError(null);
      setLastScanned(null);
      detectedRef.current = false;
    }
    return () => stopCamera();
  }, [open, stopCamera]);

  async function launchCamera(deviceId?: string) {
    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase("error");
      setCameraError(
        "This browser cannot access the camera. Use a USB or Bluetooth barcode scanner, or type the code below.",
      );
      return;
    }
    setPhase("starting");
    try {
      // Pass the element ID, not the ref: ZXing resolves it lazily after
      // getUserMedia resolves, so the preview is guaranteed mounted and
      // visible by then on every browser. Passing a stale/null element would
      // make ZXing create a detached <video> — camera running, no preview.
      const controls = await startScanner(deviceId);
      controlsRef.current = controls;
      setTorchAvailable(typeof controls.switchTorch === "function");
      setPhase("scanning");
      void listCameras().then(setCameras);
    } catch (err) {
      stopCamera();
      const name = err instanceof DOMException ? err.name : "";
      setPhase(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "error");
      setCameraError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera access was blocked. Allow camera permission for this site in your browser settings, then try again — or use a scanner below."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "No usable camera was found on this device. Use a USB or Bluetooth barcode scanner, or type the code below."
            : "The camera could not be started. Check that no other app is using it, then try again — or use a scanner below.",
      );
    }
  }

  async function startScanner(deviceId?: string) {
    const reader = new BrowserMultiFormatReader(undefined, SCAN_OPTIONS);
    const onResult = (result: { getText: () => string } | null | undefined) => {
      if (!result || detectedRef.current) return;
      detectedRef.current = true;
      const code = result.getText().trim();
      setLastScanned(code);
      stopCamera();
      setPhase("idle");
      onCode(code);
    };
    try {
      return await reader.decodeFromVideoDevice(deviceId, SCAN_VIDEO_ID, onResult);
    } catch (err) {
      // A remembered deviceId can go stale (camera unplugged, OS reassigned
      // ids) — fall back to the browser's preferred rear camera once.
      const name = err instanceof DOMException ? err.name : "";
      if (deviceId && (name === "OverconstrainedError" || name === "NotFoundError")) {
        return await reader.decodeFromVideoDevice(undefined, SCAN_VIDEO_ID, onResult);
      }
      throw err;
    }
  }

  function toggleTorch() {
    const controls = controlsRef.current;
    if (!controls?.switchTorch) return;
    const next = !torchOn;
    void controls
      .switchTorch(next)
      .then(() => setTorchOn(next))
      .catch(() => setTorchOn(false));
  }

  async function startCamera() {
    setCameraError(null);
    setLastScanned(null);
    detectedRef.current = false;
    setCameras([]);
    setCameraIndex(0);
    await launchCamera();
  }

  async function switchCamera() {
    if (cameras.length < 2 || phase === "starting") return;
    stopCamera();
    detectedRef.current = false;
    setLastScanned(null);
    const next = (cameraIndex + 1) % cameras.length;
    setCameraIndex(next);
    await launchCamera(cameras[next]?.deviceId);
  }

  function submitManual() {
    const code = manualCode.trim();
    if (code === "") return;
    onCode(code);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Scan a barcode</DialogTitle>
          <DialogDescription>
            Use your phone or tablet camera, a USB/Bluetooth scanner, or type the code.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <section className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Camera className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Scan with camera
            </div>
            <p className="text-xs text-slate-500">
              Works on any phone, tablet or laptop with a camera — front or back. Point the camera
              at the barcode; it is added to the order automatically. Use the switch button if the
              wrong camera opened.
            </p>
            {phase !== "scanning" && (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => void startCamera()}
                loading={phase === "starting"}
                disabled={busy}
              >
                <span className="inline-flex items-center gap-2">
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Start camera scanner
                </span>
              </Button>
            )}
            {/* The video element stays mounted while the dialog is open so the
                scanner always has a real preview element to attach the camera
                stream to — it is only visually hidden between scans. */}
            <div
              className={
                phase === "scanning" || phase === "starting"
                  ? "relative overflow-hidden rounded-xl bg-black"
                  : "hidden"
              }
            >
              <video
                id={SCAN_VIDEO_ID}
                ref={videoRef}
                className="aspect-[4/3] w-full object-cover"
                playsInline
                muted
                autoPlay
              />
              {(phase === "scanning" || phase === "starting") && (
                <>
                  <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80" />
                  <p className="absolute inset-x-0 bottom-2 text-center text-[11px] font-medium text-white/90">
                    {cameras.length > 1 && cameras[cameraIndex]
                      ? `${deviceLabel(cameras[cameraIndex], cameraIndex)} · `
                      : ""}
                    Align the barcode inside the line — scanning…
                  </p>
                  <div className="absolute left-2 top-2 flex gap-2">
                    {torchAvailable && (
                      <Button
                        variant="secondary"
                        className="!h-8 !px-3 !text-xs"
                        onClick={toggleTorch}
                        aria-pressed={torchOn}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {torchOn ? (
                            <FlashlightOff className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Flashlight className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {torchOn ? "Torch off" : "Torch"}
                        </span>
                      </Button>
                    )}
                    {cameras.length > 1 && (
                      <Button
                        variant="secondary"
                        className="!h-8 !px-3 !text-xs"
                        onClick={() => void switchCamera()}
                        disabled={phase === "starting"}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Switch camera
                        </span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      className="!h-8 !px-3 !text-xs"
                      onClick={() => {
                        stopCamera();
                        setPhase("idle");
                      }}
                    >
                      Stop
                    </Button>
                  </div>
                </>
              )}
            </div>
            {cameraError && <Alert kind="error">{cameraError}</Alert>}
            {lastScanned && (
              <p className="text-xs text-emerald-700">
                Scanned “{lastScanned}” — adding to the order…
              </p>
            )}
            {phase === "denied" && (
              <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-500">
                <li>Tap the camera icon in the browser's address bar.</li>
                <li>Choose “Allow” for camera access.</li>
                <li>Return here and tap “Start camera scanner” again.</li>
              </ol>
            )}
          </section>

          <section className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Usb className="h-4 w-4 text-slate-500" aria-hidden="true" />
              USB or Bluetooth scanner
            </div>
            <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-500">
              <li>
                <strong className="text-slate-700">USB scanner:</strong> plug it into the till or
                tablet — no setup needed, it types like a keyboard.
              </li>
              <li>
                <strong className="text-slate-700">Bluetooth scanner:</strong> put it in pairing
                mode, then pair it in the device's Bluetooth settings like any keyboard.
              </li>
              <li>
                Tap the <strong className="text-slate-700">product search box</strong> (or the
                barcode field below) and pull the scanner trigger — the code is typed and Enter adds
                the item to the order automatically.
              </li>
            </ol>
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Keyboard className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Type the code
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field
                  label="Barcode"
                  name="barcode"
                  value={manualCode}
                  onChange={(event) => setManualCode(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      submitManual();
                    }
                  }}
                  placeholder="Scan barcode and press Enter"
                />
              </div>
              <Button onClick={submitManual} loading={busy} disabled={manualCode.trim() === ""}>
                <span className="inline-flex items-center gap-2">
                  <ScanLine className="h-4 w-4" aria-hidden="true" />
                  Add
                </span>
              </Button>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
