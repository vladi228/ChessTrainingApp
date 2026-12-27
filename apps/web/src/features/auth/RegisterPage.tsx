import { PASSWORD_MIN, USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN } from '@chess/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Alert, Button, Card, Field } from '../../components/ui';
import { errorCode } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function RegisterPage() {
  const { t } = useTranslation();
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [code, setCode] = useState(params.get('code') ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = username.trim().toLowerCase();
    if (name.length < USERNAME_MIN || name.length > USERNAME_MAX || !USERNAME_PATTERN.test(name)) {
      return setError(t('auth.usernameHint', { min: USERNAME_MIN, max: USERNAME_MAX }));
    }
    if (password.length < PASSWORD_MIN) return setError(t('auth.passwordHint', { min: PASSWORD_MIN }));
    if (password !== confirm) return setError(t('auth.passwordsDiffer'));

    setBusy(true);
    setError(null);
    try {
      await register(code, name, password);
      navigate('/settings', { replace: true });
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-sm p-4 pt-12">
      <Card title={t('auth.registerTitle')}>
        <form onSubmit={submit} className="grid gap-4">
          <p className="text-sm text-neutral-400">{t('auth.inviteOnly')}</p>
          <Field
            label={t('auth.inviteCode')}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="XXXX-XXXX-XXXX"
            className="rounded bg-neutral-900 px-3 py-2 font-mono uppercase outline-none ring-emerald-600 focus:ring-2"
            autoFocus={!code}
            required
          />
          <Field
            label={t('auth.username')}
            hint={t('auth.usernameHint', { min: USERNAME_MIN, max: USERNAME_MAX })}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus={!!code}
            required
          />
          <Field
            label={t('auth.password')}
            hint={t('auth.passwordHint', { min: PASSWORD_MIN })}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
          <Field
            label={t('auth.passwordConfirm')}
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
          {error && <Alert kind="error">{error}</Alert>}
          <Button type="submit" disabled={busy}>
            {t('auth.register')}
          </Button>
          <p className="text-center text-xs text-neutral-400">
            {t('auth.haveAccount')}{' '}
            <Link to="/login" className="text-emerald-400 hover:underline">
              {t('auth.login')}
            </Link>
          </p>
        </form>
      </Card>
    </div>
  );
}
