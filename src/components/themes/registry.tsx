import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import { ThemePreset } from "../../types";
import { IndustrialForeground, IndustrialGrid } from "./industrial";

export type ThemeSlots = {
    Background: ComponentType;
    Foreground?: ComponentType;
    Decorations?: ComponentType<{ footerHeight: number }>;
};

type ThemeSlotGetters = {
    Background: () => ComponentType;
    Foreground?: () => ComponentType;
    Decorations?: () => ComponentType<{ footerHeight: number }>;
};

function createRetryableLazy<P extends object>(
    loader: () => Promise<{ default: ComponentType<P> }>,
): () => LazyExoticComponent<ComponentType<P>> {
    let cached: LazyExoticComponent<ComponentType<P>> | null = null;
    return () => {
        if (!cached) {
            cached = lazy(() =>
                loader().catch((err: unknown) => {
                    cached = null;
                    throw err;
                }),
            );
        }
        return cached;
    };
}

const loadOrigin = () => import("./origin");
const loadAbyssal = () => import("./abyssal");
const loadNeon = () => import("./neon");
const loadMatrix = () => import("./matrix");
const loadTactical = () => import("./tactical");
const loadAzure = () => import("./azure");
const loadMiku = () => import("./miku");

const THEME_REGISTRY: Record<ThemePreset, ThemeSlotGetters> = {
    [ThemePreset.INDUSTRIAL]: {
        Background: () => IndustrialGrid,
        Foreground: () => IndustrialForeground,
    },
    [ThemePreset.ORIGIN]: {
        Background: createRetryableLazy(() =>
            loadOrigin().then((m) => ({ default: m.OriginGrid })),
        ),
        Foreground: createRetryableLazy(() =>
            loadOrigin().then((m) => ({ default: m.OriginForeground })),
        ),
    },
    [ThemePreset.ABYSSAL]: {
        Background: createRetryableLazy(() =>
            loadAbyssal().then((m) => ({ default: m.AbyssalGrid })),
        ),
    },
    [ThemePreset.NEON]: {
        Background: createRetryableLazy(() =>
            loadNeon().then((m) => ({ default: m.NeonGrid })),
        ),
    },
    [ThemePreset.MATRIX]: {
        Background: createRetryableLazy(() =>
            loadMatrix().then((m) => ({ default: m.MatrixRain })),
        ),
    },
    [ThemePreset.TACTICAL]: {
        Background: createRetryableLazy(() =>
            loadTactical().then((m) => ({ default: m.TacticalGrid })),
        ),
        Foreground: createRetryableLazy(() =>
            loadTactical().then((m) => ({ default: m.TacticalForeground })),
        ),
    },
    [ThemePreset.AZURE]: {
        Background: createRetryableLazy(() =>
            loadAzure().then((m) => ({ default: m.AzureGrid })),
        ),
        Foreground: createRetryableLazy(() =>
            loadAzure().then((m) => ({ default: m.AzureForeground })),
        ),
    },
    [ThemePreset.MIKU]: {
        Background: createRetryableLazy(() =>
            loadMiku().then((m) => ({ default: m.MikuBackgroundLayer })),
        ),
        Decorations: createRetryableLazy(() =>
            loadMiku().then((m) => ({
                default: ({ footerHeight }: { footerHeight: number }) => (
                    <m.MikuDecorations
                        theme={ThemePreset.MIKU}
                        footerHeight={footerHeight}
                    />
                ),
            })),
        ),
    },
};

export const getThemeSlots = (theme: ThemePreset): ThemeSlots => {
    const entry =
        THEME_REGISTRY[theme] ?? THEME_REGISTRY[ThemePreset.INDUSTRIAL];
    return {
        Background: entry.Background(),
        Foreground: entry.Foreground?.(),
        Decorations: entry.Decorations?.(),
    };
};
