/**
 * Hardware abstraction layer for barcode scanners and printers.
 * Provides a unified interface for different scanner/printer types.
 */

export type ScannerType =
  "keyboard-wedge" | "usb-hid" | "bluetooth" | "camera" | "serial" | "network";

export type PrinterType =
  "browser" | "escpos-usb" | "escpos-network" | "escpos-serial" | "label-printer";

export interface ScannerConfig {
  type: ScannerType;
  prefix?: string;
  suffix?: string;
  timeout?: number;
  interKeyDelay?: number;
}

export interface PrinterConfig {
  type: PrinterType;
  connectionString?: string;
  paperWidth?: number;
  encoding?: "utf-8" | "cp437";
}

export interface ScanResult {
  barcode: string;
  timestamp: number;
  source: ScannerType;
}

interface DetectedBarcode {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}

type BarcodeDetectorConstructor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export interface PrintJob {
  content: string | Uint8Array;
  type: "receipt" | "label" | "document";
  copies?: number;
}

/**
 * Abstract barcode scanner interface
 */
export abstract class BarcodeScanner {
  protected config: ScannerConfig;
  protected onScanCallback?: (result: ScanResult) => void;
  protected buffer = "";
  protected lastKeyTime = 0;

  constructor(config: ScannerConfig) {
    this.config = config;
  }

  abstract start(): Promise<void>;
  abstract stop(): Promise<void>;

  protected handleKeyPress(key: string, timestamp: number): void {
    const interKeyDelay = this.config.interKeyDelay ?? 50;
    const isFastTyping = timestamp - this.lastKeyTime < interKeyDelay;

    if (isFastTyping || this.buffer.length > 0) {
      this.buffer += key;
      this.lastKeyTime = timestamp;

      // Check for suffix (usually Enter)
      if (this.config.suffix && key === this.config.suffix) {
        this.processBuffer();
      }
    } else {
      this.buffer = key;
      this.lastKeyTime = timestamp;
    }
  }

  private processBuffer(): void {
    const barcode = this.buffer.trim();
    this.buffer = "";

    if (barcode.length > 0 && this.onScanCallback) {
      this.onScanCallback({
        barcode,
        timestamp: Date.now(),
        source: this.config.type,
      });
    }
  }

  onScan(callback: (result: ScanResult) => void): void {
    this.onScanCallback = callback;
  }
}

/**
 * Keyboard wedge scanner (USB HID keyboard emulation)
 * Most common scanner type - works by typing barcode + Enter
 */
export class KeyboardWedgeScanner extends BarcodeScanner {
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;

  async start(): Promise<void> {
    this.keyHandler = (e: KeyboardEvent) => {
      // Ignore modifier keys and special keys
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta") return;

      // Only process printable characters and Enter
      if (e.key.length === 1 || e.key === "Enter") {
        e.preventDefault();
        this.handleKeyPress(e.key === "Enter" ? "\n" : e.key, Date.now());
      }
    };

    document.addEventListener("keydown", this.keyHandler);
  }

  async stop(): Promise<void> {
    if (this.keyHandler) {
      document.removeEventListener("keydown", this.keyHandler);
      this.keyHandler = null;
    }
    this.buffer = "";
  }
}

/**
 * Camera-based barcode scanner using BarcodeDetector API
 */
export class CameraScanner extends BarcodeScanner {
  private videoElement: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private detector: BarcodeDetectorLike | null = null;
  private scanInterval: number | null = null;

  async start(): Promise<void> {
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor })
      .BarcodeDetector;
    if (!Detector) {
      throw new Error("BarcodeDetector API not supported in this browser");
    }

    this.detector = new Detector({
      formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"],
    });

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });

    this.videoElement = document.createElement("video");
    this.videoElement.srcObject = this.stream;
    this.videoElement.play();

    this.scanInterval = window.setInterval(() => this.scanFrame(), 500);
  }

  async stop(): Promise<void> {
    if (this.scanInterval) {
      clearInterval(this.scanInterval);
      this.scanInterval = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    if (this.videoElement) {
      this.videoElement.remove();
      this.videoElement = null;
    }
  }

  private async scanFrame(): Promise<void> {
    if (!this.detector || !this.videoElement || !this.onScanCallback) return;

    try {
      const barcodes = await this.detector.detect(this.videoElement);
      if (barcodes.length > 0) {
        const barcode = barcodes[0].rawValue;
        this.onScanCallback({
          barcode,
          timestamp: Date.now(),
          source: this.config.type,
        });
      }
    } catch (error) {
      console.error("Barcode detection error:", error);
    }
  }
}

