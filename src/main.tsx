import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { loadCjkFontCss } from "./utils/cjkFont";
import {
    resolveFallbackLanguage,
    syncDocumentLanguageBeforeApp,
} from "./utils/resolveFallbackLanguage";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "@fontsource/rajdhani/latin-500.css";
import "@fontsource/rajdhani/latin-600.css";
import "@fontsource/rajdhani/latin-700.css";
import "./index.css";

syncDocumentLanguageBeforeApp();

const mountApp = () => {
    ReactDOM.createRoot(document.getElementById("root")!).render(
        <React.StrictMode>
            <ErrorBoundary>
                <App />
            </ErrorBoundary>
        </React.StrictMode>,
    );
};

loadCjkFontCss(resolveFallbackLanguage()).then(mountApp, mountApp);
