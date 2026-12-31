const rawApiUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? "";
const API_URL = rawApiUrl.replace(/\/+$/, "");

const SLOW_REQUEST_THRESHOLD_MS = 4000;

export class ApiError<TData = unknown> extends Error {
  readonly status: number;
  readonly data?: TData;

  constructor(message: string, status: number, data?: TData) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

export interface ApiRequestOptions extends RequestInit {
  /** Override the default cold-start slow-request threshold (ms) for this call. */
  slowThresholdMs?: number;
  /** Called once if the request exceeds the slow threshold while still in flight. */
  onSlowRequest?: () => void;
  /** Skip emitting the global cold-start signal for background/optional calls. */
  suppressSlowBanner?: boolean;
}

type SlowListener = (isSlow: boolean) => void;

const slowListeners = new Set<SlowListener>();
let activeSlowRequests = 0;

function notifySlowListeners(): void {
  const isSlow = activeSlowRequests > 0;
  for (const listener of slowListeners) {
    listener(isSlow);
  }
}

/**
 * Subscribe to global slow-request state so the shell can display a calm
 * "Waking up the archive server..." notice during Render free-tier cold starts.
 */
export function subscribeSlowRequests(listener: SlowListener): () => void {
  slowListeners.add(listener);
  listener(activeSlowRequests > 0);
  return () => {
    slowListeners.delete(listener);
  };
}

function readStoredToken(): string | null {
  try {
    return localStorage.getItem("token");
  } catch {
    return null;
  }
}

function normalizeHeaders(extra?: HeadersInit): Record<string, string> {
  if (!extra) return {};
  if (extra instanceof Headers) {
    return Object.fromEntries(extra.entries());
  }
  if (Array.isArray(extra)) {
    return Object.fromEntries(extra);
  }
  return { ...extra };
}

function isFormDataBody(body: BodyInit | null | undefined): boolean {
  return typeof FormData !== "undefined" && body instanceof FormData;
}

export function getApiBaseUrl(): string {
  return API_URL;
}

export async function apiClient<T = unknown>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    slowThresholdMs = SLOW_REQUEST_THRESHOLD_MS,
    onSlowRequest,
    suppressSlowBanner = false,
    headers: rawHeaders,
    ...fetchOptions
  } = options;

  const token = readStoredToken();
  const headers: Record<string, string> = {};

  if (fetchOptions.body && !isFormDataBody(fetchOptions.body)) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const mergedHeaders = { ...headers, ...normalizeHeaders(rawHeaders) };
  // Never force JSON content-type when sending multipart FormData
  if (isFormDataBody(fetchOptions.body)) {
    delete mergedHeaders["Content-Type"];
    delete mergedHeaders["content-type"];
  }

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  let markedSlow = false;

  const timer =
    suppressSlowBanner && !onSlowRequest
      ? null
      : setTimeout(() => {
          markedSlow = true;
          onSlowRequest?.();
          if (!suppressSlowBanner) {
            activeSlowRequests += 1;
            notifySlowListeners();
          }
        }, slowThresholdMs);

  try {
    const res = await fetch(`${API_URL}/api${normalizedPath}`, {
      ...fetchOptions,
      headers: mergedHeaders,
    });

    if (res.status === 204) {
      return undefined as T;
    }

    const contentType = res.headers.get("content-type") ?? "";
    const isJson = contentType.includes("application/json");
    const payload = isJson
      ? ((await res.json().catch(() => null)) as Record<string, unknown> | null)
      : null;

    if (!res.ok) {
      const message =
        (typeof payload?.message === "string" && payload.message) ||
        (typeof payload?.error === "string" && payload.error) ||
        `Request failed (${res.status})`;

      const errorData =
        payload && "data" in payload ? payload.data : (payload ?? undefined);

      throw new ApiError(message, res.status, errorData);
    }

    if (payload === null) {
      const text = await res.text().catch(() => "");
      return (text || undefined) as T;
    }

    return payload as T;
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
    if (markedSlow && !suppressSlowBanner) {
      activeSlowRequests = Math.max(0, activeSlowRequests - 1);
      notifySlowListeners();
    }
  }
}
