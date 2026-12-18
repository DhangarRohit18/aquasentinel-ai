import { pushDashboardSync } from './firebaseRealtime';
import { useAppStore } from '../stores/useAppStore';
import type { AuthConfig, AuthUser } from '../types';

const API_BASE = '/api/v1';

export interface TokenSessionResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
  user: AuthUser;
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const { refreshToken, setAuth, clearAuth } = useAppStore.getState();
  if (!refreshToken) return null;

  refreshPromise = (async () => {
    try {
      const resp = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!resp.ok) {
        clearAuth('Session expired or revoked. Please sign in again.');
        return null;
      }
      const data = (await resp.json()) as TokenSessionResponse;
      setAuth(data.access_token, data.user, data.refresh_token, data.expires_in);
      return data.access_token;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiFetch<T = any>(path: string, init?: RequestInit, _retried = false): Promise<T> {
  const token = useAppStore.getState().token;
  const headers = new Headers(init?.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  // Transparent single-flight token refresh on 401
  const isAuthEndpoint = path.startsWith('/auth/login') || path.startsWith('/auth/refresh') || path.startsWith('/auth/register');
  if (resp.status === 401 && !_retried && !isAuthEndpoint && useAppStore.getState().refreshToken) {
    const newTok = await refreshAccessToken();
    if (newTok) {
      return apiFetch<T>(path, init, true);
    }
  }

  if (!resp.ok) {
    if (resp.status === 401 && token && !isAuthEndpoint) {
      useAppStore.getState().clearAuth('Authentication expired or revoked. Please sign in again.');
    }
    let msg = `HTTP ${resp.status}`;
    try {
      const errJson = await resp.json();
      msg = errJson.detail || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const ct = resp.headers.get('content-type') || '';
  const result = ct.includes('application/json')
    ? ((await resp.json()) as T)
    : ((await resp.text()) as unknown as T);

  const method = (init?.method || 'GET').toUpperCase();
  const shouldSync =
    method !== 'GET' &&
    method !== 'HEAD' &&
    (path.startsWith('/governance/') ||
      path.startsWith('/telemetry/ingest') ||
      path.startsWith('/analytics/forecasts/') ||
      path.startsWith('/analytics/replay/')) &&
    !path.startsWith('/governance/translate');

  if (shouldSync) {
    const actor = useAppStore.getState().user;
    const obj = result && typeof result === 'object' ? (result as Record<string, any>) : {};
    let eventType = 'DASHBOARD_UPDATED';
    let summary = `${actor?.full_name || 'Operator'} updated ${path.split('?')[0]}`;

    if (obj.ticket_code && obj.status) {
      eventType = path.includes('/field-report') ? 'FIELD_REPORT_SUBMITTED' : 'TICKET_STATUS_UPDATED';
      summary = `${actor?.full_name || 'Field Officer'}: Ticket ${obj.ticket_code} → ${obj.status}`;
    } else if (obj.report_status && obj.ticket_status) {
      eventType = 'REPORT_VERIFIED';
      summary = `${actor?.full_name || 'Water Manager'} verified report (${obj.report_status} · Ticket ${obj.ticket_status})`;
    } else if (obj.intervention_id || (path.includes('/interventions') && obj.status)) {
      eventType = 'INTERVENTION_UPDATED';
      summary = `${actor?.full_name || 'Policymaker'}: Intervention ${obj.station_code || ''} → ${obj.status || 'APPROVED'}`;
    } else if (Array.isArray(obj.stations_processed)) {
      eventType = 'TELEMETRY_INGESTED';
      summary = `Telemetry ingested for ${obj.stations_processed.join(', ') || 'stations'} (${obj.valid_readings ?? 0} valid, ${obj.faults_filtered ?? 0} faults)`;
    } else if (obj.scenario_id || path.startsWith('/analytics/replay/')) {
      eventType = 'REPLAY_COMPLETED';
      summary = `Crisis Replay completed (${obj.scenario_id || 'stage'}) — all dashboards synced`;
    }

    pushDashboardSync({
      event_type: eventType,
      actor_role: actor?.role || 'operator',
      actor_name: actor?.full_name || 'Dashboard Operator',
      station_code: typeof obj.station_code === 'string' ? obj.station_code : null,
      entity_id: typeof obj.ticket_id === 'string' ? obj.ticket_id : typeof obj.id === 'string' ? obj.id : null,
      status: typeof obj.status === 'string' ? obj.status : null,
      summary,
    });
  }

  return result;
}

export async function fetchAuthConfig() {
  return apiFetch<AuthConfig>('/auth/config');
}

export async function fetchCurrentUser() {
  return apiFetch<AuthUser>('/auth/me');
}

export async function loginRole(username: string, password: string) {
  return apiFetch<TokenSessionResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function devQuickLogin(username: string) {
  return apiFetch<TokenSessionResponse>('/auth/dev-quick-login', {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
}

export async function registerAccount(payload: {
  username: string;
  email: string;
  full_name: string;
  password: string;
  role: string;
  district: string;
  preferred_language: string;
}) {
  return apiFetch<TokenSessionResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function logoutSession() {
  const { token, refreshToken, clearAuth } = useAppStore.getState();
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
  } catch {
    // clear local session regardless
  }
  clearAuth(null);
}

export async function changePassword(current_password: string, new_password: string) {
  return apiFetch('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ current_password, new_password }),
  });
}

export function downloadExportFile(endpoint: string, filename: string) {
  const token = useAppStore.getState().token;
  fetch(`${API_BASE}${endpoint}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
    .then((r) => {
      if (!r.ok) throw new Error(`Export failed (${r.status})`);
      return r.blob();
    })
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });
}
