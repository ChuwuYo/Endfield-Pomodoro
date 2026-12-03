import {
    SECONDS_PER_HOUR,
    SECONDS_PER_MINUTE,
    STORAGE_KEYS,
} from "../constants";
import { TimerMode } from "../types";
import { setAppBusy } from "./appActivity";

export interface TimerStatsSnapshot {
    sessionCount: number;
    totalSeconds: number;
    hours: number;
    minutes: number;
    seconds: number;
}

export interface TimerTitleSnapshot {
    isTimerRunning: boolean;
    remainingSeconds: number | null;
    remainingMode: TimerMode | null;
}

const readStoredNonNegativeInt = (key: string): number => {
    try {
        const saved = sessionStorage.getItem(key);
        if (!saved) return 0;
        const parsed = Number(saved);
        if (!Number.isFinite(parsed) || parsed < 0) return 0;
        return Math.floor(parsed);
    } catch {
        return 0;
    }
};

const writeStoredInt = (key: string, value: number): void => {
    try {
        sessionStorage.setItem(key, String(Math.max(0, Math.floor(value))));
    } catch (e) {
        console.error(`Failed to persist ${key}`, e);
    }
};

let hydrated = false;
let sessionCount = 0;
let accumulatedSeconds = 0;
let elapsedSeconds = 0;
let resetOffsetSeconds = 0;
let lastRawWorkElapsed = 0;
let isTimerRunning = false;
let remainingSeconds: number | null = null;
let remainingMode: TimerMode | null = null;

const listeners = new Set<() => void>();

const buildStatsSnapshot = (): TimerStatsSnapshot => {
    const totalSeconds = accumulatedSeconds + elapsedSeconds;
    return {
        sessionCount,
        totalSeconds,
        hours: Math.floor(totalSeconds / SECONDS_PER_HOUR),
        minutes: Math.floor(
            (totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE,
        ),
        seconds: totalSeconds % SECONDS_PER_MINUTE,
    };
};

const buildTitleSnapshot = (): TimerTitleSnapshot => ({
    isTimerRunning,
    remainingSeconds,
    remainingMode,
});

let statsSnapshot: TimerStatsSnapshot = buildStatsSnapshot();
let titleSnapshot: TimerTitleSnapshot = buildTitleSnapshot();

const hydrate = (): void => {
    sessionCount = readStoredNonNegativeInt(STORAGE_KEYS.SESSIONS);
    accumulatedSeconds = readStoredNonNegativeInt(STORAGE_KEYS.TOTAL_SECONDS);
    statsSnapshot = buildStatsSnapshot();
    hydrated = true;
};

const ensureHydrated = (): void => {
    if (!hydrated) {
        hydrate();
    }
};

const notifyIfChanged = (): void => {
    let changed = false;
    const nextTotal = accumulatedSeconds + elapsedSeconds;
    if (
        statsSnapshot.sessionCount !== sessionCount ||
        statsSnapshot.totalSeconds !== nextTotal
    ) {
        statsSnapshot = buildStatsSnapshot();
        changed = true;
    }
    if (
        titleSnapshot.isTimerRunning !== isTimerRunning ||
        titleSnapshot.remainingSeconds !== remainingSeconds ||
        titleSnapshot.remainingMode !== remainingMode
    ) {
        titleSnapshot = buildTitleSnapshot();
        changed = true;
    }
    if (changed) {
        for (const listener of listeners) {
            listener();
        }
    }
};

export const subscribeTimerStore = (listener: () => void): (() => void) => {
    if (listeners.size === 0) {
        hydrate();
    }
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
            hydrated = false;
        }
    };
};

export const getTimerStatsSnapshot = (): TimerStatsSnapshot => {
    ensureHydrated();
    return statsSnapshot;
};

export const getSessionCountSnapshot = (): number => {
    ensureHydrated();
    return statsSnapshot.sessionCount;
};

export const getTimerTitleSnapshot = (): TimerTitleSnapshot => {
    ensureHydrated();
    return titleSnapshot;
};

export const publishTimerTick = ({
    timeLeft,
    mode,
    isActive,
    modeTotalSeconds,
}: {
    timeLeft: number;
    mode: TimerMode;
    isActive: boolean;
    modeTotalSeconds: number;
}): void => {
    ensureHydrated();
    const safeTimeLeft = Number.isFinite(timeLeft) ? Math.max(0, timeLeft) : 0;
    const running = Boolean(isActive && safeTimeLeft > 0);
    isTimerRunning = running;
    remainingSeconds = safeTimeLeft;
    remainingMode = mode;
    setAppBusy("timer", running);

    if (mode === TimerMode.WORK) {
        const safeTotal = Number.isFinite(modeTotalSeconds)
            ? Math.max(0, modeTotalSeconds)
            : 0;
        const rawElapsed = Math.max(0, safeTotal - safeTimeLeft);
        if (rawElapsed < resetOffsetSeconds) {
            resetOffsetSeconds = 0;
        }
        lastRawWorkElapsed = rawElapsed;
        elapsedSeconds = Math.max(0, rawElapsed - resetOffsetSeconds);
    } else {
        lastRawWorkElapsed = 0;
        resetOffsetSeconds = 0;
        elapsedSeconds = 0;
    }

    notifyIfChanged();
};

export const recordWorkSessionComplete = (
    nextCount: number,
    completedSeconds: number,
): void => {
    ensureHydrated();
    const safeCompleted =
        Number.isFinite(completedSeconds) && completedSeconds > 0
            ? Math.floor(completedSeconds)
            : 0;
    const netCompleted = Math.max(0, safeCompleted - resetOffsetSeconds);
    sessionCount = Math.max(0, Math.floor(nextCount));
    accumulatedSeconds += netCompleted;
    elapsedSeconds = 0;
    resetOffsetSeconds = 0;
    lastRawWorkElapsed = 0;
    writeStoredInt(STORAGE_KEYS.SESSIONS, sessionCount);
    writeStoredInt(STORAGE_KEYS.TOTAL_SECONDS, accumulatedSeconds);
    notifyIfChanged();
};

export const resetSessionStats = (): void => {
    ensureHydrated();
    sessionCount = 0;
    accumulatedSeconds = 0;
    elapsedSeconds = 0;
    resetOffsetSeconds = lastRawWorkElapsed;
    writeStoredInt(STORAGE_KEYS.SESSIONS, 0);
    writeStoredInt(STORAGE_KEYS.TOTAL_SECONDS, 0);
    notifyIfChanged();
};
