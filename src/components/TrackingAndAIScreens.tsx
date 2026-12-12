import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Languages,
  Loader2,
  Radio,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppMode,
  EmergencyPriority,
  Hospital,
  IncidentRecord,
  IncidentStatus,
  ScreenId,
} from '../types';
import { analyzeTextWithAI, translateWithAI } from '../lib/apiClient';
import { PriorityLabel, StatusLabel } from './PriorityTag';

const STATUS_PIPELINE: IncidentStatus[] = [
  'CREATED',
  'QUEUED',
  'RELAYED',
  'DELIVERED',
  'RECEIVED',
  'ACCEPTED',
  'RESOLVED',
];

interface TrackingAndAIScreensProps {
  activeScreen: ScreenId;
  appMode: AppMode;
  incidents: IncidentRecord[];
  selectedIncident: IncidentRecord | null;
  onSelectIncident: (id: string) => void;
  hospitals: Hospital[];
  effectiveOnline: boolean;
  onUpdateIncident: (id: string, patch: Partial<IncidentRecord>) => Promise<void>;
  onHospitalTimeoutEscalate: (incidentId: string) => Promise<void>;
  onNavigate: (s: ScreenId) => void;
}

export const TrackingAndAIScreens: React.FC<TrackingAndAIScreensProps> = ({
  activeScreen,
  appMode,
  incidents,
  selectedIncident,
  onSelectIncident,
  hospitals,
  effectiveOnline,
  onUpdateIncident,
  onHospitalTimeoutEscalate,
  onNavigate,
}) => {
  const [nowMs, setNowMs] = useState(Date.now());
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState<string | null>(null);

  // Responder Priority Override state
  const [overridePriority, setOverridePriority] = useState<EmergencyPriority>('Critical');
  const [overrideReason, setOverrideReason] = useState('');

  // Multilingual screen state
  const [srcText, setSrcText] = useState(
    'ఘాట్ రోడ్ మైల్‌పోస్ట్ 18 దగ్గర కొండచరియలు విరిగిపడ్డాయి. ముగ్గురు చిక్కుకుపోయారు.'
  );
  const [targetLang, setTargetLang] = useState('English');
  const [translationRes, setTranslationRes] = useState<{
    originalText: string;
    detectedSourceLanguage: string;
    targetLanguage: string;
    translatedText: string;
    criticalTermsPreserved: string[];
  } | null>(null);

  // History filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | EmergencyPriority>('ALL');

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const active = selectedIncident || incidents[0] || null;

  const handleRunTriageOnActive = async () => {
    if (!active) return;
    setAiBusy(true);
    setAiErr(null);
    try {
      const { analysis } = await analyzeTextWithAI(
        active.description,
        active.language,
        active.location?.label
      );
      await onUpdateIncident(active.id, {
        aiAnalysis: analysis,
        priority: active.humanOverriddenPriority || analysis.priority,
        packet: { ...active.packet, verificationStatus: 'AI_TRIAGED' },
      });
    } catch (e) {
      setAiErr(e instanceof Error ? e.message : 'AI analysis failed');
    } finally {
      setAiBusy(false);
    }
  };

  const handleApplyPriorityOverride = async () => {
    if (!active || !overrideReason.trim()) return;
    await onUpdateIncident(active.id, {
      humanOverriddenPriority: overridePriority,
      priority: overridePriority,
      overrideReason: overrideReason.trim(),
      packet: { ...active.packet, priority: overridePriority, verificationStatus: 'HUMAN_VERIFIED' },
    });
    setOverrideReason('');
  };

  const handleTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcText.trim()) return;
    setAiBusy(true);
    setAiErr(null);
    try {
      const res = await translateWithAI(srcText.trim(), targetLang);
      setTranslationRes(res);
    } catch (err) {
      setAiErr(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const incidentSelector = (
    <div className="flex flex-wrap items-center justify-between gap-3 glass-surface rounded-xl px-4 py-3">
      <div className="flex items-center gap-2 text-xs text-slate-300">
        <span className="font-semibold text-white">Selected Incident:</span>
        <select
          aria-label="Select active incident"
          value={active?.id || ''}
          onChange={(e) => onSelectIncident(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-xs text-white"
        >
          {incidents.map((inc) => (
            <option key={inc.id} value={inc.id}>
              {inc.id} · {inc.priority} · {inc.status}
            </option>
          ))}
        </select>
      </div>
      {active && <PriorityLabel priority={active.humanOverriddenPriority || active.priority} />}
    </div>
  );

  // SCREEN 6: EMERGENCY AI ANALYSIS SCREEN
  if (activeScreen === 'ai-analysis') {
    return (
      <div className="space-y-6">
        {incidentSelector}
        {!active ? (
          <div className="glass-surface rounded-2xl p-8 text-center text-sm text-slate-400">
            No emergency incidents recorded yet. Activate an SOS or create a report first.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 glass-surface rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-white">Emergency AI Intelligence &amp; Confidence</h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Structured Gemini triage, uncertainty markers, and confidence verification.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!effectiveOnline || aiBusy}
                  onClick={handleRunTriageOnActive}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-2"
                >
                  {aiBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {effectiveOnline ? 'Re-Analyze with Gemini' : 'Offline (Queued)'}
                </button>
              </div>
              {aiErr && <p className="text-xs text-red-300">{aiErr}</p>}

              {active.aiAnalysis ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800">
                      <span className="text-slate-400 block">Classification</span>
                      <span className="text-sm font-semibold text-white mt-0.5 block">
                        {active.aiAnalysis.incidentType}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800">
                      <span className="text-slate-400 block">Detected Language</span>
                      <span className="text-sm font-semibold text-white mt-0.5 block">
                        {active.aiAnalysis.detectedLanguage}
                      </span>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-1.5">
                    <div className="text-xs font-semibold text-slate-300">Priority Assignment Reasoning</div>
                    <p className="text-xs text-slate-200 leading-relaxed">{active.aiAnalysis.priorityReasoning}</p>
                    {active.humanOverriddenPriority && (
                      <p className="text-xs text-amber-300 pt-1">
                        Human Responder Override Applied: {active.humanOverriddenPriority} — {active.overrideReason}
                      </p>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-slate-300 mb-2">
                      Emergency Information Confidence Indicators
                    </h3>
                    <div className="space-y-2.5">
                      {active.aiAnalysis.confidenceItems.map((ci, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-white">
                              {ci.field}: <span className="font-normal text-slate-200">{ci.value}</span>
                            </span>
                            <span className={`font-mono ${ci.verified ? 'text-emerald-400' : 'text-amber-300'}`}>
                              {ci.confidence}% · {ci.verified ? 'Verified' : 'Unverified Flag'} · {ci.source}
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${ci.verified ? 'bg-emerald-500' : 'bg-amber-400'}`}
                              style={{ width: `${Math.min(100, Math.max(5, ci.confidence))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {(active.aiAnalysis.uncertainObservations?.length || 0) > 0 && (
                    <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                      <div className="font-semibold mb-1">Explicitly Marked Uncertain Details</div>
                      <ul className="space-y-1">
                        {active.aiAnalysis.uncertainObservations?.map((u, idx) => (
                          <li key={idx}>· {u}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-6 rounded-xl bg-slate-900/60 border border-slate-800 text-xs text-slate-300">
                  Raw packet description: &ldquo;{active.description}&rdquo; — Click &ldquo;Re-Analyze with Gemini&rdquo; when online to extract structured hazards and confidence metrics.
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-6">
              <div className="glass-surface rounded-2xl p-6 space-y-3">
                <h2 className="text-base font-semibold text-white">Preserved Source Data</h2>
                <p className="text-xs text-slate-300 leading-relaxed">{active.description}</p>
                {active.audioTranscript && (
                  <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800 text-xs text-slate-200">
                    <span className="text-slate-400 block mb-1">Original Voice Transcript</span>
                    {active.audioTranscript}
                  </div>
                )}
                {active.photoDataUrl && (
                  <img
                    src={active.photoDataUrl}
                    alt="Incident attachment"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-48 object-cover rounded-xl border border-slate-800"
                  />
                )}
                <div className="text-xs font-mono text-slate-400 pt-2 border-t border-slate-800">
                  Packet ID: {active.packet.incidentId} · Encryption: {active.packet.encryptionAlg || 'Plaintext SMS'}
                </div>
              </div>

              {appMode === 'RESPONDER_DASHBOARD' ? (
                <div className="glass-surface rounded-2xl p-6 space-y-3 border border-amber-500/30">
                  <h2 className="text-base font-semibold text-white">Responder Priority Override</h2>
                  <p className="text-xs text-slate-400">
                    Human responders always retain final authority over AI severity classifications.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(['Critical', 'High', 'Medium', 'Low'] as EmergencyPriority[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setOverridePriority(p)}
                        className={`min-h-[40px] rounded-lg text-xs font-semibold border ${
                          overridePriority === p
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-900 border-slate-800 text-slate-300'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Reason for priority override..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={!overrideReason.trim()}
                    onClick={handleApplyPriorityOverride}
                    className="w-full min-h-[42px] rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white"
                  >
                    Apply Human Priority Override
                  </button>
                </div>
              ) : (
                <div className="glass-surface rounded-2xl p-5 text-xs text-slate-400">
                  Administrative priority overrides and hospital acceptance controls are isolated in the Simulated Responder Dashboard mode.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // SCREEN 7: LIVE INCIDENT TRACKING SCREEN
  if (activeScreen === 'tracking') {
    const assignedHosp = active?.assignedHospitalId
      ? hospitals.find((h) => h.id === active.assignedHospitalId)
      : null;
    const deadlineMs = active?.hospitalAckDeadline ? new Date(active.hospitalAckDeadline).getTime() : null;
    const secondsLeft = deadlineMs ? Math.max(0, Math.floor((deadlineMs - nowMs) / 1000)) : null;
    const minsLeft = secondsLeft !== null ? Math.floor(secondsLeft / 60) : 0;
    const remSec = secondsLeft !== null ? secondsLeft % 60 : 0;

    return (
      <div className="space-y-6">
        {incidentSelector}
        {!active ? (
          <div className="glass-surface rounded-2xl p-8 text-center text-sm text-slate-400">
            No active incident selected.
          </div>
        ) : (
          <>
            {/* Status Pipeline */}
            <div className="glass-surface rounded-2xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <h1 className="text-xl font-bold text-white">Live Incident Delivery &amp; Rescue Proof</h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Incident {active.id} · Method: {active.method} · {active.isSimulated ? '[SIMULATED RECORD]' : 'Live Session Record'}
                  </p>
                </div>
                <StatusLabel status={active.status} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {STATUS_PIPELINE.map((st) => {
                  const currentIdx = STATUS_PIPELINE.indexOf(
                    active.status === 'REJECTED' || active.status === 'NO_RESPONSE' ? 'RECEIVED' : active.status
                  );
                  const stepIdx = STATUS_PIPELINE.indexOf(st);
                  const reached = stepIdx <= currentIdx;
                  return (
                    <div
                      key={st}
                      className={`p-3 rounded-xl border text-center ${
                        reached
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                          : 'bg-slate-900/60 border-slate-800 text-slate-500'
                      }`}
                    >
                      <div className="text-[11px] font-mono font-semibold">{st}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Rescue Delivery Proof Log */}
              <div className="lg:col-span-7 glass-surface rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">Rescue Delivery Proof Chain</h2>
                  <span className="text-xs font-mono text-slate-400">{active.deliveryProof.length} events</span>
                </div>
                <div className="space-y-3">
                  {active.deliveryProof.map((ev) => (
                    <div key={ev.id} className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-white">{ev.actor}</span>
                          <span className="text-slate-500">·</span>
                          <span className="font-mono text-sky-300">{ev.endpoint}</span>
                          {ev.simulated && <span className="text-amber-300 font-mono">[SIMULATED]</span>}
                        </div>
                        <p className="text-xs text-slate-300">{ev.note}</p>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Hospital SLA Timer + Relay Chain */}
              <div className="lg:col-span-5 space-y-6">
                <div className="glass-surface rounded-2xl p-6 space-y-3">
                  <h2 className="text-base font-semibold text-white">Hospital Acknowledgement SLA</h2>
                  {assignedHosp ? (
                    <>
                      <div className="text-sm font-semibold text-white">{assignedHosp.name}</div>
                      <div className="text-xs text-slate-400">
                        Status: <span className="text-slate-200 font-semibold">{active.hospitalAckStatus || 'PENDING'}</span> · Endpoint marked [SIMULATED]
                      </div>
                      {active.hospitalAckStatus === 'PENDING' && secondsLeft !== null && (
                        <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-between">
                          <span className="text-xs text-amber-200 inline-flex items-center gap-1.5">
                            <Clock className="w-4 h-4" />
                            5-Min Timeout Window
                          </span>
                          <span className="font-mono text-base font-bold text-amber-300">
                            {String(minsLeft).padStart(2, '0')}:{String(remSec).padStart(2, '0')}
                          </span>
                        </div>
                      )}
                      {active.hospitalAckStatus === 'PENDING' && (
                        <button
                          type="button"
                          onClick={() => onHospitalTimeoutEscalate(active.id)}
                          className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-orange-600/80 hover:bg-orange-600 text-xs font-semibold text-white"
                        >
                          Simulate 5-Min Timeout &amp; Escalate Alternate
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-400">No hospital requested yet for this packet.</p>
                      <button
                        type="button"
                        onClick={() => onNavigate('hospitals')}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
                      >
                        Discover &amp; Notify Nearest Hospital
                      </button>
                    </div>
                  )}
                </div>

                <div className="glass-surface rounded-2xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-white">Mesh Relay Hops</h2>
                    <span className="text-xs font-mono text-slate-400">{active.relayChain.length} hops</span>
                  </div>
                  {active.relayChain.length === 0 ? (
                    <p className="text-xs text-slate-400">Direct device submission (0 intermediate relay hops).</p>
                  ) : (
                    <div className="space-y-2">
                      {active.relayChain.map((hop) => (
                        <div key={hop.hopId} className="p-3 rounded-xl bg-slate-900/75 border border-slate-800 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white inline-flex items-center gap-1.5">
                              <Radio className="w-3.5 h-3.5 text-orange-400" />
                              {hop.deviceName}
                            </span>
                            <span className="font-mono text-slate-400">{hop.transport}</span>
                          </div>
                          <div className="text-slate-400 mt-1 flex items-center justify-between">
                            <span>{hop.deviceType}</span>
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <ShieldCheck className="w-3 h-3" /> {hop.encrypted ? 'Encrypted' : 'Plain'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  // SCREEN 15: MULTILINGUAL TRANSLATION SCREEN
  if (activeScreen === 'translate') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleTranslate} className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Languages className="w-5 h-5 text-sky-400" />
            <div>
              <h1 className="text-xl font-bold text-white">Multilingual Emergency Translator</h1>
              <p className="text-xs text-slate-400">
                Supports Telugu, Hindi, English, Tamil, Kannada, Spanish, Arabic &amp; preserves original messages.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="trans-input" className="block text-xs font-medium text-slate-300 mb-1.5">
              Emergency Message (Any Language)
            </label>
            <textarea
              id="trans-input"
              rows={4}
              value={srcText}
              onChange={(e) => setSrcText(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-sm text-white"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSrcText('ఇక్కడ భవనం కూలిపోయింది, నలుగురు లోపల చిక్కుకున్నారు!')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200 hover:bg-slate-700"
            >
              Telugu Sample
            </button>
            <button
              type="button"
              onClick={() => setSrcText('तुरंत एम्बुलेंस भेजें, दो लोगों को गंभीर चोट लगी है।')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200 hover:bg-slate-700"
            >
              Hindi Sample
            </button>
            <button
              type="button"
              onClick={() => setSrcText('Immediate evacuation needed at River Bridge 4, water rising rapidly.')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200 hover:bg-slate-700"
            >
              English Sample
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <select
              aria-label="Target language"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
            >
              <option>English</option>
              <option>Telugu</option>
              <option>Hindi</option>
              <option>Tamil</option>
              <option>Kannada</option>
              <option>Spanish</option>
              <option>Arabic</option>
            </select>
            <button
              type="submit"
              disabled={!effectiveOnline || aiBusy || !srcText.trim()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-sm font-semibold text-white inline-flex items-center gap-2"
            >
              {aiBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Languages className="w-4 h-4" />}
              Translate with Gemini
            </button>
          </div>
          {aiErr && <p className="text-xs text-red-300">{aiErr}</p>}
        </form>

        <div className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-white">Side-by-Side Verified Output</h2>
          {!translationRes ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Run translation to view preserved original text alongside the translated rescue briefing.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800">
                <div className="text-xs text-slate-400 mb-1">
                  Original ({translationRes.detectedSourceLanguage}) — Preserved Verbatim
                </div>
                <p className="text-sm text-slate-200">{translationRes.originalText}</p>
              </div>
              <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/30">
                <div className="text-xs text-sky-300 mb-1">Translated ({translationRes.targetLanguage})</div>
                <p className="text-sm font-medium text-white">{translationRes.translatedText}</p>
              </div>
              {translationRes.criticalTermsPreserved.length > 0 && (
                <div className="text-xs text-slate-300">
                  Critical entities preserved: {translationRes.criticalTermsPreserved.join(' · ')}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // SCREEN 17: EMERGENCY HISTORY
  const filtered = incidents.filter((inc) => {
    const matchesPriority = priorityFilter === 'ALL' || (inc.humanOverriddenPriority || inc.priority) === priorityFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      inc.id.toLowerCase().includes(q) ||
      inc.description.toLowerCase().includes(q) ||
      (inc.location?.label || '').toLowerCase().includes(q);
    return matchesPriority && matchesSearch;
  });

  return (
    <div className="glass-surface rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Emergency History &amp; Packet Archive</h1>
          <p className="text-xs text-slate-400 mt-1">
            Persistent IndexedDB &amp; server-synchronized records ({filtered.length} shown).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ID, location, notes..."
              className="pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500"
            />
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
            {(['ALL', 'Critical', 'High', 'Medium', 'Low'] as const).map((pf) => (
              <button
                key={pf}
                type="button"
                onClick={() => setPriorityFilter(pf)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                  priorityFilter === pf ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {pf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400">No matching emergency packets found.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-3 font-medium">Incident ID</th>
                <th className="py-2.5 px-3 font-medium">Method</th>
                <th className="py-2.5 px-3 font-medium">Priority</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Sync</th>
                <th className="py-2.5 px-3 font-medium text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((inc) => (
                <tr
                  key={inc.id}
                  onClick={() => {
                    onSelectIncident(inc.id);
                    onNavigate('tracking');
                  }}
                  className="hover:bg-slate-800/50 cursor-pointer transition-colors"
                >
                  <td className="py-3 px-3 font-mono font-semibold text-white">
                    {inc.id}
                    {inc.isSimulated && <span className="ml-2 text-[10px] text-amber-300">[SIM]</span>}
                  </td>
                  <td className="py-3 px-3 text-slate-300">{inc.method}</td>
                  <td className="py-3 px-3">
                    <PriorityLabel priority={inc.humanOverriddenPriority || inc.priority} />
                  </td>
                  <td className="py-3 px-3">
                    <StatusLabel status={inc.status} />
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-300">
                    {inc.syncedToServer ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Synced
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5" /> Outbox
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-400">
                    {new Date(inc.createdAt).toLocaleTimeString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
