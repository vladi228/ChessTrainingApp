import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';

const TABS = ['openings', 'traps', 'puzzles', 'mistakes'] as const;

/** Training: opening drills, traps, puzzles by opening and the user's own mistakes. */
export function TrainingPage() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-4 p-4">
      <nav className="flex gap-1 border-b border-neutral-800">
        {TABS.map((tab) => (
          <NavLink
            key={tab}
            to={tab}
            className={({ isActive }) =>
              `-mb-px border-b-2 px-3 py-2 text-sm ${isActive ? 'border-emerald-500 font-semibold text-white' : 'border-transparent text-neutral-400 hover:text-white'}`
            }
          >
            {t(`training.tabs.${tab}`)}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
