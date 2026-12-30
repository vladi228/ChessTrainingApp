import type { Language } from '@chess/shared';
import { Link, NavLink, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LANGUAGES } from '../i18n';
import { useAuth } from '../lib/auth';

const navClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? 'font-semibold text-emerald-400' : 'text-neutral-300 hover:text-white';

export function Header() {
  const { t, i18n } = useTranslation();
  const { user, status, logout, update } = useAuth();
  const navigate = useNavigate();

  const setLanguage = (code: Language) => {
    void i18n.changeLanguage(code);
    if (user && user.language !== code) void update({ language: code }).catch(() => {});
  };

  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-neutral-800 bg-neutral-950 px-4 py-3">
      <Link to="/" className="text-lg font-bold">
        ♞ {t('app.title')}
      </Link>
      <nav className="flex gap-4 text-sm">
        <NavLink to="/" end className={navClass}>
          {t('app.nav.analysis')}
        </NavLink>
        {user && (
          <NavLink to="/games" className={navClass}>
            {t('app.nav.games')}
          </NavLink>
        )}
        {user && (
          <NavLink to="/stats" className={navClass}>
            {t('app.nav.stats')}
          </NavLink>
        )}
        {user && (
          <NavLink to="/training" className={navClass}>
            {t('app.nav.training')}
          </NavLink>
        )}
        {user && (
          <NavLink to="/settings" className={navClass}>
            {t('app.nav.settings')}
          </NavLink>
        )}
        {user?.isAdmin && (
          <NavLink to="/admin" className={navClass}>
            {t('app.nav.admin')}
          </NavLink>
        )}
      </nav>

      <div className="ml-auto flex items-center gap-4 text-sm">
        <span className="text-xs text-neutral-500" title="Build">
          {import.meta.env.VITE_APP_VERSION ?? 'dev'}
        </span>
        <div className="flex overflow-hidden rounded border border-neutral-700 text-xs">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => setLanguage(l.code)}
              className={`px-2 py-1 ${i18n.resolvedLanguage === l.code ? 'bg-neutral-700 font-semibold' : 'hover:bg-neutral-800'}`}
            >
              {l.label}
            </button>
          ))}
        </div>
        {status === 'ready' &&
          (user ? (
            <span className="flex items-center gap-3">
              <span className="text-neutral-300">{user.username}</span>
              <button
                type="button"
                className="text-neutral-400 hover:text-white"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
              >
                {t('auth.logout')}
              </button>
            </span>
          ) : (
            <NavLink to="/login" className={navClass}>
              {t('auth.login')}
            </NavLink>
          ))}
      </div>
    </header>
  );
}
