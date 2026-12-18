/**
 * Real-time Firebase Realtime Database bridge for AquaSentinel AI.
 * Uses native Server-Sent Events (EventSource) on Firebase RTDB REST streams
 * plus BroadcastChannel & REST PUT for instantaneous cross-role dashboard sync
 * and bidirectional web <-> Android APK telemetry control.
 */

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyArrCXPqibgdlw4Zw_U4x5iDn8nLt6lXFw',
  authDomain: 'hackkumbh.firebaseapp.com',
  databaseURL: 'https://hackkumbh-default-rtdb.firebaseio.com',
  projectId: 'hackkumbh',
  storageBucket: 'hackkumbh.firebasestorage.app',
  messagingSenderId: '700135123758',
  appId: '1:700135123758:web:11409373a228f4f994e8bf',
  measurementId: 'G-D2YFDF8N0K',
} as const;

export type LiveSignalMode = 'normal' | 'fake_spike' | 'real_spike';

export interface FirebaseLiveSignal {
  event_id: string;
  mode: LiveSignalMode;
  station_code: string;
  water_level_depth_m: number;
  discharge_lps: number;
  rainfall_mm?: number;
  label?: string;
  source?: string;
  triggered_at: string;
  seq?: number;
}

export interface DashboardSyncEvent {
  event_id: string;
  event_type: string;
  actor_role: string;
  actor_name: string;
  station_code?: string | null;
  entity_id?: string | null;
  status?: string | null;
  summary: string;
  target_roles?: string[];
  triggered_at: string;
}

export interface PolicymakerDecisionEvent {
  decision_id: string;
  station_code: string;
  action: string;
  decision: string;
  policymaker_phone?: string;
  decided_at: string;
}

export interface PolicymakerAlertMessage {
  event_id: string;
  event_type: string;
  station_code: string;
  station_name: string;
  district: string;
  taluka: string;
  risk_level: string;
  observed_depth_m: number;
  threshold_label: string;
  threshold_value_m: number;
  breach_margin_m: number;
  faults_filtered: number;
  alert_id: string;
  ticket_code?: string | null;
  message: string;
  summary: string;
  triggered_at: string;
}

export type StreamConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

export const TAB_SYNC_CHANNEL = 'aquasentinel_tab_sync';
const LIVE_SIGNAL_ENDPOINT = `${FIREBASE_CONFIG.databaseURL}/aquasentinel/live_signal.json`;
const DASHBOARD_SYNC_ENDPOINT = `${FIREBASE_CONFIG.databaseURL}/aquasentinel/dashboard_sync.json`;
const POLICYMAKER_DECISION_ENDPOINT = `${FIREBASE_CONFIG.databaseURL}/aquasentinel/policymaker_decision.json`;
const POLICYMAKER_ALERTS_ENDPOINT = `${FIREBASE_CONFIG.databaseURL}/aquasentinel/policymaker_alerts.json`;

function parseSignal(raw: unknown): FirebaseLiveSignal | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const modeRaw = typeof obj.mode === 'string' ? obj.mode : 'normal';
  const mode: LiveSignalMode =
    modeRaw === 'fake_spike' || modeRaw === 'real_spike' || modeRaw === 'normal'
      ? modeRaw
      : 'normal';

  const depth = Number(obj.water_level_depth_m ?? 12.65);
  const discharge = Number(obj.discharge_lps ?? 1.8);
  const stationCode =
    typeof obj.station_code === 'string' && obj.station_code.trim()
      ? obj.station_code
      : 'NGP-NAG-01';
  const triggeredAt =
    typeof obj.triggered_at === 'string' && obj.triggered_at
      ? obj.triggered_at
      : new Date().toISOString();
  const eventId =
    typeof obj.event_id === 'string' && obj.event_id
      ? obj.event_id
      : `${mode}_${triggeredAt}`;

  return {
    event_id: eventId,
    mode,
    station_code: stationCode,
    water_level_depth_m: Number.isFinite(depth) ? depth : 12.65,
    discharge_lps: Number.isFinite(discharge) ? discharge : 1.8,
    rainfall_mm: obj.rainfall_mm !== undefined ? Number(obj.rainfall_mm) : 0,
    label: typeof obj.label === 'string' ? obj.label : undefined,
    source: typeof obj.source === 'string' ? obj.source : undefined,
    triggered_at: triggeredAt,
    seq: obj.seq !== undefined ? Number(obj.seq) : undefined,
  };
}

