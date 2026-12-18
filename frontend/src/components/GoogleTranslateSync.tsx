import React, { useEffect, useRef } from 'react';
import { apiFetch } from '../services/api';
import { useAppStore } from '../stores/useAppStore';

interface NodeRecord {
  source: string;
  lastApplied: string;
}

const SKIP_SELECTOR = [
  'script',
  'style',
  'noscript',
  'svg',
  'canvas',
  'code',
  'pre',
  'select',
  'option',
  '.notranslate',
  '[data-no-translate="1"]',
  '.font-mono',
  '.tabular-nums',
  '.leaflet-pane',
  '.leaflet-control',
  '.recharts-surface',
].join(', ');

function readCache(lang: string): Record<string, string> {
  if (!lang || lang === 'en') return {};
  try {
    const raw = localStorage.getItem(`aqua_gt_v1_${lang}`);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeCache(lang: string, cache: Record<string, string>): void {
  if (!lang || lang === 'en') return;
  try {
    const entries = Object.entries(cache);
    const trimmed = entries.length > 1500 ? Object.fromEntries(entries.slice(-1500)) : cache;
    localStorage.setItem(`aqua_gt_v1_${lang}`, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

function shouldTranslateText(core: string): boolean {
  if (!core || core.length <= 1) return false;
  if (/^[0-9\s.,:%+\-–—/°₹()·|<>\[\]]+$/.test(core)) return false;
  if (/^\d{4}-\d{2}-\d{2}/.test(core)) return false;
  if (/^[A-Z]{2,}-[A-Z0-9-]+$/.test(core)) return false;
  if (/^https?:\/\//i.test(core)) return false;
  if (/^[+-]?\d+(\.\d+)?\s*(m_bgl|m|mm|L\/s|MCM|CSQ|V|ms|s|%)$/i.test(core)) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(core)) return false;
  return /[A-Za-z]/.test(core);
}

function splitWhitespace(raw: string): { lead: string; core: string; trail: string } {
  const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return {
    lead: m?.[1] ?? '',
    core: m?.[2] ?? raw,
    trail: m?.[3] ?? '',
  };
}

export const GoogleTranslateSync: React.FC = () => {
  const uiLang = useAppStore((s) => s.uiLang);
  const setIsTranslating = useAppStore((s) => s.setIsTranslating);

  const textRecordsRef = useRef<WeakMap<Text, NodeRecord>>(new WeakMap());
  const trackedTextsRef = useRef<Set<Text>>(new Set());
  const placeholderRecordsRef = useRef<WeakMap<HTMLInputElement | HTMLTextAreaElement, NodeRecord>>(new WeakMap());
  const trackedInputsRef = useRef<Set<HTMLInputElement | HTMLTextAreaElement>>(new Set());
  const cacheByLangRef = useRef<Map<string, Record<string, string>>>(new Map());
  const passIdRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.body;
    if (!root) return;

    let observer: MutationObserver | null = null;

    const getLangCache = (lang: string): Record<string, string> => {
      let c = cacheByLangRef.current.get(lang);
      if (!c) {
        c = readCache(lang);
        cacheByLangRef.current.set(lang, c);
      }
      return c;
    };

    const restoreEnglish = () => {
      observer?.disconnect();
      try {
        for (const tNode of trackedTextsRef.current) {
          if (!tNode.isConnected) {
            trackedTextsRef.current.delete(tNode);
            continue;
          }
          const rec = textRecordsRef.current.get(tNode);
          if (rec && tNode.nodeValue === rec.lastApplied && tNode.nodeValue !== rec.source) {
            tNode.nodeValue = rec.source;
            rec.lastApplied = rec.source;
          }
        }
        for (const inp of trackedInputsRef.current) {
          if (!inp.isConnected) {
            trackedInputsRef.current.delete(inp);
            continue;
          }
          const rec = placeholderRecordsRef.current.get(inp);
          if (rec && inp.placeholder === rec.lastApplied && inp.placeholder !== rec.source) {
            inp.placeholder = rec.source;
            rec.lastApplied = rec.source;
          }
        }
      } finally {
        observeDom();
      }
    };

    const collectAndApply = async () => {
      const targetLang = useAppStore.getState().uiLang;
      const myPass = ++passIdRef.current;

      if (targetLang === 'en') {
        restoreEnglish();
        setIsTranslating(false);
        return;
      }

      const langCache = getLangCache(targetLang);
      const pendingTexts = new Set<string>();

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent || parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });

      const activeNodes: Text[] = [];
      let cur = walker.nextNode();
      while (cur) {
        const tNode = cur as Text;
        const val = tNode.nodeValue ?? '';
        let rec = textRecordsRef.current.get(tNode);

        if (!rec) {
          rec = { source: val, lastApplied: val };
          textRecordsRef.current.set(tNode, rec);
          trackedTextsRef.current.add(tNode);
        } else if (val !== rec.lastApplied) {
          // React updated this node's text dynamically
          rec.source = val;
          rec.lastApplied = val;
        }

        const { core } = splitWhitespace(rec.source);
        if (shouldTranslateText(core)) {
          activeNodes.push(tNode);
          if (!langCache[core]) {
            pendingTexts.add(core);
          }
        }
        cur = walker.nextNode();
      }

      // Also collect <input> and <textarea> placeholders outside notranslate containers
      const inputs = Array.from(root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[placeholder], textarea[placeholder]'));
      const activeInputs: Array<HTMLInputElement | HTMLTextAreaElement> = [];
      for (const inp of inputs) {
        if (inp.closest('.notranslate, [data-no-translate="1"]')) continue;
        const ph = inp.placeholder || '';
        let rec = placeholderRecordsRef.current.get(inp);
        if (!rec) {
          rec = { source: ph, lastApplied: ph };
          placeholderRecordsRef.current.set(inp, rec);
          trackedInputsRef.current.add(inp);
        } else if (ph !== rec.lastApplied) {
          rec.source = ph;
          rec.lastApplied = ph;
        }
        const { core } = splitWhitespace(rec.source);
        if (shouldTranslateText(core)) {
          activeInputs.push(inp);
          if (!langCache[core]) {
            pendingTexts.add(core);
          }
        }
      }

      // Apply cached hits immediately before fetching missing phrases
      const writeToDom = () => {
        observer?.disconnect();
        try {
          for (const tNode of activeNodes) {
            if (!tNode.isConnected) continue;
            const rec = textRecordsRef.current.get(tNode);
            if (!rec) continue;
            const { lead, core, trail } = splitWhitespace(rec.source);
            const trText = langCache[core];
            if (trText) {
              const nextVal = `${lead}${trText}${trail}`;
              if (tNode.nodeValue !== nextVal) {
                tNode.nodeValue = nextVal;
              }
              rec.lastApplied = nextVal;
            }
          }
          for (const inp of activeInputs) {
            if (!inp.isConnected) continue;
            const rec = placeholderRecordsRef.current.get(inp);
            if (!rec) continue;
            const { lead, core, trail } = splitWhitespace(rec.source);
            const trText = langCache[core];
            if (trText) {
              const nextVal = `${lead}${trText}${trail}`;
              if (inp.placeholder !== nextVal) {
                inp.placeholder = nextVal;
              }
              rec.lastApplied = nextVal;
            }
          }
        } finally {
          observeDom();
        }
      };

      writeToDom();

      const unseen = Array.from(pendingTexts);
      if (unseen.length === 0) {
        setIsTranslating(false);
        return;
      }

      setIsTranslating(true);
      try {
        for (let i = 0; i < unseen.length; i += 50) {
          if (passIdRef.current !== myPass) return;
          const chunk = unseen.slice(i, i + 50);
          const res = await apiFetch<{ translations: Record<string, string> }>('/governance/translate', {
            method: 'POST',
            body: JSON.stringify({
              target_lang: targetLang,
              texts: chunk,
              source_lang: 'en',
            }),
          });
          if (passIdRef.current !== myPass) return;
          Object.assign(langCache, res?.translations || {});
          writeCache(targetLang, langCache);
          writeToDom();
        }
      } catch {
        // Keep clean English text gracefully if offline
      } finally {
        if (passIdRef.current === myPass) {
          setIsTranslating(false);
        }
      }
    };

    const schedulePass = (delayMs = 50) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void collectAndApply();
      }, delayMs);
    };

    const observeDom = () => {
      if (!observer) {
        observer = new MutationObserver(() => {
          if (useAppStore.getState().uiLang !== 'en') {
            schedulePass(65);
          }
        });
      }
      observer.observe(root, { childList: true, subtree: true, characterData: true });
    };

    observeDom();
    schedulePass(0);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      observer?.disconnect();
    };
  }, [uiLang, setIsTranslating]);

  return null;
};
