/// <reference types="vitest/config" />
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { buildThemeBootstrapScript } from "./src/config/themeBootstrap";
import { MUSIC_API_URLS, STORAGE_KEYS } from "./src/constants";
import {
    LAZY_THEME_NAMES,
    ON_DEMAND_FONT_ASSET_RE,
    ON_DEMAND_OTHER_ASSET_RE,
} from "./src/utils/onDemandAssets";

const themeBootstrap = (): Plugin => ({
    name: "endfield:theme-bootstrap",
    apply: "serve",
    transformIndexHtml: () => [
        {
            tag: "script",
            children: buildThemeBootstrapScript(),
            injectTo: "head",
        },
    ],
});

/** 移除字体 CSS 中的旧格式 .woff 回退 */
const optimizeFontAndIconCss = (): Plugin => ({
    name: "optimize-font-and-icon-css",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
        const normalized = id.replaceAll("\\", "/");
        if (
            normalized.includes("/@fontsource/") &&
            normalized.endsWith(".css")
        ) {
            const woff2Only = code.replace(
                /,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g,
                "",
            );
            return woff2Only === code ? null : { code: woff2Only, map: null };
        }
        return null;
    },
});

const CJK_FAMILIES: Array<[string, string]> = [
    ["CN", "Noto Sans SC"],
    ["TW", "Noto Sans TC"],
    ["JA", "Noto Sans JP"],
    ["KO", "Noto Sans KR"],
];

// 首屏会用到的 700 字重：缺字重时浏览器合成粗体，字形轮廓被扩张
const PRELOAD_FONT_PATTERNS = [
    /^assets\/jetbrains-mono-latin-700-normal-.*\.woff2$/,
    /^assets\/rajdhani-latin-700-normal-.*\.woff2$/,
];

