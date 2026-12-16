/**
 * Hardware service for managing scanners and printers.
 */

import {
  ScannerFactory,
  PrinterFactory,
  type ScannerConfig,
  type PrinterConfig,
  type ScanResult,
  type PrintJob,
} from "./scanner";

export class HardwareService {
  private scanner: any = null;
  private printer: any = null;
  private onScanCallback?: (result: ScanResult) => void;

  async initializeScanner(config: ScannerConfig): Promise<void> {
    this.scanner = ScannerFactory.create(config);
    this.scanner.onScan((result: ScanResult) => {
      this.onScanCallback?.(result);
    });
    await this.scanner.start();
  }

  async stopScanner(): Promise<void> {
    if (this.scanner) {
      await this.scanner.stop();
      this.scanner = null;
    }
  }

  onScan(callback: (result: ScanResult) => void): void {
    this.onScanCallback = callback;
  }

  async initializePrinter(config: PrinterConfig): Promise<void> {
    this.printer = PrinterFactory.create(config);
  }

  async print(job: PrintJob): Promise<void> {
    if (!this.printer) {
      throw new Error("Printer not initialized");
    }
    await this.printer.print(job);
  }

  async isPrinterAvailable(): Promise<boolean> {
    if (!this.printer) {
      return false;
    }
    return this.printer.isAvailable();
  }

  getScannerConfig(): ScannerConfig | null {
    return this.scanner?.config ?? null;
  }

  getPrinterConfig(): PrinterConfig | null {
    return this.printer?.config ?? null;
  }
}

// Singleton instance
export const hardwareService = new HardwareService();
