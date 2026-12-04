import { describe, expect, it } from "vitest";
import {
    isOnDemandAssetPath,
    LAZY_THEME_NAMES,
    ON_DEMAND_FONT_ASSET_RE,
    ON_DEMAND_OTHER_ASSET_RE,
} from "./onDemandAssets";

describe("onDemandAssets", () => {
    it("matches on-demand font, theme, and audio metadata asset paths", () => {
        expect(isOnDemandAssetPath("/assets/400-abc123.css")).toBe(true);
        expect(
            isOnDemandAssetPath(
                "/assets/jetbrains-mono-latin-700-normal-x.woff2",
            ),
        ).toBe(true);
        expect(isOnDemandAssetPath("/assets/on-demand-theme-origin-x.js")).toBe(
            true,
        );
        expect(isOnDemandAssetPath("/assets/on-demand-audio-meta-x.js")).toBe(
            true,
        );
        expect(isOnDemandAssetPath("/assets/neon-x.css")).toBe(true);
        expect(isOnDemandAssetPath("/assets/MIKU1-x.webp")).toBe(true);
        expect(isOnDemandAssetPath("/assets/MIKULogo-x.svg")).toBe(true);

        expect(isOnDemandAssetPath("/assets/index-x.css")).toBe(false);
        expect(isOnDemandAssetPath("/assets/index-x.js")).toBe(false);
    });

    it("matches hashed stylesheet paths for every LAZY_THEME_NAMES entry", () => {
        for (const name of LAZY_THEME_NAMES) {
            expect(isOnDemandAssetPath(`/assets/${name}-hash123.css`)).toBe(
                true,
            );
        }
    });

    it("keeps Workbox route regexes unanchored so full same-origin URLs match with index > 0", () => {
        const fontMatch = ON_DEMAND_FONT_ASSET_RE.exec(
            "https://example.test/assets/400-abc.css",
        );
        expect(fontMatch).not.toBeNull();
        expect(fontMatch?.index).toBeGreaterThan(0);

        const otherMatch = ON_DEMAND_OTHER_ASSET_RE.exec(
            "https://example.test/assets/on-demand-theme-origin-x.js",
        );
        expect(otherMatch).not.toBeNull();
        expect(otherMatch?.index).toBeGreaterThan(0);
    });
});
