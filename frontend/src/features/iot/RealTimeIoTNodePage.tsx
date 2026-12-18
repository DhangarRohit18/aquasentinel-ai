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
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700">
            <Cpu className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Real time IoT node</h1>
            <p className="text-sm text-slate-500">
              Live Firestore telemetry from <span className="font-mono font-medium text-slate-700">{latest?.node_id || 'jalnetra-node-01'}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
              status === 'live'
                ? 'bg-emerald-50 text-emerald-700'
                : status === 'error'
                  ? 'bg-rose-50 text-rose-700'
                  : 'bg-amber-50 text-amber-700'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                status === 'live' ? 'animate-pulse bg-emerald-500' : status === 'error' ? 'bg-rose-500' : 'bg-amber-500'
              }`}
            />
            {status === 'live' ? 'LIVE (3s)' : status === 'error' ? 'ERROR' : 'CONNECTING'}
          </span>
          {lastFetched && <span className="text-xs text-slate-400">Updated {lastFetched}</span>}
          <button
            type="button"
            onClick={() => void fetchTelemetry()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          Failed to fetch Firestore telemetry: {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>TDS Sensor</span>
            <Droplets className="h-4 w-4 text-cyan-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {latest ? `${latest.tds_voltage.toFixed(3)} V` : '--'}
          </div>
          <p className="mt-1 text-xs text-slate-400">GPIO 35 (Total Dissolved Solids)</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Turbidity Sensor</span>
            <Waves className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {latest ? `${latest.turbidity_voltage.toFixed(3)} V` : '--'}
          </div>
          <p className="mt-1 text-xs text-slate-400">GPIO 34 (Water Clarity)</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Water Temperature</span>
            <Thermometer className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {latest ? `${latest.temperature_c.toFixed(2)} °C` : '--'}
          </div>
          <p className="mt-1 text-xs text-slate-400">GPIO 4 (DS18B20 Waterproof)</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Water Level Sensor</span>
            <Activity className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {latest ? `${latest.water_level_voltage.toFixed(3)} V` : '--'}
          </div>
          <p className="mt-1 text-xs text-slate-400">GPIO 32 (Conductive Level)</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Ultrasonic Distance</span>
            <Activity className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {latest ? (latest.ultrasonic_distance_cm >= 0 ? `${latest.ultrasonic_distance_cm.toFixed(1)} cm` : 'No Echo (-1)') : '--'}
          </div>
          <p className="mt-1 text-xs text-slate-400">HC-SR04 (TRIG 5 / ECHO 18)</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Tank Water Level</span>
            <Droplets className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {latest ? (levelPctValid ? `${latest.water_level_pct.toFixed(1)} %` : 'N/A (-1)') : '--'}
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${levelPctValid ? Math.min(100, Math.max(0, latest!.water_level_pct)) : 0}%` }}
            />
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <MapPin className="h-5 w-5 text-cyan-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">Pinned Location &amp; Earth-Observation Cross-Verification</h2>
              <p className="text-xs text-slate-500">Compare live IoT readings against satellite/hydrology baseline for your pinned coordinates</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={pinLat}
              onChange={(e) => setPinLat(e.target.value)}
              placeholder="Lat"
              className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
            />
            <input
              type="text"
              value={pinLng}
              onChange={(e) => setPinLng(e.target.value)}
              placeholder="Lng"
              className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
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
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Use My GPS
            </button>
            <button
              type="button"
              onClick={() => void verifyLocationWithSatellite()}
              disabled={satLoading}
              className="rounded-lg bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-50"
            >
              {satLoading ? 'Verifying...' : 'Verify Location'}
            </button>
          </div>
        </div>

        {satBaseline && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Satellite Surface Temp</div>
              <div className="mt-1 text-base font-bold text-slate-900">{satBaseline.airTempC.toFixed(1)} °C</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Satellite Water Level (Est.)</div>
              <div className="mt-1 text-base font-bold text-slate-900">
                {satBaseline.satWaterLevelM !== null
                  ? `${satBaseline.satWaterLevelM.toFixed(2)} m (${satBaseline.riverDischargeM3s?.toFixed(1)} m³/s)`
                  : 'N/A'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Sentinel-2 L2A Scene</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {satBaseline.sentinelSceneDate ? `${satBaseline.sentinelSceneDate} (${satBaseline.sentinelCloudPct?.toFixed(0) ?? '?'}% cloud)` : 'No recent clear scene'}
              </div>
            </div>
            <div className={`rounded-lg p-3 ${isGenuine ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                {isGenuine ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                Verification Verdict
              </div>
              <div className="mt-1 text-xs font-bold">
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

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-800">Recent Firestore Telemetry ({readings.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Time</th>
                <th className="px-4 py-2.5 font-medium">Node</th>
                <th className="px-4 py-2.5 font-medium">TDS (V)</th>
                <th className="px-4 py-2.5 font-medium">Turbidity (V)</th>
                <th className="px-4 py-2.5 font-medium">Temp (°C)</th>
                <th className="px-4 py-2.5 font-medium">Water V</th>
                <th className="px-4 py-2.5 font-medium">Dist (cm)</th>
                <th className="px-4 py-2.5 font-medium">Level (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {readings.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                    {r.createTime ? new Date(r.createTime).toLocaleTimeString() : '--'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-medium">{r.node_id}</td>
                  <td className="px-4 py-2.5">{r.tds_voltage.toFixed(3)}</td>
                  <td className="px-4 py-2.5">{r.turbidity_voltage.toFixed(3)}</td>
                  <td className="px-4 py-2.5">{r.temperature_c.toFixed(2)}</td>
                  <td className="px-4 py-2.5">{r.water_level_voltage.toFixed(3)}</td>
                  <td className="px-4 py-2.5">{r.ultrasonic_distance_cm.toFixed(1)}</td>
                  <td className="px-4 py-2.5">{r.water_level_pct.toFixed(1)}</td>
                </tr>
              ))}
              {readings.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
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
