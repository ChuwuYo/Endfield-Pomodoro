import {
    AUDIO_LOADING_TIMEOUT_MS,
    RESUME_TIME_BUFFER_SECONDS,
    TIME_UPDATE_THROTTLE_SECONDS,
} from "../constants";

export type AudioEngineStatus =
    | "idle"
    | "loading"
    | "playing"
    | "paused"
    | "recovering"
    | "awaiting_network"
    | "error";

export interface AudioEngineSnapshot {
    status: AudioEngineStatus;
    playIntent: boolean;
    isPlaying: boolean;
    isLoading: boolean;
    currentTime: number;
    duration: number;
    awaitingNetworkUrl: string | null;
}

export interface AudioEngineErrorEvent {
    reqId: number;
    failedUrl: string;
    mediaErrorCode: number;
    resumeTime: number;
    playIntent: boolean;
}

export interface AudioEngineCallbacks {
    onCanPlay?: () => void;
    onEnded?: () => void;
    onError?: (event: AudioEngineErrorEvent) => void;
    onCancelRecovery?: () => void;
}

export class AudioEngine {
    private audio: HTMLAudioElement | null = null;
    private disposed = false;
    private requestId = 0;
    private loadingTimer: number | null = null;
    private loadedUrl: string | null = null;
    private status: AudioEngineStatus = "idle";
    private playIntent = false;
    private enabled = true;
    private volume = 0.5;
    private currentTime = 0;
    private duration = 0;
    private lastTime = 0;
    private pendingResumeTime: number | null = null;
    private awaitingNetworkUrl: string | null = null;
    private internalPauseDepth = 0;
    private callbacks: AudioEngineCallbacks = {};
    private listeners = new Set<() => void>();
    private snapshot: AudioEngineSnapshot;

    private runInternalMediaAction(fn: () => void): void {
        this.internalPauseDepth += 1;
        try {
            fn();
        } finally {
            this.internalPauseDepth -= 1;
        }
    }

    private readonly handleTimeUpdate = () => {
        const audio = this.audio;
        if (!audio) return;
        const time = audio.currentTime;
        if (!Number.isFinite(time)) return;
        if (Math.abs(time - this.lastTime) >= TIME_UPDATE_THROTTLE_SECONDS) {
            this.lastTime = time;
            this.currentTime = time;
            this.emit();
        }
    };

    private readonly handleLoadedMetadata = () => {
        const audio = this.audio;
        if (!audio) return;
        this.duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (this.pendingResumeTime !== null) {
            const target = this.duration
                ? Math.min(this.pendingResumeTime, this.duration)
                : this.pendingResumeTime;
            this.pendingResumeTime = null;
            try {
                audio.currentTime = Math.max(0, target);
            } catch {
                void 0;
            }
        }
        if (!this.playIntent && this.status === "loading") {
            this.clearLoadingTimer();
            this.status = "paused";
        }
        this.emit();
    };

    private readonly handleCanPlay = () => {
        const audio = this.audio;
        if (!audio) return;
        this.clearLoadingTimer();
        this.awaitingNetworkUrl = null;
        if (this.playIntent && this.enabled) {
            if (audio.paused) {
                this.safePlay(this.requestId, { allowNotSupported: false });
            }
            this.status = "playing";
        } else {
            this.status = "paused";
        }
        this.emit();
        this.callbacks.onCanPlay?.();
    };

    private readonly handleWaiting = () => {
        if (this.loadedUrl && this.playIntent) {
            this.status = "loading";
            this.emit();
        }
    };

