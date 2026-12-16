import { createFileRoute } from "@tanstack/react-router";
import { PosStocktakingIntegrationPage } from "@/features/landing/LandingPages";

const title = "POS + stock-taking integration — Brathamatu";
const description =
  "Physical counts that reconcile with your till. BrathaMatu POS records every sale; BrathaMatu stock-taking verifies what is on the shelf — variances surface automatically.";

export const Route = createFileRoute("/brathamatu-pos/stocktaking-integration")({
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
  component: PosStocktakingIntegrationPage,
});
