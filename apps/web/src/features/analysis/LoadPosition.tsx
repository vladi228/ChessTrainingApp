import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isValidFen } from '../../lib/chess';
import { useGame } from './gameStore';

export function LoadPosition({ fen }: { fen: string }) {
  const { t } = useTranslation();
  const { loadFen, loadPgn } = useGame();
  const [text, setText] = useState('');
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = () => {
    const value = text.trim();
    if (!value) return;
    const ok = !value.includes('\n') && isValidFen(value) ? loadFen(value) : loadPgn(value);
    setError(!ok);
    if (ok) setText('');
  };

  const copy = async () => {
    await navigator.clipboard.writeText(fen);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <details className="rounded-lg bg-neutral-800">
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold select-none">{t('load.title')}</summary>
      <div className="grid gap-2 border-t border-neutral-700 px-3 py-3 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-neutral-400">{t('load.fen')}</span>
          <input readOnly value={fen} className="min-w-0 flex-1 rounded bg-neutral-900 px-2 py-1 font-mono text-xs" />
          <button type="button" onClick={copy} className="rounded bg-neutral-700 px-2 py-1 hover:bg-neutral-600">
            {copied ? t('load.copied') : t('load.copy')}
          </button>
        </div>
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(false);
          }}
          placeholder={t('load.placeholder')}
          rows={4}
          className="rounded bg-neutral-900 px-2 py-1.5 font-mono text-xs"
        />
        {error && <p className="text-xs text-red-400">{t('load.invalid')}</p>}
        <button type="button" onClick={load} className="justify-self-end rounded bg-emerald-700 px-3 py-1.5 font-semibold hover:bg-emerald-600">
          {t('load.button')}
        </button>
      </div>
    </details>
  );
}
