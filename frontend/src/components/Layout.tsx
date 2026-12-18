import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Database,
  Droplets,
  FileSpreadsheet,
  FlaskConical,
  Globe2,
  KeyRound,
  Layers,
  LogIn,
  LogOut,
  MapPin,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';
import { useFirebaseSignalStore } from '../stores/useFirebaseSignalStore';
import { alarmAudio } from '../services/alarmAudio';
import { prefersReducedMotion, useGsapPageChoreography } from '../hooks/useGsapAnimations';
import { devQuickLogin, logoutSession } from '../services/api';
import type { NavPageId, RoleName } from '../types';
import { AuthModal } from './AuthModal';

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ id: NavPageId; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    title: 'Monitoring & GIS',
    items: [
      { id: 'overview', label: 'Overview', icon: BarChart3 },
      { id: 'gis', label: 'Groundwater GIS', icon: MapPin },
      { id: 'monitoring', label: 'DWLR Monitoring', icon: Activity },
      { id: 'digital-twin', label: 'Aquifer Digital Twin', icon: Layers },
    ],
  },
  {
    title: 'QC & Hydrogeology',
    items: [
      { id: 'sensor-qc', label: 'Sensor QC Centre', icon: ShieldAlert },
      { id: 'fault-depletion', label: 'Fault vs Depletion', icon: ShieldCheck },
      { id: 'forecast-studio', label: 'Forecast Studio', icon: Droplets },
      { id: 'recharge-extraction', label: 'Recharge & Extraction', icon: Database },
    ],
  },
  {
    title: 'Crisis & Policy RAG',
    items: [
      { id: 'crisis-command', label: 'Crisis Command Centre', icon: AlertTriangle },
      { id: 'policy-rag', label: 'Policy Intelligence', icon: BookOpen },
      { id: 'intervention-simulator', label: 'Intervention Simulator', icon: Sliders },
    ],
  },
  {
    title: 'Governance & Validation',
    items: [
      { id: 'field-operations', label: 'Field Operations', icon: ClipboardCheck },
      { id: 'multilingual-alerts', label: 'Multilingual Alerts', icon: Globe2 },
      { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
      { id: 'evaluation-lab', label: 'Evaluation Lab', icon: FlaskConical },
      { id: 'administration', label: 'Administration', icon: Users },
    ],
  },
];

const ROLE_DEFAULT_PAGES: Record<RoleName, NavPageId> = {
  policymaker: 'overview',
  researcher: 'forecast-studio',
  water_manager: 'crisis-command',
  field_officer: 'field-operations',
};

const ROLE_ALLOWED_PAGES: Record<RoleName, NavPageId[]> = {
  policymaker: ['overview', 'gis', 'recharge-extraction', 'policy-rag', 'intervention-simulator', 'reports'],
  researcher: ['forecast-studio', 'monitoring', 'sensor-qc', 'fault-depletion', 'recharge-extraction', 'reports', 'evaluation-lab'],
  water_manager: ['crisis-command', 'gis', 'forecast-studio', 'multilingual-alerts', 'reports', 'evaluation-lab'],
  field_officer: ['field-operations', 'gis', 'multilingual-alerts'],
};

const GUEST_ALLOWED_PAGES: NavPageId[] = [
  'overview',
  'gis',
  'sensor-qc',
  'fault-depletion',
  'forecast-studio',
  'recharge-extraction',
  'crisis-command',
  'policy-rag',
  'field-operations',
  'multilingual-alerts',
  'reports',
  'evaluation-lab',
];

const QUICK_USERS: Array<{ username: string; roleLabel: string; role: RoleName }> = [
  { username: 'policymaker', roleLabel: 'Policymaker', role: 'policymaker' },
  { username: 'researcher', roleLabel: 'Researcher', role: 'researcher' },
  { username: 'manager', roleLabel: 'Water Manager', role: 'water_manager' },
  { username: 'officer', roleLabel: 'Field Officer', role: 'field_officer' },
];

