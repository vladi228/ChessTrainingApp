import { Header } from './components/Header';
import { AnalysisPage } from './features/analysis/AnalysisPage';

export function App() {
  return (
    <div className="min-h-screen">
      <Header />
      <main>
        <AnalysisPage />
      </main>
    </div>
  );
}
