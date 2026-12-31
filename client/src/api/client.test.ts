import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiClient, subscribeSlowRequests } from "./client";

describe("apiClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  it("sets JSON Content-Type and Authorization header when token is stored", async () => {
    localStorage.setItem("token", "jwt-abc");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { ok: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const result = await apiClient<{ success: boolean; data: { ok: boolean } }>(
      "/courses",
      {
        method: "POST",
        body: JSON.stringify({ code: "CSC101" }),
      }
    );

    expect(result.data.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/api\/courses$/);
    const headers = init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers.Authorization).toBe("Bearer jwt-abc");
  });

  it("never forces Content-Type for FormData bodies", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { id: "res-1" } }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      })
    );

    const formData = new FormData();
    formData.append("title", "Midterm 2024");

    await apiClient("/resources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: formData,
    });

    const [, init] = fetchSpy.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
    expect(headers["content-type"]).toBeUndefined();
    expect(init?.body).toBe(formData);
  });

  it("returns undefined on 204 No Content responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(null, { status: 204 })
    );

    const result = await apiClient("/resources/res-1", { method: "DELETE" });
    expect(result).toBeUndefined();
  });

  it("throws ApiError with status, message, and data (e.g. 409 duplicate)", async () => {
    const existingResource = { id: "res-existing", title: "CSC101 Final 2024" };

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          message: "Duplicate study resource already exists",
          data: { existingResource },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )
    );

    let caught: unknown;
    try {
      await apiClient("/resources", { method: "POST" });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    const apiErr = caught as ApiError<{ existingResource: typeof existingResource }>;
    expect(apiErr.status).toBe(409);
    expect(apiErr.message).toBe("Duplicate study resource already exists");
    expect(apiErr.data?.existingResource).toEqual(existingResource);
  });

  it("emits slow-request wake-up signals when request exceeds threshold", async () => {
    vi.useFakeTimers();

    const states: boolean[] = [];
    const unsubscribe = subscribeSlowRequests((isSlow) => states.push(isSlow));

    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const promise = apiClient("/courses", { slowThresholdMs: 4000 });

    expect(states).toEqual([false]);

    await vi.advanceTimersByTimeAsync(4000);
    expect(states).toEqual([false, true]);

    resolveFetch(
      new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    await promise;
    expect(states).toEqual([false, true, false]);

    unsubscribe();
  });
});
