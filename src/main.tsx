import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./i18n";
// Bundled, so every system draws the same text with real medium and semibold
// weights instead of the nearest installed font, or a synthesized bold.
import "@fontsource-variable/noto-sans/wght.css";
import "./styles/index.css";
import { App } from "./app/App";
import { hideWebviewMenu } from "./utils/webviewMenu";

const root = document.getElementById("root");
if (!root) throw new Error("Root element is missing from index.html");

hideWebviewMenu();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
