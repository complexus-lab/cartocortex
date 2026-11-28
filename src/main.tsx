import { createRoot } from "react-dom/client";
import ErrorBoundary from "./ErrorBoundary";
import Shell from "./Shell";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<ErrorBoundary><Shell /></ErrorBoundary>);
