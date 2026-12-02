import { FORM_SUBMISSION_SUCCESS_EVENT } from "../form-events";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, string[]>;
  readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, string[]> = {},
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }

  fieldError(field: string): string | undefined {
    return this.details[field]?.[0];
  }
}

export interface PaginatedEnvelope<T> {
  data: T[];
  meta?: {
    request_id?: string;
    timestamp?: string;
    current_page?: number;
    per_page?: number;
    total?: number;
    last_page?: number;
    can_manage?: boolean;
    buckets?: Record<string, number>;
    status_counts?: Record<string, number>;
    counts?: Record<string, number>;
    trial_balance?: unknown;
  };
}

interface Envelope<T> {
  data: T;
  meta?: {
    request_id?: string;
    timestamp?: string;
    current_page?: number;
    per_page?: number;
    total?: number;
    last_page?: number;
    can_manage?: boolean;
    buckets?: Record<string, number>;
    status_counts?: Record<string, number>;
    counts?: Record<string, number>;
    trial_balance?: unknown;
  };
}

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, string[]>;
    request_id?: string;
  };
}

const TOKEN_KEY = "brathamatu.auth.token";
const ACTIVE_TENANT_KEY = "brathamatu.active.tenant";
const USER_ID_KEY = "brathamatu.auth.user_id";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  if (typeof window !== "undefined" && window.brathamatuDesktop) {
    return window.brathamatuDesktop.auth.getToken();
  }
  return localStorage.getItem(TOKEN_KEY);
}

export function assertAuthStorageAvailable(): void {
  if (
    typeof window !== "undefined" &&
    window.brathamatuDesktop &&
    !window.brathamatuDesktop.auth.isAvailable()
  ) {
    throw new Error(
      "OS-backed credential storage is unavailable. Configure a system keychain or password manager and try again.",
    );
  }
}

export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  if (typeof window !== "undefined" && window.brathamatuDesktop) {
    window.brathamatuDesktop.auth.setToken(token);
    return;
  }
  localStorage.setItem(TOKEN_KEY, token);
}

export function getStoredUserId(): string | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage.getItem(USER_ID_KEY);
}

export function setStoredUserId(userId: string | null): void {
  if (typeof localStorage === "undefined") return;
  if (userId) localStorage.setItem(USER_ID_KEY, userId);
  else localStorage.removeItem(USER_ID_KEY);
}

export function clearStoredToken(): void {
  if (typeof window === "undefined") return;
  if (typeof window !== "undefined" && window.brathamatuDesktop) {
    window.brathamatuDesktop.auth.clearToken();
    setStoredUserId(null);
    return;
  }
  localStorage.removeItem(TOKEN_KEY);
  setStoredUserId(null);
}

export function getStoredTenantId(): string | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage.getItem(ACTIVE_TENANT_KEY);
}

export function setStoredTenantId(tenantId: string | null): void {
  if (typeof localStorage === "undefined") return;
  if (tenantId) localStorage.setItem(ACTIVE_TENANT_KEY, tenantId);
  else localStorage.removeItem(ACTIVE_TENANT_KEY);
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const tenantId = getStoredTenantId();
  if (tenantId) headers["X-Tenant-Id"] = tenantId;
  return headers;
}

async function parseResponse<T>(
  response: Response,
): Promise<{ data: T; meta?: Envelope<T>["meta"] }> {
  if (response.status === 204) return { data: undefined as T };

  const payload = (await response.json().catch(() => null)) as Envelope<T> | ErrorEnvelope | null;

  if (!response.ok) {
    const err = (payload as ErrorEnvelope | null)?.error;
    if (response.status === 401) clearStoredToken();
    throw new ApiError(
      response.status,
      err?.code ?? "HTTP_ERROR",
      err?.message ?? `Request failed (${response.status}).`,
      err?.details ?? {},
      err?.request_id,
    );
  }

  const envelope = payload as Envelope<T>;
  return { data: envelope.data, meta: envelope.meta };
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
  dispatchSuccess = true,
  signal?: AbortSignal,
): Promise<{ data: T; meta?: Envelope<T>["meta"] }> {
  const headers = { ...authHeaders(), ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      const reason = signal.reason;
      if (reason instanceof Error && reason.name === "TimeoutError") {
        throw new ApiError(0, "REQUEST_TIMEOUT", "The request took too long. Please try again.");
      }
      throw error;
    }
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Cannot reach the server. Check your connection and try again.",
    );
  }

  const result = await parseResponse<T>(response);
  if (dispatchSuccess && method !== "GET" && typeof window !== "undefined") {
    window.dispatchEvent(new Event(FORM_SUBMISSION_SUCCESS_EVENT));
  }
  return result;
}

export const api = {
  get: async <T>(path: string, options?: { signal?: AbortSignal }) =>
    (await request<T>("GET", path, undefined, undefined, true, options?.signal)).data,
  getWithMeta: <T>(path: string) => request<T>("GET", path),
  post: async <T>(path: string, body?: unknown) => (await request<T>("POST", path, body)).data,
  postBackground: async <T>(path: string, body?: unknown) =>
    (await request<T>("POST", path, body, undefined, false)).data,
  postWithHeaders: async <T>(path: string, body: unknown, headers: Record<string, string>) =>
    (await request<T>("POST", path, body, headers)).data,
  patch: async <T>(path: string, body?: unknown) => (await request<T>("PATCH", path, body)).data,
  put: async <T>(path: string, body?: unknown) => (await request<T>("PUT", path, body)).data,
  delete: async <T>(path: string) => (await request<T>("DELETE", path)).data,
  upload: async <T>(path: string, form: FormData) => {
    let response: Response;
    try {
      response = await fetch(`/api/v1${path}`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
    } catch {
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        "Cannot reach the server. Check your connection and try again.",
      );
    }

    const result = await parseResponse<T>(response);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(FORM_SUBMISSION_SUCCESS_EVENT));
    }
    return result.data;
  },
  download: async (path: string): Promise<Blob> => {
    let response: Response;
    try {
      response = await fetch(`/api/v1${path}`, { headers: authHeaders() });
    } catch {
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        "Cannot reach the server. Check your connection and try again.",
      );
    }

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as ErrorEnvelope | null;
      const err = payload?.error;
      if (response.status === 401) clearStoredToken();
      throw new ApiError(
        response.status,
        err?.code ?? "HTTP_ERROR",
        err?.message ?? `Download failed (${response.status}).`,
        err?.details ?? {},
        err?.request_id,
      );
    }

    return response.blob();
  },
};
