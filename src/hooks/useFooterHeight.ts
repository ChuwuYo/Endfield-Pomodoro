import { useEffect, useRef, useState } from "react";

export const useFooterHeight = () => {
    const footerRef = useRef<HTMLElement>(null);
    const [footerHeight, setFooterHeight] = useState(0);

    useEffect(() => {
        const footer = footerRef.current;
        if (!footer) return;

        let lastHeight = -1;
        const applyHeight = (height: number) => {
            const rounded = Math.round(height);
            if (rounded === lastHeight) return;
            lastHeight = rounded;
            setFooterHeight(rounded);
            document.documentElement.style.setProperty(
                "--footer-h",
                `${rounded}px`,
            );
        };

        if (typeof ResizeObserver === "undefined") {
            const updateFallback = () => applyHeight(footer.offsetHeight);
            updateFallback();
            window.addEventListener("resize", updateFallback);
            return () => window.removeEventListener("resize", updateFallback);
        }

        const observer = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            const height =
                entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
            applyHeight(height);
        });
        observer.observe(footer, { box: "border-box" });
        return () => observer.disconnect();
    }, []);

    return { footerRef, footerHeight };
};