    private readonly handlePlay = () => {
        const audio = this.audio;
        if (!audio) return;
        if (!this.enabled) {
            this.runInternalMediaAction(() => {
                audio.pause();
            });
            return;
        }
        this.playIntent = true;
        if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
            this.status = "playing";
        }
        this.emit();
    };

    private readonly handlePause = () => {
        const audio = this.audio;
        if (!audio) return;
        if (this.internalPauseDepth > 0 || !audio.paused || audio.ended) return;
        // 同步系统/浏览器发起的暂停（包括缓冲期外部暂停），排除引擎主动切歌 load()/pause()
        if (
            this.status === "playing" ||
            (this.status === "loading" && this.playIntent)
        ) {
            this.clearLoadingTimer();
            this.playIntent = false;
            this.status = this.loadedUrl ? "paused" : "idle";
            this.emit();
        }
    };

    private readonly handleEnded = () => {
        this.callbacks.onEnded?.();
    };

    private readonly handleError = () => {
        const audio = this.audio;
        if (!audio || !this.loadedUrl) return;
        const errorCode = audio.error?.code ?? 0;
        // MEDIA_ERR_ABORTED (1) 由切歌/清理 src 触发，不视为加载失败
        if (errorCode === 0 || errorCode === 1) return;
        this.clearLoadingTimer();
        this.callbacks.onError?.({
            reqId: this.requestId,
            failedUrl: this.loadedUrl,
            mediaErrorCode: errorCode,
            resumeTime: this.lastTime,
            playIntent: this.playIntent,
        });
    };

    constructor(initialEnabled = true) {
        this.enabled = initialEnabled;
        this.snapshot = this.buildSnapshot();
    }

    private buildSnapshot(): AudioEngineSnapshot {
        const effectiveIntent =
            this.status === "idle" || this.status === "error"
                ? false
                : this.playIntent;
        return {
            status: this.status,
            playIntent: effectiveIntent,
            isPlaying: effectiveIntent,
            isLoading:
                this.status === "loading" || this.status === "recovering",
            currentTime: this.currentTime,
            duration: this.duration,
            awaitingNetworkUrl: this.awaitingNetworkUrl,
        };
    }

    private emit(): void {
        this.snapshot = this.buildSnapshot();
        for (const listener of this.listeners) {
            listener();
        }
    }

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    getSnapshot = (): AudioEngineSnapshot => this.snapshot;

    getRequestId = (): number => this.requestId;

    isStale = (reqId: number): boolean =>
        this.disposed || reqId !== this.requestId;

    setCallbacks(callbacks: AudioEngineCallbacks): void {
        this.callbacks = callbacks;
    }

    activate(): void {
        this.disposed = false;
    }

    dispose(): void {
        this.bumpRequest();
        this.disposed = true;
        const audio = this.audio;
        if (audio) {
            audio.removeEventListener("timeupdate", this.handleTimeUpdate);
            audio.removeEventListener(
                "loadedmetadata",
                this.handleLoadedMetadata,
            );
            audio.removeEventListener("ended", this.handleEnded);
            audio.removeEventListener("canplay", this.handleCanPlay);
            audio.removeEventListener("waiting", this.handleWaiting);
            audio.removeEventListener("error", this.handleError);
            audio.removeEventListener("pause", this.handlePause);
            audio.removeEventListener("play", this.handlePlay);
            this.runInternalMediaAction(() => {
                audio.pause();
                audio.removeAttribute("src");
                audio.load();
            });
            this.audio = null;
        }
        this.loadedUrl = null;
        this.playIntent = false;
        this.status = "idle";
        this.awaitingNetworkUrl = null;
        this.pendingResumeTime = null;
    }

    private ensureAudio(): HTMLAudioElement {
        if (!this.audio) {
            const audio = new Audio();
            audio.volume = this.volume;
            audio.addEventListener("timeupdate", this.handleTimeUpdate);
            audio.addEventListener("loadedmetadata", this.handleLoadedMetadata);
            audio.addEventListener("ended", this.handleEnded);
            audio.addEventListener("canplay", this.handleCanPlay);
            audio.addEventListener("waiting", this.handleWaiting);
            audio.addEventListener("error", this.handleError);
            audio.addEventListener("pause", this.handlePause);
            audio.addEventListener("play", this.handlePlay);
            this.audio = audio;
        }
        return this.audio;
    }

    private clearLoadingTimer(): void {
        if (this.loadingTimer !== null) {
            clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
    }

    private startLoadingTimeout(reqId: number): void {
        this.clearLoadingTimer();
        this.loadingTimer = window.setTimeout(() => {
            this.loadingTimer = null;
            if (this.isStale(reqId)) return;
            const audio = this.audio;
            if (
                !audio ||
                audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
            ) {
                console.warn("Audio loading timeout");
                this.bumpRequest();
                if (audio) {
                    this.runInternalMediaAction(() => {
                        audio.pause();
                        audio.removeAttribute("src");
                        audio.load();
                    });
                }
                this.playIntent = false;
                this.status = this.loadedUrl ? "paused" : "idle";
                this.emit();
            }
        }, AUDIO_LOADING_TIMEOUT_MS);
    }

    private bumpRequest(): number {
        this.requestId += 1;
        this.pendingResumeTime = null;
        this.clearLoadingTimer();
        this.callbacks.onCancelRecovery?.();
        return this.requestId;
    }

    private handlePlayError(
        err: unknown,
        reqId: number,
        options: { allowNotSupported: boolean },
    ): void {
        if (this.isStale(reqId)) return;
        if (err instanceof DOMException) {
            if (err.name === "AbortError") return;
            // 容错恢复期豁免 NotSupportedError，由后续 error 事件触发单曲修复或跳歌
            if (options.allowNotSupported && err.name === "NotSupportedError") {
                return;
            }
        }
        console.error("Playback failed:", err);
        this.clearLoadingTimer();
        this.playIntent = false;
        this.status = this.loadedUrl ? "paused" : "idle";
        this.emit();
    }

    private safePlay(
        reqId: number,
        options: { allowNotSupported: boolean },
    ): void {
        const audio = this.audio;
        if (!audio) return;
        try {
            const promise = audio.play();
            if (promise && typeof promise.catch === "function") {
                promise.catch((err) => {
                    this.handlePlayError(err, reqId, options);
                });
            }
        } catch (err) {
            this.handlePlayError(err, reqId, options);
        }
    }

    setVolume(volume: number): void {
        if (!Number.isFinite(volume)) return;
        const clamped = Math.min(1, Math.max(0, volume));
        this.volume = clamped;
        if (this.audio) {
            this.audio.volume = clamped;
        }
    }

    setEnabled(enabled: boolean): void {
        if (this.enabled === enabled) return;
        this.enabled = enabled;
        if (!enabled) {
            this.pause();
        }
    }

    loadTrack(
        url: string,
        options?: { force?: boolean; resumeTime?: number },
    ): number {
        if (!url) {
            this.clearSourcePreservingIntent();
            return this.requestId;
        }
        if (!options?.force && this.loadedUrl === url) {
            return this.requestId;
        }

        const reqId = this.bumpRequest();
        const audio = this.ensureAudio();
        this.awaitingNetworkUrl = null;
        if (options?.resumeTime === undefined) {
            this.currentTime = 0;
            this.duration = 0;
            this.lastTime = 0;
        }
        this.loadedUrl = url;
        this.status = "loading";
        this.emit();

        this.runInternalMediaAction(() => {
            audio.src = url;
            audio.load();
        });

        if (
            options?.resumeTime !== undefined &&
            Number.isFinite(options.resumeTime) &&
            options.resumeTime > 0
        ) {
            const clampedResume = Math.max(0, options.resumeTime);
            this.pendingResumeTime = clampedResume;
            try {
                audio.currentTime = clampedResume;
            } catch {
                void 0;
            }
        }

        this.startLoadingTimeout(reqId);
        if (this.playIntent && this.enabled) {
            this.safePlay(reqId, { allowNotSupported: true });
        }
        return reqId;
    }

    beginRecovery(reqId: number): void {
        if (this.isStale(reqId)) return;
        this.clearLoadingTimer();
        this.status = "recovering";
        this.emit();
    }

    recoverWithUrl(reqId: number, newUrl: string, resumeTime: number): void {
        if (this.isStale(reqId)) return;
        const audio = this.ensureAudio();
        this.loadedUrl = newUrl;
        this.awaitingNetworkUrl = null;
        this.status = "loading";
        this.emit();

        this.runInternalMediaAction(() => {
            audio.src = newUrl;
            audio.load();
        });
        if (Number.isFinite(resumeTime) && resumeTime > 0) {
            const clampedResume = Math.max(0, resumeTime);
            this.pendingResumeTime = clampedResume;
            try {
                audio.currentTime = clampedResume;
            } catch {
                void 0;
            }
        }

        this.startLoadingTimeout(reqId);
        if (this.playIntent && this.enabled) {
            this.safePlay(reqId, { allowNotSupported: true });
        }
    }

    holdForNetwork(reqId: number): void {
        if (this.isStale(reqId)) return;
        this.clearLoadingTimer();
        this.awaitingNetworkUrl = this.loadedUrl;
        this.status = "awaiting_network";
        this.emit();
    }

    reconnectCurrentTrack(): void {
        if (!this.loadedUrl) return;
        const resumeTime = Math.max(
            0,
            this.lastTime - RESUME_TIME_BUFFER_SECONDS,
        );
        this.loadTrack(this.loadedUrl, { force: true, resumeTime });
    }

    setPlayIntent(intent: boolean): void {
        if (!intent) {
            this.pause();
            return;
        }
        if (this.playIntent) return;
        this.playIntent = true;
        this.emit();
    }

    play(): boolean {
        if (!this.enabled || !this.loadedUrl) {
            return false;
        }
        this.playIntent = true;
        const audio = this.ensureAudio();
        if (
            this.status === "error" ||
            audio.error ||
            !audio.getAttribute("src")
        ) {
            this.loadTrack(this.loadedUrl, { force: true });
            return true;
        }
        if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
            this.status = "playing";
            this.emit();
            this.safePlay(this.requestId, { allowNotSupported: false });
        } else {
            this.status = "loading";
            this.emit();
            this.startLoadingTimeout(this.requestId);
            this.safePlay(this.requestId, { allowNotSupported: true });
        }
        return true;
    }

    pause(): void {
        this.bumpRequest();
        this.playIntent = false;
        this.awaitingNetworkUrl = null;
        this.runInternalMediaAction(() => {
            this.audio?.pause();
        });
        this.status = this.loadedUrl ? "paused" : "idle";
        this.emit();
    }

    restartCurrentTrack(shouldPlay: boolean): void {
        this.bumpRequest();
        this.awaitingNetworkUrl = null;
        const audio = this.audio;
        this.currentTime = 0;
        this.lastTime = 0;
        if (audio) {
            try {
                audio.currentTime = 0;
            } catch {
                void 0;
            }
        }
        if (shouldPlay && this.enabled && this.loadedUrl) {
            this.play();
        } else {
            this.playIntent = false;
            this.runInternalMediaAction(() => {
                audio?.pause();
            });
            this.status = this.loadedUrl ? "paused" : "idle";
            this.emit();
        }
    }

    seek(time: number): void {
        const audio = this.audio;
        if (
            !audio ||
            !Number.isFinite(time) ||
            !Number.isFinite(this.duration) ||
            this.duration <= 0
        ) {
            return;
        }
        const nextTime = Math.max(0, Math.min(time, this.duration));
        audio.currentTime = nextTime;
        this.lastTime = nextTime;
        this.currentTime = nextTime;
        this.emit();
    }

    markError(reqId?: number): void {
        if (reqId !== undefined && this.isStale(reqId)) return;
        this.clearLoadingTimer();
        this.playIntent = false;
        this.status = "error";
        this.emit();
    }

    clearSourcePreservingIntent(): void {
        this.bumpRequest();
        this.loadedUrl = null;
        this.currentTime = 0;
        this.duration = 0;
        this.lastTime = 0;
        this.awaitingNetworkUrl = null;
        const audio = this.audio;
        if (audio) {
            this.runInternalMediaAction(() => {
                audio.pause();
                audio.removeAttribute("src");
                audio.load();
            });
        }
        this.status = this.playIntent ? "loading" : "idle";
        this.emit();
    }

    clear(): void {
        this.bumpRequest();
        this.playIntent = false;
        this.loadedUrl = null;
        this.currentTime = 0;
        this.duration = 0;
        this.lastTime = 0;
        this.awaitingNetworkUrl = null;
        const audio = this.audio;
        if (audio) {
            this.runInternalMediaAction(() => {
                audio.pause();
                audio.removeAttribute("src");
                audio.load();
            });
        }
        this.status = "idle";
        this.emit();
    }
}
