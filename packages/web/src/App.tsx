import { useAppSettings } from "./lib/appSettings";
import { Link, Route, Routes } from "react-router-dom";
import { AccessGate, AdminOnly, SignOutButton, useViewer } from "./components/AccessGate";
import { Admin } from "./pages/Admin";
import { OfflineBar } from "./components/OfflineBar";
import { Camera } from "./pages/Camera";
import { Checklist } from "./pages/Checklist";
import { EvalDashboard } from "./pages/EvalDashboard";
import { LeaveCheck } from "./pages/LeaveCheck";
import { HomeownerUpload } from "./pages/HomeownerUpload";
import { Ops } from "./pages/Ops";
import { VisitList } from "./pages/VisitList";

/** The frame around every page, and the routes. */
export function App() {
  // Installers and consultants get the visits only. The server refuses the admin pages' data to them as well.
  const isAdmin = useViewer().role === "admin";
  const { companyName } = useAppSettings();
  const NAV_LINK = "rounded-full px-2.5 py-1 text-sm font-medium text-zinc-600 sm:px-3 hover:bg-zinc-100 hover:text-ink";
  return (
    <div className="min-h-dvh">
      <header className="border-b border-zinc-200 bg-paper">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-2.5">
          <Link to="/" className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-ink">
            <img src="/icon.svg" alt="" className="size-6 rounded-md" />
            {/* An admin has three more links, which leave no room for the name on a phone. */}
            <span className={`whitespace-nowrap ${isAdmin ? "hidden sm:inline" : ""}`}>Site Visit Copilot</span>
            <span className="hidden max-w-48 truncate whitespace-nowrap font-normal text-zinc-500 sm:inline">for {companyName || "Reonic"}</span>
          </Link>
          <nav className="flex items-center">
            {isAdmin && (
              <>
                <Link to="/eval" className={NAV_LINK}>
                  Evals
                </Link>
                <Link to="/ops" className={NAV_LINK}>
                  Ops
                </Link>
                <Link to="/admin" className={NAV_LINK}>
                  Admin
                </Link>
              </>
            )}
            <SignOutButton />
          </nav>
        </div>
      </header>
      <OfflineBar />
      <main className="mx-auto max-w-3xl px-4 pt-3">
        <Routes>
          {/* The homeowner's link is its own key, so this page never asks for the access code. */}
          <Route path="/h/:token" element={<HomeownerUpload />} />
          <Route
            path="*"
            element={
              <AccessGate>
                <Routes>
                  <Route path="/" element={<VisitList />} />
                  <Route path="/visits/:visitId" element={<Checklist />} />
                  <Route path="/visits/:visitId/leave" element={<LeaveCheck />} />
                  <Route path="/visits/:visitId/camera/:itemId/:partId" element={<Camera />} />
                  <Route path="/eval" element={<AdminOnly><EvalDashboard /></AdminOnly>} />
                  <Route path="/ops" element={<AdminOnly><Ops /></AdminOnly>} />
                  <Route path="/admin" element={<AdminOnly><Admin /></AdminOnly>} />
                </Routes>
              </AccessGate>
            }
          />
        </Routes>
      </main>
    </div>
  );
}
