import { flushSync } from "react-dom";

export type ViewTransitionKind = "theme" | "view";

type ViewTransitionLike = {
    ready?: Promise<void>;
    finished: Promise<void>;
};
type DocumentWithViewTransition = Document & {
    startViewTransition?: (update: () => void) => ViewTransitionLike;
};

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const prefersReducedMotion = (): boolean =>
    typeof window.matchMedia === "function" &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches;

export const suppressTransitions = (): (() => void) => {
    const style = document.createElement("style");
    style.textContent =
        "*,*::before,*::after{-webkit-transition:none!important;transition:none!important}";
    document.head.appendChild(style);
    return () => {
        void window.getComputedStyle(document.body).opacity;
        window.setTimeout(() => style.remove(), 1);
    };
};

let activeToken = 0;

export const runViewTransition = (
    update: () => void,
    kind: ViewTransitionKind,
): void => {
    if (prefersReducedMotion()) {
        update();
        return;
    }

    const doc = document as DocumentWithViewTransition;
    if (typeof doc.startViewTransition !== "function") {
        update();
        return;
    }

    const root = document.documentElement;
    const token = ++activeToken;
    root.dataset.vt = kind;
    const restore = kind === "theme" ? suppressTransitions() : null;
    let restored = false;
    const restoreOnce = () => {
        if (restored) return;
        restored = true;
        restore?.();
    };
    const cleanup = () => {
        restoreOnce();
        if (token === activeToken) delete root.dataset.vt;
    };

    try {
        const transition = doc.startViewTransition(() => {
            flushSync(update);
        });
        transition.ready?.then(restoreOnce, restoreOnce);
        transition.finished.then(cleanup, cleanup);
    } catch {
        cleanup();
        update();
    }
};
