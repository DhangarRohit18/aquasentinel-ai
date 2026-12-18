import React, { useRef, useState } from 'react';
import { Cpu, LogOut, Shield, Sparkles, Users } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { useGsapPageChoreography } from '../../hooks/useGsapAnimations';
import { logoutSession } from '../../services/api';
import { LanguageTranslatorMenu } from '../../components/LanguageTranslatorMenu';
import { RealTimeIoTNodePage } from '../iot/RealTimeIoTNodePage';
import { AdministrationPage } from '../evaluation/EvaluationAndAdminPages';

type AdminTab = 'iot' | 'system';

export const AdminDashboardShell: React.FC = () => {
  const [tab, setTab] = useState<AdminTab>('iot');
  const { user, setAdminMode } = useAppStore();
  const mainRef = useRef<HTMLElement>(null);

  useGsapPageChoreography(mainRef, `admin:${tab}`);

  const handleSignOut = () => {
    setAdminMode(false);
    void logoutSession();
  };

  return (
    /* Outer Violet -> Magenta Rose -> Warm Orange aura border matching Layout.tsx */
    <div className="min-h-screen p-2 sm:p-3.5 bg-gradient-to-br from-[#8B5CF6]/45 via-[#EC4899]/35 to-[#F97316]/45">
      {/* Main Rounded Luminous Rose-Blush Stage */}
      <div className="min-h-[calc(100vh-1.75rem)] flex flex-col rounded-[26px] bg-gradient-to-b from-[#FFFCFD] via-[#FDF2F5] to-[#FEF5F2] border border-white/80 shadow-[0_24px_80px_-20px_rgba(17,17,22,0.16)] overflow-x-clip">
        {/* Clean Livo Minimal Sticky Top Bar */}
        <header className="sticky top-0 z-30 rounded-t-[26px] bg-white/80 backdrop-blur-xl border-b border-[#ECE2E7]/80 px-4 sm:px-8 shrink-0">
          <div className="max-w-[1440px] mx-auto h-16 flex items-center justify-between gap-4">
            {/* Left Obsidian Logo Mark */}
            <div className="flex items-center gap-3 shrink-0">
              <div className="h-10 w-10 rounded-2xl bg-[#0E0E12] text-white flex items-center justify-center shadow-[0_6px_18px_-4px_rgba(14,14,18,0.45)]">
                <Shield className="h-4 w-4 text-[#F472B6]" />
              </div>
              <div className="leading-tight hidden sm:block">
                <div className="text-sm font-bold tracking-tight text-[#111116]">JalNetra Admin Console</div>
                <div className="text-[10px] font-medium text-[#6B6670]">Dedicated IoT &amp; System Administration</div>
              </div>
            </div>

            {/* Centered Minimal Horizontal Pill Navigation */}
            <nav aria-label="Admin sections" className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
              <button
                type="button"
                onClick={() => setTab('iot')}
                className={`relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] whitespace-nowrap transition-all shrink-0 ${
                  tab === 'iot'
                    ? 'bg-[#0E0E12] text-white font-semibold shadow-sm'
                    : 'text-[#524E57] hover:text-[#111116] hover:bg-white/90 font-medium'
                }`}
              >
                <Cpu className={`h-3.5 w-3.5 shrink-0 ${tab === 'iot' ? 'text-[#F472B6]' : 'text-[#8C858E]'}`} />
                <span>Real time IoT node</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('system')}
                className={`relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] whitespace-nowrap transition-all shrink-0 ${
                  tab === 'system'
                    ? 'bg-[#0E0E12] text-white font-semibold shadow-sm'
                    : 'text-[#524E57] hover:text-[#111116] hover:bg-white/90 font-medium'
                }`}
              >
                <Users className={`h-3.5 w-3.5 shrink-0 ${tab === 'system' ? 'text-[#F472B6]' : 'text-[#8C858E]'}`} />
                <span>System Admin</span>
              </button>
            </nav>

            {/* Right Minimal Action Controls */}
            <div className="flex items-center gap-2 shrink-0">
              <LanguageTranslatorMenu />
              <div className="flex items-center gap-2.5 pl-2 border-l border-[#ECE2E7]">
                <div className="text-right leading-tight hidden xl:block">
                  <div className="text-xs font-semibold text-[#111116]">{user?.full_name || 'Administrator'}</div>
                  <div className="text-[10px] uppercase tracking-wider font-bold livo-gradient-text">
                    Admin Console
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#FECDD3] bg-[#FFF1F2] text-xs font-semibold text-[#BE123C] hover:bg-[#FFE4E6] transition-colors"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Sign Out</span>
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Luminous Rose-Blush Content Workspace */}
        <main ref={mainRef} className="flex-1 w-full">
          <div key={tab} className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 w-full">
            {tab === 'iot' ? <RealTimeIoTNodePage /> : <AdministrationPage />}
          </div>
        </main>

        {/* Bottom Clean White Telemetry Strip matching Layout.tsx */}
        <footer className="bg-white border-t border-[#ECE2E7] rounded-b-[26px] px-6 py-4">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B6670]">
            <div className="flex items-center gap-2 font-medium text-[#111116]">
              <Sparkles className="h-3.5 w-3.5 text-[#EC4899]" />
              <span>JalNetra Admin · Live Firestore Telemetry · Sentinel-2 Cross-Verification</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#111116]/75 tracking-tight">
              <span>ESP32 Node</span>
              <span>Firestore 3s</span>
              <span>Sentinel-2 L2A</span>
              <span>GloFAS Flood</span>
              <span>10 cm Drought Guard</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};
