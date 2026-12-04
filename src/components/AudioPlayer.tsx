import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type MusicConfig, musicSourceKey } from "../config/musicConfig";
import { STORAGE_KEYS } from "../constants";
import { useAppBusy } from "../hooks/useAppBusy";
import { useLocalPlayer } from "../hooks/useLocalPlayer";
import { useMediaSession } from "../hooks/useMediaSession";
import { useModalA11y } from "../hooks/useModalA11y";
import { Language } from "../types";
import { useTranslation } from "../utils/i18n";
import MusicPlayer from "./MusicPlayer";
import PlayerInterface from "./PlayerInterface";
import { useSnackbar } from "./snackbar";
import { Icon, Panel } from "./ui";

const NETWORK_RESTORED_SNACKBAR_ID = "network-restored";

const readStoredAudioSource = (): "local" | "online" => {
    try {
        const saved = localStorage.getItem(STORAGE_KEYS.AUDIO_SOURCE);
        return saved === "local" || saved === "online" ? saved : "online";
    } catch (error) {
        console.error("Failed to read audio source", error);
        return "online";
    }
};

const writeStoredAudioSource = (source: "local" | "online"): void => {
    try {
        localStorage.setItem(STORAGE_KEYS.AUDIO_SOURCE, source);
    } catch (error) {
        console.error("Failed to persist audio source", error);
    }
};

