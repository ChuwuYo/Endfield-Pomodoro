import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlayMode } from "../types";
import { useLocalPlayer } from "./useLocalPlayer";

type EngineCallbacks = {
    onError?: (event: { reqId: number; playIntent: boolean }) => void;
};

const markError = vi.fn();
let callbacks: EngineCallbacks = {};

const engine = {
    setCallbacks: (cb: EngineCallbacks) => {
        callbacks = cb;
    },
    isStale: () => false,
    clear: vi.fn(),
    loadTrack: vi.fn(),
    setPlayIntent: vi.fn(),
    restartCurrentTrack: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    seek: vi.fn(),
    markError,
};

vi.mock("./useAudioEngine", () => ({
    useAudioEngine: () => ({
        engine,
        snapshot: { isPlaying: false, playIntent: false },
        volume: 1,
        playMode: PlayMode.SEQUENCE,
        setVolume: vi.fn(),
        toggleMode: vi.fn(),
    }),
}));

const makeFile = (name: string): File =>
    new File([new Uint8Array(8)], name, { type: "audio/mpeg" });

beforeEach(() => {
    markError.mockClear();
    callbacks = {};
    Object.defineProperty(URL, "createObjectURL", {
        value: vi.fn(() => `blob:${Math.random()}`),
        configurable: true,
        writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
        value: vi.fn(),
        configurable: true,
        writable: true,
    });
});

describe("useLocalPlayer removeTrack", () => {
    it("clears consecutive-error cutoff so a removal resets error tracking", async () => {
        const { result } = renderHook(() => useLocalPlayer(true));

        await act(async () => {
            await result.current.addFiles([
                makeFile("a.mp3"),
                makeFile("b.mp3"),
                makeFile("c.mp3"),
            ]);
        });

        const fireError = () =>
            act(() => {
                expect(callbacks.onError).toBeDefined();
                callbacks.onError!({ reqId: 0, playIntent: true });
            });

        fireError();
        expect(markError).not.toHaveBeenCalled();
        expect(result.current.currentIndex).toBe(1);

        act(() => {
            result.current.removeTrack(2);
        });
        markError.mockClear();

        fireError();
        expect(markError).not.toHaveBeenCalled();
        expect(result.current.currentIndex).toBe(0);
    });
});
