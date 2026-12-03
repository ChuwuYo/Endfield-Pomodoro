export const LAZY_THEME_NAMES = [
    "origin",
    "abyssal",
    "neon",
    "matrix",
    "tactical",
    "azure",
    "miku",
] as const;

const LAZY_THEME_GROUP = LAZY_THEME_NAMES.join("|");

// Workbox RegExpRoute 对完整 url.href 执行 exec，且仅当 match.index > 0 时限制同源；
// 因此不能以 ^ 开头，改由 /assets/ + $ 限定单段资源路径。
export const ON_DEMAND_FONT_ASSET_RE =
    /\/assets\/(?:(?:400|700)-[\w-]+\.css|[^/]+\.woff2)$/;

export const ON_DEMAND_OTHER_ASSET_RE = new RegExp(
    `/assets/(?:on-demand-(?:audio|theme)-[^/]+|(?:${LAZY_THEME_GROUP})-[\\w-]+\\.css|(?:MIKU1-[\\w-]+\\.webp|MIKULogo-[\\w-]+\\.svg))$`,
);

export const isOnDemandFontPath = (pathname: string): boolean =>
    pathname.startsWith("/assets/") && ON_DEMAND_FONT_ASSET_RE.test(pathname);

export const isOnDemandOtherAssetPath = (pathname: string): boolean =>
    pathname.startsWith("/assets/") && ON_DEMAND_OTHER_ASSET_RE.test(pathname);

export const isOnDemandAssetPath = (pathname: string): boolean =>
    isOnDemandFontPath(pathname) || isOnDemandOtherAssetPath(pathname);
