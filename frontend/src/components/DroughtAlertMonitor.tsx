import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Volume2, X } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';

const FIRESTORE_TELEMETRY_URL =
  'https://firestore.googleapis.com/v1/projects/hackkumbh/databases/(default)/documents/telemetry?pageSize=10';
const TANK_HEIGHT_CM = 30.0;
const DROUGHT_THRESHOLD_CM = 10.0;
const WHATSAPP_TARGET = '917822983308';

function readNum(fields: Record<string, any> | undefined, key: string, fallback = -1): number {
  const f = fields?.[key];
  if (!f) return fallback;
  if (typeof f.doubleValue === 'number') return f.doubleValue;
  if (typeof f.integerValue === 'string' || typeof f.integerValue === 'number') return Number(f.integerValue);
  return fallback;
}

function playDroughtSiren() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(720, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(980, ctx.currentTime + 0.35);
    osc.frequency.linearRampToValueAtTime(720, ctx.currentTime + 0.7);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.75);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.75);
  } catch {
    // Browser autoplay policy may block until user interaction
  }
}

export const DroughtAlertMonitor: React.FC = () => {
  const user = useAppStore((s) => s.user);
  const [alertData, setAlertData] = useState<{ waterLevelCm: number; distCm: number; nodeId: string } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const lastWaSentRef = useRef<number>(0);

  useEffect(() => {
    if (!user) return;

    const checkDrought = async () => {
      try {
        const res = await fetch(FIRESTORE_TELEMETRY_URL);
        if (!res.ok) return;
        const data = await res.json();
        const docs: any[] = Array.isArray(data.documents) ? data.documents : [];
        if (docs.length === 0) return;

        docs.sort((a, b) => String(b.createTime || '').localeCompare(String(a.createTime || '')));
        const latest = docs[0]?.fields;
        const distCm = readNum(latest, 'ultrasonic_distance_cm', -1);
        if (distCm < 0) return; // Ignore -1 (no echo)

        const waterLevelCm = Math.max(0, TANK_HEIGHT_CM - distCm);
        const nodeId = latest?.node_id?.stringValue || 'jalnetra-node-01';

        if (waterLevelCm < DROUGHT_THRESHOLD_CM) {
          setAlertData({ waterLevelCm, distCm, nodeId });
          setDismissed(false);
          playDroughtSiren();

          // Send WhatsApp alert to 7822983308 (at most once every 60s)
          const now = Date.now();
          if (now - lastWaSentRef.current > 60_000) {
            lastWaSentRef.current = now;
            fetch('http://127.0.0.1:3001/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                to: WHATSAPP_TARGET,
                text: `🚨 DROUGHT ALERT (${nodeId}): Water level dropped to ${waterLevelCm.toFixed(1)} cm (below 10 cm threshold). Ultrasonic distance: ${distCm.toFixed(1)} cm. Immediate policy review required.`,
              }),
            }).catch(() => {});
          }
        }
      } catch {
        // ignore transient errors
      }
    };

    void checkDrought();
    const timer = window.setInterval(() => void checkDrought(), 3000);
    return () => window.clearInterval(timer);
  }, [user]);

  if (!alertData || dismissed) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border-2 border-rose-500 bg-rose-950 p-4 text-white shadow-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-rose-300">
          <AlertTriangle className="h-5 w-5 animate-pulse" />
          <span className="text-xs font-bold uppercase tracking-wider">Drought / Depletion Alert</span>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="rounded p-0.5 text-rose-300 hover:bg-rose-900 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-2 text-sm font-semibold">
        Water level dropped below 10 cm ({alertData.waterLevelCm.toFixed(1)} cm remaining)
      </p>
      <p className="mt-1 text-xs text-rose-200">
        Node: <span className="font-mono">{alertData.nodeId}</span> · Ultrasonic: {alertData.distCm.toFixed(1)} cm
      </p>
      <div className="mt-3 flex items-center gap-2 text-[11px] text-rose-300">
        <Volume2 className="h-3.5 w-3.5" />
        <span>Siren triggered · WhatsApp alert sent to 7822983308</span>
      </div>
    </div>
  );
};