const AudioPlayer: React.FC<{
    language: Language;
    musicConfig: MusicConfig;
    isOnline: boolean;
}> = ({ language, musicConfig, isOnline }) => {
    const t = useTranslation(language);
    const snackbar = useSnackbar();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const itemRefs = useRef<Map<number, HTMLLIElement>>(new Map());

    const [audioSource, setAudioSource] = useState<"local" | "online">(
        readStoredAudioSource,
    );

    const handleLocalPlaybackError = useCallback(() => {
        if (audioSource !== "local") return;
        snackbar.show({
            id: "local-playback-error",
            messageKey: "LOCAL_PLAYBACK_ERROR",
            tone: "warning",
        });
    }, [audioSource, snackbar]);

    const localPlayer = useLocalPlayer(
        audioSource === "local",
        handleLocalPlaybackError,
    );

    const localTrack = localPlayer.currentTrack;
    useMediaSession({
        enabled: audioSource === "local",
        track: localTrack
            ? {
                  title: localTrack.name,
                  artist: localTrack.artist,
                  cover: localTrack.coverUrl,
              }
            : null,
        isPlaying: localPlayer.isPlaying,
        currentTime: localPlayer.currentTime,
        duration: localPlayer.duration,
        controls: {
            play: localPlayer.play,
            pause: localPlayer.pause,
            next: localPlayer.handleNext,
            prev: localPlayer.handlePrev,
            seek: localPlayer.seek,
        },
    });

    const [isOnlinePlaying, setIsOnlinePlaying] = useState(false);
    // 切到本地模式时在线播放器已卸载，isOnlinePlaying 会停在最后一次的值
    useAppBusy(
        "audio",
        (audioSource === "online" && isOnlinePlaying) || localPlayer.isPlaying,
    );
    useAppBusy("local-playlist", localPlayer.playlist.length > 0);

    useEffect(() => {
        itemRefs.current.clear();
    }, [audioSource, localPlayer.playlist]);

    useEffect(() => {
        writeStoredAudioSource(audioSource);
    }, [audioSource]);

    const [showPlaylist, setShowPlaylist] = useState(false);
    const isLocalPlaylistOpen = showPlaylist && audioSource === "local";
    const playlistModalRef = useRef<HTMLDivElement>(null);
    const closePlaylist = useCallback(() => setShowPlaylist(false), []);
    useModalA11y(isLocalPlaylistOpen, closePlaylist, playlistModalRef);

    // 初始值为 true，使首次渲染即离线时按在线→离线处理
    const prevOnlineRef = useRef(true);

    useEffect(() => {
        if (
            !isOnline &&
            prevOnlineRef.current &&
            audioSource === "online" &&
            !isOnlinePlaying
        ) {
            queueMicrotask(() => setAudioSource("local"));
        } else if (
            isOnline &&
            !prevOnlineRef.current &&
            audioSource === "local"
        ) {
            snackbar.show({
                id: NETWORK_RESTORED_SNACKBAR_ID,
                messageKey: "NETWORK_RESTORED",
                tone: "info",
                action: {
                    textKey: "SWITCH_TO_ONLINE",
                    onClick: () => {
                        setShowPlaylist(false);
                        setAudioSource("online");
                    },
                },
            });
        }

        prevOnlineRef.current = isOnline;
    }, [isOnline, audioSource, snackbar, isOnlinePlaying]);

    useEffect(() => {
        if (isLocalPlaylistOpen && localPlayer.currentIndex >= 0) {
            const rafId = requestAnimationFrame(() => {
                const itemEl = itemRefs.current.get(localPlayer.currentIndex);
                if (itemEl) {
                    itemEl.scrollIntoView({
                        behavior: window.matchMedia?.(
                            "(prefers-reduced-motion: reduce)",
                        ).matches
                            ? "auto"
                            : "smooth",
                        block: "center",
                    });
                }
            });
            return () => cancelAnimationFrame(rafId);
        }
    }, [isLocalPlaylistOpen, localPlayer.currentIndex]);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            void localPlayer.addFiles(Array.from(e.target.files));
        }
        e.target.value = "";
    };

    return (
        <Panel
            className="p-6 h-full min-h-[14rem] relative"
            title={
                <div className="flex items-center justify-between w-full">
                    <span>{t("AUDIO_MODULE")}</span>
                    <button
                        onClick={() => {
                            if (!isOnline && audioSource === "local") return;
                            setShowPlaylist(false);
                            setAudioSource((prev) =>
                                prev === "local" ? "online" : "local",
                            );
                        }}
                        className={`relative px-2 py-0.5 text-ui-2xs font-ui-mono border transition-colors rounded-sm uppercase tracking-ui-wider after:absolute after:-inset-x-1 after:-inset-y-1.5 after:content-[''] ${
                            !isOnline && audioSource === "local"
                                ? "border-theme-highlight/30 text-theme-dim/50 cursor-not-allowed"
                                : "border-theme-highlight/50 text-theme-dim hover:text-theme-primary hover:border-theme-primary cursor-pointer"
                        }`}
                        title={
                            !isOnline && audioSource === "local"
                                ? t("OFFLINE_MODE_ONLY")
                                : audioSource === "local"
                                  ? t("SWITCH_TO_ONLINE")
                                  : t("SWITCH_TO_LOCAL")
                        }
                        disabled={!isOnline && audioSource === "local"}
                    >
                        {audioSource === "local"
                            ? `⇄ ${t("ONLINE_MODE")}`
                            : `⇄ ${t("LOCAL_MODE")}`}
                    </button>
                </div>
            }
        >
            {audioSource === "online" ? (
                <MusicPlayer
                    key={musicSourceKey(musicConfig)}
                    config={musicConfig}
                    language={language}
                    enabled
                    onPlayingChange={setIsOnlinePlaying}
                />
            ) : (
                <>
                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileChange}
                        accept="audio/*"
                        multiple
                        className="hidden"
                    />

                    <PlayerInterface
                        isPlaying={localPlayer.isPlaying}
                        currentTime={localPlayer.currentTime}
                        duration={localPlayer.duration}
                        volume={localPlayer.volume}
                        currentTrackName={
                            localPlayer.currentTrack?.name ?? null
                        }
                        currentArtist={localPlayer.currentTrack?.artist}
                        coverUrl={localPlayer.currentTrack?.coverUrl}
                        playlistCount={localPlayer.playlist.length}
                        currentIndex={localPlayer.currentIndex}
                        playMode={localPlayer.playMode}
                        language={language}
                        isLoading={localPlayer.isLoading}
                        onPlayPause={localPlayer.togglePlay}
                        onNext={localPlayer.handleNext}
                        onPrev={localPlayer.handlePrev}
                        onSeek={localPlayer.seek}
                        onVolumeChange={localPlayer.setVolume}
                        onModeToggle={localPlayer.toggleMode}
                        onPlaylistToggle={() => setShowPlaylist(true)}
                    />

                    {isLocalPlaylistOpen &&
                        createPortal(
                            <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/40 backdrop-blur-md">
                                <div
                                    className="absolute inset-0"
                                    onClick={closePlaylist}
                                ></div>

                                <div
                                    ref={playlistModalRef}
                                    role="dialog"
                                    aria-modal="true"
                                    aria-labelledby="local-playlist-title"
                                    tabIndex={-1}
                                    className="ef-modal-enter w-full max-w-lg bg-theme-base/95 border border-theme-primary/50 shadow-[0_0_50px_rgba(0,0,0,0.8)] relative flex flex-col max-h-[80dvh] z-10 outline-none"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <div className="flex items-center justify-between p-4 border-b border-theme-highlight bg-theme-surface/50">
                                        <h2
                                            id="local-playlist-title"
                                            className="font-ui-mono text-ui-sm uppercase text-theme-primary tracking-ui-widest"
                                        >
                                            {t("PLAYLIST_TITLE")}
                                        </h2>
                                        <button
                                            onClick={closePlaylist}
                                            className="text-theme-dim hover:text-theme-primary p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
                                            aria-label={t("CLOSE_PLAYLIST")}
                                            title={t("CLOSE_PLAYLIST")}
                                        >
                                            <Icon
                                                name="ri-close-line"
                                                className="icon-ui-xl"
                                            />
                                        </button>
                                    </div>

                                    <div
                                        className="overflow-y-auto p-2 custom-scrollbar flex-1 bg-black/20"
                                        style={{ scrollbarGutter: "stable" }}
                                    >
                                        {localPlayer.playlist.length === 0 ? (
                                            <div className="text-center p-8 text-theme-dim font-ui-mono text-ui-xs">
                                                {t("NO_TRACK")}
                                            </div>
                                        ) : (
                                            <ul className="space-y-1">
                                                {localPlayer.playlist.map(
                                                    (track, idx) => (
                                                        <li
                                                            key={track.id}
                                                            ref={(el) => {
                                                                if (el)
                                                                    itemRefs.current.set(
                                                                        idx,
                                                                        el,
                                                                    );
                                                                else
                                                                    itemRefs.current.delete(
                                                                        idx,
                                                                    );
                                                            }}
                                                            className={`flex items-start p-3 border border-transparent hover:bg-theme-highlight/20 hover:border-theme-highlight/50 transition-colors duration-200 group ${idx === localPlayer.currentIndex ? "bg-theme-primary/10 border-theme-primary/30" : ""}`}
                                                        >
                                                            <button
                                                                type="button"
                                                                className="flex items-start flex-1 min-w-0 text-left cursor-pointer bg-transparent border-0 p-0"
                                                                onClick={() =>
                                                                    localPlayer.playTrack(
                                                                        idx,
                                                                        true,
                                                                    )
                                                                }
                                                                aria-current={
                                                                    idx ===
                                                                    localPlayer.currentIndex
                                                                        ? "true"
                                                                        : undefined
                                                                }
                                                                aria-label={
                                                                    track.artist
                                                                        ? `${track.name} — ${track.artist}`
                                                                        : track.name
                                                                }
                                                            >
                                                                <div
                                                                    className={`w-8 font-ui-mono text-ui-xs pt-0.5 flex-shrink-0 ${idx === localPlayer.currentIndex ? "text-theme-primary font-bold" : "text-theme-dim"}`}
                                                                >
                                                                    {(idx + 1)
                                                                        .toString()
                                                                        .padStart(
                                                                            2,
                                                                            "0",
                                                                        )}
                                                                </div>
                                                                <div className="flex-1 min-w-0">
                                                                    <div
                                                                        className={`font-ui-mono text-ui-sm truncate ${idx === localPlayer.currentIndex ? "text-theme-primary" : "text-theme-text group-hover:text-theme-primary"}`}
                                                                    >
                                                                        {
                                                                            track.name
                                                                        }
                                                                    </div>
                                                                    {track.artist && (
                                                                        <div className="font-ui-mono text-ui-xs text-theme-dim truncate mt-0.5">
                                                                            {
                                                                                track.artist
                                                                            }
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                {idx ===
                                                                    localPlayer.currentIndex &&
                                                                    localPlayer.isPlaying && (
                                                                        <span className="text-ui-xs text-theme-primary animate-pulse ml-2 flex items-center flex-shrink-0">
                                                                            <Icon
                                                                                name="ri-rhythm-line"
                                                                                className="icon-ui-md"
                                                                            />
                                                                        </span>
                                                                    )}
                                                            </button>
                                                            <button
                                                                onClick={(
                                                                    e,
                                                                ) => {
                                                                    e.stopPropagation();
                                                                    localPlayer.removeTrack(
                                                                        idx,
                                                                    );
                                                                }}
                                                                className="opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 text-theme-dim hover:text-red-500 transition-[opacity,color] duration-150 min-w-[24px] min-h-[24px] inline-flex items-center justify-center flex-shrink-0 self-center cursor-pointer"
                                                                title={t(
                                                                    "DELETE_TRACK",
                                                                )}
                                                                aria-label={`${t("DELETE_TRACK")}: ${track.artist ? `${track.name} — ${track.artist}` : track.name}`}
                                                            >
                                                                <Icon
                                                                    name="ri-close-line"
                                                                    className="icon-ui-lg"
                                                                />
                                                            </button>
                                                        </li>
                                                    ),
                                                )}
                                            </ul>
                                        )}
                                    </div>

                                    <div className="p-4 border-t border-theme-highlight bg-theme-surface/50 flex justify-end gap-3">
                                        <div className="text-ui-micro text-theme-dim self-center mr-auto">
                                            {localPlayer.playlist.length}{" "}
                                            {t("FILES_LOADED")}
                                            <div className="text-ui-2xs">
                                                {t("DUPLICATE_SKIP_HINT")}
                                            </div>
                                        </div>
                                        <button
                                            onClick={localPlayer.clearPlaylist}
                                            className="text-ui-xs font-ui-mono px-3 py-1 min-h-[24px] text-red-500/70 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                                            disabled={
                                                localPlayer.playlist.length ===
                                                0
                                            }
                                        >
                                            {t("CLEAR")}
                                        </button>
                                        <button
                                            onClick={() =>
                                                fileInputRef.current?.click()
                                            }
                                            className="text-ui-xs font-ui-mono border border-theme-primary text-theme-primary hover:bg-theme-primary hover:text-black px-4 py-1 min-h-[24px] transition-colors duration-150 uppercase flex items-center gap-1 cursor-pointer"
                                        >
                                            <Icon
                                                name="ri-add-line"
                                                className="icon-ui-md"
                                            />
                                            {t("ADD_TRACKS")}
                                        </button>
                                    </div>
                                </div>
                            </div>,
                            document.body,
                        )}
                </>
            )}
        </Panel>
    );
};

export default AudioPlayer;
