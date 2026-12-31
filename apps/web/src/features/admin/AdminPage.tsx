import type { AdminUser, Invite } from '@chess/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, Field } from '../../components/ui';
import { api, errorCode } from '../../lib/api';

function useDate() {
  const { i18n } = useTranslation();
  return (iso: string) => new Date(iso).toLocaleDateString(i18n.resolvedLanguage, { day: 'numeric', month: 'short', year: 'numeric' });
}

function InviteRow({ invite, onDelete }: { invite: Invite; onDelete: () => void }) {
  const { t } = useTranslation();
  const date = useDate();
  const [copied, setCopied] = useState(false);
  const expired = !invite.usedAt && new Date(invite.expiresAt) < new Date();
  const link = `${location.origin}/register?code=${invite.code}`;

  const copy = async () => {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  let status: string;
  if (invite.usedAt) status = t('admin.usedBy', { user: invite.usedBy ?? '?', date: date(invite.usedAt) });
  else if (expired) status = t('admin.expired');
  else status = t('admin.validUntil', { date: date(invite.expiresAt) });

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
      <code className={`font-mono ${invite.usedAt || expired ? 'text-neutral-500 line-through' : 'text-neutral-100'}`}>{invite.code}</code>
      {invite.makesAdmin && <span className="rounded bg-amber-900/60 px-1.5 text-xs text-amber-300">admin</span>}
      <span className="text-neutral-400">{invite.note}</span>
      <span className="ml-auto text-xs text-neutral-500">{status}</span>
      {!invite.usedAt && (
        <span className="flex gap-2">
          {!expired && (
            <Button variant="secondary" className="px-2 py-1 text-xs" onClick={copy}>
              {copied ? t('load.copied') : t('admin.copyLink')}
            </Button>
          )}
          <Button variant="danger" className="px-2 py-1 text-xs" onClick={onDelete}>
            {t('admin.delete')}
          </Button>
        </span>
      )}
    </li>
  );
}

export function AdminPage() {
  const { t } = useTranslation();
  const date = useDate();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [note, setNote] = useState('');
  const [makesAdmin, setMakesAdmin] = useState(false);
  const [days, setDays] = useState(7);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [i, u] = await Promise.all([
        api<{ invites: Invite[] }>('/admin/invites'),
        api<{ users: AdminUser[] }>('/admin/users'),
      ]);
      setInvites(i.invites);
      setUsers(u.users);
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    }
  }, [t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api('/admin/invites', { method: 'POST', body: { note: note || undefined, makesAdmin, days } });
      setNote('');
      setMakesAdmin(false);
      await reload();
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/admin/invites/${id}`, { method: 'DELETE' });
      await reload();
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    }
  };

  const setServerReview = async (id: string, on: boolean) => {
    setError(null);
    try {
      const { user } = await api<{ user: AdminUser }>(`/admin/users/${id}`, { method: 'PATCH', body: { serverReview: on } });
      setUsers((list) => list.map((u) => (u.id === id ? user : u)));
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    }
  };

  return (
    <div className="mx-auto grid max-w-3xl gap-4 p-4">
      <h1 className="text-xl font-bold">{t('admin.title')}</h1>
      {error && <Alert kind="error">{error}</Alert>}

      <Card title={t('admin.invites')}>
        <form onSubmit={create} className="mb-4 flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <Field label={t('admin.note')} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('admin.notePlaceholder')} maxLength={200} />
          </div>
          <label className="grid gap-1 text-sm">
            <span className="text-neutral-300">{t('admin.validFor')}</span>
            <select className="rounded bg-neutral-900 px-3 py-2" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[1, 7, 30].map((d) => (
                <option key={d} value={d}>
                  {t('admin.days', { count: d })}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" checked={makesAdmin} onChange={(e) => setMakesAdmin(e.target.checked)} />
            {t('admin.makesAdmin')}
          </label>
          <Button type="submit">{t('admin.create')}</Button>
        </form>
        {invites.length === 0 ? (
          <p className="text-sm text-neutral-400">{t('admin.noInvites')}</p>
        ) : (
          <ul className="divide-y divide-neutral-700">
            {invites.map((i) => (
              <InviteRow key={i.id} invite={i} onDelete={() => void remove(i.id)} />
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('admin.users')}>
        <p className="mb-2 text-xs text-neutral-400">{t('admin.serverReviewHint')}</p>
        <ul className="divide-y divide-neutral-700 text-sm">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-x-4 py-2">
              <span className="font-semibold">{u.username}</span>
              {u.isAdmin && <span className="rounded bg-amber-900/60 px-1.5 text-xs text-amber-300">admin</span>}
              {u.chesscomUsername && <span className="text-neutral-400">chess.com: {u.chesscomUsername}</span>}
              <span className="ml-auto text-xs text-neutral-500">{t('admin.since', { date: date(u.createdAt) })}</span>
              <label className="flex w-full items-center gap-2 pt-1 text-xs text-neutral-300" title={t('admin.serverReviewHint')}>
                <input type="checkbox" checked={u.serverReview} onChange={(e) => void setServerReview(u.id, e.target.checked)} />
                {t('admin.serverReview')}
              </label>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
