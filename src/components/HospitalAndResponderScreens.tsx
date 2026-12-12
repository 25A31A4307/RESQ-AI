import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  Building2,
  CheckCircle2,
  Download,
  GitMerge,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AppSettings,
  CrossReportFusionResult,
  GeoLocation,
  Hospital,
  IncidentRecord,
  RescueTeam,
  ScreenId,
} from '../types';
import { recommendHospitals } from '../lib/relayProtocol';
import { runCrossReportIntelligence } from '../lib/apiClient';
import { PriorityLabel, StatusLabel } from './PriorityTag';
import { TacticalMap } from './TacticalMap';
import { usePWAInstall } from '../lib/usePWAInstall';

interface HospitalAndResponderScreensProps {
  activeScreen: ScreenId;
  incidents: IncidentRecord[];
  selectedIncident: IncidentRecord | null;
  onSelectIncident: (id: string) => void;
  hospitals: Hospital[];
  rescueTeams: RescueTeam[];
  userLocation: GeoLocation | null;
  effectiveOnline: boolean;
  onAssignHospital: (incidentId: string, hospitalId: string) => Promise<void>;
  onHospitalDecision: (
    hospitalId: string,
    incidentId: string,
    decision: 'ACCEPTED' | 'REJECTED' | 'NO_RESPONSE'
  ) => Promise<void>;
  onAssignRescueTeam: (teamId: string, incidentId: string, status: RescueTeam['status']) => Promise<void>;
  onMergeReports: (fusion: CrossReportFusionResult) => Promise<void>;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onPurgeExpired: () => Promise<number>;
  onClearAllLocal: () => Promise<void>;
  onNavigate: (s: ScreenId) => void;
}

