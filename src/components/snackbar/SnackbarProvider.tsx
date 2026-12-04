import {
    type ReactNode,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { createPortal } from "react-dom";
import {
    SNACKBAR_DEFAULT_DURATION_MS,
    SNACKBAR_MAX_VISIBLE,
} from "../../config/snackbarConfig";
import { Language } from "../../types";
import { createId } from "../../utils/createId";
import { useTranslation } from "../../utils/i18n";
import { SnackbarItem } from "./SnackbarItem";
import { upsertSnackbar } from "./snackbarQueue";
import type {
    SnackbarApi,
    SnackbarRecord,
    SnackbarShowOptions,
} from "./snackbarTypes";
import { SnackbarContext } from "./useSnackbar";

type SnackbarProviderProps = {
    language: Language;
    children: ReactNode;
};

const SNACKBAR_EXIT_MS = 160;

export function SnackbarProvider({
    language,
    children,
}: SnackbarProviderProps) {
    const [items, setItems] = useState<SnackbarRecord[]>([]);
    const [exitingIds, setExitingIds] = useState<Set<string>>(() => new Set());
    /** 队列权威快照：连续 show/dismiss 在重渲染前也保持正确衔接 */
    const itemsRef = useRef<SnackbarRecord[]>([]);
    const timersRef = useRef<Map<string, number>>(new Map());
    const exitTimersRef = useRef<Map<string, number>>(new Map());
    const onDismissRef = useRef<Map<string, (() => void) | undefined>>(
        new Map(),
    );
    const t = useTranslation(language);

    const clearTimer = useCallback((id: string) => {
        const timer = timersRef.current.get(id);
        if (timer != null) {
            clearTimeout(timer);
            timersRef.current.delete(id);
        }
    }, []);

    const clearExitTimer = useCallback((id: string) => {
        const timer = exitTimersRef.current.get(id);
        if (timer != null) {
            clearTimeout(timer);
            exitTimersRef.current.delete(id);
        }
    }, []);

    const releaseDropped = useCallback(
        (dropped: SnackbarRecord[]) => {
            if (dropped.length === 0) return;
            for (const old of dropped) {
                clearTimer(old.id);
                clearExitTimer(old.id);
                const onDismiss = onDismissRef.current.get(old.id);
                onDismissRef.current.delete(old.id);
                if (onDismiss) {
                    queueMicrotask(onDismiss);
                }
            }
            setExitingIds((prev) => {
                if (prev.size === 0) return prev;
                const next = new Set(prev);
                for (const old of dropped) next.delete(old.id);
                return next;
            });
        },
        [clearExitTimer, clearTimer],
    );

    const dismiss = useCallback(
        (id: string) => {
            clearTimer(id);
            if (
                !itemsRef.current.some((item) => item.id === id) ||
                exitTimersRef.current.has(id)
            ) {
                return;
            }
            const onDismiss = onDismissRef.current.get(id);
            onDismissRef.current.delete(id);

            setExitingIds((prev) => {
                const next = new Set(prev);
                next.add(id);
                return next;
            });
            const exitTimer = window.setTimeout(() => {
                exitTimersRef.current.delete(id);
                const next = itemsRef.current.filter((item) => item.id !== id);
                itemsRef.current = next;
                setItems(next);
                setExitingIds((prev) => {
                    if (!prev.has(id)) return prev;
                    const updated = new Set(prev);
                    updated.delete(id);
                    return updated;
                });
            }, SNACKBAR_EXIT_MS);
            exitTimersRef.current.set(id, exitTimer);
            onDismiss?.();
        },
        [clearTimer],
    );

    const show = useCallback(
        (options: SnackbarShowOptions) => {
            const id = options.id ?? createId();
            if (exitTimersRef.current.has(id)) {
                clearExitTimer(id);
                setExitingIds((prev) => {
                    if (!prev.has(id)) return prev;
                    const next = new Set(prev);
                    next.delete(id);
                    return next;
                });
            }
            const durationMs =
                options.durationMs === undefined
                    ? options.action
                        ? null
                        : SNACKBAR_DEFAULT_DURATION_MS
                    : options.durationMs;

            const record: SnackbarRecord = {
                id,
                messageKey: options.messageKey,
                tone: options.tone ?? "info",
                action: options.action,
                durationMs,
                onDismiss: options.onDismiss,
            };

            onDismissRef.current.set(id, options.onDismiss);

            const prev = itemsRef.current;
            const prevActive = prev.filter(
                (item) => !exitTimersRef.current.has(item.id),
            );
            const nextActive = upsertSnackbar(
                prevActive,
                record,
                SNACKBAR_MAX_VISIBLE,
            );
            const nextActiveIds = new Set(nextActive.map((item) => item.id));
            const dropped = prevActive.filter(
                (old) => !nextActiveIds.has(old.id),
            );
            const retainedExiting = prev.filter(
                (item) => item.id !== id && exitTimersRef.current.has(item.id),
            );
            const next =
                retainedExiting.length === 0
                    ? nextActive
                    : [
                          ...prev.filter(
                              (item) =>
                                  item.id !== id &&
                                  (exitTimersRef.current.has(item.id) ||
                                      nextActiveIds.has(item.id)),
                          ),
                          record,
                      ];
            itemsRef.current = next;
            setItems(next);
            releaseDropped(dropped);

            clearTimer(id);
            if (durationMs != null && durationMs > 0) {
                timersRef.current.set(
                    id,
                    window.setTimeout(() => dismiss(id), durationMs),
                );
            }

            return id;
        },
        [clearExitTimer, clearTimer, dismiss, releaseDropped],
    );

    useEffect(() => {
        const timers = timersRef.current;
        const exitTimers = exitTimersRef.current;
        const onDismissHandlers = onDismissRef.current;
        return () => {
            for (const timer of timers.values()) {
                clearTimeout(timer);
            }
            for (const timer of exitTimers.values()) {
                clearTimeout(timer);
            }
            timers.clear();
            exitTimers.clear();
            onDismissHandlers.clear();
        };
    }, []);

    const api = useMemo<SnackbarApi>(
        () => ({ show, dismiss }),
        [show, dismiss],
    );

    return (
        <SnackbarContext.Provider value={api}>
            {children}
            {createPortal(
                <div
                    className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-[10000] flex flex-col gap-2 max-w-xs pointer-events-none"
                    data-snackbar-viewport
                >
                    {items.map((item) => {
                        const isItemExiting = exitingIds.has(item.id);
                        return (
                            <div key={item.id} className="pointer-events-auto">
                                <SnackbarItem
                                    message={t(item.messageKey)}
                                    tone={item.tone}
                                    action={item.action}
                                    actionLabel={
                                        item.action
                                            ? t(item.action.textKey)
                                            : undefined
                                    }
                                    dismissLabel={t("CLOSE")}
                                    exiting={isItemExiting}
                                    onAction={
                                        item.action
                                            ? () => {
                                                  if (
                                                      exitTimersRef.current.has(
                                                          item.id,
                                                      )
                                                  ) {
                                                      return;
                                                  }
                                                  item.action?.onClick();
                                                  dismiss(item.id);
                                              }
                                            : undefined
                                    }
                                    onDismiss={() => dismiss(item.id)}
                                />
                            </div>
                        );
                    })}
                </div>,
                document.body,
            )}
        </SnackbarContext.Provider>
    );
}
