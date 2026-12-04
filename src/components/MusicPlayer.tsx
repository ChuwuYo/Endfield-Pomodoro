import React, {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from "react";
import type { MusicConfig } from "../config/musicConfig";
import { TRACK_FIX_FAILURE_LIMIT } from "../constants";
import { useMediaSession } from "../hooks/useMediaSession";
import { type MusicTrack, useMusicData } from "../hooks/useMusicData";
import { useOnlinePlayer } from "../hooks/useOnlinePlayer";
import { Language, MusicDataError } from "../types";
import { useTranslation } from "../utils/i18n";
import { applyAnchoredPopoverPlacement } from "../utils/placeAnchoredPopover";
import {
    PLAYLIST_MAX_HEIGHT_CAP_DESIGN_PX,
    PLAYLIST_MIN_HEIGHT_DESIGN_PX,
    PLAYLIST_POSITIONED_CLASS,
} from "../utils/playlistPopoverLayout";
import { isPlaylistPopoverMountReady } from "../utils/playlistPopoverMount";
import { shouldRestoreFocusAfterPopoverClose } from "../utils/popoverFocus";
import PlayerInterface from "./PlayerInterface";
import { Icon } from "./ui";

interface MusicPlayerProps {
    config: MusicConfig;
    language: Language;
    enabled?: boolean;
    onPlayingChange?: (isPlaying: boolean) => void;
}

const supportsPopoverApi = () =>
    typeof HTMLElement !== "undefined" && "popover" in HTMLElement.prototype;

const getTrackOverrideKey = (track: MusicTrack, index: number): string =>
    track.url || (track.id ? `id:${track.id}` : `idx:${index}`);

const runWithAbortSignal = async <T,>(
    controller: AbortController,
    externalSignal: AbortSignal | undefined,
    task: (signal: AbortSignal) => Promise<T>,
): Promise<T> => {
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", onExternalAbort, {
        once: true,
    });
    try {
        return await task(controller.signal);
    } finally {
        externalSignal?.removeEventListener("abort", onExternalAbort);
    }
};

