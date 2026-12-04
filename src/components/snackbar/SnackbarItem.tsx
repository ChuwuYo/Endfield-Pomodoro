import { Icon, type IconName } from "../ui";
import type { SnackbarAction, SnackbarTone } from "./snackbarTypes";

type SnackbarItemProps = {
    message: string;
    tone: SnackbarTone;
    action?: SnackbarAction;
    actionLabel?: string;
    dismissLabel: string;
    exiting?: boolean;
    onAction?: () => void;
    onDismiss: () => void;
};

const toneIcon: Record<SnackbarTone, IconName> = {
    info: "ri-information-line",
    success: "ri-check-line",
    warning: "ri-alert-line",
    error: "ri-error-warning-line",
};

const toneIconClass: Record<SnackbarTone, string> = {
    info: "text-theme-primary",
    success: "text-theme-success",
    warning: "text-theme-secondary",
    error: "text-theme-error",
};

function snackbarA11y(tone: SnackbarTone): {
    role: "status" | "alert";
} {
    if (tone === "error" || tone === "warning") {
        return { role: "alert" };
    }
    return { role: "status" };
}

export function SnackbarItem({
    message,
    tone,
    action,
    actionLabel,
    dismissLabel,
    exiting,
    onAction,
    onDismiss,
}: SnackbarItemProps) {
    const a11y = snackbarA11y(tone);
    const isExiting = exiting ?? false;

    return (
        <div
            className={`p-3 bg-theme-surface border border-theme-primary shadow-lg ${isExiting ? "animate-snackbar-out" : "animate-snackbar-in"}`}
            aria-atomic="true"
            {...a11y}
        >
            <div className="flex items-start gap-3">
                <Icon
                    name={toneIcon[tone]}
                    className={`icon-ui-lg ${toneIconClass[tone]} flex-shrink-0 mt-0.5`}
                />
                <div className="flex-grow min-w-0 space-y-2">
                    <p className="text-theme-text font-ui-mono text-ui-xs font-bold">
                        {message}
                    </p>
                    {action && actionLabel && onAction && (
                        <button
                            type="button"
                            disabled={isExiting}
                            onClick={onAction}
                            className="text-ui-micro font-ui-mono px-2 py-1 min-h-[24px] text-theme-primary border border-theme-primary/50 hover:border-theme-primary hover:bg-theme-primary/10 transition-colors duration-150 rounded-sm cursor-pointer disabled:pointer-events-none"
                        >
                            {actionLabel}
                        </button>
                    )}
                </div>
                <button
                    type="button"
                    disabled={isExiting}
                    onClick={onDismiss}
                    className="p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center hover:bg-theme-primary/10 rounded transition-colors group flex-shrink-0 cursor-pointer disabled:pointer-events-none"
                    aria-label={dismissLabel}
                    title={dismissLabel}
                >
                    <Icon
                        name="ri-close-line"
                        className="icon-ui-lg text-theme-text/60 group-hover:text-theme-text"
                    />
                </button>
            </div>
        </div>
    );
}
