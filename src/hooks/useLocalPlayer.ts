import { useCallback, useEffect, useRef, useState } from "react";
import { ONLINE_CONSECUTIVE_ERROR_LIMIT } from "../constants";
import { PlayMode } from "../types";
import { asyncPool } from "../utils/asyncPool";
import { createId } from "../utils/createId";
import { useAudioEngine } from "./useAudioEngine";
import { useShuffle } from "./useShuffle";

export interface LocalTrack {
    id: string;
    file: File;
    name: string;
    artist?: string;
    blobUrl: string;
    coverUrl?: string;
}

const ALLOWED_COVER_MIME_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/avif",
]);

const parseTrackTextMetadata = async (
    file: File,
    trackId: string,
): Promise<{ id: string; name?: string; artist?: string }> => {
    try {
        const { parseBlob } = await import("music-metadata");
        const metadata = await parseBlob(file, { skipCovers: true });
        const title =
            metadata.common.title || file.name.replace(/\.[^/.]+$/, "");
        return {
            id: trackId,
            name: title,
            artist: metadata.common.artist,
        };
    } catch (error) {
        console.warn("Failed to extract metadata:", error);
        return { id: trackId };
    }
};

const extractTrackCoverUrl = async (
    file: File,
): Promise<string | undefined> => {
    try {
        const { parseBlob } = await import("music-metadata");
        const metadata = await parseBlob(file);
        const picture = metadata.common.picture?.[0];
        if (!picture) return undefined;
        const mime = picture.format?.toLowerCase().trim();
        if (!mime || !ALLOWED_COVER_MIME_TYPES.has(mime)) {
            return undefined;
        }
        const blob = new Blob([picture.data as BlobPart], { type: mime });
        return URL.createObjectURL(blob);
    } catch {
        return undefined;
    }
};

