import { Link, Route, Routes } from "react-router-dom";
import { Camera } from "./pages/Camera";
import { Checklist } from "./pages/Checklist";
import { EvalDashboard } from "./pages/EvalDashboard";
import { HomeownerUpload } from "./pages/HomeownerUpload";
import { VisitList } from "./pages/VisitList";

/** Routes. Each page is a stub that its module's thread fills in. */
export function App() {
  return (
    <div className="mx-auto min-h-dvh max-w-3xl">
      <header className="flex items-center justify-between bg-slate-900 px-4 py-3 text-slate-50">
        <Link to="/" className="font-semibold">
          Site Visit Copilot
        </Link>
        <Link to="/eval" className="text-sm text-slate-300">
          Evals
        </Link>
      </header>
      <main className="p-4">
        <Routes>
          <Route path="/" element={<VisitList />} />
          <Route path="/visits/:visitId" element={<Checklist />} />
          <Route path="/visits/:visitId/camera/:itemId/:partId" element={<Camera />} />
          <Route path="/h/:token" element={<HomeownerUpload />} />
          <Route path="/eval" element={<EvalDashboard />} />
        </Routes>
      </main>
    </div>
  );
}