function parseDashboardSync(raw: unknown): DashboardSyncEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.event_type && !obj.summary) return null;
  const triggeredAt =
    typeof obj.triggered_at === 'string' && obj.triggered_at
      ? obj.triggered_at
      : new Date().toISOString();
  return {
    event_id: typeof obj.event_id === 'string' && obj.event_id ? obj.event_id : `sync_${triggeredAt}`,
    event_type: String(obj.event_type || 'STATE_UPDATED'),
    actor_role: String(obj.actor_role || 'system'),
    actor_name: String(obj.actor_name || 'Dashboard User'),
    station_code: typeof obj.station_code === 'string' ? obj.station_code : null,
    entity_id: typeof obj.entity_id === 'string' ? obj.entity_id : null,
    status: typeof obj.status === 'string' ? obj.status : null,
    summary: String(obj.summary || 'Dashboard state updated'),
    target_roles: Array.isArray(obj.target_roles) ? obj.target_roles.map(String) : undefined,
    triggered_at: triggeredAt,
  };
}

function parsePolicymakerDecision(raw: unknown): PolicymakerDecisionEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.decision_id || !obj.action) return null;
  return {
    decision_id: String(obj.decision_id),
    station_code: String(obj.station_code || 'NGP-NAG-01'),
    action: String(obj.action),
    decision: String(obj.decision || obj.action),
    policymaker_phone: typeof obj.policymaker_phone === 'string' ? obj.policymaker_phone : undefined,
    decided_at: typeof obj.decided_at === 'string' ? obj.decided_at : new Date().toISOString(),
  };
}

