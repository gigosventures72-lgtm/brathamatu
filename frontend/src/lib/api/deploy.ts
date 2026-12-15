import { api } from "./client";

export interface DeployStatus {
  active: boolean;
  state: "idle" | "deploying" | string;
  progress: number | null;
  message: string | null;
  started_at: string | null;
  updated_at: string | null;
  finished_at: string | null;
}

export function fetchDeployStatus(signal?: AbortSignal): Promise<DeployStatus> {
  return api.get<DeployStatus>("/deploy-status", { signal });
}
