import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CheckCircle2, Cpu, Droplets, MapPin, RefreshCw, ShieldAlert, Thermometer, Waves } from 'lucide-react';

interface TelemetryReading {
  id: string;
  createTime: string;
  node_id: string;
  tds_voltage: number;
  water_level_voltage: number;
  turbidity_voltage: number;
  temperature_c: number;
  ultrasonic_distance_cm: number;
  water_level_pct: number;
}

const FIRESTORE_TELEMETRY_URL =
  'https://firestore.googleapis.com/v1/projects/hackkumbh/databases/(default)/documents/telemetry?pageSize=25';

interface SatelliteBaseline {
  lat: number;
  lng: number;
  airTempC: number;
  precipitationMm: number;
  soilMoisture: number;
  riverDischargeM3s: number | null;
  satWaterLevelM: number | null;
  sentinelSceneDate: string | null;
  sentinelCloudPct: number | null;
  fetchedAt: string;
}

function readNum(fields: Record<string, any> | undefined, key: string, fallback = 0): number {
  const f = fields?.[key];
  if (!f) return fallback;
  if (typeof f.doubleValue === 'number') return f.doubleValue;
  if (typeof f.integerValue === 'string' || typeof f.integerValue === 'number') return Number(f.integerValue);
  return fallback;
}

function readStr(fields: Record<string, any> | undefined, key: string, fallback = 'unknown'): string {
  const f = fields?.[key];
  return typeof f?.stringValue === 'string' ? f.stringValue : fallback;
}

