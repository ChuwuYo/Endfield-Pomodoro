import {
    FALLBACK_API_TIMEOUT_MS,
    MUSIC_API_URLS,
    PRIMARY_API_TIMEOUT_MS,
} from "../constants";
import type { MusicTrack } from "../hooks/useMusicData";

/**
 * 上游以 HTTP 200 返回空数组或 `{ error: ... }` 时抛出。
 * 与网络/超时/HTTP 错误区分开，使调用方能分辨「歌单无效」与「服务不可用」。
 */
export class EmptyPlaylistError extends Error {
    constructor(message = "Empty playlist") {
        super(message);
        this.name = "EmptyPlaylistError";
    }
}

export interface MusicAPIAdapter {
    buildUrl(params: { server: string; type: string; id: string }): string;

    buildTrackUrl?(params: { server: string; id: string }): string;

    parseResponse(data: unknown): MusicTrack[];

    fetchOptions?: RequestInit;

    /**
     * 该数据源的请求超时（毫秒）。省略时使用 API_TIMEOUT_MS。
     * 各源的响应特征与数据价值不同，超时预算据此分配。
     */
    timeoutMs?: number;
}

const withQuery = (baseUrl: string, params: Record<string, string>): string => {
    const query = new URLSearchParams(params).toString();
    return `${baseUrl}?${query}`;
};

/**
 * 这些上游的歌单响应都不含 id/song_id 字段，歌曲 id 只存在于 url 的查询参数里
 * （形如 `...?server=netease&type=url&id=<songId>`）。单曲级回退依赖该 id。
 */
const trackIdFromUrl = (url: unknown): string => {
    if (typeof url !== "string" || url === "") return "";
    try {
        return new URL(url).searchParams.get("id") ?? "";
    } catch {
        return "";
    }
};

const isPrivateOrLocalHost = (host: string): boolean => {
    const normalized = host.toLowerCase();
    if (
        normalized === "localhost" ||
        normalized.endsWith(".localhost") ||
        normalized.startsWith("[") ||
        normalized.includes(":")
    ) {
        return true;
    }
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(
        normalized,
    );
    if (!ipv4) return false;
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        a >= 224
    );
};

/**
 * 仅允许公网 HTTPS（http 自动升级为 https），拒绝 localhost、内网 IP 与非 HTTP(S) 协议。
 * 非 URL 文本（如内联 LRC 歌词）保持原样。
 */
export const upgradeToHttps = (url: string): string => {
    const trimmed = url.trim();
    if (!trimmed) return "";
    if (/[\r\n]/.test(trimmed) || !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        return url;
    }
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return "";
        }
        if (isPrivateOrLocalHost(parsed.hostname)) {
            return "";
        }
        parsed.protocol = "https:";
        return parsed.toString();
    } catch {
        return "";
    }
};

const sanitizeRemoteMediaUrl = (url: string): string => {
    const trimmed = url.trim();
    if (!trimmed || !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
        return "";
    }
    return upgradeToHttps(trimmed);
};

const asText = (value: unknown): string =>
    typeof value === "string" ? value : "";

const asId = (value: unknown): string =>
    typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : asText(value);

const parseMetingResponse = (data: unknown): MusicTrack[] => {
    if (!Array.isArray(data) || data.length === 0) {
        throw new EmptyPlaylistError();
    }
    const tracks = data
        .map((raw: unknown) => {
            const item: Record<string, unknown> =
                raw !== null && typeof raw === "object"
                    ? (raw as Record<string, unknown>)
                    : {};
            const rawUrl = asText(item.url);
            const sanitizedUrl = sanitizeRemoteMediaUrl(rawUrl);
            return {
                id:
                    asId(item.id) ||
                    asId(item.song_id) ||
                    trackIdFromUrl(rawUrl),
                name:
                    asText(item.name) || asText(item.title) || "Unknown Track",
                artist:
                    asText(item.artist) ||
                    asText(item.author) ||
                    "Unknown Artist",
                url: sanitizedUrl,
                cover: sanitizeRemoteMediaUrl(
                    asText(item.pic) || asText(item.cover),
                ),
                lrc: upgradeToHttps(asText(item.lrc)),
                theme: typeof item.theme === "string" ? item.theme : undefined,
            };
        })
        .filter((track) => Boolean(track.url || track.id));
    if (tracks.length === 0) {
        throw new EmptyPlaylistError();
    }
    return tracks;
};

const createMetingAdapter = (
    baseUrl: string,
    timeoutMs: number,
): MusicAPIAdapter => ({
    buildUrl: ({ server, type, id }) =>
        withQuery(baseUrl, { server, type, id }),

    buildTrackUrl: ({ server, id }) =>
        withQuery(baseUrl, {
            server,
            type: "song",
            id,
        }),

    parseResponse: parseMetingResponse,
    timeoutMs,
});

export const metingAdapter = createMetingAdapter(
    MUSIC_API_URLS[0],
    PRIMARY_API_TIMEOUT_MS,
);
export const metingFallbackAdapter = createMetingAdapter(
    MUSIC_API_URLS[1],
    FALLBACK_API_TIMEOUT_MS,
);
export const metingBackupAdapters = MUSIC_API_URLS.slice(2).map((url) =>
    createMetingAdapter(url, FALLBACK_API_TIMEOUT_MS),
);

export const getAdapters = (): MusicAPIAdapter[] => {
    return [metingAdapter, metingFallbackAdapter, ...metingBackupAdapters];
};
