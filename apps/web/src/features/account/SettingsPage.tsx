import { CHESSCOM_USERNAME_PATTERN, PASSWORD_MIN } from '@chess/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, Field } from '../../components/ui';
import { api, errorCode } from '../../lib/api';
import { useAuth } from '../../lib/auth';

type Status = { kind: 'error' | 'success'; text: string } | null;

function ProfileCard() {
  const { t } = useTranslation();
  const { user, update } = useAuth();
  const [chesscom, setChesscom] = useState(user?.chesscomUsername ?? '');
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = chesscom.trim();
    if (value && !CHESSCOM_USERNAME_PATTERN.test(value)) return setStatus({ kind: 'error', text: t('account.chesscomInvalid') });
    setBusy(true);
    try {
      await update({ chesscomUsername: value });
      setStatus({ kind: 'success', text: t('account.saved') });
    } catch (err) {
      setStatus({ kind: 'error', text: t(`errors.${errorCode(err)}`) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('account.profile')}>
      <form onSubmit={save} className="grid gap-4">
        <Field label={t('auth.username')} value={user?.username ?? ''} disabled />
        <Field
          label={t('account.chesscom')}
          hint={t('account.chesscomHint')}
          value={chesscom}
          onChange={(e) => {
            setChesscom(e.target.value);
            setStatus(null);
          }}
          placeholder="e.g. Hikaru"
        />
        {status && <Alert kind={status.kind}>{status.text}</Alert>}
        <Button type="submit" disabled={busy} className="justify-self-start">
          {t('account.save')}
        </Button>
      </form>
    </Card>
  );
}

function PasswordCard() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < PASSWORD_MIN) return setStatus({ kind: 'error', text: t('auth.passwordHint', { min: PASSWORD_MIN }) });
    if (next !== confirm) return setStatus({ kind: 'error', text: t('auth.passwordsDiffer') });
    setBusy(true);
    try {
      await api('/me/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      setCurrent('');
      setNext('');
      setConfirm('');
      setStatus({ kind: 'success', text: t('account.passwordChanged') });
    } catch (err) {
      setStatus({ kind: 'error', text: t(`errors.${errorCode(err)}`) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('account.changePassword')}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label={t('account.currentPassword')} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        <Field
          label={t('account.newPassword')}
          hint={t('auth.passwordHint', { min: PASSWORD_MIN })}
          type="password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
          required
        />
        <Field label={t('auth.passwordConfirm')} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        {status && <Alert kind={status.kind}>{status.text}</Alert>}
        <Button type="submit" disabled={busy} className="justify-self-start">
          {t('account.changePassword')}
        </Button>
      </form>
    </Card>
  );
}

export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto grid max-w-xl gap-4 p-4">
      <h1 className="text-xl font-bold">{t('account.title')}</h1>
      <ProfileCard />
      <PasswordCard />
    </div>
  );
}
