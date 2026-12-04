const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export const subscribePointerFrame = (
    onFrame: (x: number, y: number) => void,
    onLeave?: () => void,
): (() => void) => {
    let x = 0;
    let y = 0;
    let rafId = 0;
    const motionQuery =
        typeof window.matchMedia === "function"
            ? window.matchMedia(REDUCED_MOTION_QUERY)
            : null;

    const flush = () => {
        rafId = 0;
        if (motionQuery?.matches) return;
        onFrame(x, y);
    };

    const handleMouseMove = (e: MouseEvent) => {
        if (motionQuery?.matches) return;
        x = e.clientX;
        y = e.clientY;
        if (rafId === 0) rafId = requestAnimationFrame(flush);
    };

    const handleMouseLeave = () => {
        if (rafId !== 0) cancelAnimationFrame(rafId);
        rafId = 0;
        onLeave?.();
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
        if (e.matches) handleMouseLeave();
    };

    const root = document.documentElement;
    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    root.addEventListener("mouseleave", handleMouseLeave);
    motionQuery?.addEventListener("change", handleMotionChange);
    return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        root.removeEventListener("mouseleave", handleMouseLeave);
        motionQuery?.removeEventListener("change", handleMotionChange);
        if (rafId !== 0) cancelAnimationFrame(rafId);
        rafId = 0;
    };
};
