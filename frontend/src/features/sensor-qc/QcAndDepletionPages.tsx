import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { AnimatedNumber } from '../../components/AnimatedNumber';
import { apiFetch } from '../../services/api';
import { useAppStore } from '../../stores/useAppStore';
import { StationSelectorBar } from '../stations/MonitoringAndTwinPages';

export const SensorQcCentrePage: React.FC = () => {
  const { selectedStationCode } = useAppStore();
  const { data: twin } = useQuery({
    queryKey: ['digital-twin', selectedStationCode],
    queryFn: () => apiFetch(`/stations/${selectedStationCode}/profile?limit=180`),
  });
  const { data: qcEvents } = useQuery({
    queryKey: ['qc-events', selectedStationCode],
    queryFn: () => apiFetch(`/telemetry/qc-events?station_code=${selectedStationCode}&limit=50`),
  });

  const series = (twin?.series || []).map((s: any) => ({
    time: s.timestamp.slice(5, 16).replace('T', ' '),
    raw: s.raw_value_m_bgl,
    validated: s.validated_value_m_bgl,
    qc_status: s.qc_status,
  }));

  const health = twin?.sensor_health || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-[#0F2942]">Sensor Quality Control (QC) Centre</h1>
          <p className="text-xs text-slate-600">
            4-layer strictly causal QC: Deterministic Rules, Hampel/MAD/CUSUM/Flatline, Causal IsolationForest, and Cross-Station Validation.
          </p>
        </div>
        <StationSelectorBar />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="aqua-pop-card gsap-pop gsap-hover-pop p-4 border-t-2 border-t-[#0F2942]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Sensor Health Score</div>
          <div className="text-2xl font-bold text-[#0F2942] mt-1.5 tabular-nums">
            <AnimatedNumber value={health.overall_score} suffix="/100" />
          </div>
          <div className="text-[11px] text-teal-700 font-semibold mt-1">{health.status || 'UNKNOWN'}</div>
        </div>
        <div className="aqua-pop-card gsap-pop gsap-hover-pop p-4 border-t-2 border-t-teal-600">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Data Completeness</div>
          <div className="text-2xl font-bold text-teal-700 mt-1.5 tabular-nums">
            <AnimatedNumber value={health.data_completeness_pct ?? 0} decimals={1} suffix="%" />
          </div>
          <div className="text-[11px] text-slate-500 mt-1">6-hour expected cadence</div>
        </div>
        <div className="aqua-pop-card gsap-pop gsap-hover-pop p-4 border-t-2 border-t-amber-500">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Fault Rate</div>
          <div className="text-2xl font-bold text-amber-600 mt-1.5 tabular-nums">
            <AnimatedNumber value={health.fault_rate_pct ?? 0} decimals={1} suffix="%" />
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Quarantined prior to ML</div>
        </div>
        <div className="aqua-pop-card gsap-pop gsap-hover-pop p-4 border-t-2 border-t-[#0F2942]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">RTU Battery / Signal</div>
          <div className="text-xl font-bold text-[#0F2942] mt-1.5 tabular-nums font-mono">
            {health.battery_voltage ?? '—'}V / {health.signal_csq ?? '—'} CSQ
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Hardware telemetry health</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-[#0F2942] mb-1">Raw Telemetry vs QC-Cleaned Signal</h2>
        <p className="text-xs text-slate-500 mb-4">Quarantined spikes/sentinels appear on the dashed raw line and are explicitly omitted from the clean series.</p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} minTickGap={24} />
              <YAxis reversed domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="raw" name="Raw Input (m_bgl)" stroke="#DC2626" strokeDasharray="3 3" dot={false} />
              <Line type="monotone" dataKey="validated" name="Validated Clean Series (m_bgl)" stroke="#0D9488" strokeWidth={2} dot={false} connectNulls={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-[#0F2942]">QC Audit & Gap Event Log</div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2 font-semibold">Timestamp</th>
                <th className="px-4 py-2 font-semibold">Category</th>
                <th className="px-4 py-2 font-semibold">Fault Type</th>
                <th className="px-4 py-2 font-semibold">Status</th>
                <th className="px-4 py-2 font-semibold">Fault / Depl Score</th>
                <th className="px-4 py-2 font-semibold">Explainable Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(qcEvents || []).map((ev: any) => (
                <tr key={ev.id}>
                  <td className="px-4 py-2 tabular-nums whitespace-nowrap">{ev.timestamp.slice(0, 19).replace('T', ' ')}</td>
                  <td className="px-4 py-2 font-semibold">{ev.event_category}</td>
                  <td className="px-4 py-2">{ev.fault_type}</td>
                  <td className="px-4 py-2">{ev.qc_status}</td>
                  <td className="px-4 py-2 tabular-nums">
                    {ev.sensor_fault_score} / {ev.depletion_score}
                  </td>
                  <td className="px-4 py-2 text-slate-600">{ev.explanation}</td>
                </tr>
              ))}
              {(!qcEvents || qcEvents.length === 0) && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No fault or gap events detected for {selectedStationCode}.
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

export const FaultVsDepletionPage: React.FC = () => {
  const { selectedStationCode } = useAppStore();
  const { data: twin } = useQuery({
    queryKey: ['digital-twin', selectedStationCode],
    queryFn: () => apiFetch(`/stations/${selectedStationCode}/profile?limit=60`),
  });
  const { data: readings } = useQuery({
    queryKey: ['validated-readings', selectedStationCode],
    queryFn: () => apiFetch(`/telemetry/validated-readings?station_code=${selectedStationCode}&limit=40`),
  });

  const risk = twin?.risk_assessment || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-[#0F2942]">Fault vs Genuine Depletion Discrimination</h1>
          <p className="text-xs text-slate-600">
            Independent `SensorFaultAssessment` and `AquiferDepletionAssessment` outputs across 5 evidence dimensions.
          </p>
        </div>
        <StationSelectorBar />
      </div>

      {/* 5-Assessment Matrix */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { k: '1. SENSOR_HEALTH', v: risk.sensor_health_status || '—' },
          { k: '2. GROUNDWATER_TREND', v: risk.groundwater_trend || '—' },
          { k: '3. DEPLETION_RISK', v: risk.depletion_risk_level || '—' },
          { k: '4. DATA_CONFIDENCE', v: risk.data_confidence || '—' },
          { k: '5. CRISIS_STATUS', v: risk.crisis_status || '—' },
        ].map((item) => (
          <div key={item.k} className="bg-white border border-slate-200 rounded-lg p-3.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">{item.k}</div>
            <div className="text-sm font-semibold text-[#0F2942] mt-1">{item.v}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-800">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            Sensor Fault Assessment Principle
          </div>
          <p className="text-xs text-slate-600">
            Isolated spikes, sentinels (-999/9999), flatlines, unit mismatches, and uncorroborated calibration drift are quarantined with `forecast_eligible=false` so faulty sensors never trigger false pumping bans.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-teal-800">
            <ShieldCheck className="h-4 w-4 text-teal-600" />
            Aquifer Depletion Assessment Principle
          </div>
          <p className="text-xs text-slate-600">
            Sustained multi-step drawdown crossing station-specific thresholds, corroborated by nearby comparable-aquifer peers, rainfall deficit, or pumping discharge, is preserved as genuine depletion.
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-[#0F2942]">
          Per-Reading Dual Assessment Scores ({selectedStationCode})
        </div>
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2">Timestamp</th>
                <th className="px-4 py-2">Raw (m)</th>
                <th className="px-4 py-2">QC Status</th>
                <th className="px-4 py-2">Fault Score</th>
                <th className="px-4 py-2">Depletion Score</th>
                <th className="px-4 py-2">Forecast Eligible</th>
                <th className="px-4 py-2">Detection Layers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(readings || []).map((r: any) => (
                <tr key={r.id}>
                  <td className="px-4 py-2 tabular-nums">{r.timestamp.slice(0, 19).replace('T', ' ')}</td>
                  <td className="px-4 py-2 tabular-nums">{r.raw_value_m_bgl}</td>
                  <td className="px-4 py-2 font-medium">{r.qc_status}</td>
                  <td className="px-4 py-2 tabular-nums">{r.sensor_fault_score}</td>
                  <td className="px-4 py-2 tabular-nums">{r.depletion_score}</td>
                  <td className="px-4 py-2">{r.forecast_eligible ? 'YES' : 'NO (Quarantined)'}</td>
                  <td className="px-4 py-2 text-slate-600">{r.detection_method}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
