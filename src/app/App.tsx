import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { getCurrentUser } from "../services/derived";
import { roleHomePath } from "./modules";
import { UiProvider } from "./ui-context";
import { ToastProvider } from "../components/feedback/Toast";
import { useDemoState } from "../services/store";

const AuthPage = lazy(() => import("../features/auth/AuthPage"));
const CollectionPointsPage = lazy(() => import("../features/collection-points/CollectionPointsPage"));
const AreaManagementPage = lazy(() => import("../features/areas/AreaManagementPage"));
const TruckManagementPage = lazy(() => import("../features/trucks/TruckManagementPage"));
const DriverManagementPage = lazy(() => import("../features/drivers/DriverManagementPage"));
const CitizenReportingPage = lazy(() => import("../features/citizen-reporting/CitizenReportingPage"));
const LeaderboardPage = lazy(() => import("../features/leaderboard/LeaderboardPage"));
const ReportVerificationPage = lazy(() => import("../features/report-verification/ReportVerificationPage"));
const CollectionMonitoringPage = lazy(() => import("../features/collection-monitoring/CollectionMonitoringPage"));
const TaskAssignmentPage = lazy(() => import("../features/task-assignment/TaskAssignmentPage"));
const RouteOptimizationPage = lazy(() => import("../features/route-optimization/RouteOptimizationPage"));
const AiPrioritizationPage = lazy(() => import("../features/ai-prioritization/AiPrioritizationPage"));

function RouteFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600 motion-reduce:animate-none" />
        <p className="text-xs font-semibold text-slate-500">Loading demo screen…</p>
      </div>
    </div>
  );
}

function RootRedirect() {
  const state = useDemoState();
  const user = getCurrentUser(state);
  if (!user) return <Navigate to="/auth" replace />;
  return <Navigate to={roleHomePath(user.role)} replace />;
}

function ProtectedShell() {
  const state = useDemoState();
  const user = getCurrentUser(state);
  if (!user) return <Navigate to="/auth" replace />;
  return <AppShell />;
}

function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="card w-full max-w-md p-8 text-center">
        <p className="eyebrow">404</p>
        <h1 className="mt-2 text-2xl font-extrabold">Screen not found</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          This address is not one of the 12 approved module screens. Use the navigation to open a module.
        </p>
        <a
          href="/"
          className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-brand-600 px-4 text-[13px] font-semibold text-white transition hover:bg-brand-700"
        >
          Go to workspace
        </a>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <UiProvider>
        <ToastProvider>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/auth" element={<AuthPage />} />
              <Route element={<ProtectedShell />}>
                <Route path="/collection-points" element={<CollectionPointsPage />} />
                <Route path="/areas" element={<AreaManagementPage />} />
                <Route path="/trucks" element={<TruckManagementPage />} />
                <Route path="/drivers" element={<DriverManagementPage />} />
                <Route path="/citizen-reporting" element={<CitizenReportingPage />} />
                <Route path="/leaderboard" element={<LeaderboardPage />} />
                <Route path="/report-verification" element={<ReportVerificationPage />} />
                <Route path="/collection-monitoring" element={<CollectionMonitoringPage />} />
                <Route path="/task-assignment" element={<TaskAssignmentPage />} />
                <Route path="/route-optimization" element={<RouteOptimizationPage />} />
                <Route path="/ai-prioritization" element={<AiPrioritizationPage />} />
              </Route>
              <Route path="/" element={<RootRedirect />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </ToastProvider>
      </UiProvider>
    </BrowserRouter>
  );
}