const FirebaseHeaderStatus: React.FC = () => {
  const signal = useFirebaseSignalStore((s) => s.signal);
  const status = useFirebaseSignalStore((s) => s.status);
  const alarmActive = useFirebaseSignalStore((s) => s.alarmActive);
  const alarmMuted = useFirebaseSignalStore((s) => s.alarmMuted);
  const audioArmed = useFirebaseSignalStore((s) => s.audioArmed);

  const pillRef = useRef<HTMLSpanElement>(null);
  const mode = signal?.mode ?? 'normal';
  const station = signal?.station_code ?? 'RTDB';

  useEffect(() => {
    const el = pillRef.current;
    if (!el || prefersReducedMotion()) return;
    gsap.fromTo(
      el,
      { scale: 1.12 },
      { scale: 1, duration: 0.45, ease: 'elastic.out(1, 0.55)', clearProps: 'transform' }
    );
  }, [mode, signal?.event_id]);

  const pillClasses =
    mode === 'real_spike'
      ? 'bg-red-50 border-red-300 text-red-800 shadow-[0_0_0_3px_rgba(239,68,68,0.12)]'
      : mode === 'fake_spike'
        ? 'bg-amber-50 border-amber-300 text-amber-900 shadow-[0_0_0_3px_rgba(245,158,11,0.12)]'
        : status === 'connected'
          ? 'bg-slate-100/90 border-slate-200 text-slate-800'
          : 'bg-slate-100 border-slate-200 text-slate-600';

  const dotClasses =
    mode === 'real_spike'
      ? 'bg-red-600 animate-ping'
      : mode === 'fake_spike'
        ? 'bg-amber-500'
        : status === 'connected'
          ? 'bg-emerald-500'
          : 'bg-slate-400';

  const modeText =
    mode === 'real_spike'
      ? `REAL SPIKE · ${station}`
      : mode === 'fake_spike'
        ? `FAKE SPIKE · ${station}`
        : status === 'connected'
          ? `Firebase Live · ${signal ? `Normal (${station})` : 'Connected'}`
          : 'Firebase Connecting';

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <span
        ref={pillRef}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${pillClasses}`}
        title="Live Firebase Realtime Database sync (/aquasentinel/live_signal)"
      >
        <Radio className="h-3 w-3 shrink-0" />
        <span className={`h-1.5 w-1.5 rounded-full ${dotClasses}`} />
        <span>{modeText}</span>
      </span>

      <button
        type="button"
        onClick={() => {
          if (alarmActive) {
            alarmAudio.stopAlarmBeep();
            alarmAudio.setMuted(true);
          } else if (!audioArmed) {
            alarmAudio.setMuted(false);
            void alarmAudio.armAudioContext();
          } else {
            alarmAudio.setMuted(!alarmMuted);
          }
        }}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors ${
          alarmActive && !alarmMuted
            ? 'bg-red-600 border-red-700 text-white hover:bg-red-700 shadow-sm'
            : alarmMuted
              ? 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
              : audioArmed
                ? 'bg-teal-50 border-teal-200 text-teal-800 hover:bg-teal-100'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
        }`}
        title={
          alarmActive && !alarmMuted
            ? 'Click to silence alarm sound'
            : alarmMuted
              ? 'Alarm muted — click to unmute'
              : audioArmed
                ? 'Alarm sound armed'
                : 'Click to arm browser alarm audio'
        }
      >
        {alarmActive && !alarmMuted ? (
          <span className="inline-flex items-end gap-0.5 h-3">
            <span className="w-0.5 h-2.5 bg-white rounded-full aqua-eq-bar" />
            <span className="w-0.5 h-3 bg-white rounded-full aqua-eq-bar" style={{ animationDelay: '0.18s' }} />
            <span className="w-0.5 h-2 bg-white rounded-full aqua-eq-bar" style={{ animationDelay: '0.32s' }} />
          </span>
        ) : alarmMuted ? (
          <VolumeX className="h-3.5 w-3.5" />
        ) : (
          <Volume2 className="h-3.5 w-3.5" />
        )}
        <span className="hidden sm:inline">
          {alarmActive && !alarmMuted
            ? 'Silence Alarm'
            : alarmMuted
              ? 'Muted'
              : audioArmed
                ? 'Sound Ready'
                : 'Arm Sound'}
        </span>
      </button>
    </div>
  );
};

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authConfig, sessionNotice, setSessionNotice, activePage, setActivePage, setAuth, setAuthModalOpen } = useAppStore();
  const sidebarRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  const allowedPages = user ? ROLE_ALLOWED_PAGES[user.role] : GUEST_ALLOWED_PAGES;
  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => allowedPages.includes(item.id)),
  })).filter((g) => g.items.length > 0);

  useGsapPageChoreography(mainRef, `${activePage}:${user?.role ?? 'guest'}`);

  useEffect(() => {
    const isDrilldownAllowed = activePage === 'digital-twin' && user?.role !== 'field_officer';
    if (!allowedPages.includes(activePage) && !isDrilldownAllowed) {
      setActivePage(user ? ROLE_DEFAULT_PAGES[user.role] : 'overview');
    }
  }, [user, activePage, allowedPages, setActivePage]);

  useEffect(() => {
    const sb = sidebarRef.current;
    if (!sb || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.gsap-nav-group',
        { x: -10, opacity: 0 },
        {
          x: 0,
          opacity: 1,
          duration: 0.36,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        }
      );
    }, sb);
    return () => ctx.revert();
  }, []);

  async function handleDevQuickSwitch(username: string, role: RoleName) {
    try {
      const res = await devQuickLogin(username);
      setAuth(res.access_token, res.user, res.refresh_token, res.expires_in);
      setActivePage(ROLE_DEFAULT_PAGES[role]);
    } catch {
      setAuthModalOpen(true);
    }
  }

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-slate-900">
      {/* Minimal Architectural Navy Sidebar */}
      <aside ref={sidebarRef} className="w-64 shrink-0 bg-[#0B1F33] text-slate-100 flex flex-col border-r border-slate-800/70">
        <div className="px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-teal-500/15 border border-teal-400/35 flex items-center justify-center shadow-inner">
              <Droplets className="h-4 w-4 text-teal-300" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">AquaSentinel AI</div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Nagpur · Vidarbha OS</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {visibleGroups.map((group) => (
            <div key={group.title} className="gsap-nav-group">
              <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400/90">
                {group.title}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActivePage(item.id)}
                      className={`group relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-all duration-150 text-left ${
                        active
                          ? 'bg-white text-[#0F2942] font-semibold shadow-sm'
                          : 'text-slate-300 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-teal-500" />
                      )}
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-hover:scale-110 ${
                          active ? 'text-[#0F2942]' : 'text-teal-300/75'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="px-4 py-3 border-t border-white/10 text-[11px] text-slate-400 space-y-0.5">
          <div className="font-semibold text-slate-200">CGWB · SDG-06 · Vidarbha</div>
          <div className="text-[10px] text-slate-400">Causal QC · 7d/1m/6m · Policy RAG</div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#F8FAFC]">
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50/90 border border-teal-200/80 text-teal-800 text-[11px] font-semibold shrink-0">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-600 animate-pulse" />
              6-Hourly DWLR QC Active
            </span>
            <FirebaseHeaderStatus />
            <span className="text-xs text-slate-500 hidden xl:inline truncate">
              Nagpur &amp; Vidarbha Groundwater Resource Evaluation
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Shown strictly in development mode (APP_ENV=development); zero passwords stored in frontend bundle */}
            {authConfig?.demo_quick_login_enabled && (
              <div
                className="hidden lg:flex items-center gap-0.5 bg-slate-100/90 p-1 rounded-lg border border-slate-200/80"
                title="Local development role switch (disabled in APP_ENV=production)"
              >
                {QUICK_USERS.map((qu) => {
                  const isCurr = user?.role === qu.role;
                  return (
                    <button
                      key={qu.username}
                      onClick={() => handleDevQuickSwitch(qu.username, qu.role)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all ${
                        isCurr
                          ? 'bg-[#0F2942] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                      }`}
                    >
                      {qu.roleLabel}
                    </button>
                  );
                })}
              </div>
            )}

            {user ? (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200/80">
                <div className="text-right leading-tight">
                  <div className="text-xs font-semibold text-slate-800">{user.full_name}</div>
                  <div className="text-[10px] uppercase tracking-wider text-teal-700 font-semibold">
                    {user.role.replace('_', ' ')} · LIVE JWT
                  </div>
                </div>
                <button
                  onClick={() => setAuthModalOpen(true)}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors"
                  title="Account Security & Password"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={logoutSession}
                  className="p-1.5 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 transition-colors"
                  title="Sign out & revoke session tokens"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163A5F] shadow-xs transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In / Register
              </button>
            )}
          </div>
        </header>

        {sessionNotice && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between">
            <span>{sessionNotice}</span>
            <button onClick={() => setSessionNotice(null)} className="text-amber-800 font-semibold hover:underline">
              Dismiss
            </button>
          </div>
        )}

        <main ref={mainRef} className="flex-1 p-6 overflow-y-auto">
          <div key={activePage} className="max-w-[1440px] mx-auto w-full">
            {children}
          </div>
        </main>
      </div>

      <AuthModal />
    </div>
  );
};
