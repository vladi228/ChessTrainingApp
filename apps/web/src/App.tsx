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
import { MistakesTab } from './features/training/MistakesTab';
import { OpeningsTab } from './features/training/OpeningsTab';
import { PuzzlesTab } from './features/training/PuzzlesTab';
import { TrainingPage } from './features/training/TrainingPage';
import { TrapPage, TrapsTab } from './features/training/TrapsTab';
import { useAuth } from './lib/auth';
import { StatsPage } from './features/stats/StatsPage';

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
              path="/training"
              element={
                <RequireAuth>
                  <TrainingPage />
                </RequireAuth>
              }
            >
              <Route index element={<Navigate to="openings" replace />} />
              <Route path="openings" element={<OpeningsTab />} />
              <Route path="traps" element={<TrapsTab />} />
              <Route path="traps/:id" element={<TrapPage />} />
              <Route path="puzzles" element={<PuzzlesTab />} />
              <Route path="mistakes" element={<MistakesTab />} />
            </Route>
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
            <Route
              path="/stats"
              element={
                <RequireAuth>
                  <StatsPage />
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