const MusicPlayer: React.FC<MusicPlayerProps> = ({
    config,
    language,
    enabled,
    onPlayingChange,
}) => {
    const resolvedEnabled = enabled ?? true;
    const t = useTranslation(language);
    const playlistPanelId = useId();

    const {
        audioList: metingData,
        loading: dataLoading,
        error: dataError,
        retryWithNextAdapter,
        fetchTrackUrl,
    } = useMusicData(config);
    const [isListOpen, setIsListOpen] = useState(false);
    const itemRefs = useRef<Map<number, HTMLLIElement>>(new Map());
    const rootRef = useRef<HTMLDivElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const positionRafRef = useRef<number | null>(null);
    const errorCountRef = useRef(0);
    const trackFixAbortRef = useRef<AbortController | null>(null);
    const wasPlayingRef = useRef(false);
    const resumeAfterDowngradeFromRef = useRef<MusicTrack[] | null>(null);
    const metingDataRef = useRef(metingData);

    useEffect(() => {
        metingDataRef.current = metingData;
    }, [metingData]);

    useEffect(() => {
        return () => {
            if (trackFixAbortRef.current) {
                trackFixAbortRef.current.abort();
            }
        };
    }, []);

    const [urlOverrides, setUrlOverrides] = useState<Record<string, string>>(
        {},
    );

    const playlist = useMemo(() => {
        return metingData.map((item: MusicTrack, index: number) => ({
            id: item.id,
            name: item.name,
            artist: item.artist,
            url: urlOverrides[getTrackOverrideKey(item, index)] || item.url,
            cover: item.cover,
            lrc: item.lrc,
        }));
    }, [metingData, urlOverrides]);

    const handleTrackPlayable = useCallback(() => {
        errorCountRef.current = 0;
    }, []);

    const registerTrackFixFailure = useCallback((): null => {
        if (navigator.onLine === false) return null;
        errorCountRef.current += 1;

        if (errorCountRef.current >= TRACK_FIX_FAILURE_LIMIT) {
            console.warn(
                "[MusicPlayer] Playlist playback failed consistently, switching to next API adapter for entire playlist...",
            );
            if (wasPlayingRef.current) {
                resumeAfterDowngradeFromRef.current = metingDataRef.current;
            }
            setUrlOverrides({});
            retryWithNextAdapter();
            errorCountRef.current = 0;
        }

        return null;
    }, [retryWithNextAdapter]);

    const handleTrackFix = useCallback(
        async (
            index: number,
            _currentUrl?: string,
            externalSignal?: AbortSignal,
        ): Promise<string | null> => {
            if (externalSignal?.aborted) return null;
            if (trackFixAbortRef.current) {
                trackFixAbortRef.current.abort();
            }
            const controller = new AbortController();
            trackFixAbortRef.current = controller;

            return runWithAbortSignal(
                controller,
                externalSignal,
                async (signal) => {
                    const track = metingData[index];
                    if (!track) return null;

                    if (!track.id) {
                        return registerTrackFixFailure();
                    }

                    const newUrl = await fetchTrackUrl(track.id, signal);

                    if (signal.aborted) return null;

                    if (newUrl) {
                        errorCountRef.current = 0;
                        const key = getTrackOverrideKey(track, index);
                        setUrlOverrides((prev) => ({
                            ...prev,
                            [key]: newUrl,
                        }));
                        return newUrl;
                    }

                    console.warn(
                        `[MusicPlayer] Track fallback failed for: ${track.name}`,
                    );

                    return registerTrackFixFailure();
                },
            );
        },
        [metingData, fetchTrackUrl, registerTrackFixFailure],
    );

    const player = useOnlinePlayer(
        playlist,
        resolvedEnabled && !dataLoading,
        handleTrackFix,
        handleTrackPlayable,
    );

    useEffect(() => {
        wasPlayingRef.current = player.isPlaying;
        onPlayingChange?.(player.isPlaying);
    }, [player.isPlaying, onPlayingChange]);

    const playOnline = player.play;
    useEffect(() => {
        if (dataError) {
            resumeAfterDowngradeFromRef.current = null;
            return;
        }
        if (
            resolvedEnabled &&
            !dataLoading &&
            metingData.length > 0 &&
            resumeAfterDowngradeFromRef.current !== null &&
            metingData !== resumeAfterDowngradeFromRef.current
        ) {
            resumeAfterDowngradeFromRef.current = null;
            playOnline();
        }
    }, [resolvedEnabled, dataLoading, dataError, metingData, playOnline]);

    const mediaSessionSong = player.currentSong;
    const mediaSessionTitle = mediaSessionSong?.name || t("UNKNOWN_TRACK");
    const mediaSessionArtist = mediaSessionSong?.artist || t("UNKNOWN_ARTIST");
    useMediaSession({
        enabled: resolvedEnabled && !dataLoading && !dataError,
        track: mediaSessionSong
            ? {
                  title: mediaSessionTitle,
                  artist: mediaSessionArtist,
                  cover: mediaSessionSong.cover,
              }
            : null,
        isPlaying: player.isPlaying,
        currentTime: player.currentTime,
        duration: player.duration,
        controls: {
            play: player.play,
            pause: player.pause,
            next: player.handleNext,
            prev: player.handlePrev,
            seek: player.seek,
        },
    });

    const applyPlaylistPlacement = useCallback(() => {
        const popover = popoverRef.current;
        const anchor = rootRef.current;
        if (!popover || !anchor) return;
        applyAnchoredPopoverPlacement(popover, anchor, {
            gap: 8,
            padding: 16,
            minHeight: PLAYLIST_MIN_HEIGHT_DESIGN_PX,
            maxHeightCap: PLAYLIST_MAX_HEIGHT_CAP_DESIGN_PX,
        });
    }, []);

    const clearPlaylistPositioned = useCallback(() => {
        if (positionRafRef.current != null) {
            cancelAnimationFrame(positionRafRef.current);
            positionRafRef.current = null;
        }
        popoverRef.current?.classList.remove(PLAYLIST_POSITIONED_CLASS);
    }, []);

    const revealPlaylistPlacement = useCallback(() => {
        const popover = popoverRef.current;
        if (!popover) return;
        popover.classList.remove(PLAYLIST_POSITIONED_CLASS);
        applyPlaylistPlacement();
        if (positionRafRef.current != null) {
            cancelAnimationFrame(positionRafRef.current);
        }
        // 一帧后再显示：盖掉 UA 打开时可能写回的默认 inset
        positionRafRef.current = requestAnimationFrame(() => {
            positionRafRef.current = null;
            applyPlaylistPlacement();
            popover.classList.add(PLAYLIST_POSITIONED_CLASS);
        });
    }, [applyPlaylistPlacement]);

    const restorePlaylistFocus = useCallback(() => {
        queueMicrotask(() => {
            const popover = popoverRef.current;
            const active = document.activeElement;
            if (!shouldRestoreFocusAfterPopoverClose(popover, active)) {
                return;
            }
            const trigger = rootRef.current?.querySelector(
                `[aria-controls="${CSS.escape(playlistPanelId)}"]`,
            );
            if (trigger instanceof HTMLElement) {
                trigger.focus();
            }
        });
    }, [playlistPanelId]);

    const closePlaylist = useCallback(() => {
        const el = popoverRef.current;
        if (el && supportsPopoverApi() && el.matches(":popover-open")) {
            el.hidePopover();
            return;
        }
        clearPlaylistPositioned();
        setIsListOpen(false);
        restorePlaylistFocus();
    }, [clearPlaylistPositioned, restorePlaylistFocus]);

    const togglePlaylist = useCallback(() => {
        const el = popoverRef.current;
        if (el && supportsPopoverApi()) {
            el.togglePopover();
            return;
        }
        setIsListOpen((open) => !open);
    }, []);

    // loading/error/empty early-return 时 popover 不在 DOM；必须等就绪后再绑 toggle
    const playlistUiReady = isPlaylistPopoverMountReady(
        dataLoading,
        Boolean(dataError),
        Boolean(player.currentSong),
    );

    if (!playlistUiReady && isListOpen && supportsPopoverApi()) {
        setIsListOpen(false);
    }

    useEffect(() => {
        if (!playlistUiReady) return;
        const el = popoverRef.current;
        if (!el || !supportsPopoverApi()) return;

        const syncOpen = (open: boolean) => {
            setIsListOpen(open);
            if (open) {
                revealPlaylistPlacement();
            } else {
                clearPlaylistPositioned();
                restorePlaylistFocus();
            }
        };

        const onToggle = (event: Event) => {
            const { newState } = event as ToggleEvent;
            syncOpen(newState === "open");
        };
        el.addEventListener("toggle", onToggle);
        // 监听器晚绑时若已打开，补一次同步与定位
        if (el.matches(":popover-open")) {
            syncOpen(true);
        }
        return () => {
            el.removeEventListener("toggle", onToggle);
            clearPlaylistPositioned();
        };
    }, [
        playlistUiReady,
        revealPlaylistPlacement,
        clearPlaylistPositioned,
        restorePlaylistFocus,
    ]);

    useEffect(() => {
        if (!isListOpen || supportsPopoverApi()) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                closePlaylist();
            }
        };
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Node;
            if (
                popoverRef.current?.contains(target) ||
                rootRef.current?.contains(target)
            ) {
                return;
            }
            closePlaylist();
        };
        document.addEventListener("keydown", onKeyDown);
        document.addEventListener("pointerdown", onPointerDown);
        return () => {
            document.removeEventListener("keydown", onKeyDown);
            document.removeEventListener("pointerdown", onPointerDown);
        };
    }, [isListOpen, closePlaylist]);

    useEffect(() => {
        if (!isListOpen) return;
        if (!supportsPopoverApi()) {
            revealPlaylistPlacement();
        } else {
            applyPlaylistPlacement();
        }
        let rafId: number | null = null;
        const scheduleReposition = () => {
            if (rafId != null) return;
            rafId = requestAnimationFrame(() => {
                rafId = null;
                applyPlaylistPlacement();
                popoverRef.current?.classList.add(PLAYLIST_POSITIONED_CLASS);
            });
        };
        const onScroll = (event: Event) => {
            const target = event.target;
            if (
                target instanceof Node &&
                popoverRef.current?.contains(target)
            ) {
                return;
            }
            scheduleReposition();
        };
        window.addEventListener("resize", scheduleReposition, {
            passive: true,
        });
        window.addEventListener("scroll", onScroll, {
            capture: true,
            passive: true,
        });
        return () => {
            if (rafId != null) cancelAnimationFrame(rafId);
            window.removeEventListener("resize", scheduleReposition);
            window.removeEventListener("scroll", onScroll, { capture: true });
        };
    }, [
        isListOpen,
        playlist.length,
        applyPlaylistPlacement,
        revealPlaylistPlacement,
    ]);

    useEffect(() => {
        if (!isListOpen) return;
        const rafId = requestAnimationFrame(() => {
            itemRefs.current.get(player.currentIndex)?.scrollIntoView({
                behavior: window.matchMedia?.(
                    "(prefers-reduced-motion: reduce)",
                ).matches
                    ? "auto"
                    : "smooth",
                block: "center",
            });
        });
        return () => cancelAnimationFrame(rafId);
    }, [isListOpen, player.currentIndex]);

    if (dataLoading) {
        return (
            <div className="flex flex-col items-center justify-center h-full">
                <div className="relative text-ui-xs font-ui-mono text-theme-primary">
                    <div className="absolute inset-0 data-flow-bg"></div>
                    <div className="relative animate-pulse">
                        {t("CONNECTING")}
                    </div>
                </div>
            </div>
        );
    }

    if (dataError) {
        const isPlaylistProblem =
            dataError === MusicDataError.PLAYLIST_UNAVAILABLE;
        return (
            <div className="flex flex-col items-center justify-center h-full text-red-500">
                <Icon
                    name={
                        isPlaylistProblem
                            ? "ri-play-list-line"
                            : "ri-error-warning-line"
                    }
                    className="icon-ui-xl mb-1"
                />
                <div className="text-ui-xs font-ui-mono">
                    {t(
                        isPlaylistProblem
                            ? "PLAYLIST_UNAVAILABLE"
                            : "CONNECTION_LOST",
                    )}
                </div>
            </div>
        );
    }

    if (!player.currentSong) {
        return (
            <div className="flex flex-col items-center justify-center h-full text-theme-dim">
                <Icon name="ri-disc-line" className="icon-ui-xl mb-1" />
                <div className="text-ui-xs font-ui-mono">{t("NO_TRACK")}</div>
            </div>
        );
    }

    const playlistPanel = isListOpen ? (
        <>
            <div className="playlist-dropdown__header">
                <span>
                    {t("PLAYLIST_TITLE")} [{playlist.length}]
                </span>
                <button
                    type="button"
                    onClick={closePlaylist}
                    className="hover:text-theme-primary min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
                    aria-label={t("CLOSE_PLAYLIST")}
                    title={t("CLOSE_PLAYLIST")}
                >
                    <Icon name="ri-close-line" />
                </button>
            </div>
            <ul
                className="playlist-dropdown__list"
                style={{ scrollbarGutter: "stable" }}
            >
                {playlist.map((song, index) => {
                    const displayTitle = song.name || t("UNKNOWN_TRACK");
                    return (
                        <li
                            key={song.id || song.url || index}
                            ref={(el) => {
                                if (el) itemRefs.current.set(index, el);
                                else itemRefs.current.delete(index);
                            }}
                            className={`border-b border-theme-highlight/5 last:border-0 ${index === player.currentIndex ? "text-theme-primary bg-theme-primary/5" : "text-theme-text"}`}
                        >
                            <button
                                type="button"
                                className="flex w-full items-center p-2 hover:bg-theme-highlight/10 cursor-pointer text-ui-xs text-left bg-transparent border-0"
                                onClick={() => {
                                    player.playTrack(index, true);
                                }}
                                aria-current={
                                    index === player.currentIndex
                                        ? "true"
                                        : undefined
                                }
                                aria-label={
                                    song.artist
                                        ? `${displayTitle} — ${song.artist}`
                                        : displayTitle
                                }
                            >
                                <span className="w-6 text-theme-dim font-ui-mono">
                                    {String(index + 1).padStart(2, "0")}
                                </span>
                                <span className="flex-1 truncate mr-2">
                                    {displayTitle}
                                </span>
                                <span className="text-theme-dim truncate max-w-[var(--size-track-meta)] text-right">
                                    {song.artist || t("UNKNOWN_ARTIST")}
                                </span>
                                {index === player.currentIndex && (
                                    <Icon
                                        name="ri-volume-up-line"
                                        className={
                                            player.isPlaying
                                                ? "ml-2 animate-pulse"
                                                : "ml-2"
                                        }
                                    />
                                )}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </>
    ) : null;

    return (
        <div ref={rootRef} className="flex flex-col h-full w-full relative">
            <PlayerInterface
                isPlaying={player.isPlaying}
                currentTime={player.currentTime}
                duration={player.duration}
                volume={player.volume}
                currentTrackName={player.currentSong.name || t("UNKNOWN_TRACK")}
                currentArtist={player.currentSong.artist || t("UNKNOWN_ARTIST")}
                coverUrl={player.currentSong.cover}
                playlistCount={playlist.length}
                currentIndex={player.currentIndex}
                playMode={player.playMode}
                language={language}
                isLoading={player.isLoading}
                onPlayPause={player.togglePlay}
                onNext={player.handleNext}
                onPrev={player.handlePrev}
                onSeek={player.seek}
                onVolumeChange={player.setVolume}
                onModeToggle={player.toggleMode}
                onPlaylistToggle={togglePlaylist}
                playlistOpen={isListOpen}
                playlistPanelId={playlistPanelId}
            />

            {supportsPopoverApi() ? (
                <div
                    id={playlistPanelId}
                    ref={popoverRef}
                    popover="auto"
                    className="playlist-dropdown"
                >
                    {isListOpen ? playlistPanel : null}
                </div>
            ) : (
                isListOpen && (
                    <div
                        id={playlistPanelId}
                        ref={popoverRef}
                        className="playlist-dropdown fixed z-50"
                    >
                        {playlistPanel}
                    </div>
                )
            )}
        </div>
    );
};

export default MusicPlayer;
