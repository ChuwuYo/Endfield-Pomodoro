/// <reference types="vitest/config" />
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { buildThemeBootstrapScript } from "./src/config/themeBootstrap";

const themeBootstrap = (): Plugin => ({
    name: "endfield:theme-bootstrap",
    transformIndexHtml: () => [
        {
            tag: "script",
            children: buildThemeBootstrapScript(),
            injectTo: "head",
        },
    ],
});

const SRC_DIR = resolve(import.meta.dirname, "src");

const collectUsedRemixIcons = (
    dir: string,
    icons = new Set<string>(),
): Set<string> => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
            collectUsedRemixIcons(fullPath, icons);
        } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
            const content = readFileSync(fullPath, "utf8");
            for (const match of content.matchAll(/\bri-[a-z0-9-]+/g)) {
                icons.add(match[0]);
            }
        }
    }
    return icons;
};

/** 裁剪未使用的 RemixIcon 规则并移除字体 CSS 中的旧格式回退 */
const optimizeFontAndIconCss = (): Plugin => {
    let usedIcons: Set<string> | null = null;

    return {
        name: "optimize-font-and-icon-css",
        enforce: "pre",
        buildStart() {
            usedIcons = collectUsedRemixIcons(SRC_DIR);
        },
        transform(code, id) {
            const normalized = id.replaceAll("\\", "/");
            if (normalized.endsWith("/remixicon/fonts/remixicon.css")) {
                const icons = usedIcons ?? collectUsedRemixIcons(SRC_DIR);
                const woff2Only = code.replace(
                    /@font-face\s*\{[\s\S]*?\}/,
                    (block) => {
                        const woff2 = block.match(
                            /url\([^)]*\.woff2[^)]*\)\s*format\(["']woff2["']\)/,
                        );
                        if (!woff2) return block;
                        return `@font-face {\n  font-family: "remixicon";\n  src: ${woff2[0]};\n  font-display: swap;\n}`;
                    },
                );
                const pruned = woff2Only.replace(
                    /\.(ri-[a-z0-9-]+):before\s*\{[^}]*\}\r?\n?/g,
                    (rule, name: string) => (icons.has(name) ? rule : ""),
                );
                return { code: pruned, map: null };
            }
            if (
                normalized.includes("/@fontsource/") &&
                normalized.endsWith(".css")
            ) {
                const woff2Only = code.replace(
                    /,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g,
                    "",
                );
                return woff2Only === code
                    ? null
                    : { code: woff2Only, map: null };
            }
            return null;
        },
    };
};

const CJK_FAMILIES: Array<[string, string]> = [
    ["CN", "Noto Sans SC"],
    ["TW", "Noto Sans TC"],
    ["JA", "Noto Sans JP"],
    ["KO", "Noto Sans KR"],
];

/** 注入首屏 LCP 字体预加载与按语言提前预加载 CJK 字体 CSS 的内联脚本 */
const lcpPreloadPlugin = (): Plugin => ({
    name: "lcp-preload",
    transformIndexHtml: {
        order: "post",
        handler(_html, ctx) {
            if (!ctx.bundle) return [];
            const tags: Array<{
                tag: string;
                attrs?: Record<string, string | boolean>;
                children?: string;
                injectTo: "head";
            }> = [];

            const cjkMap: Record<string, string[]> = {};
            for (const [fileName, item] of Object.entries(ctx.bundle)) {
                if (item.type !== "asset") continue;
                if (
                    /^assets\/jetbrains-mono-latin-700-normal-.*\.woff2$/.test(
                        fileName,
                    )
                ) {
                    tags.push({
                        tag: "link",
                        attrs: {
                            rel: "preload",
                            as: "font",
                            type: "font/woff2",
                            crossorigin: "",
                            href: `/${fileName}`,
                        },
                        injectTo: "head",
                    });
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

            if (Object.keys(cjkMap).length > 0) {
                const script = `(()=>{var m=${JSON.stringify(cjkMap)},l="";try{var s=JSON.parse(localStorage.getItem("origin_terminal_settings")||"null");if(s&&typeof s.language==="string"&&m[s.language])l=s.language}catch{}if(!l){var a=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||""];for(var i=0;i<a.length;i++){var t=String(a[i]||"").toLowerCase().replace(/_/g,"-");if(t.startsWith("zh")){var r=t.split("-")[1]||"";l=/^(tw|hk|mo|hant)/.test(r)?"TW":"CN";break}if(t.startsWith("ja")){l="JA";break}if(t.startsWith("ko")){l="KO";break}}}(m[l]||[]).forEach(function(h){var e=document.createElement("link");e.rel="preload";e.as="style";e.crossOrigin="";e.href=h;document.head.appendChild(e)})})();`;
                tags.push({
                    tag: "script",
                    children: script,
                    injectTo: "head",
                });
            }

            return tags;
        },
    },
});

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        themeBootstrap(),
        optimizeFontAndIconCss(),
        lcpPreloadPlugin(),
        react(),
        babel({ presets: [reactCompilerPreset()] }),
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
                // 浏览器只取 woff2，svg/woff 是死重（仅 remixicon 就 3.2MB）
                globIgnores: [
                    "**/remixicon-*.svg",
                    "**/remixicon-*.woff",
                    // 自托管字体：1800+ 个 unicode-range 分片文件（每片都有 .woff 和
                    // .woff2 两份），浏览器按需取用；全量预缓存等于往 Cache Storage
                    // 写几十 MB，且离线场景下也没有必要缓存全部生僻字分片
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
                        urlPattern: ({ sameOrigin, url }) =>
                            sameOrigin &&
                            url.pathname.startsWith("/assets/") &&
                            (/\/(400|700)-[\w-]+\.css$/.test(url.pathname) ||
                                /\.woff2$/.test(url.pathname)),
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
                    // 所有音乐 API 都必须绕过缓存：歌单内容会变，且请求靠查询参数区分，
                    // 而 ignoreURLParametersMatching 会忽略查询参数做匹配
                    {
                        urlPattern:
                            /^https:\/\/(api\.injahow\.cn|meting\.furwolf\.com|meting\.api\.418121\.xyz|meting\.jinghuashang\.cn)\/.*/i,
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
});
