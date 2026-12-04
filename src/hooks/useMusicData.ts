import { useCallback, useEffect, useRef, useState } from "react";
import { type MusicConfig, musicSourceKey } from "../config/musicConfig";
import { API_FETCH_DELAY_MS } from "../constants";
import { MusicDataError, type MusicTrack } from "../types";
import {
    fetchJsonWithTimeout,
    HttpError,
    TimeoutError,
} from "../utils/fetchWithTimeout";
import { EmptyPlaylistError, getAdapters } from "../utils/musicApiAdapters";
import { useRetryOnReconnect } from "./useRetryOnReconnect";

export type { MusicTrack };

type UseMusicDataProps = MusicConfig;

const withoutSignal = (fetchOptions?: RequestInit): RequestInit => {
    const safeFetchOptions = { ...(fetchOptions || {}) };
    if ("signal" in safeFetchOptions) {
        delete safeFetchOptions.signal;
    }
    return safeFetchOptions;
};

type FetchPlaylistResult =
    | { ok: true; tracks: MusicTrack[]; adapterIndex: number }
    | { ok: false; aborted: boolean; error?: MusicDataError };

const fetchPlaylistFromAdapters = async (
    params: UseMusicDataProps,
    adapterStartIndex: number,
    signal: AbortSignal,
): Promise<FetchPlaylistResult> => {
    const adapters = getAdapters();
    // 除空歌单外的请求或解析失败都按服务故障处理，不判定歌单无效
    let sawServiceFailure = false;

    for (let i = 0; i < adapters.length; i += 1) {
        const adapterIndex = (adapterStartIndex + i) % adapters.length;
        const adapter = adapters[adapterIndex];
        if (!adapter || signal.aborted) return { ok: false, aborted: true };

        try {
            const url = adapter.buildUrl(params);
            const data = await fetchJsonWithTimeout(
                url,
                withoutSignal(adapter.fetchOptions),
                {
                    externalSignal: signal,
                    timeoutMs: adapter.timeoutMs,
                },
            );
            if (signal.aborted) return { ok: false, aborted: true };

            const tracks = adapter.parseResponse(data);
            return { ok: true, tracks, adapterIndex };
        } catch (err) {
            if (signal.aborted) {
                return { ok: false, aborted: true };
            }
            // 上游以 200 表示歌单无效/为空：不是服务故障，继续问下一个源
            if (err instanceof EmptyPlaylistError) {
                continue;
            }
            sawServiceFailure = true;
            if (
                err instanceof TimeoutError ||
                (err instanceof DOMException && err.name === "AbortError")
            ) {
                continue;
            }
            console.warn("API adapter failed:", err);
        }
    }

    return {
        ok: false,
        aborted: false,
        error: sawServiceFailure
            ? MusicDataError.SERVICE_UNAVAILABLE
            : MusicDataError.PLAYLIST_UNAVAILABLE,
    };
};

const fetchFallbackTrackUrl = async (
    server: string,
    trackId: string,
    activeAdapterIndex: number | null,
    signal?: AbortSignal,
): Promise<string | null> => {
    const adapters = getAdapters();
    const otherAdapters = adapters.filter(
        (_, index) => index !== activeAdapterIndex,
    );
    const targetAdapters = otherAdapters.length > 0 ? otherAdapters : adapters;

    for (const adapter of targetAdapters) {
        if (!adapter.buildTrackUrl) continue;
        if (signal?.aborted) return null;

        try {
            const url = adapter.buildTrackUrl({ server, id: trackId });
            const data = await fetchJsonWithTimeout(
                url,
                withoutSignal(adapter.fetchOptions),
                {
                    externalSignal: signal,
                    timeoutMs: adapter.timeoutMs,
                },
            );
            const tracks = adapter.parseResponse(data);
            const firstUrl = tracks[0]?.url;
            if (firstUrl) {
                return firstUrl;
            }
        } catch (err) {
            if (signal?.aborted) return null;
            if (
                err instanceof HttpError ||
                err instanceof TimeoutError ||
                (err instanceof DOMException && err.name === "AbortError")
            ) {
                continue;
            }
            console.warn("Track fallback fetch failed:", err);
        }
    }
    return null;
};

