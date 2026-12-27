import { useTranslation } from 'react-i18next';
import { LANGUAGES } from '../i18n';

export function Header() {
  const { t, i18n } = useTranslation();
  return (
    <header className="flex items-center gap-6 border-b border-neutral-800 bg-neutral-950 px-4 py-3">
      <span className="text-lg font-bold">♞ {t('app.title')}</span>
      <nav className="flex gap-4 text-sm">
        <span className="font-semibold text-emerald-400">{t('app.nav.analysis')}</span>
      </nav>
      <span className="ml-auto text-xs text-neutral-500" title="Build">
        {import.meta.env.VITE_APP_VERSION ?? 'dev'}
      </span>
      <div className="flex overflow-hidden rounded border border-neutral-700 text-xs">
        {LANGUAGES.map((l) => (
          <button
            key={l.code}
            type="button"
            onClick={() => void i18n.changeLanguage(l.code)}
            className={`px-2 py-1 ${i18n.resolvedLanguage === l.code ? 'bg-neutral-700 font-semibold' : 'hover:bg-neutral-800'}`}
          >
            {l.label}
          </button>
        ))}
      </div>
    </header>
  );
}
