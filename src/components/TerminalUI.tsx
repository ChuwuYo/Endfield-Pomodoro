import type React from "react";
import { Suspense } from "react";
import { DEFAULT_THEME } from "../config/themes";
import { useIsMobile } from "../hooks/useIsMobile";
import { ThemePreset } from "../types";
import { ErrorBoundary } from "./ErrorBoundary";
import { THEME_REGISTRY } from "./themes/registry";

const FALLBACK_EMPTY = () => null;

export const BackgroundLayer: React.FC<{ theme?: ThemePreset }> = ({
    theme,
}) => {
    const resolvedTheme = theme ?? DEFAULT_THEME;
    const Background =
        THEME_REGISTRY[resolvedTheme]?.Background ??
        THEME_REGISTRY[DEFAULT_THEME].Background;

    return (
        <div
            className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
            aria-hidden="true"
        >
            <ErrorBoundary key={resolvedTheme} fallback={FALLBACK_EMPTY}>
                <Suspense fallback={null}>
                    <Background />
                </Suspense>
            </ErrorBoundary>
        </div>
    );
};

export const ForegroundLayer: React.FC<{ theme?: ThemePreset }> = ({
    theme,
}) => {
    const isMobile = useIsMobile();
    const resolvedTheme = theme ?? DEFAULT_THEME;

    if (isMobile) return null;

    const Foreground = THEME_REGISTRY[resolvedTheme]?.Foreground;
    if (!Foreground) return null;

    return (
        <ErrorBoundary key={resolvedTheme} fallback={FALLBACK_EMPTY}>
            <Suspense fallback={null}>
                <Foreground />
            </Suspense>
        </ErrorBoundary>
    );
};

export const DecorationLayer: React.FC<{
    theme?: ThemePreset;
    footerHeight: number;
}> = ({ theme, footerHeight }) => {
    const resolvedTheme = theme ?? DEFAULT_THEME;
    const Decorations = THEME_REGISTRY[resolvedTheme]?.Decorations;
    if (!Decorations) return null;

    return (
        <ErrorBoundary key={resolvedTheme} fallback={FALLBACK_EMPTY}>
            <Suspense fallback={null}>
                <Decorations footerHeight={footerHeight} />
            </Suspense>
        </ErrorBoundary>
    );
};
