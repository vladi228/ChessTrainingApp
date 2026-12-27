import { type Language, LANGUAGES, type PublicUser } from '@chess/shared';
import { create } from 'zustand';
import i18n from '../i18n';
import { api } from './api';

interface AuthStore {
  user: PublicUser | null;
  status: 'loading' | 'ready';
  load: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  register: (code: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  update: (patch: { chesscomUsername?: string; language?: Language }) => Promise<void>;
}

type UserResponse = { user: PublicUser | null };

/** The account's language wins over the browser's once logged in. */
function applyUser(user: PublicUser | null) {
  if (user && i18n.resolvedLanguage !== user.language) void i18n.changeLanguage(user.language);
  useAuth.setState({ user, status: 'ready' });
}

export const useAuth = create<AuthStore>()(() => ({
  user: null,
  status: 'loading',

  load: async () => {
    try {
      applyUser((await api<UserResponse>('/auth/me')).user);
    } catch {
      applyUser(null);
    }
  },
  login: async (username, password) => {
    applyUser((await api<UserResponse>('/auth/login', { method: 'POST', body: { username, password } })).user);
  },
  register: async (code, username, password) => {
    const language = LANGUAGES.find((l) => l === i18n.resolvedLanguage) ?? 'en';
    applyUser((await api<UserResponse>('/auth/register', { method: 'POST', body: { code, username, password, language } })).user);
  },
  logout: async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    useAuth.setState({ user: null });
  },
  update: async (patch) => {
    applyUser((await api<UserResponse>('/me', { method: 'PATCH', body: patch })).user);
  },
}));