export const useLocalPlayer = (
    enabled: boolean = true,
    onPlaybackError?: () => void,
) => {
    const { engine, snapshot, volume, playMode, setVolume, toggleMode } =
        useAudioEngine(enabled);

    const [playlist, setPlaylist] = useState<LocalTrack[]>([]);
    const [currentIndex, setCurrentIndex] = useState<number>(-1);
    const [coverState, setCoverState] = useState<{
        trackId: string;
        url: string;
    } | null>(null);

    const tracksRef = useRef<LocalTrack[]>([]);
    const currentIndexRef = useRef<number>(-1);
    const playModeRef = useRef<PlayMode>(playMode);
    const mountedRef = useRef(true);
    const consecutiveErrorsRef = useRef(0);
    const onPlaybackErrorRef = useRef(onPlaybackError);

    useEffect(() => {
        playModeRef.current = playMode;
    }, [playMode]);

    useEffect(() => {
        onPlaybackErrorRef.current = onPlaybackError;
    }, [onPlaybackError]);

    useEffect(() => {
        currentIndexRef.current = currentIndex;
    }, [currentIndex]);

    const { getNextRandomIndex, getPrevRandomIndex } = useShuffle(
        playlist.length,
        playMode,
        currentIndex,
    );

    const getNextRandomIndexRef = useRef(getNextRandomIndex);
    useEffect(() => {
        getNextRandomIndexRef.current = getNextRandomIndex;
    }, [getNextRandomIndex]);

    useEffect(() => {
        engine.setCallbacks({
            onCanPlay: () => {
                consecutiveErrorsRef.current = 0;
            },
            onEnded: () => {
                const list = tracksRef.current;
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
                    currentIndexRef.current = nextIndex;
                    setCurrentIndex(nextIndex);
                }
            },
            onError: ({ reqId, playIntent }) => {
                if (engine.isStale(reqId)) return;
                if (playIntent) {
                    onPlaybackErrorRef.current?.();
                }
                const list = tracksRef.current;
                consecutiveErrorsRef.current += 1;
                const maxErrors = Math.min(
                    list.length,
                    ONLINE_CONSECUTIVE_ERROR_LIMIT,
                );
                if (
                    !playIntent ||
                    list.length <= 1 ||
                    consecutiveErrorsRef.current >= maxErrors
                ) {
                    engine.markError(reqId);
                    return;
                }
                const idx = currentIndexRef.current;
                const nextIndex =
                    playModeRef.current === PlayMode.RANDOM
                        ? getNextRandomIndexRef.current()
                        : (idx + 1) % list.length;
                if (nextIndex === idx) {
                    engine.markError(reqId);
                    return;
                }
                currentIndexRef.current = nextIndex;
                setCurrentIndex(nextIndex);
            },
        });
    }, [engine]);

    const currentTrack =
        currentIndex >= 0 && currentIndex < playlist.length
            ? playlist[currentIndex]
            : null;
    const currentTrackId = currentTrack?.id ?? null;
    const currentTrackBlobUrl = currentTrack?.blobUrl ?? null;
    const currentTrackFile = currentTrack?.file ?? null;

    useEffect(() => {
        if (!currentTrackBlobUrl) {
            engine.clear();
            return;
        }
        engine.loadTrack(currentTrackBlobUrl);
    }, [currentTrackBlobUrl, engine]);

    useEffect(() => {
        if (!currentTrackId || !currentTrackFile) {
            return;
        }
        let cancelled = false;
        let createdUrl: string | undefined;

        void extractTrackCoverUrl(currentTrackFile).then((url) => {
            if (!url) return;
            if (cancelled) {
                URL.revokeObjectURL(url);
                return;
            }
            createdUrl = url;
            setCoverState({ trackId: currentTrackId, url });
        });

        return () => {
            cancelled = true;
            if (createdUrl) {
                const revokedUrl = createdUrl;
                URL.revokeObjectURL(revokedUrl);
                setCoverState((prev) =>
                    prev?.url === revokedUrl ? null : prev,
                );
            }
        };
    }, [currentTrackId, currentTrackFile]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            for (const track of tracksRef.current) {
                URL.revokeObjectURL(track.blobUrl);
            }
            tracksRef.current = [];
        };
    }, []);

    const addFiles = useCallback(async (files: File[]) => {
        const uniqueFiles = files.filter((file) => {
            return !tracksRef.current.some(
                (track) =>
                    track.file.name === file.name &&
                    track.file.size === file.size &&
                    track.file.lastModified === file.lastModified,
            );
        });

        if (uniqueFiles.length === 0) return;

        const initialTracks: LocalTrack[] = uniqueFiles.map((file) => ({
            id: createId(),
            file,
            name: file.name.replace(/\.[^/.]+$/, ""),
            artist: undefined,
            blobUrl: URL.createObjectURL(file),
        }));

        const isFirstLoad = tracksRef.current.length === 0;
        consecutiveErrorsRef.current = 0;
        let startIndex = 0;
        if (isFirstLoad && playModeRef.current === PlayMode.RANDOM) {
            startIndex = Math.floor(Math.random() * initialTracks.length);
        }

        tracksRef.current = [...tracksRef.current, ...initialTracks];
        setPlaylist(tracksRef.current);
        if (isFirstLoad && initialTracks.length > 0) {
            currentIndexRef.current = startIndex;
            setCurrentIndex(startIndex);
        }

        const isTrackAlive = (id: string) =>
            mountedRef.current &&
            tracksRef.current.some((track) => track.id === id);

        const first = initialTracks[startIndex];
        if (isFirstLoad && first) {
            const metadata = await parseTrackTextMetadata(first.file, first.id);
            if (
                isTrackAlive(metadata.id) &&
                (metadata.name || metadata.artist)
            ) {
                tracksRef.current = tracksRef.current.map((track) =>
                    track.id === metadata.id
                        ? { ...track, ...metadata }
                        : track,
                );
                setPlaylist(tracksRef.current);
            }
        }

        const restTracks = isFirstLoad
            ? initialTracks.filter((_, i) => i !== startIndex)
            : initialTracks;

        if (restTracks.length > 0) {
            const CONCURRENCY_LIMIT = 5;
            const results = await asyncPool(
                CONCURRENCY_LIMIT,
                restTracks,
                (track) => parseTrackTextMetadata(track.file, track.id),
            );
            if (!mountedRef.current) return;
            const updates = new Map(
                results.filter((r) => isTrackAlive(r.id)).map((r) => [r.id, r]),
            );
            if (updates.size > 0) {
                tracksRef.current = tracksRef.current.map((track) => {
                    const update = updates.get(track.id);
                    return update ? { ...track, ...update } : track;
                });
                setPlaylist(tracksRef.current);
            }
        }
    }, []);

    const playTrack = useCallback(
        (index: number, keepPlayState: boolean = false) => {
            if (index < 0 || index >= tracksRef.current.length) return;
            if (!keepPlayState) {
                engine.setPlayIntent(true);
            }
            if (index === currentIndexRef.current) {
                if (!keepPlayState) {
                    engine.play();
                }
                return;
            }
            currentIndexRef.current = index;
            setCurrentIndex(index);
        },
        [engine],
    );

    const play = useCallback(() => {
        if (tracksRef.current.length === 0 || !enabled) return;
        if (currentIndexRef.current === -1) {
            playTrack(0);
            return;
        }
        engine.play();
    }, [enabled, engine, playTrack]);

    const pause = useCallback(() => {
        engine.pause();
    }, [engine]);

    const togglePlay = useCallback(() => {
        if (tracksRef.current.length === 0) return;
        if (currentIndexRef.current === -1) {
            playTrack(0);
            return;
        }
        if (snapshot.isPlaying) {
            pause();
        } else {
            play();
        }
    }, [snapshot.isPlaying, pause, play, playTrack]);

    const handleNext = useCallback(() => {
        const list = tracksRef.current;
        if (list.length === 0) return;
        const idx = currentIndexRef.current;
        const nextIndex =
            playMode === PlayMode.RANDOM
                ? getNextRandomIndex()
                : (idx + 1) % list.length;
        if (nextIndex === idx) {
            engine.restartCurrentTrack(snapshot.playIntent);
        } else {
            currentIndexRef.current = nextIndex;
            setCurrentIndex(nextIndex);
        }
    }, [playMode, getNextRandomIndex, engine, snapshot.playIntent]);

    const handlePrev = useCallback(() => {
        const list = tracksRef.current;
        if (list.length === 0) return;
        if (playMode === PlayMode.LOOP) {
            engine.restartCurrentTrack(snapshot.playIntent);
            return;
        }
        const idx = currentIndexRef.current;
        const prevIndex =
            playMode === PlayMode.RANDOM
                ? getPrevRandomIndex()
                : (idx - 1 + list.length) % list.length;
        if (prevIndex === idx) {
            engine.restartCurrentTrack(snapshot.playIntent);
        } else {
            currentIndexRef.current = prevIndex;
            setCurrentIndex(prevIndex);
        }
    }, [playMode, getPrevRandomIndex, engine, snapshot.playIntent]);

    const seek = useCallback(
        (time: number) => {
            engine.seek(time);
        },
        [engine],
    );

    const removeTrack = useCallback(
        (index: number) => {
            const currentList = tracksRef.current;
            const track = currentList[index];
            if (!track) return;
            consecutiveErrorsRef.current = 0;
            URL.revokeObjectURL(track.blobUrl);

            const newList = currentList.filter((_, i) => i !== index);
            tracksRef.current = newList;

            const prevIndex = currentIndexRef.current;
            let newIndex = prevIndex;
            if (index === prevIndex) {
                if (newList.length === 0) {
                    newIndex = -1;
                } else if (index >= newList.length) {
                    newIndex = newList.length - 1;
                }
            } else if (index < prevIndex) {
                newIndex = prevIndex - 1;
            }

            setPlaylist(newList);
            if (newIndex !== prevIndex) {
                currentIndexRef.current = newIndex;
                setCurrentIndex(newIndex);
            }
            if (newList.length === 0) {
                engine.clear();
            }
        },
        [engine],
    );

    const clearPlaylist = useCallback(() => {
        consecutiveErrorsRef.current = 0;
        for (const track of tracksRef.current) {
            URL.revokeObjectURL(track.blobUrl);
        }
        tracksRef.current = [];
        currentIndexRef.current = -1;
        setPlaylist([]);
        setCurrentIndex(-1);
        engine.clear();
    }, [engine]);

    const activeCoverUrl =
        currentTrack && coverState?.trackId === currentTrack.id
            ? coverState.url
            : undefined;

    return {
        playlist,
        currentTrack: currentTrack
            ? { ...currentTrack, coverUrl: activeCoverUrl }
            : null,
        currentIndex,
        isPlaying: snapshot.isPlaying,
        currentTime: snapshot.currentTime,
        duration: snapshot.duration,
        volume,
        playMode,
        isLoading: snapshot.isLoading,
        addFiles,
        playTrack,
        togglePlay,
        play,
        pause,
        handleNext,
        handlePrev,
        seek,
        setVolume,
        toggleMode,
        removeTrack,
        clearPlaylist,
    };
};