/** 注入首屏 LCP 字体预加载与外置引导脚本（主题首帧防闪烁 + 按语言预加载 CJK CSS） */
const bootstrapAndPreloadPlugin = (): Plugin => {
    let preloadFontHrefs: string[] = [];
    let bootstrapHref: string | null = null;

    return {
        name: "bootstrap-and-preload",
        apply: "build",
        generateBundle(_options, bundle) {
            preloadFontHrefs = [];
            bootstrapHref = null;
            const cjkMap: Record<string, string[]> = {};
            const fontHrefs = new Map<number, string>();

            for (const [fileName, item] of Object.entries(bundle)) {
                if (item.type !== "asset") continue;
                const fontIndex = PRELOAD_FONT_PATTERNS.findIndex((pattern) =>
                    pattern.test(fileName),
                );
                if (fontIndex >= 0) {
                    fontHrefs.set(fontIndex, `/${fileName}`);
                } else if (/^assets\/(400|700)-[^/]+\.css$/.test(fileName)) {
                    const source =
                        typeof item.source === "string"
                            ? item.source
                            : Buffer.from(item.source).toString("utf8");
                    for (const [code, family] of CJK_FAMILIES) {
                        if (source.includes(family)) {
                            cjkMap[code] ??= [];
                            cjkMap[code].push(`/${fileName}`);
                            break;
                        }
                    }
                }
            }
            preloadFontHrefs = [...fontHrefs.entries()]
                .sort(([a], [b]) => a - b)
                .map(([, href]) => href);

            const cjkPreloadScript =
                Object.keys(cjkMap).length > 0
                    ? `(()=>{var m=${JSON.stringify(cjkMap)},l="",h=0;try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEYS.SETTINGS)})||"null");if(s&&typeof s.language==="string"&&/^(EN|CN|TW|JA|KO)$/.test(s.language)){l=s.language;h=1}}catch{}if(!h){var a=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||""];for(var i=0;i<a.length;i++){var t=String(a[i]||"").toLowerCase().replace(/_/g,"-");if(t.startsWith("en")){l="EN";break}if(t.startsWith("zh")){var r=t.split("-")[1]||"";l=/^(tw|hk|mo|hant)/.test(r)?"TW":"CN";break}if(t.startsWith("ja")){l="JA";break}if(t.startsWith("ko")){l="KO";break}}}(m[l]||[]).forEach(function(u){var e=document.createElement("link");e.rel="preload";e.as="style";e.crossOrigin="";e.href=u;document.head.appendChild(e)})})();`
                    : "";

            const refId = this.emitFile({
                type: "asset",
                name: "bootstrap.js",
                source: `${buildThemeBootstrapScript()}${cjkPreloadScript}`,
            });
            bootstrapHref = `/${this.getFileName(refId)}`;
        },
        transformIndexHtml: {
            order: "post",
            handler(html) {
                let next = html;
                if (preloadFontHrefs.length > 0) {
                    const preloadTags = preloadFontHrefs
                        .map(
                            (href) =>
                                `<link rel="preload" as="font" type="font/woff2" crossorigin href="${href}">`,
                        )
                        .join("\n  ");
                    next = next.replace(
                        /(<meta\s+charset=["']UTF-8["']\s*\/?>)/i,
                        `$1\n  ${preloadTags}`,
                    );
                }
                if (bootstrapHref) {
                    const scriptTag = `<script src="${bootstrapHref}"></script>`;
                    next = next.replace(
                        /(<meta\s+name=["']theme-color["'][^>]*\/?>)/i,
                        `$1\n  ${scriptTag}`,
                    );
                }
                return next;
            },
        },
    };
};

const AUDIO_META_CHUNK_RE =
    /[/\\]node_modules[/\\](music-metadata|strtok3|token-types|file-type|@tokenizer|peek-readable|uint8array-extras)[/\\]/;
const LAZY_THEME_CHUNK_RE = new RegExp(
    `[/\\\\]src[/\\\\]components[/\\\\]themes[/\\\\](${LAZY_THEME_NAMES.join("|")})[/\\\\]`,
);
const MUSIC_API_HOST_RE = new RegExp(
    `^https://(${MUSIC_API_URLS.map((u) => new URL(u).hostname.replaceAll(".", "\\.")).join("|")})/.*`,
    "i",
);

// https://vitejs.dev/config/
export default defineConfig(({ command }) => ({
    build: {
        assetsInlineLimit: (filePath) =>
            filePath.endsWith(".woff2") ? false : undefined,
        rolldownOptions: {
            output: {
                chunkFileNames(chunkInfo) {
                    const id = chunkInfo.facadeModuleId ?? "";
                    const moduleIds = chunkInfo.moduleIds ?? [];
                    if (
                        AUDIO_META_CHUNK_RE.test(id) ||
                        moduleIds.some((m) => AUDIO_META_CHUNK_RE.test(m))
                    ) {
                        return "assets/on-demand-audio-[name]-[hash].js";
                    }
                    if (
                        LAZY_THEME_CHUNK_RE.test(id) ||
                        moduleIds.some((m) => LAZY_THEME_CHUNK_RE.test(m))
                    ) {
                        return "assets/on-demand-theme-[name]-[hash].js";
                    }
                    return "assets/[name]-[hash].js";
                },
            },
        },
    },
    plugins: [
        themeBootstrap(),
        optimizeFontAndIconCss(),
        bootstrapAndPreloadPlugin(),
        react(),
        babel({
            presets: [
                reactCompilerPreset({
                    logger: {
                        logEvent(filename, event) {
                            if (
                                event.kind === "CompileError" ||
                                event.kind === "PipelineError"
                            ) {
                                const reason =
                                    "detail" in event && event.detail
                                        ? event.detail.reason
                                        : event.kind;
                                const msg = `[React Compiler] Bailout in ${filename ?? "unknown"}: ${reason}`;
                                if (command === "build") {
                                    throw new Error(msg);
                                }
                                console.warn(msg);
                            }
                        },
                    },
                }),
            ],
        }),
        tailwindcss(),
        VitePWA({
            registerType: "prompt",
            includeAssets: [
                "favicon-32x32.png",
                "apple-touch-icon-180x180.png",
            ],
            manifest: {
                name: "Endfield Pomodoro",
                short_name: "Endfield",
                description: "融合 Cyber UI 和《终末地》风格的沉浸式番茄钟应用",
                theme_color: "#e5e5e5",
                background_color: "#e5e5e5",
                display: "standalone",
                orientation: "any",
                start_url: "/",
                scope: "/",
                icons: [
                    {
                        src: "pwa-192x192.png",
                        sizes: "192x192",
                        type: "image/png",
                        purpose: "any",
                    },
                    {
                        src: "pwa-512x512.png",
                        sizes: "512x512",
                        type: "image/png",
                        purpose: "any",
                    },
                    {
                        src: "pwa-512x512.png",
                        sizes: "512x512",
                        type: "image/png",
                        purpose: "maskable",
                    },
                ],
                categories: ["productivity", "utilities"],
                lang: "zh-CN",
            },
            workbox: {
                cleanupOutdatedCaches: true,
                // 首次安装后立即接管页面；更新仍要等用户确认（prompt 模式）
                clientsClaim: true,
                // 预缓存是 cache-first，index.html 放进去会让在线用户一直看到旧版
                globPatterns: ["**/*.{js,css,ico,png,svg,webp,woff,woff2}"],
                // 自托管字体 + 按需音频元数据解析/非默认主题资源移出预缓存，改运行时 CacheFirst
                globIgnores: [
                    "**/on-demand-*",
                    ...LAZY_THEME_NAMES.map((name) => `**/${name}-*.css`),
                    "**/MIKU1-*.webp",
                    "**/MIKULogo-*.svg",
                    "**/noto-sans-*.woff",
                    "**/noto-sans-*.woff2",
                    "**/jetbrains-mono-*.woff",
                    "**/jetbrains-mono-*.woff2",
                    "**/rajdhani-*.woff",
                    "**/rajdhani-*.woff2",
                    // CJK 字族 CSS chunk（文件名是 400-<hash>.css / 700-<hash>.css，
                    // 由 Vite 依据被 import 的 400.css/700.css 命名）：每个用户只用得
                    // 上当前语言那两份，预缓存全部等于白装 850KB
                    "**/400-*.css",
                    "**/700-*.css",
                ],
                maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
                // 必须写 null：vite-plugin-pwa 默认是 "index.html"，会生成预缓存导航路由
                navigateFallback: null,
                ignoreURLParametersMatching: [/.*/],
                dontCacheBustURLsMatching: /\.(js|css)$/,
                runtimeCaching: [
                    // no-store 绕开 HTTP 缓存：否则 NetworkFirst 也可能拿到旧 HTML
                    {
                        urlPattern: ({ sameOrigin, request, url }) =>
                            (request.mode === "navigate" &&
                                !url.pathname.startsWith("/api") &&
                                !/\.(mp3|m4a|flac)$/i.test(url.pathname)) ||
                            (sameOrigin &&
                                (url.pathname === "/" ||
                                    url.pathname === "/index.html") &&
                                Boolean(
                                    request.headers
                                        .get("accept")
                                        ?.includes("text/html"),
                                )),
                        handler: "NetworkFirst",
                        method: "GET",
                        options: {
                            cacheName: "document-pages",
                            networkTimeoutSeconds: 3,
                            fetchOptions: { cache: "no-store" },
                            expiration: {
                                maxEntries: 1,
                            },
                        },
                    },
                    {
                        urlPattern: ON_DEMAND_FONT_ASSET_RE,
                        handler: "CacheFirst",
                        options: {
                            cacheName: "on-demand-fonts",
                            cacheableResponse: { statuses: [200] },
                            expiration: {
                                maxEntries: 200,
                                maxAgeSeconds: 60 * 60 * 24 * 365,
                                purgeOnQuotaError: true,
                            },
                        },
                    },
                    {
                        urlPattern: ON_DEMAND_OTHER_ASSET_RE,
                        handler: "CacheFirst",
                        options: {
                            cacheName: "on-demand-assets",
                            cacheableResponse: { statuses: [200] },
                            expiration: {
                                maxEntries: 100,
                                maxAgeSeconds: 60 * 60 * 24 * 365,
                                purgeOnQuotaError: true,
                            },
                        },
                    },
                    // 所有音乐 API 都必须绕过缓存：歌单内容会变，且请求靠查询参数区分，
                    // 而 ignoreURLParametersMatching 会忽略查询参数做匹配
                    {
                        urlPattern: MUSIC_API_HOST_RE,
                        handler: "NetworkOnly",
                    },
                ],
            },
        }),
    ],
    test: {
        environment: "jsdom",
        setupFiles: "./src/test/setup.ts",
        include: ["src/**/*.{test,spec}.{ts,tsx}"],
        css: false,
    },
}));
