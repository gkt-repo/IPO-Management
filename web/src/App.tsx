import { Loader2 } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { useAuth } from './context/AuthContext';
import { DashboardPage } from './pages/DashboardPage';
import { DataToolsPage, DataToolsRestricted } from './pages/DataToolsPage';
import { IpoDetailPage } from './pages/IpoDetailPage';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PanSettingsPage } from './pages/PanSettingsPage';
import { RegisterPage } from './pages/RegisterPage';

function LoadingGate() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
      <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" />
    </div>
  );
}

function ProtectedShell({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated } = useAuth();
  if (isLoading) return <LoadingGate />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <AppLayout>{children}</AppLayout>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated } = useAuth();
  if (isLoading) return <LoadingGate />;
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function DataToolsRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.canAccessDataTools !== true) return <DataToolsRestricted />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnlyRoute>
            <RegisterPage />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/dashboard"
        element={
          <ProtectedShell>
            <DashboardPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/ipo/:id"
        element={
          <ProtectedShell>
            <IpoDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/pan-settings"
        element={
          <ProtectedShell>
            <PanSettingsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/notifications"
        element={
          <ProtectedShell>
            <NotificationsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/data"
        element={
          <ProtectedShell>
            <DataToolsRoute>
              <DataToolsPage />
            </DataToolsRoute>
          </ProtectedShell>
        }
      />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
