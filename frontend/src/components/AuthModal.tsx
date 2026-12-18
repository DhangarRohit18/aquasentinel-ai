import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, LogOut, ShieldCheck, UserPlus, X } from 'lucide-react';
import { useGsapModalPop } from '../hooks/useGsapAnimations';
import { changePassword, loginRole, logoutSession, registerAccount } from '../services/api';
import { useAppStore } from '../stores/useAppStore';
import type { NavPageId, RoleName } from '../types';

const ROLE_DEFAULT_PAGES: Record<RoleName, NavPageId> = {
  policymaker: 'overview',
  researcher: 'forecast-studio',
  water_manager: 'crisis-command',
  field_officer: 'field-operations',
};

export const AuthModal: React.FC = () => {
  const { user, expiresAt, authConfig, authModalOpen, setAuthModalOpen, setAuth, setActivePage } = useAppStore();

  const [tab, setTab] = useState<'login' | 'register' | 'security'>(user ? 'security' : 'login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  // Registration fields
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regFullName, setRegFullName] = useState('');
  const [regRole, setRegRole] = useState<'researcher' | 'water_manager' | 'field_officer'>('researcher');
  const [regDistrict, setRegDistrict] = useState('Nagpur');
  const [regLang, setRegLang] = useState('en');
  const [regPassword, setRegPassword] = useState('');

  // Change password fields
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');

  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const backdropRef = useRef<HTMLDivElement>(null);
  const modalCardRef = useRef<HTMLDivElement>(null);
  useGsapModalPop(authModalOpen, backdropRef, modalCardRef);

  useEffect(() => {
    if (authModalOpen) {
      setErr(null);
      setInfo(null);
      setTab(user ? 'security' : 'login');
    }
  }, [authModalOpen, user]);

  if (!authModalOpen) return null;

  const hasLen = regPassword.length >= 8;
  const hasUpper = /[A-Z]/.test(regPassword);
  const hasLower = /[a-z]/.test(regPassword);
  const hasDigit = /[0-9]/.test(regPassword);
  const pwValid = hasLen && hasUpper && hasLower && hasDigit;

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErr(null);
    setInfo(null);
    try {
      const res = await loginRole(identifier, password);
      setAuth(res.access_token, res.user, res.refresh_token, res.expires_in);
      setPassword('');
      setAuthModalOpen(false);
      setActivePage(ROLE_DEFAULT_PAGES[res.user.role] || 'overview');
    } catch (e: any) {
      setErr(e.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!pwValid) {
      setErr('Password does not meet complexity requirements.');
      return;
    }
    setLoading(true);
    setErr(null);
    setInfo(null);
    try {
      const res = await registerAccount({
        username: regUsername,
        email: regEmail,
        full_name: regFullName,
        password: regPassword,
        role: regRole,
        district: regDistrict,
        preferred_language: regLang,
      });
      setAuth(res.access_token, res.user, res.refresh_token, res.expires_in);
      setRegPassword('');
      setAuthModalOpen(false);
      setActivePage(ROLE_DEFAULT_PAGES[res.user.role] || 'overview');
    } catch (e: any) {
      setErr(e.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErr(null);
    setInfo(null);
    try {
      await changePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setInfo('Password updated securely with bcrypt.');
    } catch (e: any) {
      setErr(e.message || 'Password update failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    setLoading(true);
    await logoutSession();
    setLoading(false);
    setAuthModalOpen(false);
  }

  const minsLeft = expiresAt ? Math.max(0, Math.round((expiresAt - Date.now()) / 60000)) : null;

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        ref={modalCardRef}
        className="bg-white border border-slate-200/80 rounded-2xl w-full max-w-md shadow-[0_24px_60px_-15px_rgba(15,41,66,0.35)] overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#0F2942] text-white flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 font-semibold text-sm">
              <ShieldCheck className="h-4 w-4 text-teal-300" />
              AquaSentinel Authentication Gateway
            </div>
            <div className="text-[11px] text-slate-300 mt-0.5">
              JWT + Refresh Rotation · Revocation Store · Mode: {(authConfig?.environment || 'development').toUpperCase()}
            </div>
          </div>
          <button onClick={() => setAuthModalOpen(false)} className="text-slate-300 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50 text-xs font-medium">
          <button
            onClick={() => {
              setTab('login');
              setErr(null);
            }}
            className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 ${
              tab === 'login' ? 'bg-white text-[#0F2942] border-b-2 border-[#0F2942] font-semibold' : 'text-slate-600'
            }`}
          >
            <Lock className="h-3.5 w-3.5" /> Sign In
          </button>
          {authConfig?.self_registration_enabled !== false && (
            <button
              onClick={() => {
                setTab('register');
                setErr(null);
              }}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 ${
                tab === 'register' ? 'bg-white text-[#0F2942] border-b-2 border-[#0F2942] font-semibold' : 'text-slate-600'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" /> Register
            </button>
          )}
          {user && (
            <button
              onClick={() => {
                setTab('security');
                setErr(null);
              }}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 ${
                tab === 'security' ? 'bg-white text-[#0F2942] border-b-2 border-[#0F2942] font-semibold' : 'text-slate-600'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" /> Security
            </button>
          )}
        </div>

        <div className="p-6 space-y-4">
          {err && <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-700">{err}</div>}
          {info && <div className="p-2.5 rounded bg-teal-50 border border-teal-200 text-xs text-teal-900">{info}</div>}

          {/* TAB 1: Real-Time Sign In */}
          {tab === 'login' && (
            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Username or Official Email</label>
                <input
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
                  placeholder="username or email@aquasentinel.gov.in"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                <div className="relative">
                  <input
                    required
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded text-sm pr-9"
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                    title="Toggle password visibility"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded bg-[#0F2942] text-white text-sm font-medium hover:bg-[#163A5F] disabled:opacity-50"
              >
                {loading ? 'Verifying Credentials...' : 'Authenticate & Start Session'}
              </button>
              <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                Protected by bcrypt (cost 12), rotating refresh tokens, server-side revocation, and 5-attempt lockout rate limiting.
              </div>
            </form>
          )}

          {/* TAB 2: Register Account */}
          {tab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-slate-700 font-medium mb-1">Full Name</label>
                  <input
                    required
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                    placeholder="Dr. Priya Kulkarni"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-medium mb-1">Username</label>
                  <input
                    required
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                    placeholder="pkulkarni"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">Official Email</label>
                <input
                  required
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  placeholder="priya.kulkarni@cgwb.gov.in"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-700 font-medium mb-1">Role</label>
                  <select
                    value={regRole}
                    onChange={(e) => setRegRole(e.target.value as any)}
                    className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="researcher">Researcher</option>
                    <option value="water_manager">Water Manager</option>
                    <option value="field_officer">Field Officer</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-700 font-medium mb-1">District</label>
                  <input
                    value={regDistrict}
                    onChange={(e) => setRegDistrict(e.target.value)}
                    className="w-full px-2 py-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-medium mb-1">Language</label>
                  <select
                    value={regLang}
                    onChange={(e) => setRegLang(e.target.value)}
                    className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="en">English</option>
                    <option value="mr">Marathi</option>
                    <option value="hi">Hindi</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">Password</label>
                <input
                  required
                  type="password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  placeholder="Minimum 8 chars (A-z, 0-9)"
                />
                <div className="grid grid-cols-2 gap-1 mt-1.5 text-[10px]">
                  <span className={hasLen ? 'text-teal-700 font-medium' : 'text-slate-400'}>• At least 8 characters</span>
                  <span className={hasUpper ? 'text-teal-700 font-medium' : 'text-slate-400'}>• 1 uppercase letter</span>
                  <span className={hasLower ? 'text-teal-700 font-medium' : 'text-slate-400'}>• 1 lowercase letter</span>
                  <span className={hasDigit ? 'text-teal-700 font-medium' : 'text-slate-400'}>• 1 numeric digit</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 rounded bg-[#0F2942] text-white font-medium hover:bg-[#163A5F] disabled:opacity-50"
              >
                {loading ? 'Provisioning Account...' : 'Create Account & Sign In'}
              </button>
              <div className="text-[10px] text-slate-500">
                Policymaker accounts require provisioning by an existing Policymaker inside Administration.
              </div>
            </form>
          )}

          {/* TAB 3: Active Session Security & Change Password */}
          {tab === 'security' && user && (
            <div className="space-y-4 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-1">
                <div className="font-semibold text-[#0F2942]">{user.full_name}</div>
                <div className="text-slate-600">
                  @{user.username} · {user.email} · Role: <strong className="uppercase text-teal-800">{user.role}</strong>
                </div>
                {minsLeft !== null && (
                  <div className="text-[11px] text-slate-500">
                    Access token valid (~{minsLeft}m remaining · auto-refreshes seamlessly via rotating refresh token)
                  </div>
                )}
              </div>

              <form onSubmit={handleChangePassword} className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="font-semibold text-[#0F2942]">Update Account Password</div>
                <input
                  required
                  type="password"
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  placeholder="Current password"
                />
                <input
                  required
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  placeholder="New password (8+ chars, upper/lower/digit)"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2 rounded bg-[#0F2942] text-white font-medium hover:bg-[#163A5F]"
                >
                  Change Password
                </button>
              </form>

              <button
                onClick={handleLogout}
                disabled={loading}
                className="w-full py-2 rounded border border-red-300 text-red-700 hover:bg-red-50 font-medium inline-flex items-center justify-center gap-1.5"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out & Revoke Active Tokens
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