function subscribeSseJson<T extends object>(
  endpoint: string,
  parser: (raw: unknown) => T | null,
  onData: (value: T | null) => void,
  onStatus?: (status: StreamConnectionStatus, message?: string) => void
): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let current: T | null = null;

  const connect = () => {
    if (closed) return;
    onStatus?.('connecting');
    try {
      es = new EventSource(endpoint);
      es.onopen = () => {
        if (!closed) onStatus?.('connected');
      };

      const handlePut = (ev: MessageEvent) => {
        if (closed) return;
        onStatus?.('connected');
        try {
          const parsed = JSON.parse(ev.data) as { path?: string; data?: unknown };
          if (parsed.path === '/' || !parsed.path) {
            current = parsed.data === null ? null : parser(parsed.data);
            onData(current);
          } else if (parsed.path && current) {
            const key = parsed.path.replace(/^\//, '');
            current = parser({ ...(current as Record<string, unknown>), [key]: parsed.data });
            onData(current);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      const handlePatch = (ev: MessageEvent) => {
        if (closed) return;
        onStatus?.('connected');
        try {
          const parsed = JSON.parse(ev.data) as { data?: Record<string, unknown> };
          if (parsed.data && typeof parsed.data === 'object') {
            current = parser({ ...(current as Record<string, unknown> | null), ...parsed.data });
            onData(current);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      es.addEventListener('put', handlePut as EventListener);
      es.addEventListener('patch', handlePatch as EventListener);
      es.onerror = () => {
        if (!closed) onStatus?.('reconnecting', 'Firebase RTDB SSE reconnecting...');
      };
    } catch (err) {
      onStatus?.('error', err instanceof Error ? err.message : 'Unable to open Firebase stream');
    }
  };

  connect();
  return () => {
    closed = true;
    es?.close();
    es = null;
  };
}

export function subscribeFirebaseLiveSignal(
  onSignal: (signal: FirebaseLiveSignal | null) => void,
  onStatus?: (status: StreamConnectionStatus, message?: string) => void
): () => void {
  return subscribeSseJson(LIVE_SIGNAL_ENDPOINT, parseSignal, onSignal, onStatus);
}

export function subscribeDashboardSync(
  onSync: (event: DashboardSyncEvent | null) => void,
  onStatus?: (status: StreamConnectionStatus, message?: string) => void
): () => void {
  return subscribeSseJson(DASHBOARD_SYNC_ENDPOINT, parseDashboardSync, onSync, onStatus);
}

export function subscribePolicymakerDecision(
  onDecision: (decision: PolicymakerDecisionEvent | null) => void
): () => void {
  return subscribeSseJson(POLICYMAKER_DECISION_ENDPOINT, parsePolicymakerDecision, onDecision);
}

function parsePolicymakerAlert(raw: unknown): PolicymakerAlertMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.station_code || !obj.message) return null;
  return {
    event_id: String(obj.event_id || `pm_${obj.triggered_at || Date.now()}`),
    event_type: String(obj.event_type || 'POLICYMAKER_THRESHOLD_BREACH'),
    station_code: String(obj.station_code),
    station_name: String(obj.station_name || obj.station_code),
    district: String(obj.district || 'Nagpur'),
    taluka: String(obj.taluka || 'Nagpur'),
    risk_level: String(obj.risk_level || 'EMERGENCY'),
    observed_depth_m: Number(obj.observed_depth_m ?? 0),
    threshold_label: String(obj.threshold_label || 'Emergency'),
    threshold_value_m: Number(obj.threshold_value_m ?? 18),
    breach_margin_m: Number(obj.breach_margin_m ?? 0),
    faults_filtered: Number(obj.faults_filtered ?? 0),
    alert_id: String(obj.alert_id || ''),
    ticket_code: typeof obj.ticket_code === 'string' ? obj.ticket_code : null,
    message: String(obj.message),
    summary: String(obj.summary || obj.message),
    triggered_at: String(obj.triggered_at || new Date().toISOString()),
  };
}

export function subscribePolicymakerAlerts(
  onAlert: (alert: PolicymakerAlertMessage | null) => void
): () => void {
  return subscribeSseJson(POLICYMAKER_ALERTS_ENDPOINT, parsePolicymakerAlert, onAlert);
}

export function pushDashboardSync(
  event: Omit<DashboardSyncEvent, 'event_id' | 'triggered_at'>
): DashboardSyncEvent {
  const payload: DashboardSyncEvent = {
    event_id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    triggered_at: new Date().toISOString(),
    ...event,
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(TAB_SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel errors in unsupported contexts
  }

  void fetch(DASHBOARD_SYNC_ENDPOINT, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {
    // non-blocking best-effort cloud sync
  });

  return payload;
}

export async function pushFirebaseSignal(
  mode: LiveSignalMode,
  stationCode = 'NGP-NAG-01',
  source = 'web_dashboard'
): Promise<FirebaseLiveSignal> {
  const presets: Record<LiveSignalMode, { depth: number; discharge: number; label: string }> = {
    fake_spike: {
      depth: 44.8,
      discharge: 1.9,
      label: 'FAKE SPIKE (Isolated Sensor Fault)',
    },
    real_spike: {
      depth: 20.85,
      discharge: 8.6,
      label: 'REAL SPIKE BREACH — TAKE ACTION',
    },
    normal: {
      depth: 12.65,
      discharge: 1.8,
      label: 'NORMAL MODE (Healthy Baseline)',
    },
  };

  const preset = presets[mode];
  const nowMs = Date.now();
  const payload: FirebaseLiveSignal = {
    event_id: `evt_${nowMs}_web`,
    mode,
    station_code: stationCode,
    water_level_depth_m: preset.depth,
    discharge_lps: preset.discharge,
    rainfall_mm: 0.0,
    label: preset.label,
    source,
    triggered_at: new Date(nowMs).toISOString(),
  };

  const res = await fetch(LIVE_SIGNAL_ENDPOINT, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Firebase RTDB write failed (${res.status})`);
  }
  return payload;
}
