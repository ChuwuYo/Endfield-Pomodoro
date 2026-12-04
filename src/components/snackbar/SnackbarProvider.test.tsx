import { render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { SNACKBAR_DEFAULT_DURATION_MS } from "../../config/snackbarConfig";
import { Language } from "../../types";
import { SnackbarProvider } from "./SnackbarProvider";
import type { SnackbarApi } from "./snackbarTypes";
import { useSnackbar } from "./useSnackbar";

function SnackbarApiProbe({
    onReady,
}: {
    onReady: (api: SnackbarApi) => void;
}) {
    const snackbar = useSnackbar();
    useEffect(() => {
        onReady(snackbar);
    }, [snackbar, onReady]);
    return null;
}

describe("SnackbarProvider overflow", () => {
    it("fires onDismiss when a snackbar is dropped by the visible cap", async () => {
        const onDismissOldest = vi.fn();
        let api: SnackbarApi | undefined;

        render(
            <SnackbarProvider language={Language.EN}>
                <SnackbarApiProbe
                    onReady={(snackbarApi) => {
                        api = snackbarApi;
                    }}
                />
            </SnackbarProvider>,
        );

        await waitFor(() => {
            expect(api).toBeDefined();
        });

        api!.show({
            id: "oldest",
            messageKey: "NETWORK_RESTORED",
            durationMs: null,
            onDismiss: onDismissOldest,
        });
        api!.show({
            id: "mid",
            messageKey: "CONNECTING",
            durationMs: null,
        });
        api!.show({
            id: "newer",
            messageKey: "pwa_updated",
            durationMs: null,
        });
        api!.show({
            id: "newest",
            messageKey: "NOTIFICATION_PERMISSION_DENIED",
            durationMs: null,
        });

        await waitFor(() => {
            expect(onDismissOldest).toHaveBeenCalledTimes(1);
        });
    });

    it("does not count exiting snackbars toward the active visible cap", async () => {
        const onDismissActiveOldest = vi.fn();
        const onDismissExiting = vi.fn();
        let api: SnackbarApi | undefined;

        render(
            <SnackbarProvider language={Language.EN}>
                <SnackbarApiProbe
                    onReady={(snackbarApi) => {
                        api = snackbarApi;
                    }}
                />
            </SnackbarProvider>,
        );

        await waitFor(() => {
            expect(api).toBeDefined();
        });

        api!.show({
            id: "exiting-one",
            messageKey: "NETWORK_RESTORED",
            durationMs: null,
            onDismiss: onDismissExiting,
        });
        api!.show({
            id: "active-1",
            messageKey: "CONNECTING",
            durationMs: null,
            onDismiss: onDismissActiveOldest,
        });
        api!.show({
            id: "active-2",
            messageKey: "pwa_updated",
            durationMs: null,
        });

        api!.dismiss("exiting-one");
        expect(onDismissExiting).toHaveBeenCalledTimes(1);

        api!.show({
            id: "active-3",
            messageKey: "NOTIFICATION_PERMISSION_DENIED",
            durationMs: null,
        });

        await waitFor(() => {
            expect(
                document.querySelectorAll("[data-snackbar-viewport] > div")
                    .length,
            ).toBe(4);
        });
        expect(onDismissActiveOldest).not.toHaveBeenCalled();
        expect(onDismissExiting).toHaveBeenCalledTimes(1);
    });

    it("does not schedule auto-dismiss for action snackbars when durationMs is omitted", async () => {
        const setTimeoutSpy = vi.spyOn(window, "setTimeout");
        let api: SnackbarApi | undefined;

        render(
            <SnackbarProvider language={Language.EN}>
                <SnackbarApiProbe
                    onReady={(snackbarApi) => {
                        api = snackbarApi;
                    }}
                />
            </SnackbarProvider>,
        );

        await waitFor(() => {
            expect(api).toBeDefined();
        });

        const callsBefore = setTimeoutSpy.mock.calls.length;
        api!.show({
            id: "with-action",
            messageKey: "NETWORK_RESTORED",
            action: {
                textKey: "SWITCH_TO_ONLINE",
                onClick: () => {},
            },
        });

        await waitFor(() => {
            expect(
                document.querySelector("[data-snackbar-viewport]")?.textContent,
            ).toMatch(/NETWORK RESTORED/i);
        });

        const autoDismissTimers = setTimeoutSpy.mock.calls
            .slice(callsBefore)
            .filter(([, delay]) => delay === SNACKBAR_DEFAULT_DURATION_MS);
        expect(autoDismissTimers).toHaveLength(0);

        setTimeoutSpy.mockRestore();
    });
});
