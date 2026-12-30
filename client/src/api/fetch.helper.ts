const API_URL = import.meta.env.VITE_API_URL ?? "";

export interface ApiError extends Error {
  status?: number;
}

export async function apiClient<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = localStorage.getItem("token");

  const headers: Record<string, string> = {};

  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const extraHeaders =
    options.headers instanceof Headers
      ? Object.fromEntries(options.headers.entries())
      : Array.isArray(options.headers)
        ? Object.fromEntries(options.headers)
        : (options.headers as Record<string, string> | undefined);

  const res = await fetch(`${API_URL}/api${path}`, {
    ...options,
    headers: { ...headers, ...extraHeaders },
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    const err: ApiError = new Error(
      payload.error ?? payload.message ?? `Request failed (${res.status})`
    );
    err.status = res.status;
    throw err;
  }

  return (await res.json()) as T;
}
