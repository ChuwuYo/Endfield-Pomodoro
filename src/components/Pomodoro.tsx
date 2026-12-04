import React, { useEffect, useId, useRef, useState } from "react";
import {
    LONG_BREAK_INTERVAL,
    MS_PER_SECOND,
    SECONDS_PER_MINUTE,
    STORAGE_KEYS,
    TIMER_CHECK_INTERVAL_MS,
} from "../constants";
import { useSessionCount } from "../hooks/useSessionStats";
import { useSound } from "../hooks/useSound";
import type { Settings } from "../types";
import { TimerMode } from "../types";
import { useTranslation } from "../utils/i18n";
import {
    advancePomodoroState,
    parseStoredTimerPayload,
    type RestoredTimer,
    resolveTimerEndAt,
    type StoredTimerPayload,
} from "../utils/pomodoroState";
import {
    getSessionCountSnapshot,
    publishTimerTick,
    recordWorkSessionComplete,
    resetSessionStats,
} from "../utils/timerStore";
import { Button, Icon, Panel } from "./ui";

interface PomodoroProps {
    settings: Settings;
}

const durationSecondsForMode = (
    mode: TimerMode,
    settings: Settings,
): number => {
    switch (mode) {
        case TimerMode.WORK:
            return settings.workDuration * SECONDS_PER_MINUTE;
        case TimerMode.SHORT_BREAK:
            return settings.shortBreakDuration * SECONDS_PER_MINUTE;
        case TimerMode.LONG_BREAK:
            return settings.longBreakDuration * SECONDS_PER_MINUTE;
        default: {
            const _exhaustive: never = mode;
            return _exhaustive;
        }
    }
};

const readRestoredTimer = (): RestoredTimer | null => {
    try {
        const raw = sessionStorage.getItem(STORAGE_KEYS.TIMER);
        if (!raw) return null;
        return parseStoredTimerPayload(JSON.parse(raw));
    } catch (err) {
        console.error("Failed to parse timer payload from sessionStorage", err);
        return null;
    }
};

const persistTimerPayload = (payload: StoredTimerPayload): void => {
    try {
        sessionStorage.setItem(STORAGE_KEYS.TIMER, JSON.stringify(payload));
    } catch (err) {
        if (err instanceof Error && err.name === "QuotaExceededError") {
            console.warn(
                "sessionStorage quota exceeded, timer state will not persist",
            );
        } else {
            console.error(
                "Failed to persist timer payload to sessionStorage",
                err,
            );
        }
    }
};

