import { createFileRoute } from "@tanstack/react-router";
import { PhoneScannerPage } from "@/features/scan/PhoneScannerPage";

// Public route: the phone scanning barcodes has no BrathaMatu session —
// access is gated only by the unguessable scan-session token in the URL.
export const Route = createFileRoute("/scan/$token")({
  ssr: false,
  component: PhoneScannerPage,
});
