import { useEffect, useState, useSyncExternalStore } from "react";
import { AudioEngine } from "../utils/audioEngine";
import {
    cycleAudioPlayMode,
    getAudioPreferencesSnapshot,
    setAudioVolume,
    subscribeAudioPreferences,
} from "../utils/audioPreferences";

export const useAudioEngine = (enabled: boolean) => {
    const [engine] = useState(() => new AudioEngine(enabled));

    const snapshot = useSyncExternalStore(
        engine.subscribe,
        engine.getSnapshot,
        engine.getSnapshot,
    );
    const prefs = useSyncExternalStore(
        subscribeAudioPreferences,
        getAudioPreferencesSnapshot,
        getAudioPreferencesSnapshot,
    );

    useEffect(() => {
        engine.activate();
        return () => {
            engine.dispose();
        };
    }, [engine]);

    useEffect(() => {
        engine.setVolume(prefs.volume);
    }, [engine, prefs.volume]);

    useEffect(() => {
        engine.setEnabled(enabled);
    }, [engine, enabled]);

    return {
        engine,
        snapshot,
        volume: prefs.volume,
        playMode: prefs.playMode,
        setVolume: setAudioVolume,
        toggleMode: cycleAudioPlayMode,
    };
};