const Pomodoro: React.FC<PomodoroProps> = ({ settings }) => {
    const t = useTranslation(settings.language);
    const sessionCount = useSessionCount();
    const playSound = useSound(settings.soundEnabled, settings.soundVolume);
    const reactId = useId();
    const gradientId = `progress-gradient-${reactId}`;

    const settingsRef = useRef(settings);
    useEffect(() => {
        settingsRef.current = settings;
    }, [settings]);

    const [restored] = useState(readRestoredTimer);
    const initialMode = restored?.mode ?? TimerMode.WORK;
    const defaultModeTotal = durationSecondsForMode(initialMode, settings);
    const initialModeTotal = Math.max(
        restored?.totalSeconds ?? defaultModeTotal,
        restored?.timeLeft ?? 0,
    );

    const [mode, setMode] = useState<TimerMode>(initialMode);
    const [runTotalSeconds, setRunTotalSeconds] =
        useState<number>(initialModeTotal);
    const [timeLeft, setTimeLeft] = useState<number>(
        () => restored?.timeLeft ?? initialModeTotal,
    );
    const [isActive, setIsActive] = useState<boolean>(
        restored?.isActive ?? false,
    );
    const [runId, setRunId] = useState(0);

    const modeRef = useRef(mode);
    const runTotalSecondsRef = useRef(runTotalSeconds);
    const timeLeftRef = useRef(timeLeft);
    const isActiveRef = useRef(isActive);
    const endAtRef = useRef<number | null>(null);
    const settledExpiredRef = useRef(false);

    useEffect(() => {
        modeRef.current = mode;
    }, [mode]);
    useEffect(() => {
        runTotalSecondsRef.current = runTotalSeconds;
    }, [runTotalSeconds]);
    useEffect(() => {
        isActiveRef.current = isActive;
    }, [isActive]);

    const applyTimerForMode = (
        nextMode: TimerMode,
        autoStart: boolean,
        options?: { playStartSound?: boolean },
    ) => {
        endAtRef.current = null;
        const newTime = durationSecondsForMode(nextMode, settingsRef.current);
        modeRef.current = nextMode;
        runTotalSecondsRef.current = newTime;
        timeLeftRef.current = newTime;
        isActiveRef.current = autoStart;
        setMode(nextMode);
        setRunTotalSeconds(newTime);
        setTimeLeft(newTime);
        setIsActive(autoStart);
        setRunId((n) => n + 1);
        if (autoStart && options?.playStartSound !== false) {
            playSound("start");
        }
        publishTimerTick({
            timeLeft: newTime,
            mode: nextMode,
            isActive: autoStart,
            modeTotalSeconds: newTime,
        });
    };

    const sendNotification = (title: string, body: string) => {
        if (!settingsRef.current.notificationsEnabled) return;

        if ("Notification" in window && Notification.permission === "granted") {
            try {
                const n = new Notification(title, {
                    body,
                    icon: "/pwa-192x192.png",
                    requireInteraction: true,
                    silent: false,
                });
                n.onclick = () => {
                    window.focus();
                    n.close();
                };
            } catch (e) {
                console.error("Notification error:", e);
            }
        }
    };

    const handleComplete = (options?: { natural?: boolean }) => {
        endAtRef.current = null;
        playSound("end");

        const currentMode = modeRef.current;
        const { nextMode, nextSessionCount } = advancePomodoroState(
            currentMode,
            getSessionCountSnapshot(),
            LONG_BREAK_INTERVAL,
        );

        const autoStart =
            currentMode === TimerMode.WORK
                ? settingsRef.current.autoStartBreaks
                : settingsRef.current.autoStartWork;

        if (currentMode === TimerMode.WORK) {
            const completedSeconds = options?.natural
                ? runTotalSecondsRef.current
                : Math.max(0, runTotalSecondsRef.current - timeLeftRef.current);
            sendNotification(
                t("NOTIFICATION_WORK_COMPLETE_TITLE"),
                t("NOTIFICATION_WORK_COMPLETE_BODY"),
            );
            recordWorkSessionComplete(nextSessionCount, completedSeconds);
        } else {
            sendNotification(
                t("NOTIFICATION_BREAK_COMPLETE_TITLE"),
                t("NOTIFICATION_BREAK_COMPLETE_BODY"),
            );
        }

        applyTimerForMode(nextMode, autoStart, { playStartSound: false });
    };

    const handleCompleteRef = useRef(handleComplete);
    useEffect(() => {
        handleCompleteRef.current = handleComplete;
    });

    useEffect(() => {
        if (restored?.expired && !settledExpiredRef.current) {
            settledExpiredRef.current = true;
            handleCompleteRef.current({ natural: true });
            return;
        }
        publishTimerTick({
            timeLeft: timeLeftRef.current,
            mode: modeRef.current,
            isActive: isActiveRef.current,
            modeTotalSeconds: runTotalSecondsRef.current,
        });
    }, [restored?.expired]);

    const resetTimer = () => {
        applyTimerForMode(mode, false);
    };

    useEffect(() => {
        const flush = () => {
            const now = Date.now();
            const activeTimeLeft =
                endAtRef.current !== null
                    ? Math.max(
                          0,
                          Math.ceil((endAtRef.current - now) / MS_PER_SECOND),
                      )
                    : timeLeftRef.current;
            // 快照语义：当前剩余 timeLeft，采样时刻为 now（恢复时再扣经过秒数）
            const payload: StoredTimerPayload = isActiveRef.current
                ? {
                      mode: modeRef.current,
                      timeLeft: activeTimeLeft,
                      isActive: true,
                      startTs: now,
                      totalSeconds: runTotalSecondsRef.current,
                  }
                : {
                      mode: modeRef.current,
                      timeLeft: timeLeftRef.current,
                      isActive: false,
                      startTs: null,
                      totalSeconds: runTotalSecondsRef.current,
                  };
            persistTimerPayload(payload);
        };
        flush();

        const handleVisibility = () => {
            if (document.hidden) flush();
        };
        window.addEventListener("pagehide", flush);
        document.addEventListener("visibilitychange", handleVisibility);
        return () => {
            window.removeEventListener("pagehide", flush);
            document.removeEventListener("visibilitychange", handleVisibility);
        };
    }, [mode, isActive, runId]);

    const prevDurationsRef = useRef({
        [TimerMode.WORK]: settings.workDuration,
        [TimerMode.SHORT_BREAK]: settings.shortBreakDuration,
        [TimerMode.LONG_BREAK]: settings.longBreakDuration,
    });
    useEffect(() => {
        const nextDurations = {
            [TimerMode.WORK]: settings.workDuration,
            [TimerMode.SHORT_BREAK]: settings.shortBreakDuration,
            [TimerMode.LONG_BREAK]: settings.longBreakDuration,
        };
        const currentMode = modeRef.current;
        const prevMinutes = prevDurationsRef.current[currentMode];
        const nextMinutes = nextDurations[currentMode];
        prevDurationsRef.current = nextDurations;

        if (prevMinutes === nextMinutes) return;

        if (
            !isActiveRef.current &&
            timeLeftRef.current === runTotalSecondsRef.current
        ) {
            const newTime = nextMinutes * SECONDS_PER_MINUTE;
            timeLeftRef.current = newTime;
            runTotalSecondsRef.current = newTime;
            setTimeLeft(newTime);
            setRunTotalSeconds(newTime);
            setRunId((n) => n + 1);
            publishTimerTick({
                timeLeft: newTime,
                mode: currentMode,
                isActive: false,
                modeTotalSeconds: newTime,
            });
        }
    }, [
        settings.workDuration,
        settings.shortBreakDuration,
        settings.longBreakDuration,
    ]);

    useEffect(() => {
        if (!isActive || timeLeftRef.current <= 0) {
            endAtRef.current = null;
            return;
        }

        const expectedEndTime = resolveTimerEndAt(
            endAtRef.current,
            Date.now(),
            timeLeftRef.current,
        );
        endAtRef.current = expectedEndTime;

        const interval = window.setInterval(() => {
            const now = Date.now();
            const remaining = Math.ceil(
                (expectedEndTime - now) / MS_PER_SECOND,
            );
            const currentMode = modeRef.current;

            if (remaining <= 0) {
                endAtRef.current = null;
                timeLeftRef.current = 0;
                setTimeLeft(0);
                publishTimerTick({
                    timeLeft: 0,
                    mode: currentMode,
                    isActive: true,
                    modeTotalSeconds: runTotalSecondsRef.current,
                });
                clearInterval(interval);
                handleCompleteRef.current({ natural: true });
            } else if (remaining !== timeLeftRef.current) {
                timeLeftRef.current = remaining;
                setTimeLeft(remaining);
                publishTimerTick({
                    timeLeft: remaining,
                    mode: currentMode,
                    isActive: true,
                    modeTotalSeconds: runTotalSecondsRef.current,
                });
            }
        }, TIMER_CHECK_INTERVAL_MS);

        return () => clearInterval(interval);
    }, [isActive, mode, runId]);

    const toggleTimer = () => {
        if (!isActive) {
            if (timeLeftRef.current <= 0) {
                const full = durationSecondsForMode(mode, settingsRef.current);
                timeLeftRef.current = full;
                runTotalSecondsRef.current = full;
                setTimeLeft(full);
                setRunTotalSeconds(full);
                setRunId((n) => n + 1);
            }
            playSound("start");
        }
        const next = !isActive;
        isActiveRef.current = next;
        setIsActive(next);
        publishTimerTick({
            timeLeft: timeLeftRef.current,
            mode,
            isActive: next,
            modeTotalSeconds: runTotalSecondsRef.current,
        });
    };

    const formatTime = (seconds: number) => {
        const m = Math.floor(seconds / SECONDS_PER_MINUTE);
        const s = seconds % SECONDS_PER_MINUTE;
        return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    };

    const progress =
        runTotalSeconds > 0
            ? ((runTotalSeconds - timeLeft) / runTotalSeconds) * 100
            : 0;

    const getStatusText = () => {
        if (!isActive) {
            if (timeLeft === runTotalSeconds) {
                return t("STANDBY");
            }
            return t("PAUSED_STATUS");
        }
        switch (mode) {
            case TimerMode.WORK:
                return t("MODE_WORK");
            case TimerMode.SHORT_BREAK:
                return t("MODE_SHORT");
            case TimerMode.LONG_BREAK:
                return t("MODE_LONG");
            default:
                return t("MODE_WORK");
        }
    };

    return (
        <Panel
            className="w-full h-full min-h-full p-6 md:p-8"
            title={t("CHRONO_MODULE")}
        >
            <div className="flex flex-col h-full w-full items-center gap-6 relative">
                <div className="w-full flex justify-between items-start border-b border-theme-highlight/30 pb-4 shrink-0">
                    <div className="flex flex-col">
                        <span className="text-ui-micro text-theme-dim tracking-ui-widest uppercase mb-1">
                            {t("STATUS")}
                        </span>
                        <div
                            className={`text-ui-xl font-ui-mono font-bold tracking-ui-widest ${isActive ? (mode === TimerMode.WORK ? "text-theme-primary" : "text-theme-secondary") : "text-theme-dim"}`}
                        >
                            {getStatusText()}
                        </div>
                    </div>
                    <div className="flex items-center gap-3">
                        <Button
                            variant="ghost"
                            className="w-8 h-8 p-0 text-theme-dim hover:text-theme-primary border-theme-dim/20 hover:border-theme-primary/50"
                            onClick={resetSessionStats}
                            title={t("RESET_SESSIONS")}
                        >
                            <Icon
                                name="ri-refresh-line"
                                className="icon-ui-lg"
                            />
                        </Button>
                        <div className="text-right">
                            <span className="text-ui-micro text-theme-dim tracking-ui-widest uppercase mb-1 block">
                                {t("SESSIONS_COMPLETED")}
                            </span>
                            <div className="text-ui-2xl font-ui-mono text-theme-text">
                                {sessionCount.toString().padStart(2, "0")}
                            </div>
                        </div>
                    </div>
                </div>

                <div className="flex-1 w-full flex items-center justify-center relative py-8 md:py-10 min-h-[22rem] md:min-h-[27rem]">
                    <div className="relative w-[var(--size-timer-ring)] h-[var(--size-timer-ring)] md:w-[var(--size-timer-ring-md)] md:h-[var(--size-timer-ring-md)] flex items-center justify-center shrink-0 group max-w-full max-h-full">
                        {isActive && (
                            <div className="absolute inset-0 rounded-full border-2 border-theme-primary/30 animate-ping-slow"></div>
                        )}

                        <svg
                            className="absolute w-full h-full transform -rotate-90 drop-shadow-[0_0_15px_color-mix(in_srgb,var(--color-primary)_20%,transparent)]"
                            viewBox="0 0 256 256"
                        >
                            <defs>
                                <linearGradient
                                    id={gradientId}
                                    x1="0%"
                                    y1="0%"
                                    x2="100%"
                                    y2="0%"
                                >
                                    <stop
                                        offset="0%"
                                        stopColor="var(--color-primary)"
                                    />
                                    <stop
                                        offset="100%"
                                        stopColor="var(--color-secondary)"
                                    />
                                </linearGradient>
                            </defs>
                            <circle
                                className="text-theme-highlight/20"
                                strokeWidth="2"
                                stroke="currentColor"
                                fill="transparent"
                                r="120"
                                cx="128"
                                cy="128"
                            />
                            <circle
                                className={`${mode === TimerMode.WORK ? "text-theme-primary" : "text-theme-accent"}`}
                                strokeWidth="4"
                                strokeDasharray={2 * Math.PI * 120}
                                strokeDashoffset={
                                    2 * Math.PI * 120 * (1 - progress / 100)
                                }
                                strokeLinecap="round"
                                stroke="currentColor"
                                fill="transparent"
                                r="120"
                                cx="128"
                                cy="128"
                                style={{
                                    filter: "drop-shadow(0 0 4px var(--color-primary))",
                                }}
                            />
                            {/* 发光尖端（不加过渡：SVG 上的 transition 无法走合成器，会每帧重排整块 SVG） */}
                            <circle
                                fill="var(--color-text)"
                                r="4"
                                cx="248"
                                cy="128"
                                style={{
                                    transformOrigin: "50% 50%",
                                    transform: `rotate(${progress * 3.6}deg)`,
                                }}
                            />
                        </svg>

                        <div
                            className={`absolute inset-8 border border-theme-highlight/20 rounded-full opacity-50 border-dashed ${isActive ? "animate-spin-slow" : ""}`}
                        ></div>
                        <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-[90%] h-[1px] bg-theme-highlight/10 absolute rotate-45"></div>
                            <div className="w-[90%] h-[1px] bg-theme-highlight/10 absolute -rotate-45"></div>
                        </div>

                        <div className="absolute inset-0 flex flex-col items-center justify-center z-10 select-none">
                            <span
                                className="text-ui-display md:text-ui-display-xl font-ui-mono font-bold text-theme-text drop-shadow-2xl tabular-nums transition-transform"
                                style={{
                                    transform: isActive
                                        ? "scale(1.05)"
                                        : "scale(1)",
                                    transformOrigin: "center",
                                }}
                                role="timer"
                                aria-label={`${t("TIME_REMAINING")} ${formatTime(timeLeft)}`}
                            >
                                {formatTime(timeLeft)}
                            </span>
                            <span
                                className="text-ui-xs text-theme-dim font-ui-mono mt-2 tracking-ui-signal uppercase"
                                aria-hidden="true"
                            >
                                {t("TIME_REMAINING")}
                            </span>
                            {/* 仅播报状态/模式变化，不含每秒跳动的倒计时 */}
                            <span
                                className="sr-only"
                                aria-live="polite"
                                aria-atomic="true"
                            >
                                {getStatusText()}
                            </span>
                        </div>
                    </div>
                </div>

                <div className="w-full grid grid-cols-4 gap-4 shrink-0">
                    <div
                        className={`col-span-2 h-[var(--size-control-lg)] relative ${!isActive ? "group" : ""}`}
                    >
                        {!isActive && (
                            <div className="absolute -inset-[3px] overflow-hidden clip-path-slant z-0 bg-theme-dim/10">
                                <div className="absolute top-1/2 left-1/2 w-[200%] h-[200%] glow-conic-secondary animate-spin-slow-linear-4s"></div>
                            </div>
                        )}
                        <Button
                            onClick={toggleTimer}
                            variant={isActive ? "secondary" : "primary"}
                            className="w-full h-full text-ui-lg relative z-10"
                            title={isActive ? t("PAUSE") : t("INITIALIZE")}
                        >
                            {isActive ? t("PAUSE") : t("INITIALIZE")}
                        </Button>
                    </div>
                    <Button
                        onClick={resetTimer}
                        variant="ghost"
                        className="col-span-1 h-[var(--size-control-lg)] border border-theme-highlight/30 hover:border-theme-primary"
                        title={t("RESET_TIMER")}
                        aria-label={t("RESET_TIMER")}
                    >
                        <Icon name="ri-restart-line" className="icon-ui-2xl" />
                    </Button>
                    <Button
                        onClick={() => handleComplete({ natural: false })}
                        variant="ghost"
                        className="col-span-1 h-[var(--size-control-lg)] border border-theme-highlight/30 hover:border-theme-primary"
                        title={t("SKIP_TIMER")}
                        aria-label={t("SKIP_TIMER")}
                    >
                        <Icon
                            name="ri-skip-forward-line"
                            className="icon-ui-2xl"
                        />
                    </Button>
                </div>
            </div>
        </Panel>
    );
};

export default Pomodoro;
