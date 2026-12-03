import { type ComponentType, lazy } from "react";
import { ThemePreset } from "../../types";
import { IndustrialForeground, IndustrialGrid } from "./industrial";

export type ThemeSlots = {
    Background: ComponentType;
    Foreground?: ComponentType;
    Decorations?: ComponentType<{ footerHeight: number }>;
};

const loadOrigin = () => import("./origin");
const loadAbyssal = () => import("./abyssal");
const loadNeon = () => import("./neon");
const loadMatrix = () => import("./matrix");
const loadTactical = () => import("./tactical");
const loadAzure = () => import("./azure");
const loadMiku = () => import("./miku");

export const THEME_REGISTRY: Record<ThemePreset, ThemeSlots> = {
    [ThemePreset.INDUSTRIAL]: {
        Background: IndustrialGrid,
        Foreground: IndustrialForeground,
    },
    [ThemePreset.ORIGIN]: {
        Background: lazy(() =>
            loadOrigin().then((m) => ({ default: m.OriginGrid })),
        ),
        Foreground: lazy(() =>
            loadOrigin().then((m) => ({ default: m.OriginForeground })),
        ),
    },
    [ThemePreset.ABYSSAL]: {
        Background: lazy(() =>
            loadAbyssal().then((m) => ({ default: m.AbyssalGrid })),
        ),
    },
    [ThemePreset.NEON]: {
        Background: lazy(() =>
            loadNeon().then((m) => ({ default: m.NeonGrid })),
        ),
    },
    [ThemePreset.MATRIX]: {
        Background: lazy(() =>
            loadMatrix().then((m) => ({ default: m.MatrixRain })),
        ),
    },
    [ThemePreset.TACTICAL]: {
        Background: lazy(() =>
            loadTactical().then((m) => ({ default: m.TacticalGrid })),
        ),
        Foreground: lazy(() =>
            loadTactical().then((m) => ({ default: m.TacticalForeground })),
        ),
    },
    [ThemePreset.AZURE]: {
        Background: lazy(() =>
            loadAzure().then((m) => ({ default: m.AzureGrid })),
        ),
        Foreground: lazy(() =>
            loadAzure().then((m) => ({ default: m.AzureForeground })),
        ),
    },
    [ThemePreset.MIKU]: {
        Background: lazy(() =>
            loadMiku().then((m) => ({ default: m.MikuBackgroundLayer })),
        ),
        Decorations: lazy(() =>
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
