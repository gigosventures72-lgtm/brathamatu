import { createFileRoute } from "@tanstack/react-router";
import { DownloadCenterPage } from "@/features/downloads/DownloadCenterPage";

export const Route = createFileRoute("/download")({
  ssr: false,
  validateSearch: (
    search: Record<string, unknown>,
  ): { app?: "desktop" | "web" | "android"; os?: "windows" | "macos" | "linux" } => ({
    app:
      search.app === "desktop" || search.app === "web" || search.app === "android"
        ? search.app
        : undefined,
    os:
      search.os === "windows" || search.os === "macos" || search.os === "linux"
        ? search.os
        : undefined,
  }),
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
  component: DownloadRoute,
});

function DownloadRoute() {
  const { app, os } = Route.useSearch();
  return <DownloadCenterPage initialAppType={app} initialPlatform={os} />;
}
