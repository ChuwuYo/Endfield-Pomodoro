import { afterEach, describe, expect, it, vi } from "vitest";
import {
    fetchJsonWithTimeout,
    fetchWithTimeout,
    HttpError,
    TimeoutError,
} from "./fetchWithTimeout";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("fetchWithTimeout", () => {
    it("returns the fetch response on success", async () => {
        const response = new Response("ok", { status: 200 });
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => response),
        );

        await expect(
            fetchWithTimeout("https://example.test", {}, { timeoutMs: 1000 }),
        ).resolves.toBe(response);
    });

    it("rejects with TimeoutError when the request exceeds timeoutMs", async () => {
        vi.useFakeTimers();
        vi.stubGlobal(
            "fetch",
            vi.fn(
                (_url: string, init?: RequestInit) =>
                    new Promise<Response>((_resolve, reject) => {
                        init?.signal?.addEventListener("abort", () => {
                            reject(
                                new DOMException(
                                    "The operation was aborted.",
                                    "AbortError",
                                ),
                            );
                        });
                    }),
            ),
        );

        const pending = fetchWithTimeout(
            "https://example.test",
            {},
            { timeoutMs: 50 },
        );
        const expectation =
            expect(pending).rejects.toBeInstanceOf(TimeoutError);
        await vi.advanceTimersByTimeAsync(50);
        await expectation;
    });

    it("aborts when externalSignal is already aborted", async () => {
        const fetchMock = vi.fn(
            (_url: string, init?: RequestInit) =>
                new Promise<Response>((_resolve, reject) => {
                    if (init?.signal?.aborted) {
                        reject(
                            new DOMException(
                                "The operation was aborted.",
                                "AbortError",
                            ),
                        );
                        return;
                    }
                    init?.signal?.addEventListener("abort", () => {
                        reject(
                            new DOMException(
                                "The operation was aborted.",
                                "AbortError",
                            ),
                        );
                    });
                }),
        );
        vi.stubGlobal("fetch", fetchMock);

        const external = new AbortController();
        external.abort();

        await expect(
            fetchWithTimeout(
                "https://example.test",
                {},
                { timeoutMs: 1000, externalSignal: external.signal },
            ),
        ).rejects.toMatchObject({ name: "AbortError" });
    });

    it("aborts in-flight fetch when externalSignal aborts later", async () => {
        const fetchMock = vi.fn(
            (_url: string, init?: RequestInit) =>
                new Promise<Response>((_resolve, reject) => {
                    if (init?.signal?.aborted) {
                        reject(
                            new DOMException(
                                "The operation was aborted.",
                                "AbortError",
                            ),
                        );
                        return;
                    }
                    init?.signal?.addEventListener("abort", () => {
                        reject(
                            new DOMException(
                                "The operation was aborted.",
                                "AbortError",
                            ),
                        );
                    });
                }),
        );
        vi.stubGlobal("fetch", fetchMock);

        const external = new AbortController();
        const pending = fetchWithTimeout(
            "https://example.test",
            {},
            { timeoutMs: 5000, externalSignal: external.signal },
        );

        expect(fetchMock).toHaveBeenCalled();
        external.abort();

        await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    });
});

describe("fetchJsonWithTimeout", () => {
    it("resolves parsed JSON on 200 OK", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(
                async () =>
                    new Response(JSON.stringify({ ok: true }), { status: 200 }),
            ),
        );

        await expect(
            fetchJsonWithTimeout<{ ok: boolean }>(
                "https://example.test",
                {},
                { timeoutMs: 1000 },
            ),
        ).resolves.toEqual({ ok: true });
    });

    it("rejects with HttpError on non-2xx response", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("bad gateway", { status: 502 })),
        );

        await expect(
            fetchJsonWithTimeout(
                "https://example.test",
                {},
                { timeoutMs: 1000 },
            ),
        ).rejects.toMatchObject({ name: "HttpError", status: 502 });
        await expect(
            fetchJsonWithTimeout(
                "https://example.test",
                {},
                { timeoutMs: 1000 },
            ),
        ).rejects.toBeInstanceOf(HttpError);
    });

    it("rejects with TimeoutError when response.json() stalls past timeoutMs", async () => {
        vi.useFakeTimers();
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => ({
                ok: true,
                status: 200,
                json: () => new Promise<unknown>(() => {}),
            })),
        );

        const pending = fetchJsonWithTimeout(
            "https://example.test",
            {},
            { timeoutMs: 50 },
        );
        const expectation =
            expect(pending).rejects.toBeInstanceOf(TimeoutError);
        await vi.advanceTimersByTimeAsync(50);
        await expectation;
    });

    it("rejects with AbortError when externalSignal aborts during response.json()", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => ({
                ok: true,
                status: 200,
                json: () => new Promise<unknown>(() => {}),
            })),
        );

        const external = new AbortController();
        const pending = fetchJsonWithTimeout(
            "https://example.test",
            {},
            { timeoutMs: 5000, externalSignal: external.signal },
        );
        await Promise.resolve();
        external.abort();

        await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    });
});