/**
 * Abstract printer interface
 */
export abstract class Printer {
  protected config: PrinterConfig;

  constructor(config: PrinterConfig) {
    this.config = config;
  }

  abstract print(job: PrintJob): Promise<void>;
  abstract isAvailable(): Promise<boolean>;
}

/**
 * Browser print (window.print)
 */
export class BrowserPrinter extends Printer {
  async print(job: PrintJob): Promise<void> {
    const printWindow = window.open("", "_blank", "width=420,height=720");
    if (!printWindow) {
      throw new Error("Pop-ups are blocked. Please allow pop-ups to print.");
    }

    const content =
      typeof job.content === "string" ? job.content : new TextDecoder().decode(job.content);

    printWindow.document.write(`<!doctype html>
      <html><head><meta charset="utf-8"><title>Print</title>
      <style>
        body { font-family: monospace; font-size: 12px; margin: 0; padding: 10px; }
        pre { white-space: pre-wrap; word-wrap: break-word; }
        @media print { body { margin: 0; } }
      </style>
      </head><body><pre>${this.escapeHtml(content)}</pre>
      <script>window.onload = () => { window.print(); }</script>
      <script>(function(){var done=false;function close(){if(done)return;done=true;setTimeout(function(){try{window.close()}catch(e){}},100)}window.addEventListener("afterprint",close);var mq=window.matchMedia("print");if(mq.addEventListener){mq.addEventListener("change",function(e){if(!e.matches)close()})}})();</script>
      </body></html>`);
    printWindow.document.close();
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  private escapeHtml(text: string): string {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }
}

/**
 * ESC/POS network printer
 */
export class EscPosNetworkPrinter extends Printer {
  async print(job: PrintJob): Promise<void> {
    // ESC/POS commands for network printing
    const escpos = this.generateEscPos(job);

    // Send to network printer via HTTP or raw socket
    // This is a placeholder - actual implementation depends on printer model
    console.log("ESC/POS print job:", escpos);
  }

  async isAvailable(): Promise<boolean> {
    // Check if printer is reachable
    return false; // Placeholder
  }

  private generateEscPos(job: PrintJob): Uint8Array {
    const commands: number[] = [];

    // Initialize printer
    commands.push(0x1b, 0x40); // ESC @

    // Set text alignment
    commands.push(0x1b, 0x61, 0x01); // Center

    // Print content
    const content =
      typeof job.content === "string" ? job.content : new TextDecoder().decode(job.content);
    for (let i = 0; i < content.length; i++) {
      commands.push(content.charCodeAt(i));
    }

    // Line feed
    commands.push(0x0a);

    // Cut paper
    commands.push(0x1d, 0x56, 0x42, 0x00); // GS V B 0

    return new Uint8Array(commands);
  }
}

/**
 * Scanner factory
 */
export class ScannerFactory {
  static create(config: ScannerConfig): BarcodeScanner {
    switch (config.type) {
      case "keyboard-wedge":
        return new KeyboardWedgeScanner(config);
      case "camera":
        return new CameraScanner(config);
      default:
        throw new Error(`Scanner type ${config.type} not yet implemented`);
    }
  }
}

/**
 * Printer factory
 */
export class PrinterFactory {
  static create(config: PrinterConfig): Printer {
    switch (config.type) {
      case "browser":
        return new BrowserPrinter(config);
      case "escpos-network":
        return new EscPosNetworkPrinter(config);
      default:
        throw new Error(`Printer type ${config.type} not yet implemented`);
    }
  }
}