export const HospitalAndResponderScreens: React.FC<HospitalAndResponderScreensProps> = ({
  activeScreen,
  incidents,
  selectedIncident,
  onSelectIncident,
  hospitals,
  rescueTeams,
  userLocation,
  effectiveOnline,
  onAssignHospital,
  onHospitalDecision,
  onAssignRescueTeam,
  onMergeReports,
  settings,
  onUpdateSettings,
  onPurgeExpired,
  onClearAllLocal,
  onNavigate,
}) => {
  const active = selectedIncident || incidents[0] || null;
  const [fusionBusy, setFusionBusy] = useState(false);
  const [fusionErr, setFusionErr] = useState<string | null>(null);
  const [fusionResult, setFusionResult] = useState<CrossReportFusionResult | null>(null);
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>(() =>
    incidents.slice(0, 3).map((i) => i.id)
  );
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // SCREEN 12: HOSPITAL DISCOVERY SCREEN
  if (activeScreen === 'hospitals') {
    const recommendations = recommendHospitals(
      active?.location || userLocation,
      hospitals,
      active?.humanOverriddenPriority || active?.priority || 'High'
    );

    return (
      <div className="space-y-6">
        <TacticalMap
          incidents={incidents}
          hospitals={hospitals}
          rescueTeams={rescueTeams}
          selectedIncidentId={active?.id}
          userLocation={userLocation}
          onSelectIncident={onSelectIncident}
        />

        <div className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-white">Dynamic Hospital Discovery &amp; Route Recommendation</h1>
              <p className="text-xs text-slate-400 mt-1">
                Ranked by real Haversine distance, trauma level, ICU availability, and ER wait time. Requests target simulated hospital endpoints.
              </p>
            </div>
            {active && <PriorityLabel priority={active.humanOverriddenPriority || active.priority} />}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recommendations.map((rec, idx) => {
              const isAssigned = active?.assignedHospitalId === rec.hospital.id;
              return (
                <div
                  key={rec.hospital.id}
                  className={`p-5 rounded-2xl border flex flex-col justify-between gap-4 ${
                    isAssigned
                      ? 'bg-emerald-500/10 border-emerald-500/40'
                      : 'bg-slate-900/75 border-slate-800'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-mono text-emerald-400">
                          {idx === 0 ? 'Recommended Primary' : `Option ${idx + 1}`} · Match {rec.suitabilityScore}%
                        </div>
                        <h2 className="text-base font-semibold text-white mt-0.5">{rec.hospital.name}</h2>
                      </div>
                      <span className="font-mono text-xs text-slate-300 whitespace-nowrap">{rec.distanceKm} km</span>
                    </div>
                    <p className="text-xs text-slate-400">{rec.hospital.address}</p>
                    <div className="text-xs text-slate-200">{rec.routeSummary}</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-300 pt-1">
                      <span>{rec.hospital.traumaLevel}</span>
                      <span>·</span>
                      <span className="font-mono">{rec.hospital.icuBedsAvailable} ICU beds</span>
                      <span>·</span>
                      <span className="font-mono">{rec.hospital.erWaitMinutes}m wait</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-800/80">
                    <span className="text-[11px] font-mono text-amber-300">
                      {rec.hospital.isSimulatedEndpoint ? '[SIMULATED ENDPOINT]' : 'LIVE'}
                    </span>
                    {active && (
                      <button
                        type="button"
                        onClick={() => onAssignHospital(active.id, rec.hospital.id)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        {isAssigned ? 'Notification Sent' : `Notify for ${active.id}`}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 13: HOSPITAL ACKNOWLEDGEMENT DASHBOARD
  if (activeScreen === 'hospital-ack') {
    const pendingOrAssigned = incidents.filter((i) => i.assignedHospitalId || i.status === 'DELIVERED' || i.status === 'RECEIVED');

    return (
      <div className="space-y-6">
        <div className="glass-surface rounded-2xl p-6 space-y-2 border border-amber-500/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xl font-bold text-white">Simulated Hospital Acknowledgement Console</h1>
            <span className="text-xs font-mono text-amber-300">[SIMULATED HOSPITAL ENDPOINTS]</span>
          </div>
          <p className="text-xs text-slate-300">
            Hospital confirmations below are explicitly marked simulated for demonstration. Configurable acknowledgement SLA: <span className="font-mono text-white">{settings.ackTimeoutSeconds}s</span>.
          </p>
        </div>

        <div className="space-y-4">
          {pendingOrAssigned.map((inc) => {
            const hosp = hospitals.find((h) => h.id === inc.assignedHospitalId) || hospitals[0];
            return (
              <div key={inc.id} className="glass-surface rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm font-bold text-white">{inc.id}</span>
                    <PriorityLabel priority={inc.humanOverriddenPriority || inc.priority} />
                    <StatusLabel status={inc.status} />
                  </div>
                  <p className="text-xs text-slate-300">{inc.description}</p>
                  <div className="text-xs text-slate-400">
                    Target Facility: <span className="text-white font-medium">{hosp.name}</span> · Ack State: <span className="font-mono text-amber-300">{inc.hospitalAckStatus || 'NONE'}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onHospitalDecision(hosp.id, inc.id, 'ACCEPTED')}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Accept [SIM]
                  </button>
                  <button
                    type="button"
                    onClick={() => onHospitalDecision(hosp.id, inc.id, 'REJECTED')}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-red-600/85 hover:bg-red-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" />
                    Reject [SIM]
                  </button>
                  <button
                    type="button"
                    onClick={() => onHospitalDecision(hosp.id, inc.id, 'NO_RESPONSE')}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-orange-600/85 hover:bg-orange-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <AlertTriangle className="w-4 h-4" />
                    No Response / Escalate
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // SCREEN 14: RESCUE TEAM DASHBOARD (+ Live Operations Overview)
  if (activeScreen === 'rescue-teams') {
    const totalActive = incidents.filter((i) => i.status !== 'RESOLVED').length;
    const criticalCount = incidents.filter((i) => (i.humanOverriddenPriority || i.priority) === 'Critical').length;
    const pendingCount = incidents.filter((i) => !i.syncedToServer || i.status === 'QUEUED').length;
    const deliveredCount = incidents.filter((i) => ['DELIVERED', 'RECEIVED', 'ACCEPTED', 'RESOLVED'].includes(i.status)).length;
    const ackCount = incidents.filter((i) => i.hospitalAckStatus === 'ACCEPTED').length;
    const availTeams = rescueTeams.filter((t) => t.status === 'AVAILABLE').length;

    return (
      <div className="space-y-6">
        {/* Live Operations KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Active Incidents', val: totalActive, color: 'text-white' },
            { label: 'Critical Priority', val: criticalCount, color: 'text-red-400' },
            { label: 'Pending Outbox', val: pendingCount, color: 'text-amber-300' },
            { label: 'Delivered Reports', val: deliveredCount, color: 'text-sky-300' },
            { label: 'Hospital Acks', val: ackCount, color: 'text-emerald-400' },
            { label: 'Available Units', val: availTeams, color: 'text-emerald-300' },
          ].map((kpi) => (
            <div key={kpi.label} className="glass-surface rounded-2xl p-4">
              <div className="text-[11px] text-slate-400">{kpi.label}</div>
              <div className={`mt-1 text-2xl font-bold font-mono ${kpi.color}`}>{kpi.val}</div>
            </div>
          ))}
        </div>

        <TacticalMap
          incidents={incidents}
          hospitals={hospitals}
          rescueTeams={rescueTeams}
          selectedIncidentId={active?.id}
          userLocation={userLocation}
          onSelectIncident={onSelectIncident}
        />

        {/* Severity & Delivery Distribution Bar Visual */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 glass-surface rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-red-400" />
              <h2 className="text-base font-semibold text-white">Severity Breakdown</h2>
            </div>
            {(['Critical', 'High', 'Medium', 'Low'] as const).map((lvl) => {
              const count = incidents.filter((i) => (i.humanOverriddenPriority || i.priority) === lvl).length;
              const pct = incidents.length ? Math.round((count / incidents.length) * 100) : 0;
              const barColor =
                lvl === 'Critical' ? 'bg-red-500' : lvl === 'High' ? 'bg-orange-500' : lvl === 'Medium' ? 'bg-amber-400' : 'bg-sky-400';
              return (
                <div key={lvl} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">{lvl}</span>
                    <span className="font-mono text-slate-400">{count} ({pct}%)</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Rescue Team Resource Coordination */}
          <div className="lg:col-span-7 glass-surface rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Ambulance className="w-5 h-5 text-amber-300" />
                <h2 className="text-base font-semibold text-white">Emergency Resource Coordination</h2>
              </div>
              <span className="text-xs font-mono text-slate-400">{rescueTeams.length} units</span>
            </div>

            <div className="space-y-3">
              {rescueTeams.map((team) => (
                <div key={team.id} className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-white">{team.callsign}</span>
                      <span className="text-slate-400">· {team.type}</span>
                      <span className={`font-mono ${team.status === 'AVAILABLE' ? 'text-emerald-400' : 'text-amber-300'}`}>
                        · {team.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      Equipment: {team.equipment.join(', ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {active && team.status === 'AVAILABLE' && (
                      <button
                        type="button"
                        onClick={() => onAssignRescueTeam(team.id, active.id, 'EN_ROUTE')}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        Dispatch to {active.id}
                      </button>
                    )}
                    {team.status !== 'AVAILABLE' && (
                      <button
                        type="button"
                        onClick={() => onAssignRescueTeam(team.id, '', 'AVAILABLE')}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 whitespace-nowrap"
                      >
                        Mark Available
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 16: CROSS-REPORT INTELLIGENCE DASHBOARD
  if (activeScreen === 'cross-report') {
    const toggleId = (id: string) => {
      setSelectedReportIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    const handleRunFusion = async () => {
      setFusionBusy(true);
      setFusionErr(null);
      try {
        const chosen = incidents.filter((i) => selectedReportIds.includes(i.id));
        const { fusion } = await runCrossReportIntelligence(chosen.length >= 2 ? chosen : incidents.slice(0, 4));
        setFusionResult(fusion);
      } catch (e) {
        setFusionErr(e instanceof Error ? e.message : 'Cross-report intelligence failed.');
      } finally {
        setFusionBusy(false);
      }
    };

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <GitMerge className="w-5 h-5 text-sky-400" />
            <div>
              <h1 className="text-lg font-bold text-white">Cross-Report Source Selector</h1>
              <p className="text-xs text-slate-400">Select 2 or more incoming reports to detect duplicates, contradictions, and misinformation risk.</p>
            </div>
          </div>

          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {incidents.map((inc) => {
              const checked = selectedReportIds.includes(inc.id);
              return (
                <label
                  key={inc.id}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${
                    checked ? 'bg-sky-500/15 border-sky-500/40' : 'bg-slate-900/70 border-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleId(inc.id)}
                    className="mt-1 accent-sky-500"
                  />
                  <div className="min-w-0 text-xs">
                    <div className="font-mono font-semibold text-white">
                      {inc.id} · {inc.method}
                    </div>
                    <p className="text-slate-300 line-clamp-2 mt-0.5">{inc.description}</p>
                  </div>
                </label>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!effectiveOnline || fusionBusy || incidents.length < 2}
            onClick={handleRunFusion}
            className="w-full min-h-[46px] rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-sm font-semibold text-white inline-flex items-center justify-center gap-2"
          >
            {fusionBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitMerge className="w-4 h-4" />}
            Run Gemini Cross-Report Fusion
          </button>
          {fusionErr && <p className="text-xs text-red-300">{fusionErr}</p>}
        </div>

        <div className="lg:col-span-7 glass-surface rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-white">Consolidated Intelligence &amp; Contradiction Audit</h2>
          {!fusionResult ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Select reports and run Cross-Report Fusion to generate a unified incident report while preserving raw sources.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                <PriorityLabel priority={fusionResult.recommendedPriority} />
                <span className={`font-mono font-semibold ${fusionResult.misinformationRisk === 'HIGH' ? 'text-red-400' : fusionResult.misinformationRisk === 'MEDIUM' ? 'text-amber-300' : 'text-emerald-400'}`}>
                  Misinformation Risk: {fusionResult.misinformationRisk}
                </span>
              </div>

              <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800">
                <div className="font-semibold text-white mb-1">Consolidated Incident Briefing</div>
                <p className="text-slate-200 leading-relaxed">{fusionResult.consolidatedSummary}</p>
                <div className="mt-2 text-slate-400 font-mono">
                  Preserved Sources: {fusionResult.sourceReportIds.join(', ')}
                </div>
              </div>

              {fusionResult.duplicatePairs.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1">
                  <div className="font-semibold text-amber-200">Detected Potential Duplicates</div>
                  {fusionResult.duplicatePairs.map((dp, i) => (
                    <div key={i} className="text-slate-200">
                      · <span className="font-mono">{dp.idA}</span> ↔ <span className="font-mono">{dp.idB}</span>: {dp.similarityReason}
                    </div>
                  ))}
                </div>
              )}

              {fusionResult.contradictions.length > 0 && (
                <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 space-y-1">
                  <div className="font-semibold text-red-200">Contradictions Requiring Human Verification</div>
                  {fusionResult.contradictions.map((c, i) => (
                    <div key={i} className="text-slate-200">
                      · <span className="font-semibold">{c.topic}:</span> {c.details}
                    </div>
                  ))}
                </div>
              )}

              {fusionResult.missingInformation.length > 0 && (
                <div>
                  <div className="font-semibold text-slate-300 mb-1">Missing Field Details</div>
                  <ul className="space-y-1 text-slate-300">
                    {fusionResult.missingInformation.map((m, i) => (
                      <li key={i}>· {m}</li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  void onMergeReports(fusionResult);
                  onNavigate('tracking');
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
              >
                Create Fused Master Incident (Preserving Originals)
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // SCREEN 18: PRIVACY & SETTINGS
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 glass-surface rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Lock className="w-5 h-5 text-emerald-400" />
          <div>
            <h1 className="text-xl font-bold text-white">Privacy, Security &amp; Timeout Settings</h1>
            <p className="text-xs text-slate-400">
              Minimize personal data collection, encrypt mesh envelopes, and configure hospital SLA timers.
            </p>
          </div>
        </div>

        <div className="space-y-4 text-xs">
          <label className="flex items-center justify-between p-4 rounded-xl bg-slate-900/75 border border-slate-800 cursor-pointer">
            <div>
              <div className="font-semibold text-white">Encrypt Local &amp; Mesh Packets (AES-GCM-256)</div>
              <div className="text-slate-400 mt-0.5">Seals emergency packet payloads via WebCrypto where supported.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.encryptLocalPackets}
              onChange={(e) => onUpdateSettings({ encryptLocalPackets: e.target.checked })}
              className="w-5 h-5 accent-emerald-500"
            />
          </label>

          <label className="flex items-center justify-between p-4 rounded-xl bg-slate-900/75 border border-slate-800 cursor-pointer">
            <div>
              <div className="font-semibold text-white">Data Minimization Mode</div>
              <div className="text-slate-400 mt-0.5">Zero account login; omit personal identifiers unless explicitly provided.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.minimizePersonalData}
              onChange={(e) => onUpdateSettings({ minimizePersonalData: e.target.checked })}
              className="w-5 h-5 accent-emerald-500"
            />
          </label>

          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-white">Hospital Acknowledgement Timeout</div>
              <div className="text-slate-400 mt-0.5">Default 5 minutes (300s). Can be lowered for rapid demonstrations.</div>
            </div>
            <select
              aria-label="Hospital acknowledgement timeout"
              value={settings.ackTimeoutSeconds}
              onChange={(e) => onUpdateSettings({ ackTimeoutSeconds: Number(e.target.value) })}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono text-white"
            >
              <option value={300}>300s (5 minutes)</option>
              <option value={60}>60s (1 minute)</option>
              <option value={15}>15s (Fast Demo)</option>
            </select>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-white">Local Data Retention Window</div>
              <div className="text-slate-400 mt-0.5">Automatically expire local IndexedDB incident copies after set days.</div>
            </div>
            <select
              aria-label="Data retention days"
              value={settings.retentionDays}
              onChange={(e) => onUpdateSettings({ retentionDays: Number(e.target.value) })}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono text-white"
            >
              <option value={1}>1 Day</option>
              <option value={7}>7 Days</option>
              <option value={14}>14 Days</option>
              <option value={30}>30 Days</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={async () => {
              const removed = await onPurgeExpired();
              setSettingsNotice(`Purged ${removed} expired local incident records.`);
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center gap-2"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Run Retention Cleanup
          </button>
          <button
            type="button"
            onClick={async () => {
              await onClearAllLocal();
              setSettingsNotice('Cleared local IndexedDB incident vault.');
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-xs font-semibold text-red-200 inline-flex items-center gap-2"
          >
            <Trash2 className="w-4 h-4" />
            Wipe Local IndexedDB
          </button>
        </div>
        {settingsNotice && <p className="text-xs text-emerald-300">{settingsNotice}</p>}
      </div>

      <div className="lg:col-span-5 space-y-6">
        <div className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-5 h-5 text-sky-400" />
            <h2 className="text-base font-semibold text-white">Install RESQ AI Offline PWA</h2>
          </div>
          <p className="text-xs text-slate-300">
            Install to home screen so emergency SOS screens, IndexedDB storage, and tactical maps load immediately even with zero internet.
          </p>
          {isInstalled ? (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200">
              Running in installed standalone PWA mode.
            </div>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="w-full min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-semibold text-white inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Install RESQ AI App
            </button>
          ) : isIOS ? (
            <>
              <button
                type="button"
                onClick={() => setShowIOSGuide((v) => !v)}
                className="w-full min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white"
              >
                Show iOS Home Screen Install Steps
              </button>
              {showIOSGuide && (
                <p className="text-xs text-slate-300 p-3 rounded-xl bg-slate-900 border border-slate-800">
                  1. Tap the Share button in Safari. 2. Select &ldquo;Add to Home Screen&rdquo;.
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-400">
              Service worker precaching is active. Use your browser&apos;s address bar install menu if the prompt is suppressed inside an embedded preview frame.
            </p>
          )}
        </div>

        <div className="glass-surface rounded-2xl p-6 space-y-2 text-xs text-slate-300">
          <h2 className="text-base font-semibold text-white">Server &amp; Environment Setup</h2>
          <p>
            All Gemini API calls run securely on the Express server (<code className="text-sky-300">/api/ai/*</code>) using <code className="text-sky-300">GEMINI_API_KEY</code> configured via Secrets.
          </p>
          <p className="text-slate-400">
            Cellular SMS webhook endpoint: <code className="text-sky-300">POST /api/sms/webhook</code>. Native BLE, Wi-Fi Direct, and background SMS receivers are provided in the Android Kotlin Companion tab.
          </p>
        </div>
      </div>
    </div>
  );
};
