import { createFileRoute } from "@tanstack/react-router";
import { PosLandingPage } from "@/features/landing/LandingPages";

const title = "BrathaMatu POS — point of sale with live stock";
const description =
  "Sell from registered terminals with shift management and cash, M-Pesa, card or mixed payments. Every sale updates your stock record instantly.";

export const Route = createFileRoute("/brathamatu-pos")({
  ssr: false,
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: "index, follow" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
  }),
  component: PosLandingPage,
});
