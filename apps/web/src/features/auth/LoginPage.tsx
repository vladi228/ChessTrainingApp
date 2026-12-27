import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Alert, Button, Card, Field } from '../../components/ui';
import { errorCode } from '../../lib/api';
import { useAuth } from '../../lib/auth';

/** Only allow redirects within our own site. */
export const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/');

export function LoginPage() {
  const { t } = useTranslation();
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={safeNext(params.get('next'))} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username, password);
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-sm p-4 pt-12">
      <Card title={t('auth.loginTitle')}>
        <form onSubmit={submit} className="grid gap-4">
          <Field label={t('auth.username')} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required />
          <Field
            label={t('auth.password')}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
          {error && <Alert kind="error">{error}</Alert>}
          <Button type="submit" disabled={busy}>
            {t('auth.login')}
          </Button>
          <p className="text-center text-xs text-neutral-400">
            {t('auth.noAccount')}{' '}
            <Link to="/register" className="text-emerald-400 hover:underline">
              {t('auth.haveInvite')}
            </Link>
          </p>
        </form>
      </Card>
    </div>
  );
}
