import { createFileRoute } from "@tanstack/react-router";
import { StocktakingLandingPage } from "@/features/landing/LandingPages";

const title = "Stock-taking services — BrathaMatu";
const description =
  "Request professional stock counts, approve the quote and follow counting, QA review and variance results in one dashboard. Trained stock takers, scheduled or on-demand.";

export const Route = createFileRoute("/stock-taking")({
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
  component: StocktakingLandingPage,
});
