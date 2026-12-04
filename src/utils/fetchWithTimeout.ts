import { API_TIMEOUT_MS } from "../constants";

export class TimeoutError extends Error {
    constructor(message = "Timeout") {
        super(message);
        this.name = "TimeoutError";
    }
}

export class HttpError extends Error {
    readonly status: number;

    constructor(status: number) {
        super(`HTTP ${status}`);
        this.name = "HttpError";
        this.status = status;
    }
}

type FetchWithTimeoutOptions = {
    timeoutMs?: number;
    externalSignal?: AbortSignal;
};

/**
 * fetch + 超时中止。超时抛 TimeoutError；外部 abort 表现为 AbortError。
 */
export const fetchWithTimeout = async (
    url: string,
    init: RequestInit = {},
    options: FetchWithTimeoutOptions = {},
): Promise<Response> => {
    const timeoutMs = options.timeoutMs ?? API_TIMEOUT_MS;
    const requestController = new AbortController();
    const onAbort = () => requestController.abort();
    const external = options.externalSignal;

    if (external) {
        if (external.aborted) {
            requestController.abort();
        } else {
            external.addEventListener("abort", onAbort);
        }
    }

    let timedOut = false;
    const timeoutId = setTimeout(() => {
        timedOut = true;
        requestController.abort();
    }, timeoutMs);

    try {
        return await fetch(url, {
            ...init,
            signal: requestController.signal,
        });
    } catch (err) {
        if (timedOut) {
            throw new TimeoutError();
        }
        throw err;
    } finally {
        clearTimeout(timeoutId);
        external?.removeEventListener("abort", onAbort);
    }
};

const raceAbort = <T>(
    promise: Promise<T>,
    signal: AbortSignal,
    isTimedOut: () => boolean,
): Promise<T> => {
    if (signal.aborted) {
        promise.catch(() => undefined);
        return Promise.reject(
            isTimedOut()
                ? new TimeoutError()
                : new DOMException("The operation was aborted.", "AbortError"),
        );
    }
    return new Promise<T>((resolve, reject) => {
        const onAbort = () => {
            reject(
                isTimedOut()
                    ? new TimeoutError()
                    : new DOMException(
                          "The operation was aborted.",
                          "AbortError",
                      ),
            );
        };
        signal.addEventListener("abort", onAbort, { once: true });
        promise.then(
            (value) => {
                signal.removeEventListener("abort", onAbort);
                resolve(value);
            },
            (err) => {
                signal.removeEventListener("abort", onAbort);
                reject(err);
            },
        );
    });
};

export const fetchJsonWithTimeout = async <T = unknown>(
    url: string,
    init: RequestInit = {},
    options: FetchWithTimeoutOptions = {},
): Promise<T> => {
    const timeoutMs = options.timeoutMs ?? API_TIMEOUT_MS;
    const requestController = new AbortController();
    const onAbort = () => requestController.abort();
    const external = options.externalSignal;

    if (external) {
        if (external.aborted) {
            requestController.abort();
        } else {
            external.addEventListener("abort", onAbort);
        }
    }

    let timedOut = false;
    const timeoutId = setTimeout(() => {
        timedOut = true;
        requestController.abort();
    }, timeoutMs);

    try {
        const response = await fetch(url, {
            ...init,
            signal: requestController.signal,
        });
        if (!response.ok) {
            requestController.abort();
            throw new HttpError(response.status);
        }
        if (requestController.signal.aborted) {
            throw timedOut
                ? new TimeoutError()
                : new DOMException("The operation was aborted.", "AbortError");
        }
        return await raceAbort(
            response.json() as Promise<T>,
            requestController.signal,
            () => timedOut,
        );
    } catch (err) {
        if (timedOut) {
            throw new TimeoutError();
        }
        throw err;
    } finally {
        clearTimeout(timeoutId);
        external?.removeEventListener("abort", onAbort);
    }
};
