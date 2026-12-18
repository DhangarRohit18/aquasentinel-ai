import { create } from 'zustand';
import type { AuthConfig, AuthUser, NavPageId } from '../types';

interface AppState {
  token: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
  user: AuthUser | null;
  authConfig: AuthConfig | null;
  authModalOpen: boolean;
  sessionNotice: string | null;
  activePage: NavPageId;
  selectedStationCode: string;
  setAuth: (token: string, user: AuthUser, refreshToken?: string | null, expiresInSec?: number) => void;
  clearAuth: (notice?: string | null) => void;
  setAuthConfig: (cfg: AuthConfig) => void;
  setAuthModalOpen: (open: boolean) => void;
  setSessionNotice: (notice: string | null) => void;
  syncFromStorage: () => void;
  setActivePage: (page: NavPageId) => void;
  setSelectedStationCode: (code: string) => void;
}

function readJsonUser(): AuthUser | null {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('aqua_user') : null;
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function readExpiresAt(): number | null {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('aqua_expires_at') : null;
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}

const storedToken = typeof window !== 'undefined' ? localStorage.getItem('aqua_token') : null;
const storedRefresh = typeof window !== 'undefined' ? localStorage.getItem('aqua_refresh_token') : null;

export const useAppStore = create<AppState>((set) => ({
  token: storedToken,
  refreshToken: storedRefresh,
  expiresAt: readExpiresAt(),
  user: readJsonUser(),
  authConfig: null,
  authModalOpen: false,
  sessionNotice: null,
  activePage: 'overview',
  selectedStationCode: 'NGP-NAG-01',
  setAuth: (token, user, refreshToken, expiresInSec) => {
    localStorage.setItem('aqua_token', token);
    localStorage.setItem('aqua_user', JSON.stringify(user));
    let nextRefresh = refreshToken;
    if (refreshToken === undefined) {
      nextRefresh = localStorage.getItem('aqua_refresh_token');
    } else if (refreshToken) {
      localStorage.setItem('aqua_refresh_token', refreshToken);
    }
    let nextExp = readExpiresAt();
    if (expiresInSec) {
      nextExp = Date.now() + expiresInSec * 1000;
      localStorage.setItem('aqua_expires_at', String(nextExp));
    }
    set({ token, user, refreshToken: nextRefresh ?? null, expiresAt: nextExp, sessionNotice: null });
  },
  clearAuth: (notice = null) => {
    localStorage.removeItem('aqua_token');
    localStorage.removeItem('aqua_refresh_token');
    localStorage.removeItem('aqua_expires_at');
    localStorage.removeItem('aqua_user');
    set({ token: null, refreshToken: null, expiresAt: null, user: null, sessionNotice: notice });
  },
  setAuthConfig: (authConfig) => set({ authConfig }),
  setAuthModalOpen: (authModalOpen) => set({ authModalOpen }),
  setSessionNotice: (sessionNotice) => set({ sessionNotice }),
  syncFromStorage: () => {
    set({
      token: localStorage.getItem('aqua_token'),
      refreshToken: localStorage.getItem('aqua_refresh_token'),
      expiresAt: readExpiresAt(),
      user: readJsonUser(),
    });
  },
  setActivePage: (activePage) => set({ activePage }),
  setSelectedStationCode: (selectedStationCode) => set({ selectedStationCode }),
}));
