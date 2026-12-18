import React, { useState } from 'react';
import { Cpu, LogOut, Shield, Users } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { RealTimeIoTNodePage } from '../iot/RealTimeIoTNodePage';
import { AdministrationPage } from '../evaluation/EvaluationAndAdminPages';

type AdminTab = 'iot' | 'system';

export const AdminDashboardShell: React.FC = () => {
  const [tab, setTab] = useState<AdminTab>('iot');
  const { user, clearAuth } = useAppStore();

  const handleSignOut = () => {
    localStorage.removeItem('aqua_admin_mode');
    clearAuth();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-[#0F2942] text-white shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 md:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-300">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-wide">JalNetra Admin Console</div>
              <div className="text-[11px] text-slate-300">Dedicated IoT &amp; System Administration</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('iot')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'iot' ? 'bg-cyan-500 text-slate-950' : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              Real time IoT node
            </button>
            <button
              type="button"
              onClick={() => setTab('system')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'system' ? 'bg-cyan-500 text-slate-950' : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              System Admin
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-300 sm:inline">{user?.full_name || 'Administrator'}</span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl">
        {tab === 'iot' ? <RealTimeIoTNodePage /> : <AdministrationPage />}
      </main>
    </div>
  );
};
