import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Runtime health logs for debugging visibility issues
console.log("[app] starting...", { env: import.meta.env.MODE });

window.addEventListener("error", (e) => {
	// eslint-disable-next-line no-console
	console.error("[app] uncaught error:", e.error || e.message || e);
});

window.addEventListener("unhandledrejection", (e) => {
	// eslint-disable-next-line no-console
	console.error("[app] unhandled rejection:", e.reason || e);
});

createRoot(document.getElementById("root")!).render(<App />);
