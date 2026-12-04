import React, {
    lazy,
    type RefObject,
    Suspense,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import pkg from "../package.json";
import Dashboard from "./components/Dashboard";
import { ErrorBoundary } from "./components/ErrorBoundary";
import FooterStats from "./components/FooterStats";
import HeaderBar from "./components/HeaderBar";
import { PWAPrompt } from "./components/PWAPrompt";
import { SnackbarProvider, useSnackbar } from "./components/snackbar";
import {
    BackgroundLayer,
    DecorationLayer,
    ForegroundLayer,
} from "./components/TerminalUI";
import { Button, Icon, Panel } from "./components/ui";
import { defaultMusicConfig, type MusicConfig } from "./config/musicConfig";
import { DEFAULT_THEME } from "./config/themes";
import {
    SECONDS_PER_HOUR,
    SECONDS_PER_MINUTE,
    STORAGE_KEYS,
} from "./constants";
import { useFooterHeight } from "./hooks/useFooterHeight";
import { useTimerTitleState } from "./hooks/useSessionStats";
import type { Language, Settings } from "./types";
import { ThemePreset, TimerMode, View } from "./types";
import { loadCjkFontCss } from "./utils/cjkFont";
import { getTranslator, useTranslation } from "./utils/i18n";
import {
    detectBrowserLanguage,
    languageToHtmlLang,
} from "./utils/languageLocale";
import { parseStoredSettings } from "./utils/settings";
import { applyThemeToRoot } from "./utils/themeDom";
import { runViewTransition } from "./utils/viewTransition";

const loadSettingsPanel = () => import("./components/SettingsPanel");

const readStoredSettingsRaw = (): string | null => {
    try {
        return localStorage.getItem(STORAGE_KEYS.SETTINGS);
    } catch (e) {
        console.error("Failed to load settings", e);
        return null;
    }
};

const writeStoredSettings = (settings: Settings): boolean => {
    try {
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
        return true;
    } catch (e) {
        console.error("Failed to persist settings", e);
        return false;
    }
};

function SettingsPersistence({
    settings,
    pendingMusicConfigFeedbackRef,
    skipPersistSettingsRef,
}: {
    settings: Settings;
    pendingMusicConfigFeedbackRef: RefObject<boolean>;
    skipPersistSettingsRef: RefObject<Settings | null>;
}) {
    const snackbar = useSnackbar();

    useEffect(() => {
        if (skipPersistSettingsRef.current === settings) {
            return;
        }
        skipPersistSettingsRef.current = settings;
        if (writeStoredSettings(settings)) {
            if (pendingMusicConfigFeedbackRef.current) {
                pendingMusicConfigFeedbackRef.current = false;
                snackbar.show({
                    id: "music-config-applied",
                    messageKey: "MUSIC_CONFIG_APPLIED",
                    tone: "success",
                });
            }
        } else {
            pendingMusicConfigFeedbackRef.current = false;
            snackbar.show({
                id: "settings-persist-failed",
                messageKey: "SETTINGS_PERSIST_FAILED",
                tone: "warning",
            });
        }
    }, [
        settings,
        snackbar,
        pendingMusicConfigFeedbackRef,
        skipPersistSettingsRef,
    ]);

    return null;
}

function DocumentTitleSync({ language }: { language: Language }) {
    const { isTimerRunning, remainingSeconds, remainingMode } =
        useTimerTitleState();
    const t = getTranslator(language);
    const appTitle = t("APP_TITLE");

    const syncTitle = useCallback(() => {
        let nextTitle = appTitle;
        if (document.hidden && isTimerRunning && remainingSeconds != null) {
            const remaining = Math.max(0, remainingSeconds);
            const h = Math.floor(remaining / SECONDS_PER_HOUR);
            const m = Math.floor(
                (remaining % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE,
            );
            const s = remaining % SECONDS_PER_MINUTE;
            const fmt =
                h > 0
                    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
                    : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
            const modeLabel =
                remainingMode && remainingMode !== TimerMode.WORK
                    ? ` ${t("MODE_BREAK_SHORT")}`
                    : "";
            nextTitle = `${fmt}${modeLabel} • ${appTitle}`;
        }
        if (document.title !== nextTitle) {
            document.title = nextTitle;
        }
    }, [isTimerRunning, remainingSeconds, remainingMode, t, appTitle]);

    const syncTitleRef = useRef(syncTitle);
    const appTitleRef = useRef(appTitle);

    useEffect(() => {
        syncTitleRef.current = syncTitle;
        appTitleRef.current = appTitle;
        syncTitle();
    }, [syncTitle, appTitle]);

    useEffect(() => {
        const handleVisibilityChange = () => {
            syncTitleRef.current();
        };
        document.addEventListener("visibilitychange", handleVisibilityChange);
        return () => {
            document.removeEventListener(
                "visibilitychange",
                handleVisibilityChange,
            );
            if (document.title !== appTitleRef.current) {
                document.title = appTitleRef.current;
            }
        };
    }, []);

    return null;
}

const DEFAULT_SETTINGS: Settings = {
    workDuration: 25,
    shortBreakDuration: 5,
    longBreakDuration: 15,
    autoStartBreaks: true,
    autoStartWork: true,
    soundEnabled: true,
    soundVolume: 0.5,
    notificationsEnabled: false,
    language: detectBrowserLanguage(),
    theme: DEFAULT_THEME,
    musicConfig: defaultMusicConfig,
};

const App: React.FC = () => {
    const [LazySettingsPanel, setLazySettingsPanel] = useState(() =>
        lazy(loadSettingsPanel),
    );
    const [settings, setSettings] = useState<Settings>(() => {
        const notificationPermission =
            "Notification" in window ? Notification.permission : null;
        return parseStoredSettings(readStoredSettingsRaw(), DEFAULT_SETTINGS, {
            notificationPermission,
        });
    });

    const [tempMusicConfig, setTempMusicConfig] = useState(
        settings.musicConfig,
    );

    const [currentView, setCurrentView] = useState<View>(View.DASHBOARD);
    const [isOnline, setIsOnline] = useState(navigator.onLine);

    const { footerRef, footerHeight } = useFooterHeight();

    const t = useTranslation(settings.language);

    const handleMusicConfigChange = <K extends keyof MusicConfig>(
        key: K,
        value: MusicConfig[K],
    ) => {
        setTempMusicConfig((prev) => ({
            ...prev,
            [key]: value,
        }));
    };

    const pendingMusicConfigFeedbackRef = useRef(false);
    const skipPersistSettingsRef = useRef<Settings | null>(settings);

    const applyMusicConfig = () => {
        pendingMusicConfigFeedbackRef.current = true;
        setSettings((prev) => ({
            ...prev,
            musicConfig: tempMusicConfig,
        }));
    };

    // 应用主题（首帧由 index.html 内联脚本预先写入，这里负责后续切换）
    useLayoutEffect(() => {
        applyThemeToRoot(settings.theme);
    }, [settings.theme]);

    const handleThemeChange = (theme: ThemePreset) => {
        if (theme === settings.theme) return;
        runViewTransition(
            () => setSettings((prev) => ({ ...prev, theme })),
            "theme",
        );
    };

    const handleViewChange = (view: View) => {
        if (view === currentView) return;
        runViewTransition(() => setCurrentView(view), "view");
    };

    useEffect(() => {
        const handleStorage = (e: StorageEvent) => {
            // key 为 null 表示 localStorage.clear()，按默认设置处理
            if (e.key !== null && e.key !== STORAGE_KEYS.SETTINGS) return;
            const notificationPermission =
                "Notification" in window ? Notification.permission : null;
            const nextSettings = parseStoredSettings(
                e.newValue,
                DEFAULT_SETTINGS,
                { notificationPermission },
            );
            skipPersistSettingsRef.current = nextSettings;
            setSettings(nextSettings);
            setTempMusicConfig(nextSettings.musicConfig);
        };
        window.addEventListener("storage", handleStorage);
        return () => window.removeEventListener("storage", handleStorage);
    }, []);

    useEffect(() => {
        document.documentElement.lang = languageToHtmlLang(settings.language);
        loadCjkFontCss(settings.language).catch((error: unknown) => {
            console.warn("[Font] CJK font CSS failed to load:", error);
        });
    }, [settings.language]);

    useEffect(() => {
        const handleOnline = () => setIsOnline(true);
        const handleOffline = () => setIsOnline(false);

        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);

        return () => {
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
        };
    }, []);

    useEffect(() => {
        const syncHidden = () => {
            if (document.hidden) {
                document.documentElement.dataset.pageHidden = "true";
            } else {
                delete document.documentElement.dataset.pageHidden;
            }
        };
        syncHidden();
        document.addEventListener("visibilitychange", syncHidden);
        return () => {
            document.removeEventListener("visibilitychange", syncHidden);
            delete document.documentElement.dataset.pageHidden;
        };
    }, []);

    return (
        <SnackbarProvider language={settings.language}>
            <DocumentTitleSync language={settings.language} />
            <SettingsPersistence
                settings={settings}
                pendingMusicConfigFeedbackRef={pendingMusicConfigFeedbackRef}
                skipPersistSettingsRef={skipPersistSettingsRef}
            />
            <div className="h-[100dvh] bg-theme-base text-theme-text font-ui-sans selection:bg-theme-primary selection:text-theme-base flex flex-col overflow-hidden transition-colors duration-500 relative cursor-default">
                <BackgroundLayer theme={settings.theme} />

                <DecorationLayer
                    theme={settings.theme}
                    footerHeight={footerHeight}
                />

                <ForegroundLayer theme={settings.theme} />

                <HeaderBar
                    currentView={currentView}
                    onViewChange={handleViewChange}
                    isOnline={isOnline}
                    version={pkg.version}
                    language={settings.language}
                    t={t}
                />

                <main
                    className="flex-1 pt-[calc(6rem+env(safe-area-inset-top))] md:pt-[calc(7rem+env(safe-area-inset-top))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] md:px-12 overflow-y-auto overflow-x-hidden relative z-10 flex flex-col custom-scrollbar"
                    style={{
                        scrollbarGutter: "stable",
                        paddingBottom: `calc(var(--footer-h, 0px) + ${settings.theme === ThemePreset.MIKU ? 120 : 60}px * var(--ui-scale, 1))`,
                    }}
                >
                    {currentView === View.SETTINGS && (
                        <ErrorBoundary
                            fallback={(reset) => (
                                <div className="max-w-4xl mx-auto w-full pt-6 px-2">
                                    <Panel
                                        title={t("SYSTEM_CONFIG")}
                                        className="p-6 md:p-8 bg-theme-surface/80 mt-2"
                                    >
                                        <div className="flex flex-col items-center justify-center gap-4 py-12 text-center font-ui-mono">
                                            <Icon
                                                name="ri-error-warning-line"
                                                className="icon-ui-display text-theme-primary"
                                            />
                                            <p className="text-ui-sm text-theme-text">
                                                {t("SETTINGS_LOAD_FAILED")}
                                            </p>
                                            <div className="flex items-center gap-3">
                                                <Button
                                                    type="button"
                                                    variant="primary"
                                                    onClick={() => {
                                                        setLazySettingsPanel(
                                                            () =>
                                                                lazy(
                                                                    loadSettingsPanel,
                                                                ),
                                                        );
                                                        reset();
                                                    }}
                                                >
                                                    {t("RETRY")}
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    onClick={() => {
                                                        reset();
                                                        handleViewChange(
                                                            View.DASHBOARD,
                                                        );
                                                    }}
                                                >
                                                    {t("DASHBOARD")}
                                                </Button>
                                            </div>
                                        </div>
                                    </Panel>
                                </div>
                            )}
                        >
                            <Suspense
                                fallback={
                                    <div className="max-w-4xl mx-auto w-full pt-12 px-2 flex justify-center font-ui-mono text-ui-xs text-theme-dim animate-pulse">
                                        {t("CONNECTING")}
                                    </div>
                                }
                            >
                                <LazySettingsPanel
                                    settings={settings}
                                    tempMusicConfig={tempMusicConfig}
                                    onSettingsChange={setSettings}
                                    onThemeChange={handleThemeChange}
                                    onMusicConfigChange={
                                        handleMusicConfigChange
                                    }
                                    onApplyMusicConfig={applyMusicConfig}
                                    onResetMusicConfig={() =>
                                        setTempMusicConfig(
                                            DEFAULT_SETTINGS.musicConfig,
                                        )
                                    }
                                    t={t}
                                />
                            </Suspense>
                        </ErrorBoundary>
                    )}
                    <div
                        className={
                            currentView === View.DASHBOARD ? "" : "hidden"
                        }
                    >
                        <Dashboard settings={settings} isOnline={isOnline} />
                    </div>
                </main>

                <FooterStats footerRef={footerRef} t={t} />

                <PWAPrompt />
            </div>
        </SnackbarProvider>
    );
};

export default App;