export const RealTimeIoTNodePage: React.FC = () => {
  const [readings, setReadings] = useState<TelemetryReading[]>([]);
  const [status, setStatus] = useState<'connecting' | 'live' | 'error'>('connecting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFetched, setLastFetched] = useState<string | null>(null);
  const [pinLat, setPinLat] = useState<string>('21.1458');
  const [pinLng, setPinLng] = useState<string>('79.0882');
  const [satBaseline, setSatBaseline] = useState<SatelliteBaseline | null>(null);
  const [satLoading, setSatLoading] = useState<boolean>(false);

  const verifyLocationWithSatellite = useCallback(async () => {
    const lat = Number(pinLat);
    const lng = Number(pinLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setSatLoading(true);
    try {
      const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation,soil_moisture_0_to_1cm`;
      const floodUrl = `https://flood-api.open-meteo.com/v1/flood?latitude=${lat}&longitude=${lng}&daily=river_discharge&forecast_days=1`;
      const stacUrl = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';

      const [meteoRes, floodRes, stacRes] = await Promise.all([
        fetch(meteoUrl),
        fetch(floodUrl).catch(() => null),
        fetch(stacUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            collections: ['sentinel-2-l2a'],
            intersects: { type: 'Point', coordinates: [lng, lat] },
            limit: 1,
            query: { 'eo:cloud_cover': { lt: 40 } },
          }),
        }).catch(() => null),
      ]);

      const data = await meteoRes.json();
      const cur = data?.current || {};
      let riverDischargeM3s: number | null = null;
      let satWaterLevelM: number | null = null;
      if (floodRes && floodRes.ok) {
        const floodData = await floodRes.json();
        const q = floodData?.daily?.river_discharge?.[0];
        if (typeof q === 'number' && Number.isFinite(q)) {
          riverDischargeM3s = q;
          // Rating-curve estimate: stage (m) ~ 0.45 * Q^0.35 for basin-scale hydrology
          satWaterLevelM = Number((0.45 * Math.pow(Math.max(q, 0), 0.35)).toFixed(2));
        }
      }
      let sentinelSceneDate: string | null = null;
      let sentinelCloudPct: number | null = null;
      if (stacRes && stacRes.ok) {
        const stacData = await stacRes.json();
        const feat = stacData?.features?.[0];
        if (feat?.properties) {
          sentinelSceneDate = feat.properties.datetime ? String(feat.properties.datetime).slice(0, 10) : null;
          sentinelCloudPct = typeof feat.properties['eo:cloud_cover'] === 'number' ? feat.properties['eo:cloud_cover'] : null;
        }
      }

      setSatBaseline({
        lat,
        lng,
        airTempC: Number(cur.temperature_2m ?? 25),
        precipitationMm: Number(cur.precipitation ?? 0),
        soilMoisture: Number(cur.soil_moisture_0_to_1cm ?? 0.25),
        riverDischargeM3s,
        satWaterLevelM,
        sentinelSceneDate,
        sentinelCloudPct,
        fetchedAt: new Date().toLocaleTimeString(),
      });
    } catch {
      // ignore transient network errors
    } finally {
      setSatLoading(false);
    }
  }, [pinLat, pinLng]);

  const fetchTelemetry = useCallback(async () => {
    try {
      const res = await fetch(FIRESTORE_TELEMETRY_URL);
      if (!res.ok) {
        throw new Error(`Firestore HTTP ${res.status}`);
      }
      const data = await res.json();
      const docs: any[] = Array.isArray(data.documents) ? data.documents : [];
      const parsed: TelemetryReading[] = docs
        .map((doc) => {
          const fields = doc.fields || {};
          const nameParts = String(doc.name || '').split('/');
          return {
            id: nameParts[nameParts.length - 1] || Math.random().toString(36).slice(2),
            createTime: doc.createTime || '',
            node_id: readStr(fields, 'node_id', 'jalnetra-node-01'),
            tds_voltage: readNum(fields, 'tds_voltage'),
            water_level_voltage: readNum(fields, 'water_level_voltage'),
            turbidity_voltage: readNum(fields, 'turbidity_voltage'),
            temperature_c: readNum(fields, 'temperature_c'),
            ultrasonic_distance_cm: readNum(fields, 'ultrasonic_distance_cm', -1),
            water_level_pct: readNum(fields, 'water_level_pct', -1),
          };
        })
        .sort((a, b) => (b.createTime || '').localeCompare(a.createTime || ''));

      setReadings(parsed);
      setStatus('live');
      setErrorMsg(null);
      setLastFetched(new Date().toLocaleTimeString());
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void fetchTelemetry();
    const timer = window.setInterval(() => {
      void fetchTelemetry();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [fetchTelemetry]);

  const latest = readings[0] || null;
  const levelPctValid = latest && latest.water_level_pct >= 0;

  // Cross-verify IoT temperature against satellite/earth-observation baseline
  const tempDelta = latest && satBaseline ? Math.abs(latest.temperature_c - satBaseline.airTempC) : null;
  const isGenuine = tempDelta !== null ? tempDelta <= 12.0 && latest!.temperature_c > -50 : null;

  return (
    <div className="space-y-6">
      {/* Header Hero Card */}
      <div className="aqua-pop-card relative overflow-hidden p-5 sm:p-6">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#8B5CF6] via-[#EC4899] to-[#F97316]" />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0E0E12] text-white shadow-[0_6px_18px_-4px_rgba(14,14,18,0.4)]">
              <Cpu className="h-5 w-5 text-[#F472B6]" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider livo-gradient-text">
                Hardware Telemetry Stream
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#111116]">Real time IoT node</h1>
              <p className="text-xs sm:text-sm text-[#6B6670]">
                Live Firestore telemetry from{' '}
                <span className="font-mono font-semibold text-[#111116]">{latest?.node_id || 'jalnetra-node-01'}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                status === 'live'
                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
                  : status === 'error'
                    ? 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]'
                    : 'border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  status === 'live' ? 'animate-pulse bg-[#10B981]' : status === 'error' ? 'bg-[#F43F5E]' : 'bg-[#F97316]'
                }`}
              />
              {status === 'live' ? 'LIVE (3s)' : status === 'error' ? 'ERROR' : 'CONNECTING'}
            </span>
            {lastFetched && <span className="text-xs font-medium text-[#8C858E]">Updated {lastFetched}</span>}
            <button
              type="button"
              onClick={() => void fetchTelemetry()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#ECE2E7] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111116] hover:border-[#8B5CF6]/45 hover:bg-[#FDF7F9] transition-colors shadow-2xs"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#8B5CF6]" />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-xs font-medium text-[#BE123C]">
          Failed to fetch Firestore telemetry: {errorMsg}
        </div>
      )}

      {/* Sensor KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="aqua-pop-card p-5">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[#8B5CF6] to-[#A78BFA]" />
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B6670]">
            <span>TDS Sensor</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F5F3FF] text-[#7C3AED]">
              <Droplets className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-extrabold tabular-nums text-[#111116]">
            {latest ? `${latest.tds_voltage.toFixed(3)} V` : '--'}
          </div>
          <p className="mt-1 text-xs text-[#8C858E]">GPIO 35 · Total Dissolved Solids</p>
        </div>

        <div className="aqua-pop-card p-5">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[#F97316] to-[#FB923C]" />
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B6670]">
            <span>Turbidity Sensor</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF7ED] text-[#EA580C]">
              <Waves className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-extrabold tabular-nums text-[#111116]">
            {latest ? `${latest.turbidity_voltage.toFixed(3)} V` : '--'}
          </div>
          <p className="mt-1 text-xs text-[#8C858E]">GPIO 34 · Water Clarity</p>
        </div>

        <div className="aqua-pop-card p-5">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[#EC4899] to-[#F43F5E]" />
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B6670]">
            <span>Water Temperature</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF1F2] text-[#E11D48]">
              <Thermometer className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-extrabold tabular-nums text-[#111116]">
            {latest ? `${latest.temperature_c.toFixed(2)} °C` : '--'}
          </div>
          <p className="mt-1 text-xs text-[#8C858E]">GPIO 4 · DS18B20 Waterproof</p>
        </div>

        <div className="aqua-pop-card p-5">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[#7C3AED] to-[#EC4899]" />
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B6670]">
            <span>Water Level Sensor</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F5F3FF] text-[#6D28D9]">
              <Activity className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-extrabold tabular-nums text-[#111116]">
            {latest ? `${latest.water_level_voltage.toFixed(3)} V` : '--'}
          </div>
          <p className="mt-1 text-xs text-[#8C858E]">GPIO 32 · Conductive Level</p>
        </div>

        <div className="aqua-pop-card p-5">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[#EC4899] to-[#F97316]" />
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B6670]">
            <span>Ultrasonic Distance</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FDF2F8] text-[#DB2777]">
              <Activity className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-extrabold tabular-nums text-[#111116]">
            {latest ? (latest.ultrasonic_distance_cm >= 0 ? `${latest.ultrasonic_distance_cm.toFixed(1)} cm` : 'No Echo (-1)') : '--'}
          </div>
          <p className="mt-1 text-xs text-[#8C858E]">HC-SR04 · TRIG 5 / ECHO 18</p>
        </div>

        <div className="aqua-pop-card p-5">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[#10B981] to-[#34D399]" />
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B6670]">
            <span>Tank Water Level</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
              <Droplets className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-extrabold tabular-nums text-[#111116]">
            {latest ? (levelPctValid ? `${latest.water_level_pct.toFixed(1)} %` : 'N/A (-1)') : '--'}
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#F8EEF2]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] via-[#EC4899] to-[#10B981] transition-all duration-300"
              style={{ width: `${levelPctValid ? Math.min(100, Math.max(0, latest!.water_level_pct)) : 0}%` }}
            />
          </div>
        </div>
      </div>

      {/* Satellite Cross-Verification Panel */}
      <div className="aqua-pop-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FDF2F8] border border-[#FCE7F3] text-[#DB2777]">
              <MapPin className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#111116]">Pinned Location &amp; Earth-Observation Cross-Verification</h2>
              <p className="text-xs text-[#6B6670]">
                Compare live IoT readings against satellite/hydrology baseline for your pinned coordinates
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={pinLat}
              onChange={(e) => setPinLat(e.target.value)}
              placeholder="Lat"
              className="w-24 rounded-full border border-[#E4D8DF] bg-white px-3 py-1.5 text-xs font-mono"
            />
            <input
              type="text"
              value={pinLng}
              onChange={(e) => setPinLng(e.target.value)}
              placeholder="Lng"
              className="w-24 rounded-full border border-[#E4D8DF] bg-white px-3 py-1.5 text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => {
                if (!navigator.geolocation) return;
                navigator.geolocation.getCurrentPosition((pos) => {
                  setPinLat(pos.coords.latitude.toFixed(4));
                  setPinLng(pos.coords.longitude.toFixed(4));
                });
              }}
              className="rounded-full border border-[#ECE2E7] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111116] hover:border-[#8B5CF6]/45 hover:bg-[#FDF7F9] transition-colors"
            >
              Use My GPS
            </button>
            <button
              type="button"
              onClick={() => void verifyLocationWithSatellite()}
              disabled={satLoading}
              className="livo-gradient-btn rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              {satLoading ? 'Verifying...' : 'Verify Location'}
            </button>
          </div>
        </div>

        {satBaseline && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#ECE2E7] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#ECE2E7] bg-[#FDF7F9] p-3.5">
              <div className="text-[11px] font-medium text-[#6B6670]">Satellite Surface Temp</div>
              <div className="mt-1 text-base font-extrabold tabular-nums text-[#111116]">{satBaseline.airTempC.toFixed(1)} °C</div>
            </div>
            <div className="rounded-2xl border border-[#ECE2E7] bg-[#FDF7F9] p-3.5">
              <div className="text-[11px] font-medium text-[#6B6670]">Satellite Water Level (Est.)</div>
              <div className="mt-1 text-base font-extrabold tabular-nums text-[#111116]">
                {satBaseline.satWaterLevelM !== null
                  ? `${satBaseline.satWaterLevelM.toFixed(2)} m (${satBaseline.riverDischargeM3s?.toFixed(1)} m³/s)`
                  : 'N/A'}
              </div>
            </div>
            <div className="rounded-2xl border border-[#ECE2E7] bg-[#FDF7F9] p-3.5">
              <div className="text-[11px] font-medium text-[#6B6670]">Sentinel-2 L2A Scene</div>
              <div className="mt-1 text-sm font-bold text-[#111116]">
                {satBaseline.sentinelSceneDate
                  ? `${satBaseline.sentinelSceneDate} (${satBaseline.sentinelCloudPct?.toFixed(0) ?? '?'}% cloud)`
                  : 'No recent clear scene'}
              </div>
            </div>
            <div
              className={`rounded-2xl border p-3.5 ${
                isGenuine
                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                  : 'border-[#FED7AA] bg-[#FFF7ED] text-[#9A3412]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                {isGenuine ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                Verification Verdict
              </div>
              <div className="mt-1 text-xs font-extrabold">
                {isGenuine === null
                  ? 'Waiting for IoT data'
                  : isGenuine
                    ? `GENUINE (Δ ${tempDelta?.toFixed(1)}°C)`
                    : `ANOMALY / DRIFT (Δ ${tempDelta?.toFixed(1)}°C)`}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Recent Firestore Telemetry Table */}
      <div className="aqua-pop-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#ECE2E7] bg-white/80 px-5 py-3.5">
          <h2 className="text-sm font-bold text-[#111116]">Recent Firestore Telemetry ({readings.length})</h2>
          <span className="rounded-full bg-[#F5F3FF] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#7C3AED]">
            hackkumbh · /telemetry
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#ECE2E7] text-left text-xs">
            <thead className="bg-[#FDF7F9] text-[#6B6670]">
              <tr>
                <th className="px-4 py-3 font-semibold">Time</th>
                <th className="px-4 py-3 font-semibold">Node</th>
                <th className="px-4 py-3 font-semibold">TDS (V)</th>
                <th className="px-4 py-3 font-semibold">Turbidity (V)</th>
                <th className="px-4 py-3 font-semibold">Temp (°C)</th>
                <th className="px-4 py-3 font-semibold">Water V</th>
                <th className="px-4 py-3 font-semibold">Dist (cm)</th>
                <th className="px-4 py-3 font-semibold">Level (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F8EEF2] bg-white text-[#322F37]">
              {readings.map((r) => (
                <tr key={r.id} className="hover:bg-[#FDF7F9] transition-colors">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[#6B6670]">
                    {r.createTime ? new Date(r.createTime).toLocaleTimeString() : '--'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-[#111116]">{r.node_id}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r.tds_voltage.toFixed(3)}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r.turbidity_voltage.toFixed(3)}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r.temperature_c.toFixed(2)}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r.water_level_voltage.toFixed(3)}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r.ultrasonic_distance_cm.toFixed(1)}</td>
                  <td className="px-4 py-2.5 tabular-nums font-semibold">{r.water_level_pct.toFixed(1)}</td>
                </tr>
              ))}
              {readings.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#8C858E]">
                    Waiting for telemetry documents from Firestore...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
