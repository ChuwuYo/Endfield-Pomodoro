import { useCallback, useEffect, useRef, useState } from "react";
import {
    NEXT_TRACK_RETRY_DELAY_MS,
    ONLINE_CONSECUTIVE_ERROR_LIMIT,
    PRELOAD_DELAY_MS,
    RESUME_TIME_BUFFER_SECONDS,
} from "../constants";
import { type MusicTrack, PlayMode } from "../types";
import { useAudioEngine } from "./useAudioEngine";
import { useRetryOnReconnect } from "./useRetryOnReconnect";
import { useShuffle } from "./useShuffle";

export type { MusicTrack as Song };

export const useOnlinePlayer = (
    playlist: MusicTrack[],
    enabled: boolean = true,
    onTrackFix?: (
        index: number,
        currentUrl: string,
        signal: AbortSignal,
    ) => Promise<string | null>,
    onTrackPlayable?: () => void,
) => {
    const { engine, snapshot, volume, playMode, setVolume, toggleMode } =
        useAudioEngine(enabled);

    const [initialRandomSeed] = useState(() => Math.random());
    const [hasInitialized, setHasInitialized] = useState(
        () => playlist.length > 0,
    );
    const [currentIndex, setCurrentIndex] = useState<number>(() =>
        playlist.length > 0 && playMode === PlayMode.RANDOM
            ? Math.floor(initialRandomSeed * playlist.length)
            : 0,
    );

    if (playlist.length === 0 && hasInitialized) {
        setHasInitialized(false);
        setCurrentIndex(0);
    } else if (playlist.length > 0 && !hasInitialized) {
        setHasInitialized(true);
        if (playMode === PlayMode.RANDOM) {
            setCurrentIndex(Math.floor(initialRandomSeed * playlist.length));
        }
    } else if (playlist.length > 0 && currentIndex >= playlist.length) {
        setCurrentIndex(playlist.length - 1);
    }

    const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
    const preloadedUrlRef = useRef<string | null>(null);
    const retryTimerRef = useRef<number | null>(null);
    const fixAbortRef = useRef<AbortController | null>(null);
    const lastRecoveredUrlRef = useRef<string | null>(null);
    const consecutiveErrorsRef = useRef(0);
    const trackRetryRef = useRef<{ index: number; id: string; fixed: boolean }>(
        {
            index: -1,
            id: "",
            fixed: false,
        },
    );

    const playlistRef = useRef(playlist);
    const currentIndexRef = useRef(currentIndex);
    const playModeRef = useRef(playMode);
    const onTrackFixRef = useRef(onTrackFix);
    const onTrackPlayableRef = useRef(onTrackPlayable);

    useEffect(() => {
        playlistRef.current = playlist;
        const recoveredUrl = lastRecoveredUrlRef.current;
        const retryIndex = trackRetryRef.current.index;
        if (
            recoveredUrl &&
            retryIndex >= 0 &&
            playlist[retryIndex]?.url === recoveredUrl
        ) {
            return;
        }
        lastRecoveredUrlRef.current = null;
        trackRetryRef.current = { index: -1, id: "", fixed: false };
        consecutiveErrorsRef.current = 0;
    }, [playlist]);

    useEffect(() => {
        currentIndexRef.current = currentIndex;
    }, [currentIndex]);

    useEffect(() => {
        playModeRef.current = playMode;
    }, [playMode]);

    useEffect(() => {
        onTrackFixRef.current = onTrackFix;
    }, [onTrackFix]);

    useEffect(() => {
        onTrackPlayableRef.current = onTrackPlayable;
    }, [onTrackPlayable]);

    const { getNextRandomIndex, getPrevRandomIndex, peekNextRandomIndex } =
        useShuffle(playlist.length, playMode, currentIndex);

    const getNextRandomIndexRef = useRef(getNextRandomIndex);
    useEffect(() => {
        getNextRandomIndexRef.current = getNextRandomIndex;
    }, [getNextRandomIndex]);

    const clearRetryTimer = useCallback(() => {
        if (retryTimerRef.current !== null) {
            clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
        }
    }, []);

    const cancelRecovery = useCallback(() => {
        clearRetryTimer();
        if (fixAbortRef.current) {
            fixAbortRef.current.abort();
            fixAbortRef.current = null;
            trackRetryRef.current = { index: -1, id: "", fixed: false };
        }
    }, [clearRetryTimer]);

    const advanceAfterError = useCallback(() => {
        const list = playlistRef.current;
        if (list.length <= 1) return;
        if (playModeRef.current === PlayMode.RANDOM) {
            setCurrentIndex(getNextRandomIndexRef.current());
        } else {
            setCurrentIndex((prev) => (prev + 1) % list.length);
        }
    }, []);

    const proceedToErrorHandling = useCallback(
        (reqId: number) => {
            if (engine.isStale(reqId)) return;
            if (navigator.onLine === false) {
                clearRetryTimer();
                engine.holdForNetwork(reqId);
                return;
            }
            consecutiveErrorsRef.current += 1;
            if (
                consecutiveErrorsRef.current >=
                    ONLINE_CONSECUTIVE_ERROR_LIMIT ||
                playlistRef.current.length <= 1
            ) {
                console.error(
                    "Too many consecutive errors, stopping playback.",
                );
                clearRetryTimer();
                engine.markError(reqId);
                return;
            }
            clearRetryTimer();
            retryTimerRef.current = window.setTimeout(() => {
                retryTimerRef.current = null;
                if (
                    engine.isStale(reqId) ||
                    !engine.getSnapshot().playIntent ||
                    navigator.onLine === false
                ) {
                    return;
                }
                advanceAfterError();
            }, NEXT_TRACK_RETRY_DELAY_MS);
        },
        [advanceAfterError, clearRetryTimer, engine],
    );

    const handleTrackFailure = useCallback(
        (
            reqId: number,
            failedUrl: string,
            resumeTime: number,
            playIntent: boolean,
        ) => {
            if (engine.isStale(reqId)) return;
            if (navigator.onLine === false) {
                clearRetryTimer();
                engine.holdForNetwork(reqId);
                return;
            }
            if (!playIntent) {
                engine.markError(reqId);
                return;
            }

            const currentOnTrackFix = onTrackFixRef.current;
            const currentIdx = currentIndexRef.current;
            const currentTrackId = playlistRef.current[currentIdx]?.id || "";

            if (
                currentOnTrackFix &&
                (trackRetryRef.current.index !== currentIdx ||
                    trackRetryRef.current.id !== currentTrackId ||
                    !trackRetryRef.current.fixed)
            ) {
                trackRetryRef.current = {
                    index: currentIdx,
                    id: currentTrackId,
                    fixed: true,
                };
                if (fixAbortRef.current) {
                    fixAbortRef.current.abort();
                }
                const controller = new AbortController();
                fixAbortRef.current = controller;
                engine.beginRecovery(reqId);

                currentOnTrackFix(currentIdx, failedUrl, controller.signal)
                    .then((newUrl) => {
                        if (engine.isStale(reqId) || controller.signal.aborted)
                            return;
                        fixAbortRef.current = null;
                        if (newUrl) {
                            const targetTime = Math.max(
                                0,
                                resumeTime - RESUME_TIME_BUFFER_SECONDS,
                            );
                            lastRecoveredUrlRef.current = newUrl;
                            engine.recoverWithUrl(reqId, newUrl, targetTime);
                        } else {
                            proceedToErrorHandling(reqId);
                        }
                    })
                    .catch(() => {
                        if (engine.isStale(reqId) || controller.signal.aborted)
                            return;
                        fixAbortRef.current = null;
                        proceedToErrorHandling(reqId);
                    });
                return;
            }

            proceedToErrorHandling(reqId);
        },
        [clearRetryTimer, engine, proceedToErrorHandling],
    );

    useEffect(() => {
        engine.setCallbacks({
            onCancelRecovery: cancelRecovery,
            onCanPlay: () => {
                consecutiveErrorsRef.current = 0;
                clearRetryTimer();
                onTrackPlayableRef.current?.();
            },
            onEnded: () => {
                const list = playlistRef.current;
                if (list.length === 0) return;
                if (playModeRef.current === PlayMode.LOOP) {
                    engine.restartCurrentTrack(true);
                    return;
                }
                const idx = currentIndexRef.current;
                const nextIndex =
                    playModeRef.current === PlayMode.RANDOM
                        ? getNextRandomIndexRef.current()
                        : (idx + 1) % list.length;
                if (nextIndex === idx) {
                    engine.restartCurrentTrack(true);
                } else {
                    setCurrentIndex(nextIndex);
                }
            },
            onError: ({ reqId, failedUrl, resumeTime, playIntent }) => {
                handleTrackFailure(reqId, failedUrl, resumeTime, playIntent);
            },
        });
    }, [cancelRecovery, clearRetryTimer, engine, handleTrackFailure]);

    useEffect(() => {
        if (playlist.length === 0) {
            engine.clear();
            return;
        }
        const currentSong = playlist[currentIndex];
        if (!currentSong?.url) {
            engine.clearSourcePreservingIntent();
            if (enabled && engine.getSnapshot().playIntent) {
                handleTrackFailure(engine.getRequestId(), "", 0, true);
            }
            return;
        }
        engine.loadTrack(currentSong.url);
    }, [currentIndex, playlist, enabled, engine, handleTrackFailure]);

    useEffect(() => {
        if (
            !enabled ||
            !snapshot.isPlaying ||
            playMode === PlayMode.LOOP ||
            playlist.length <= 1
        ) {
            return;
        }
        const timerId = window.setTimeout(() => {
            const nextIndex =
                playMode === PlayMode.RANDOM
                    ? peekNextRandomIndex()
                    : (currentIndex + 1) % playlist.length;
            if (nextIndex === -1) return;
            const nextSong = playlist[nextIndex];
            if (!nextSong?.url) return;

            if (!preloadAudioRef.current) {
                preloadAudioRef.current = new Audio();
            }
            const preloadAudio = preloadAudioRef.current;
            if (preloadedUrlRef.current !== nextSong.url) {
                preloadedUrlRef.current = nextSong.url;
                preloadAudio.src = nextSong.url;
                preloadAudio.preload = "auto";
                preloadAudio.load();
            }
            if (nextSong.cover) {
                const img = new Image();
                img.src = nextSong.cover;
            }
        }, PRELOAD_DELAY_MS);

        return () => clearTimeout(timerId);
    }, [
        enabled,
        snapshot.isPlaying,
        currentIndex,
        playlist,
        playMode,
        peekNextRandomIndex,
    ]);

    useEffect(() => {
        return () => {
            cancelRecovery();
            if (preloadAudioRef.current) {
                preloadAudioRef.current.pause();
                preloadAudioRef.current.removeAttribute("src");
                preloadAudioRef.current.load();
                preloadAudioRef.current = null;
            }
            preloadedUrlRef.current = null;
        };
    }, [cancelRecovery]);

    const currentSong = playlist[currentIndex];
    useRetryOnReconnect(
        snapshot.status === "awaiting_network" &&
            (snapshot.awaitingNetworkUrl === null
                ? !currentSong?.url
                : snapshot.awaitingNetworkUrl === currentSong?.url),
        () => {
            if (currentSong?.url) {
                engine.reconnectCurrentTrack();
            } else if (enabled && engine.getSnapshot().playIntent) {
                engine.clearSourcePreservingIntent();
                handleTrackFailure(engine.getRequestId(), "", 0, true);
            }
        },
    );

    const play = useCallback(() => {
        consecutiveErrorsRef.current = 0;
        if (playlist.length === 0 || !enabled) return;
        const song = playlist[currentIndex];
        if (!song?.url) {
            engine.setPlayIntent(true);
            engine.clearSourcePreservingIntent();
            handleTrackFailure(engine.getRequestId(), "", 0, true);
            return;
        }
        engine.play();
    }, [playlist, currentIndex, enabled, engine, handleTrackFailure]);

    const pause = useCallback(() => {
        engine.pause();
    }, [engine]);

    const togglePlay = useCallback(() => {
        if (snapshot.isPlaying) {
            pause();
        } else {
            play();
        }
    }, [snapshot.isPlaying, pause, play]);

    const handleNext = useCallback(() => {
        consecutiveErrorsRef.current = 0;
        if (playlist.length === 0) return;
        const nextIndex =
            playMode === PlayMode.RANDOM
                ? getNextRandomIndex()
                : (currentIndex + 1) % playlist.length;
        if (nextIndex === currentIndex) {
            engine.restartCurrentTrack(snapshot.playIntent);
        } else {
            setCurrentIndex(nextIndex);
        }
    }, [
        playlist.length,
        playMode,
        currentIndex,
        getNextRandomIndex,
        engine,
        snapshot.playIntent,
    ]);

    const handlePrev = useCallback(() => {
        consecutiveErrorsRef.current = 0;
        if (playlist.length === 0) return;
        if (playMode === PlayMode.LOOP) {
            engine.restartCurrentTrack(snapshot.playIntent);
            return;
        }
        const prevIndex =
            playMode === PlayMode.RANDOM
                ? getPrevRandomIndex()
                : (currentIndex - 1 + playlist.length) % playlist.length;
        if (prevIndex === currentIndex) {
            engine.restartCurrentTrack(snapshot.playIntent);
        } else {
            setCurrentIndex(prevIndex);
        }
    }, [
        playlist.length,
        playMode,
        currentIndex,
        getPrevRandomIndex,
        engine,
        snapshot.playIntent,
    ]);

    const seek = useCallback(
        (time: number) => {
            engine.seek(time);
        },
        [engine],
    );

    const playTrack = useCallback(
        (index: number, keepPlayState: boolean = false) => {
            consecutiveErrorsRef.current = 0;
            if (index < 0 || index >= playlist.length) return;
            if (!keepPlayState) {
                engine.setPlayIntent(true);
            }
            if (index === currentIndex) {
                if (!keepPlayState) {
                    play();
                }
                return;
            }
            setCurrentIndex(index);
        },
        [playlist.length, currentIndex, engine, play],
    );

    return {
        currentSong,
        currentIndex,
        isPlaying: snapshot.isPlaying,
        currentTime: snapshot.currentTime,
        duration: snapshot.duration,
        volume,
        playMode,
        isLoading: snapshot.isLoading,
        togglePlay,
        play,
        pause,
        handleNext,
        handlePrev,
        seek,
        setVolume,
        toggleMode,
        playTrack,
    };
};
