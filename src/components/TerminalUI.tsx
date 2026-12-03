import type React from "react";
import { Suspense, useEffect, useState } from "react";
import { DEFAULT_THEME } from "../config/themes";
import { useIsMobile } from "../hooks/useIsMobile";
import { ThemePreset } from "../types";
import { ErrorBoundary } from "./ErrorBoundary";
import { getThemeSlots } from "./themes/registry";

const ThemeRetryOnOnline: React.FC<{ onOnline: () => void }> = ({
    onOnline,
}) => {
    useEffect(() => {
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [onOnline]);
    return null;
};

export const BackgroundLayer: React.FC<{ theme?: ThemePreset }> = ({
    theme,
}) => {
    const resolvedTheme = theme ?? DEFAULT_THEME;
    const [retryNonce, setRetryNonce] = useState(0);
    const { Background } = getThemeSlots(resolvedTheme);

    return (
        <div
            className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
            aria-hidden="true"
        >
            <ErrorBoundary
                key={`${resolvedTheme}-${retryNonce}`}
                fallback={() => (
                    <ThemeRetryOnOnline
                        onOnline={() => setRetryNonce((n) => n + 1)}
                    />
                )}
            >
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
    const [retryNonce, setRetryNonce] = useState(0);

    if (isMobile) return null;

    const { Foreground } = getThemeSlots(resolvedTheme);
    if (!Foreground) return null;

    return (
        <ErrorBoundary
            key={`${resolvedTheme}-${retryNonce}`}
            fallback={() => (
                <ThemeRetryOnOnline
                    onOnline={() => setRetryNonce((n) => n + 1)}
                />
            )}
        >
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
    const [retryNonce, setRetryNonce] = useState(0);
    const { Decorations } = getThemeSlots(resolvedTheme);
    if (!Decorations) return null;

    return (
        <ErrorBoundary
            key={`${resolvedTheme}-${retryNonce}`}
            fallback={() => (
                <ThemeRetryOnOnline
                    onOnline={() => setRetryNonce((n) => n + 1)}
                />
            )}
        >
            <Suspense fallback={null}>
                <Decorations footerHeight={footerHeight} />
            </Suspense>
        </ErrorBoundary>
    );
};
