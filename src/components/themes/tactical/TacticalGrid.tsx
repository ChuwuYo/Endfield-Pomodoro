import {
    TACTICAL_CONTOUR_INDEX,
    TACTICAL_CONTOUR_NORMAL,
} from "./tacticalContours";

export const TacticalGrid = () => (
    <>
        <div className="tactical-dot-grid absolute inset-0"></div>
        <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
        >
            <path
                className="tactical-contours tactical-contours--line"
                d={TACTICAL_CONTOUR_NORMAL}
            />
            <path
                className="tactical-contours tactical-contours--index"
                d={TACTICAL_CONTOUR_INDEX}
            />
        </svg>
        <div className="tactical-contour-veil absolute inset-0 pointer-events-none"></div>
    </>
);
