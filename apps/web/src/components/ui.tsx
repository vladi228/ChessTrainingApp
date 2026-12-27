import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

export function Card({ title, children, className = '' }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg bg-neutral-800 ${className}`}>
      {title && <h2 className="border-b border-neutral-700 px-4 py-3 font-semibold">{title}</h2>}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-neutral-300">{label}</span>
      <input
        className="rounded bg-neutral-900 px-3 py-2 text-neutral-100 outline-none ring-emerald-600 focus:ring-2 disabled:opacity-60"
        {...props}
      />
      {hint && <span className="text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }) {
  const styles = {
    primary: 'bg-emerald-700 hover:bg-emerald-600 font-semibold',
    secondary: 'bg-neutral-700 hover:bg-neutral-600',
    danger: 'bg-red-900/70 hover:bg-red-800',
  }[variant];
  return <button type="button" className={`rounded px-3 py-2 text-sm disabled:opacity-50 ${styles} ${className}`} {...props} />;
}

export function Alert({ kind, children }: { kind: 'error' | 'success'; children: ReactNode }) {
  const styles = kind === 'error' ? 'bg-red-950 text-red-300 border-red-900' : 'bg-emerald-950 text-emerald-300 border-emerald-900';
  return <p className={`rounded border px-3 py-2 text-sm ${styles}`}>{children}</p>;
}
