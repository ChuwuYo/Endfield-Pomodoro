import React, { useEffect, useRef } from "react";
import { translations } from "../utils/i18n";
import { resolveFallbackLanguage } from "../utils/resolveFallbackLanguage";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";

type ErrorBoundaryProps = {
    children: React.ReactNode;
    fallback?: (reset: () => void) => React.ReactNode;
    retryOnOnline?: boolean;
    onReset?: () => void;
};

type ErrorBoundaryState = {
    error: Error | null;
};

type ErrorFallbackProps = {
    onReload: () => void;
};

export const ErrorFallback: React.FC<ErrorFallbackProps> = ({ onReload }) => {
    const language = resolveFallbackLanguage();
    const t = translations[language];
    const reloadRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        reloadRef.current?.focus();
    }, []);

    return (
        <div
            className="min-h-[100dvh] bg-theme-base text-theme-text flex flex-col items-center justify-center gap-6 px-6 text-center"
            role="alert"
            aria-live="assertive"
        >
            <div className="flex flex-col items-center gap-2 max-w-md">
                <Icon
                    name="ri-error-warning-line"
                    className="icon-ui-display text-theme-primary"
                />
                <h1 className="text-ui-xl font-ui-mono font-bold tracking-ui-wider uppercase">
                    {t.ERROR_BOUNDARY_TITLE}
                </h1>
                <p className="text-ui-sm text-theme-dim font-ui-mono leading-relaxed">
                    {t.ERROR_BOUNDARY_MESSAGE}
                </p>
            </div>
            <Button
                ref={reloadRef}
                type="button"
                variant="primary"
                onClick={onReload}
            >
                {t.ERROR_BOUNDARY_RELOAD}
            </Button>
        </div>
    );
};

export class ErrorBoundary extends React.Component<
    ErrorBoundaryProps,
    ErrorBoundaryState
> {
    state: ErrorBoundaryState = { error: null };

    static getDerivedStateFromError(error: Error): ErrorBoundaryState {
        return { error };
    }

    componentDidMount() {
        window.addEventListener("online", this.handleOnline);
    }

    componentWillUnmount() {
        window.removeEventListener("online", this.handleOnline);
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        console.error("[ErrorBoundary]", error, info.componentStack);
    }

    private handleOnline = () => {
        if (this.state.error && this.props.retryOnOnline) {
            this.handleReset();
        }
    };

    private handleReload = () => {
        window.location.reload();
    };

    private handleReset = () => {
        this.props.onReset?.();
        this.setState({ error: null });
    };

    render() {
        if (this.state.error) {
            if (this.props.fallback) {
                return this.props.fallback(this.handleReset);
            }
            return <ErrorFallback onReload={this.handleReload} />;
        }
        return this.props.children;
    }
}
