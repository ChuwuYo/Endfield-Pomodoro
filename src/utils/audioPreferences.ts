import { DEFAULT_MUSIC_VOLUME } from "../config/musicConfig";
import { STORAGE_KEYS } from "../constants";
import { PlayMode } from "../types";

export interface AudioPreferencesSnapshot {
    volume: number;
    playMode: PlayMode;
}

const readStoredVolume = (): number => {
    try {
        const stored = localStorage.getItem(STORAGE_KEYS.AUDIO_VOLUME);
        const parsed = stored ? Number(stored) : NaN;
        return Number.isFinite(parsed)
            ? Math.min(1, Math.max(0, parsed))
            : DEFAULT_MUSIC_VOLUME;
    } catch (error) {
        console.error("Failed to read audio volume from localStorage", error);
        return DEFAULT_MUSIC_VOLUME;
    }
};

const readStoredPlayMode = (): PlayMode => {
    try {
        const stored = localStorage.getItem(STORAGE_KEYS.AUDIO_PLAY_MODE);
        if (
            stored === PlayMode.SEQUENCE ||
            stored === PlayMode.LOOP ||
            stored === PlayMode.RANDOM
        ) {
            return stored;
        }
        return PlayMode.RANDOM;
    } catch (error) {
        console.error(
            "Failed to read audio play mode from localStorage",
            error,
        );
        return PlayMode.RANDOM;
    }
};

const writeStorage = (key: string, value: string): void => {
    try {
        localStorage.setItem(key, value);
    } catch (error) {
        console.error(`Failed to persist ${key}`, error);
    }
};

let hydrated = false;
let snapshot: AudioPreferencesSnapshot = {
    volume: DEFAULT_MUSIC_VOLUME,
    playMode: PlayMode.RANDOM,
};
const listeners = new Set<() => void>();

const hydrateFromStorage = (): void => {
    const volume = readStoredVolume();
    const playMode = readStoredPlayMode();
    if (snapshot.volume !== volume || snapshot.playMode !== playMode) {
        snapshot = { volume, playMode };
    }
    hydrated = true;
};

const notify = (): void => {
    for (const listener of listeners) {
        listener();
    }
};

export const getAudioPreferencesSnapshot = (): AudioPreferencesSnapshot => {
    if (!hydrated) {
        hydrateFromStorage();
    }
    return snapshot;
};

export const subscribeAudioPreferences = (
    listener: () => void,
): (() => void) => {
    if (listeners.size === 0) {
        hydrateFromStorage();
    }
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
            hydrated = false;
        }
    };
};

export const setAudioVolume = (volume: number): void => {
    if (!Number.isFinite(volume)) return;
    if (!hydrated) hydrateFromStorage();
    const clamped = Math.min(1, Math.max(0, volume));
    if (snapshot.volume === clamped) return;
    snapshot = { ...snapshot, volume: clamped };
    writeStorage(STORAGE_KEYS.AUDIO_VOLUME, String(clamped));
    notify();
};

export const setAudioPlayMode = (playMode: PlayMode): void => {
    if (!hydrated) hydrateFromStorage();
    if (snapshot.playMode === playMode) return;
    snapshot = { ...snapshot, playMode };
    writeStorage(STORAGE_KEYS.AUDIO_PLAY_MODE, playMode);
    notify();
};

export const cycleAudioPlayMode = (): void => {
    const current = getAudioPreferencesSnapshot().playMode;
    const next =
        current === PlayMode.SEQUENCE
            ? PlayMode.LOOP
            : current === PlayMode.LOOP
              ? PlayMode.RANDOM
              : PlayMode.SEQUENCE;
    setAudioPlayMode(next);
};
