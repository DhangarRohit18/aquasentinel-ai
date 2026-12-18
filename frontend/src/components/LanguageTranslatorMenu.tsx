import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { Check, ChevronDown, Languages, Loader2, Search } from 'lucide-react';
import { prefersReducedMotion } from '../hooks/useGsapAnimations';
import { useAppStore } from '../stores/useAppStore';
import { UI_LANGUAGES } from '../utils/i18n';

export const LanguageTranslatorMenu: React.FC = () => {
  const uiLang = useAppStore((s) => s.uiLang);
  const setUiLang = useAppStore((s) => s.setUiLang);
  const isTranslating = useAppStore((s) => s.isTranslating);

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');

  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const active = UI_LANGUAGES.find((l) => l.code === uiLang) || UI_LANGUAGES[0];

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!open || prefersReducedMotion() || !menuRef.current) return;
    gsap.fromTo(
      menuRef.current,
      { y: -6, scale: 0.96, opacity: 0 },
      { y: 0, scale: 1, opacity: 1, duration: 0.2, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
  }, [open]);

  const q = filter.trim().toLowerCase();
  const filteredLangs = q
    ? UI_LANGUAGES.filter(
        (l) =>
          l.label.toLowerCase().includes(q) ||
          l.native.toLowerCase().includes(q) ||
          l.code.toLowerCase().includes(q)
      )
    : UI_LANGUAGES;

  return (
    <div ref={wrapRef} className="relative notranslate">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-[#0F2942] transition-colors shadow-2xs"
        title="Translate entire system via Google Translate API"
        aria-label="Language translator"
      >
        {isTranslating ? (
          <Loader2 className="h-4 w-4 text-teal-700 animate-spin" />
        ) : (
          <Languages className="h-4 w-4 text-teal-700" />
        )}
        <span className="font-semibold">{active.badge}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          ref={menuRef}
          className="absolute right-0 mt-1.5 w-60 bg-white border border-slate-200 rounded-xl shadow-[0_14px_34px_-8px_rgba(15,41,66,0.2)] overflow-hidden z-50"
        >
          <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/80 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>Google Translate</span>
              <span>{UI_LANGUAGES.length} Languages</span>
            </div>
            <div className="relative">
              <Search className="h-3 w-3 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search language..."
                className="w-full pl-7 pr-2 py-1 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#0F2942]"
              />
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {filteredLangs.map((lang) => {
              const selected = lang.code === uiLang;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => {
                    setUiLang(lang.code);
                    setOpen(false);
                    setFilter('');
                  }}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                    selected ? 'bg-teal-50/90 text-[#0F2942] font-semibold' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>
                    {lang.native}{' '}
                    <span className="text-[11px] text-slate-400 font-normal">({lang.label})</span>
                  </span>
                  {selected && <Check className="h-3.5 w-3.5 text-teal-700" />}
                </button>
              );
            })}
            {filteredLangs.length === 0 && (
              <div className="px-3 py-4 text-center text-xs text-slate-400">No match found</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
