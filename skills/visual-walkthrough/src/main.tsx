import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource-variable/geist-mono";
import "@xyflow/react/dist/style.css";
import "./styles.css";

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
