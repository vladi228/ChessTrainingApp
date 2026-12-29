import { useTranslation } from 'react-i18next';
import { canUseFlavor, type EngineFlavor, needsIsolation } from '../../engine/engine';
import { MAX_THREADS, useSettings } from '../../lib/settings';

const FLAVORS: EngineFlavor[] = ['full', 'full-single', 'lite'];
const HASH_SIZES = [16, 32, 64, 128, 256, 512, 1024];

export function EngineSettings() {
  const { t } = useTranslation();
  const s = useSettings();
  const threadsEnabled = needsIsolation(s.flavor) && canUseFlavor(s.flavor);

  return (
    <details className="rounded-lg bg-neutral-800">
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold select-none">{t('settings.title')}</summary>
      <div className="grid gap-3 border-t border-neutral-700 px-3 py-3 text-sm">
        <label className="grid min-w-0 gap-1">
          <span className="text-neutral-400">{t('settings.flavor')}</span>
          <select
            className="w-full min-w-0 rounded bg-neutral-700 px-2 py-1.5"
            value={s.flavor}
            onChange={(e) => s.update({ flavor: e.target.value as EngineFlavor })}
          >
            {FLAVORS.map((f) => (
              <option key={f} value={f}>
                {t(`settings.flavors.${f}`)}
              </option>
            ))}
          </select>
        </label>

        <label className={`grid gap-1 ${threadsEnabled ? '' : 'opacity-50'}`}>
          <span className="flex justify-between text-neutral-400">
            {t('settings.threads')} <span className="text-neutral-100">{threadsEnabled ? s.threads : 1}</span>
          </span>
          <input
            type="range"
            min={1}
            max={MAX_THREADS}
            value={s.threads}
            disabled={!threadsEnabled}
            onChange={(e) => s.update({ threads: Number(e.target.value) })}
          />
        </label>

        <label className="grid min-w-0 gap-1">
          <span className="text-neutral-400">{t('settings.hash')}</span>
          <select
            className="w-full min-w-0 rounded bg-neutral-700 px-2 py-1.5"
            value={s.hashMb}
            onChange={(e) => s.update({ hashMb: Number(e.target.value) })}
          >
            {HASH_SIZES.map((mb) => (
              <option key={mb} value={mb}>
                {mb} MB
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="grid min-w-0 gap-1">
            <span className="flex justify-between text-neutral-400">
              {t('settings.lines')} <span className="text-neutral-100">{s.multiPv}</span>
            </span>
            <input type="range" min={1} max={5} value={s.multiPv} onChange={(e) => s.update({ multiPv: Number(e.target.value) })} />
          </label>
          <label className="grid min-w-0 gap-1">
            <span className="flex justify-between text-neutral-400">
              {t('settings.depth')} <span className="text-neutral-100">{s.depth}</span>
            </span>
            <input type="range" min={10} max={60} value={s.depth} onChange={(e) => s.update({ depth: Number(e.target.value) })} />
          </label>
        </div>

        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.showArrows} onChange={(e) => s.update({ showArrows: e.target.checked })} />
          {t('settings.arrows')}
        </label>

        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={s.serverEngines} onChange={(e) => s.update({ serverEngines: e.target.checked })} />
          <span>
            {t('settings.serverEngines')}
            <span className="block text-xs text-neutral-400">{t('settings.serverEnginesHint')}</span>
          </span>
        </label>
      </div>
    </details>
  );
}
