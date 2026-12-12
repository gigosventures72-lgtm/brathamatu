// PWA installation tracking
// Registers installations with the backend for analytics

const INSTALLATION_ID_KEY = "bm_pwa_installation_id";

export function getInstallationId(): string {
  let id = localStorage.getItem(INSTALLATION_ID_KEY);
  if (!id) {
    id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    localStorage.setItem(INSTALLATION_ID_KEY, id);
  }
  return id;
}

export async function registerInstallation(): Promise<void> {
  try {
    const response = await fetch("/api/v1/public/pwa/installations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        installation_id: getInstallationId(),
        user_agent: navigator.userAgent,
        platform: navigator.platform,
      }),
    });
    if (!response.ok) {
      console.warn("PWA installation registration failed:", response.status);
    }
  } catch (error) {
    console.warn("PWA installation registration error:", error);
  }
}

export async function sendHeartbeat(): Promise<void> {
  try {
    const installationId = getInstallationId();
    await fetch(`/api/v1/public/pwa/installations/${installationId}/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.warn("PWA heartbeat error:", error);
  }
}

// Auto-register on page load
if (typeof window !== "undefined") {
  registerInstallation();
  // Send heartbeat every 5 minutes
  setInterval(sendHeartbeat, 5 * 60 * 1000);
}