export const useMusicData = ({ server, type, id }: UseMusicDataProps) => {
    const [audioList, setAudioList] = useState<MusicTrack[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<MusicDataError | null>(null);
    const [adapterStartIndex, setAdapterStartIndex] = useState(0);
    const [activeAdapterIndex, setActiveAdapterIndex] = useState<number | null>(
        null,
    );
    const [reloadToken, setReloadToken] = useState(0);
    const abortControllerRef = useRef<AbortController | null>(null);

    const retryWithNextAdapter = useCallback(() => {
        const adapters = getAdapters();
        if (adapters.length === 0) return;
        setAdapterStartIndex((prev) => (prev + 1) % adapters.length);
    }, []);

    const hasSource = Boolean(server && type && id);

    const sourceKey = musicSourceKey({ server, type, id });
    const [prevSourceKey, setPrevSourceKey] = useState(sourceKey);
    if (prevSourceKey !== sourceKey) {
        setPrevSourceKey(sourceKey);
        setAdapterStartIndex(0);
        setAudioList([]);
        setError(null);
        setActiveAdapterIndex(null);
        setLoading(hasSource);
    }

    useEffect(() => {
        if (!server || !type || !id) {
            abortControllerRef.current?.abort();
            return;
        }

        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const fetchData = async () => {
            setLoading(true);
            setError(null);
            setActiveAdapterIndex(null);

            const result = await fetchPlaylistFromAdapters(
                { server, type, id },
                adapterStartIndex,
                controller.signal,
            );
            if (controller.signal.aborted) return;
            if (result.ok) {
                setAudioList(result.tracks);
                setActiveAdapterIndex(result.adapterIndex);
                setLoading(false);
                return;
            }
            if (result.aborted) return;
            setError(result.error ?? MusicDataError.PLAYLIST_UNAVAILABLE);
            setLoading(false);
        };

        const timeoutId = setTimeout(fetchData, API_FETCH_DELAY_MS);
        return () => {
            clearTimeout(timeoutId);
            controller.abort();
        };
    }, [server, type, id, adapterStartIndex, reloadToken]);

    const reload = useCallback(() => {
        setReloadToken((prev) => prev + 1);
    }, []);

    useRetryOnReconnect(
        hasSource && error === MusicDataError.SERVICE_UNAVAILABLE,
        reload,
    );

    const fetchTrackUrl = useCallback(
        (trackId: string, signal?: AbortSignal): Promise<string | null> =>
            fetchFallbackTrackUrl(server, trackId, activeAdapterIndex, signal),
        [server, activeAdapterIndex],
    );

    type UseMusicDataBase = {
        retryWithNextAdapter: () => void;
        activeAdapterIndex: number | null;
        fetchTrackUrl: (
            trackId: string,
            signal?: AbortSignal,
        ) => Promise<string | null>;
    };
    type UseMusicDataResult = UseMusicDataBase &
        (
            | {
                  status: "idle";
                  audioList: MusicTrack[];
                  loading: false;
                  error: null;
              }
            | {
                  status: "loading";
                  audioList: MusicTrack[];
                  loading: true;
                  error: null;
              }
            | {
                  status: "error";
                  audioList: MusicTrack[];
                  loading: false;
                  error: MusicDataError;
              }
            | {
                  status: "ready";
                  audioList: MusicTrack[];
                  loading: false;
                  error: null;
              }
        );

    const base: UseMusicDataBase = {
        retryWithNextAdapter,
        activeAdapterIndex,
        fetchTrackUrl,
    };

    if (!hasSource) {
        return {
            ...base,
            status: "idle",
            audioList: [],
            loading: false,
            error: null,
        } satisfies UseMusicDataResult;
    }
    if (loading) {
        return {
            ...base,
            status: "loading",
            audioList,
            loading: true,
            error: null,
        } satisfies UseMusicDataResult;
    }
    if (error !== null) {
        return {
            ...base,
            status: "error",
            audioList,
            loading: false,
            error,
        } satisfies UseMusicDataResult;
    }
    return {
        ...base,
        status: "ready",
        audioList,
        loading: false,
        error: null,
    } satisfies UseMusicDataResult;
};
