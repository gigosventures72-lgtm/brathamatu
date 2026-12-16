import { expect, test } from "@playwright/test";

const releaseResponse = {
  data: {
    release: {
      id: "release-1",
      version: "1.0.0",
      release_notes: "Stable release.",
      minimum_supported_version: null,
      mandatory: false,
      released_at: "2026-11-25T00:00:00Z",
      artifacts: [
        {
          id: "windows-x64",
          platform: "windows",
          architecture: "x64",
          format: "exe",
          download_url: "https://communitygroup.co.ke/downloads/BrathaMatu-1.0.0-win-x64.exe",
          file_size_bytes: 1024,
          sha256: "a".repeat(64),
          signer: "BrathaMatu Ltd",
          signature_fingerprint: "ABCD1234",
          signature_method: "authenticode",
        },
        {
          id: "linux-x64",
          platform: "linux",
          architecture: "x64",
          format: "appimage",
          download_url:
            "https://communitygroup.co.ke/downloads/BrathaMatu-1.0.0-linux-x64.AppImage",
          file_size_bytes: 2048,
          sha256: "b".repeat(64),
          signer: "BrathaMatu Ltd",
          signature_fingerprint: "EFGH5678",
          signature_method: "gpg",
        },
      ],
    },
  },
};

test.describe("public download center", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/v1/public/desktop-releases", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(releaseResponse),
      }),
    );
  });

  test("lets customers choose an OS installer or the web app", async ({ page }) => {
    await page.goto("/download");
    await expect(page.getByRole("heading", { name: "Downloads" })).toBeVisible();
    await page.getByRole("radio", { name: "Desktop app" }).check();
    await page.getByLabel("Choose your operating system").selectOption("linux");

    const appImageLink = page.getByRole("link", { name: "Download APPIMAGE for linux" });
    await expect(appImageLink).toHaveAttribute(
      "href",
      "https://communitygroup.co.ke/downloads/BrathaMatu-1.0.0-linux-x64.AppImage",
    );
    await expect(page.getByText(/mark it executable in your file manager/i)).toBeVisible();
    await expect(page.getByRole("link", { name: "Download EXE for windows" })).toHaveCount(0);

    await page.getByRole("radio", { name: "Web app (PWA)" }).check();
    await expect(page.getByRole("link", { name: "Install the web app" })).toHaveAttribute(
      "href",
      "/pwa-install",
    );
  });

  test("follows the selected installer link as a browser download", async ({ page }) => {
    const installerUrl = "https://communitygroup.co.ke/downloads/BrathaMatu-1.0.0-win-x64.exe";
    await page.route(installerUrl, (route) =>
      route.fulfill({
        status: 200,
        headers: {
          "content-disposition": 'attachment; filename="BrathaMatu-1.0.0-win-x64.exe"',
          "content-type": "application/octet-stream",
        },
        body: "test installer",
      }),
    );

    await page.goto("/download");
    await page.getByRole("radio", { name: "Desktop app" }).check();
    await page.getByLabel("Choose your operating system").selectOption("windows");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Download EXE for windows" }).click(),
    ]);

    expect(download.suggestedFilename()).toBe("BrathaMatu-1.0.0-win-x64.exe");
  });

  test("keeps the PWA installation option available when release lookup fails", async ({
    page,
  }) => {
    await page.unroute("**/api/v1/public/desktop-releases");
    await page.route("**/api/v1/public/desktop-releases", (route) => route.abort());

    await page.goto("/download");
    await expect(page.getByRole("alert")).toContainText("Cannot reach the server");
    await page.getByRole("radio", { name: "Web app (PWA)" }).check();
    await expect(page.getByRole("link", { name: "Install the web app" })).toBeVisible();
  });
});
