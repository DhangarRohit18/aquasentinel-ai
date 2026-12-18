import { create } from 'zustand';
import type {
  DashboardSyncEvent,
  FirebaseLiveSignal,
  PolicymakerAlertMessage,
  PolicymakerDecisionEvent,
  StreamConnectionStatus,
} from '../services/firebaseRealtime';

interface FirebaseSignalState {
  signal: FirebaseLiveSignal | null;
  status: StreamConnectionStatus;
  statusMessage: string | null;
  alarmActive: boolean;
  alarmMuted: boolean;
  audioArmed: boolean;
  syncStatus: StreamConnectionStatus;
  lastSyncEvent: DashboardSyncEvent | null;
  recentSyncEvents: DashboardSyncEvent[];
  policymakerDecision: PolicymakerDecisionEvent | null;
  latestPolicymakerAlert: PolicymakerAlertMessage | null;
  policymakerAlerts: PolicymakerAlertMessage[];
  setSignal: (signal: FirebaseLiveSignal | null) => void;
  setStatus: (status: StreamConnectionStatus, message?: string) => void;
  setAudioState: (state: { active: boolean; muted: boolean; armed: boolean }) => void;
  setSyncStatus: (status: StreamConnectionStatus) => void;
  recordSyncEvent: (ev: DashboardSyncEvent) => void;
  setPolicymakerDecision: (decision: PolicymakerDecisionEvent | null) => void;
  recordPolicymakerAlert: (msg: PolicymakerAlertMessage) => void;
}

export const useFirebaseSignalStore = create<FirebaseSignalState>((set) => ({
  signal: null,
  status: 'connecting',
  statusMessage: null,
  alarmActive: false,
  alarmMuted: false,
  audioArmed: false,
  syncStatus: 'connecting',
  lastSyncEvent: null,
  recentSyncEvents: [],
  policymakerDecision: null,
  latestPolicymakerAlert: null,
  policymakerAlerts: [],
  setSignal: (signal) => set({ signal }),
  setStatus: (status, message) => set({ status, statusMessage: message ?? null }),
  setAudioState: ({ active, muted, armed }) =>
    set({ alarmActive: active, alarmMuted: muted, audioArmed: armed }),
  setSyncStatus: (syncStatus) => set({ syncStatus }),
  recordSyncEvent: (ev) =>
    set((state) => {
      if (state.recentSyncEvents.some((x) => x.event_id === ev.event_id)) {
        return state;
      }
      return {
        lastSyncEvent: ev,
        recentSyncEvents: [ev, ...state.recentSyncEvents].slice(0, 15),
      };
    }),
  setPolicymakerDecision: (policymakerDecision) => set({ policymakerDecision }),
  recordPolicymakerAlert: (msg) =>
    set((state) => {
      if (state.policymakerAlerts.some((x) => x.event_id === msg.event_id)) {
        return state;
      }
      return {
        latestPolicymakerAlert: msg,
        policymakerAlerts: [msg, ...state.policymakerAlerts].slice(0, 10),
      };
    }),
}));
