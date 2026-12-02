import { createFileRoute } from "@tanstack/react-router";
import { DownloadCenterPage } from "@/features/downloads/DownloadCenterPage";

export const Route = createFileRoute("/download")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "BrathaMatu downloads" },
      {
        name: "description",
        content: "Download approved BrathaMatu desktop releases or install the PWA.",
      },
      { name: "robots", content: "index, follow" },
    ],
  }),
  component: DownloadCenterPage,
});
