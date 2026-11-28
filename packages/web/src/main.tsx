import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { LiveCoachProvider } from "./live/LiveCoachProvider";
import "./index.css";
import { startOutbox } from "./offline/outbox";

startOutbox();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      {/* Above the pages, so a live recording goes on while the consultant moves between them. */}
      <LiveCoachProvider>
        <App />
      </LiveCoachProvider>
    </BrowserRouter>
  </StrictMode>,
);
