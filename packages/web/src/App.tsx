import { Link, Route, Routes } from "react-router-dom";
import { AccessGate, SignOutButton } from "./components/AccessGate";
import { LiveCoachMark } from "./live/LiveCoach";
import { LiveCoachProvider } from "./live/LiveCoachProvider";
import { Camera } from "./pages/Camera";
import { Checklist } from "./pages/Checklist";
import { EvalDashboard } from "./pages/EvalDashboard";
import { LeaveCheck } from "./pages/LeaveCheck";
import { HomeownerUpload } from "./pages/HomeownerUpload";
import { Ops } from "./pages/Ops";
import { VisitList } from "./pages/VisitList";

/** The frame around every page, and the routes. */
export function App() {
  return (
    <LiveCoachProvider>
      <div className="min-h-dvh">
        <header className="border-b border-zinc-200 bg-paper">
          <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-2.5">
            <Link to="/" className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-ink">
              <img src="/icon.svg" alt="" className="size-6 rounded-md" />
              <span className="whitespace-nowrap">Site Visit Copilot</span>
              <span className="hidden whitespace-nowrap font-normal text-zinc-500 sm:inline">for Reonic</span>
            </Link>
            <nav className="flex items-center">
              <LiveCoachMark />
              <Link to="/eval" className="rounded-full px-2.5 py-1 text-sm font-medium text-zinc-600 sm:px-3 hover:bg-zinc-100 hover:text-ink">
                Evals
              </Link>
              <Link to="/ops" className="rounded-full px-2.5 py-1 text-sm font-medium text-zinc-600 sm:px-3 hover:bg-zinc-100 hover:text-ink">
                Ops
              </Link>
              <SignOutButton />
            </nav>
          </div>
        </header>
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
                    <Route path="/eval" element={<EvalDashboard />} />
                    <Route path="/ops" element={<Ops />} />
                  </Routes>
                </AccessGate>
              }
            />
          </Routes>
        </main>
      </div>
    </LiveCoachProvider>
  );
}
