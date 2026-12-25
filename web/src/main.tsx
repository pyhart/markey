import "./style.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { Tooltip } from "radix-ui";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { Toaster } from "sonner";
import { App } from "./app.tsx";
import { qc } from "./lib.ts";
import { AskProvider } from "./ui.tsx";

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={qc}><Tooltip.Provider delayDuration={350}><BrowserRouter><AskProvider><App /></AskProvider></BrowserRouter></Tooltip.Provider><Toaster position="bottom-right" theme={document.documentElement.classList.contains("dark") ? "dark" : "light"} toastOptions={{ style: { fontFamily: "inherit", background: "var(--surface)", color: "var(--ink)", borderColor: "var(--line)" } }} /></QueryClientProvider>,
);
