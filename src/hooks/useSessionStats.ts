import { useSyncExternalStore } from "react";
import {
    getSessionCountSnapshot,
    getTimerStatsSnapshot,
    getTimerTitleSnapshot,
    subscribeTimerStore,
} from "../utils/timerStore";

export const useTimerStats = () =>
    useSyncExternalStore(
        subscribeTimerStore,
        getTimerStatsSnapshot,
        getTimerStatsSnapshot,
    );

export const useSessionCount = () =>
    useSyncExternalStore(
        subscribeTimerStore,
        getSessionCountSnapshot,
        getSessionCountSnapshot,
    );

export const useTimerTitleState = () =>
    useSyncExternalStore(
        subscribeTimerStore,
        getTimerTitleSnapshot,
        getTimerTitleSnapshot,
    );
