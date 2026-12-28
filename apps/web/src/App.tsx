import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Header } from './components/Header';
import { RequireAuth } from './components/RequireAuth';
import { SettingsPage } from './features/account/SettingsPage';
import { AdminPage } from './features/admin/AdminPage';
import { AnalysisPage } from './features/analysis/AnalysisPage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { BoardReviewPage } from './features/games/BoardReviewPage';
import { GameReviewPage } from './features/games/GameReviewPage';
import { GamesPage } from './features/games/GamesPage';
import { useAuth } from './lib/auth';

export function App() {
  useEffect(() => {
    void useAuth.getState().load();
  }, []);

  return (
    <BrowserRouter>
      <div className="min-h-screen">
        <Header />
        <main>
          <Routes>
            <Route path="/" element={<AnalysisPage />} />
            <Route path="/review" element={<BoardReviewPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route
              path="/games"
              element={
                <RequireAuth>
                  <GamesPage />
                </RequireAuth>
              }
            />
            <Route
              path="/games/:id"
              element={
                <RequireAuth>
                  <GameReviewPage />
                </RequireAuth>
              }
            />
            <Route
              path="/settings"
              element={
                <RequireAuth>
                  <SettingsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireAuth admin>
                  <AdminPage />
                </RequireAuth>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
