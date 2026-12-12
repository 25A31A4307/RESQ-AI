import React, { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  Camera,
  CheckCircle2,
  Loader2,
  MapPin,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneCall,
  Send,
  ShieldAlert,
  Square,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AIAnalysisResult,
  ConnectivityMode,
  EmergencyPriority,
  GeoLocation,
  IncidentRecord,
  ScreenId,
} from '../types';
import { analyzeImageWithAI, analyzeTextWithAI, analyzeVoiceWithAI, submitSmsToWebhook } from '../lib/apiClient';
import { PriorityLabel, StatusLabel } from './PriorityTag';

const SAMPLE_PHOTOS = [
  {
    id: 'accident',
    title: 'Sample: Highway Two-Car Collision',
    url: '/src/assets/images/sample_road_accident_1797044677936.jpg',
    context: 'NH-65 rural highway curve, engine smoke observed, wet road.',
  },
  {
    id: 'landslide',
    title: 'Sample: Mountain Road Mudslide',
    url: '/src/assets/images/sample_landslide_road_1797044676078.jpg',
    context: 'Mountain ghat pass blocked by mudslide and tilted power pole.',
  },
];

interface EmergencyScreensProps {
  activeScreen: ScreenId;
  onNavigate: (s: ScreenId) => void;
  effectiveOnline: boolean;
  userLocation: GeoLocation | null;
  gpsLoading: boolean;
  gpsError: string | null;
  onRefreshGps: () => void;
  onCreateIncident: (params: {
    method: IncidentRecord['method'];
    description: string;
    priority: EmergencyPriority;
    victimCount?: number | null;
    injuryDetails?: string | null;
    language?: string;
    photoDataUrl?: string;
    audioTranscript?: string;
    aiAnalysis?: AIAnalysisResult;
    isSimulated?: boolean;
  }) => Promise<IncidentRecord>;
  incidents: IncidentRecord[];
  onSelectIncident: (id: string) => void;
  onSmsCreated: (inc: IncidentRecord) => void;
}

export const EmergencyActivationScreens: React.FC<EmergencyScreensProps> = ({
  activeScreen,
  onNavigate,
  effectiveOnline,
  userLocation,
  gpsLoading,
  gpsError,
  onRefreshGps,
  onCreateIncident,
  incidents,
  onSelectIncident,
  onSmsCreated,
}) => {
  // SOS Countdown state
  const [sosHoldActive, setSosHoldActive] = useState(false);
  const [sosCountdown, setSosCountdown] = useState<number | null>(null);
  const [sosVictims, setSosVictims] = useState<string>('');
  const [sosNote, setSosNote] = useState('');
  const [sosType, setSosType] = useState('Medical / Accident SOS');
  const [submitting, setSubmitting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice SOS state
  const [recording, setRecording] = useState(false);
  const [audioBlobUrl, setAudioBlobUrl] = useState<string | null>(null);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMime, setAudioMime] = useState<string>('audio/webm');
  const [voiceTranscriptInput, setVoiceTranscriptInput] = useState('');
  const [voiceTargetLang, setVoiceTargetLang] = useState('English');
  const [voiceResult, setVoiceResult] = useState<{ transcript: string; analysis: AIAnalysisResult } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Photo Analysis state
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string>('image/jpeg');
  const [photoContext, setPhotoContext] = useState('');
  const [photoAnalysis, setPhotoAnalysis] = useState<AIAnalysisResult | null>(null);

  // Quick Text state
  const [quickText, setQuickText] = useState('');
  const [quickLang, setQuickLang] = useState('Auto-detect');
  const [quickLocationRef, setQuickLocationRef] = useState('');
  const [quickAnalysis, setQuickAnalysis] = useState<AIAnalysisResult | null>(null);

  // Quick SMS state
  const [smsPhone, setSmsPhone] = useState('+91-98490-55102');
  const [smsText, setSmsText] = useState('');

  useEffect(() => {
    if (sosCountdown === null) return;
    if (sosCountdown === 0) {
      setSosCountdown(null);
      setSosHoldActive(false);
      void triggerInstantSOS();
      return;
    }
    const timer = window.setTimeout(() => setSosCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sosCountdown]);

  const triggerInstantSOS = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const parsedVictims = sosVictims.trim() ? Number.parseInt(sosVictims, 10) : null;
      const desc = sosNote.trim()
        ? `${sosType}: ${sosNote.trim()}`
        : `${sosType} triggered via instant SOS beacon.`;
      const created = await onCreateIncident({
        method: 'SOS_BUTTON',
        description: desc,
        priority: 'Critical',
        victimCount: Number.isFinite(parsedVictims) ? parsedVictims : null,
        injuryDetails: null,
        language: 'English',
      });
      onSelectIncident(created.id);
      setFeedbackMsg(
        effectiveOnline
          ? `SOS packet ${created.id} created and transmitted to RESQ Hub.`
          : `Offline mode active: SOS packet ${created.id} sealed in local IndexedDB queue for mesh relay.`
      );
      onNavigate('tracking');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to create SOS packet.');
    } finally {
      setSubmitting(false);
    }
  };

  const startVoiceRecording = async () => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser microphone capture is unavailable. Use the text/sample voice option below.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      setAudioMime(mimeType);
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        setAudioBlobUrl(URL.createObjectURL(blob));
        const reader = new FileReader();
        reader.onloadend = () => {
          setAudioBase64(typeof reader.result === 'string' ? reader.result : null);
        };
        reader.readAsDataURL(blob);
        stream.getTracks().forEach((t) => t.stop());
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Microphone permission denied.');
    }
  };

  const stopVoiceRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const handleAnalyzeVoice = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      if (!effectiveOnline) {
        const rawText = voiceTranscriptInput.trim() || 'Offline voice SOS audio clip captured (queued for AI transcription).';
        const inc = await onCreateIncident({
          method: 'VOICE_SOS',
          description: rawText,
          priority: 'High',
          audioTranscript: rawText,
          language: voiceTargetLang,
        });
        onSelectIncident(inc.id);
        setFeedbackMsg(`Offline: Voice SOS ${inc.id} queued locally in IndexedDB.`);
        onNavigate('tracking');
        return;
      }

      const res = await analyzeVoiceWithAI({
        audioBase64: audioBase64 || undefined,
        mimeType: audioMime,
        transcriptOverride: voiceTranscriptInput.trim() || undefined,
        targetLanguage: voiceTargetLang,
      });
      setVoiceResult(res);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Voice AI analysis failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmVoiceIncident = async () => {
    if (!voiceResult) return;
    const inc = await onCreateIncident({
      method: 'VOICE_SOS',
      description: voiceResult.analysis.translatedText || voiceResult.transcript,
      priority: voiceResult.analysis.priority,
      victimCount: voiceResult.analysis.victimCount ?? null,
      injuryDetails: voiceResult.analysis.injuryDetails ?? null,
      language: voiceResult.analysis.detectedLanguage,
      audioTranscript: voiceResult.transcript,
      aiAnalysis: voiceResult.analysis,
    });
    onSelectIncident(inc.id);
    onNavigate('ai-analysis');
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoMime(file.type || 'image/jpeg');
    setPhotoAnalysis(null);
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onloadend = () => {
      setPhotoDataUrl(typeof reader.result === 'string' ? reader.result : null);
    };
    reader.readAsDataURL(file);
  };

  const loadSamplePhoto = async (url: string, context: string) => {
    setErrorMsg(null);
    setPhotoAnalysis(null);
    setPhotoContext(context);
    try {
      const resp = await fetch(url);
      const blob = await resp.blob();
      setPhotoMime(blob.type || 'image/jpeg');
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoDataUrl(typeof reader.result === 'string' ? reader.result : null);
      };
      reader.readAsDataURL(blob);
    } catch {
      setErrorMsg('Could not load sample image.');
    }
  };

  const handleAnalyzePhoto = async () => {
    if (!photoDataUrl) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (!effectiveOnline) {
        const inc = await onCreateIncident({
          method: 'PHOTO_ANALYSIS',
          description: photoContext.trim() || 'Offline emergency photo attached (pending online Gemini scene analysis).',
          priority: 'High',
          photoDataUrl,
        });
        onSelectIncident(inc.id);
        setFeedbackMsg(`Offline: Photo incident ${inc.id} queued in IndexedDB.`);
        onNavigate('tracking');
        return;
      }
      const { analysis } = await analyzeImageWithAI(photoDataUrl, photoMime, photoContext);
      setPhotoAnalysis(analysis);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Image AI analysis failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPhotoIncident = async () => {
    if (!photoAnalysis || !photoDataUrl) return;
    const inc = await onCreateIncident({
      method: 'PHOTO_ANALYSIS',
      description: photoAnalysis.summary,
      priority: photoAnalysis.priority,
      victimCount: photoAnalysis.victimCount ?? null,
      injuryDetails: photoAnalysis.injuryDetails ?? null,
      photoDataUrl,
      aiAnalysis: photoAnalysis,
    });
    onSelectIncident(inc.id);
    onNavigate('ai-analysis');
  };

  const handleAnalyzeQuickText = async () => {
    if (!quickText.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (!effectiveOnline) {
        const inc = await onCreateIncident({
          method: 'QUICK_TEXT',
          description: quickText.trim(),
          priority: 'High',
          language: quickLang === 'Auto-detect' ? 'Unknown' : quickLang,
        });
        onSelectIncident(inc.id);
        onNavigate('tracking');
        return;
      }
      const { analysis } = await analyzeTextWithAI(quickText.trim(), quickLang, quickLocationRef);
      setQuickAnalysis(analysis);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Text AI triage failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmQuickText = async () => {
    if (!quickAnalysis) return;
    const inc = await onCreateIncident({
      method: 'QUICK_TEXT',
      description: quickText.trim(),
      priority: quickAnalysis.priority,
      victimCount: quickAnalysis.victimCount ?? null,
      injuryDetails: quickAnalysis.injuryDetails ?? null,
      language: quickAnalysis.detectedLanguage,
      aiAnalysis: quickAnalysis,
    });
    onSelectIncident(inc.id);
    onNavigate('ai-analysis');
  };

  const handleSendQuickSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smsText.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await submitSmsToWebhook(smsPhone, smsText, true);
      onSmsCreated(res.incident);
      onSelectIncident(res.incident.id);
      setSmsText('');
      setFeedbackMsg(`Simulated SMS ingested as ${res.incident.id}. Opening tracking.`);
      onNavigate('tracking');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'SMS gateway submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const connectivityBanner = (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl glass-surface text-xs">
      <div className="flex items-center gap-2.5">
        {effectiveOnline ? (
          <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
        ) : (
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
        )}
        <span className="font-medium text-slate-200">
          {effectiveOnline
            ? 'Online Mode · Direct AI triage & hospital sync active'
            : 'Offline Mode · Packets seal locally in IndexedDB & broadcast over mesh'}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <span className="font-mono text-slate-300">
          {gpsLoading
            ? 'Acquiring GPS...'
            : userLocation
              ? `${userLocation.lat.toFixed(4)}, ${userLocation.lng.toFixed(4)} (${userLocation.source})`
              : gpsError || 'Location unavailable'}
        </span>
        <button
          type="button"
          onClick={onRefreshGps}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 whitespace-nowrap"
        >
          Refresh GPS
        </button>
      </div>
    </div>
  );

  // SCREEN 1: HOME / EMERGENCY ACTIVATION
  if (activeScreen === 'home') {
    return (
      <div className="space-y-6">
        {connectivityBanner}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Primary Visual Anchor: Instant SOS Launchpad */}
          <div className="lg:col-span-7 glass-surface rounded-2xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-red-400 tracking-wide">
                Zero-Login Emergency Access · Offline-First Rescue Network
              </p>
              <h1 className="mt-2 text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance">
                Immediate emergency activation, even when networks fail.
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-xl leading-relaxed">
                Send an encrypted SOS via internet, Bluetooth relay mesh, Wi-Fi Direct companion, or cellular SMS. Gemini AI extracts hazards, translates languages, and coordinates nearby trauma centers.
              </p>
            </div>

            <div className="mt-8 flex flex-col sm:flex-row items-center gap-5">
              <button
                type="button"
                onClick={() => onNavigate('sos')}
                className="w-full sm:w-auto min-h-[64px] px-8 py-4 rounded-2xl bg-red-600 hover:bg-red-500 active:scale-[0.99] text-white font-display font-bold text-lg shadow-lg shadow-red-900/40 transition flex items-center justify-center gap-3 whitespace-nowrap"
              >
                <AlertOctagon className="w-6 h-6" />
                Activate SOS Beacon
              </button>

              <div className="flex flex-wrap gap-2.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => onNavigate('voice')}
                  className="flex-1 sm:flex-initial min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-sm font-medium text-white inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Mic className="w-4 h-4 text-orange-400" />
                  Voice SOS
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('photo')}
                  className="flex-1 sm:flex-initial min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-sm font-medium text-white inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Camera className="w-4 h-4 text-amber-300" />
                  Photo Triage
                </button>
              </div>
            </div>
          </div>

          {/* 5 Activation Methods Quick Grid */}
          <div className="lg:col-span-5 glass-surface rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">5 Emergency Activation Channels</h2>
              <p className="text-xs text-slate-400 mt-1">No account, email, or password required.</p>
            </div>
            <div className="mt-4 space-y-2.5">
              {[
                { id: 'sos' as ScreenId, title: 'A. One-Tap SOS Beacon', sub: '3s safety countdown · Auto GPS & Mesh', Icon: AlertOctagon, color: 'text-red-400' },
                { id: 'voice' as ScreenId, title: 'B. Multilingual Voice SOS', sub: 'Telugu, Hindi, English speech AI extraction', Icon: Mic, color: 'text-orange-400' },
                { id: 'photo' as ScreenId, title: 'C. Accident Photo Analysis', sub: 'Hazard detection with non-diagnostic guard', Icon: Camera, color: 'text-amber-300' },
                { id: 'text' as ScreenId, title: 'D. Quick Emergency Text', sub: 'Low-bandwidth structured severity triage', Icon: MessageSquareText, color: 'text-sky-400' },
                { id: 'sms' as ScreenId, title: 'E. Out-of-App SMS Gateway', sub: 'Cellular SMS fallback when data is down', Icon: PhoneCall, color: 'text-emerald-400' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="w-full min-h-[54px] px-3.5 py-2.5 rounded-xl bg-slate-900/70 hover:bg-slate-800/90 border border-slate-800 flex items-center gap-3 text-left transition-colors"
                >
                  <item.Icon className={`w-5 h-5 shrink-0 ${item.color}`} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white truncate">{item.title}</div>
                    <div className="text-xs text-slate-400 truncate">{item.sub}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Active Incidents Strip */}
        <div className="glass-surface rounded-2xl p-5">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Recent Emergency Packets on This Node</h2>
              <p className="text-xs text-slate-400">Stored locally in IndexedDB and synchronized when connectivity exists.</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tracking')}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300 whitespace-nowrap"
            >
              View Live Tracking →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {incidents.slice(0, 3).map((inc) => (
              <button
                key={inc.id}
                type="button"
                onClick={() => {
                  onSelectIncident(inc.id);
                  onNavigate('tracking');
                }}
                className="text-left p-4 rounded-xl bg-slate-900/75 hover:bg-slate-800/90 border border-slate-800 transition-colors flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-200">{inc.id}</span>
                  <PriorityLabel priority={inc.humanOverriddenPriority || inc.priority} />
                </div>
                <p className="text-xs text-slate-300 line-clamp-2">{inc.description}</p>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
                  <StatusLabel status={inc.status} />
                  <span className="text-slate-400 font-mono">{inc.isSimulated ? 'SIMULATED' : 'LIVE'}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 2: LARGE SOS EMERGENCY SCREEN
  if (activeScreen === 'sos') {
    return (
      <div className="space-y-6">
        {connectivityBanner}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 glass-surface rounded-2xl p-6 sm:p-8 text-center flex flex-col items-center">
            <h1 className="text-2xl font-bold text-white">SOS Emergency Beacon</h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-md">
              Tap to start a 3-second dispatch countdown. Packets transmit immediately if online, or queue in IndexedDB &amp; BLE mesh if offline.
            </p>

            <div className="my-8 relative flex items-center justify-center">
              <div className={`w-56 h-56 rounded-full flex items-center justify-center border-2 ${sosHoldActive ? 'border-red-400 bg-red-500/20' : 'border-red-500/40 bg-red-500/10'}`}>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (sosHoldActive) {
                      setSosHoldActive(false);
                      setSosCountdown(null);
                    } else {
                      setSosHoldActive(true);
                      setSosCountdown(3);
                    }
                  }}
                  className="w-44 h-44 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white font-display font-extrabold text-2xl shadow-2xl shadow-red-900/60 transition flex flex-col items-center justify-center gap-1"
                >
                  {submitting ? (
                    <Loader2 className="w-8 h-8 animate-spin" />
                  ) : sosCountdown !== null ? (
                    <>
                      <span className="font-mono text-4xl">{sosCountdown}</span>
                      <span className="text-xs font-semibold">Tap to Cancel</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-10 h-10" />
                      <span>SOS</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={triggerInstantSOS}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white"
            >
              Send Immediately (Skip Countdown)
            </button>
            {feedbackMsg && <p className="mt-4 text-xs text-emerald-300">{feedbackMsg}</p>}
            {errorMsg && <p className="mt-4 text-xs text-red-300">{errorMsg}</p>}
          </div>

          <div className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-white">Optional Scene Context (Never Invented)</h2>
            <p className="text-xs text-slate-400">Leave blank if unable to type — SOS works with zero form fields.</p>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Emergency Category</label>
              <div className="grid grid-cols-2 gap-2">
                {['Medical / Accident SOS', 'Fire / Explosion', 'Flood / Landslide', 'Trapped / Remote Rescue'].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSosType(cat)}
                    className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-medium border text-left ${
                      sosType === cat
                        ? 'bg-red-500/20 border-red-500/60 text-white'
                        : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="sos-victims" className="block text-xs font-medium text-slate-300 mb-1.5">
                Known Victim Count (Leave empty if unknown)
              </label>
              <input
                id="sos-victims"
                type="number"
                min="1"
                max="500"
                value={sosVictims}
                onChange={(e) => setSosVictims(e.target.value)}
                placeholder="Unknown"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-red-400"
              />
            </div>

            <div>
              <label htmlFor="sos-note" className="block text-xs font-medium text-slate-300 mb-1.5">
                Brief Situation Note
              </label>
              <textarea
                id="sos-note"
                rows={3}
                value={sosNote}
                onChange={(e) => setSosNote(e.target.value)}
                placeholder="e.g., Car off road near milepost 12, two people conscious..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-red-400"
              />
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-400" />
                {userLocation ? `${userLocation.lat.toFixed(5)}, ${userLocation.lng.toFixed(5)}` : 'Location pending'}
              </span>
              <span>No login required</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 3: VOICE SOS SCREEN
  if (activeScreen === 'voice') {
    return (
      <div className="space-y-6">
        {connectivityBanner}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-5">
            <div>
              <h1 className="text-xl font-bold text-white">Voice SOS Intelligence</h1>
              <p className="text-xs text-slate-400 mt-1">
                Speak in Telugu, Hindi, English, or any regional language. Gemini transcribes, detects language, translates, and extracts emergency entities.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {!recording ? (
                <button
                  type="button"
                  onClick={startVoiceRecording}
                  className="min-h-[48px] px-5 py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Mic className="w-4 h-4" />
                  Start Microphone Recording
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopVoiceRecording}
                  className="min-h-[48px] px-5 py-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Square className="w-4 h-4" />
                  Stop Recording
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setVoiceTranscriptInput(
                    'తొందరగా రండి! హైవే 65 దగ్గర పెద్ద యాక్సిడెంట్ అయింది, ఇద్దరు వ్యక్తులు కారులో చిక్కుకున్నారు.'
                  )
                }
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200"
              >
                Load Telugu Sample
              </button>
              <button
                type="button"
                onClick={() =>
                  setVoiceTranscriptInput(
                    'मदद कीजिए! पहाड़ी रास्ते पर भूस्खलन हुआ है, तीन यात्री फंसे हुए हैं।'
                  )
                }
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200"
              >
                Load Hindi Sample
              </button>
            </div>

            {recording && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center gap-2 text-xs text-red-200">
                <MicOff className="w-4 h-4" />
                Recording live audio from microphone...
              </div>
            )}

            {audioBlobUrl && (
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                <div className="text-xs text-slate-400">Recorded Audio Clip</div>
                <audio controls src={audioBlobUrl} className="w-full h-9" />
              </div>
            )}

            <div>
              <label htmlFor="voice-transcript" className="block text-xs font-medium text-slate-300 mb-1.5">
                Spoken Transcript / Voice Simulation Input
              </label>
              <textarea
                id="voice-transcript"
                rows={4}
                value={voiceTranscriptInput}
                onChange={(e) => setVoiceTranscriptInput(e.target.value)}
                placeholder="Record audio above OR paste/load a multilingual voice transcript..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-orange-400"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="voice-lang" className="text-xs text-slate-300">Translate to:</label>
                <select
                  id="voice-lang"
                  value={voiceTargetLang}
                  onChange={(e) => setVoiceTargetLang(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
                >
                  <option>English</option>
                  <option>Telugu</option>
                  <option>Hindi</option>
                  <option>Tamil</option>
                </select>
              </div>
              <button
                type="button"
                disabled={submitting || (!audioBase64 && !voiceTranscriptInput.trim())}
                onClick={handleAnalyzeVoice}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {effectiveOnline ? 'Process Voice with Gemini AI' : 'Queue Voice Packet Offline'}
              </button>
            </div>
            {errorMsg && <p className="text-xs text-red-300">{errorMsg}</p>}
          </div>

          <div className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-white">Voice Intelligence Extraction</h2>
            {!voiceResult ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Record audio or load a sample clip and run AI analysis to view detected language, translation, and priority classification.
              </div>
            ) : (
              <div className="space-y-4 text-sm">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
                  <PriorityLabel priority={voiceResult.analysis.priority} />
                  <span className="text-xs font-mono text-slate-400">
                    Detected: {voiceResult.analysis.detectedLanguage}
                  </span>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Original Transcript</div>
                  <p className="mt-1 p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-slate-200 text-xs">
                    {voiceResult.transcript}
                  </p>
                </div>
                <div>
                  <div className="text-xs text-slate-400">English Translation &amp; Summary</div>
                  <p className="mt-1 p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-white text-xs">
                    {voiceResult.analysis.translatedText || voiceResult.analysis.summary}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800">
                    <span className="text-slate-400 block">Incident Type</span>
                    <span className="text-white font-semibold mt-0.5 block">{voiceResult.analysis.incidentType}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800">
                    <span className="text-slate-400 block">Victim Count</span>
                    <span className="text-white font-semibold mt-0.5 block">
                      {voiceResult.analysis.victimCount ?? 'Not stated'}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-300">{voiceResult.analysis.priorityReasoning}</p>
                <button
                  type="button"
                  onClick={handleConfirmVoiceIncident}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Create Emergency Incident &amp; Dispatch
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 4: PHOTO ANALYSIS SCREEN
  if (activeScreen === 'photo') {
    return (
      <div className="space-y-6">
        {connectivityBanner}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-4">
            <div>
              <h1 className="text-xl font-bold text-white">Accident &amp; Disaster Photo Intelligence</h1>
              <p className="text-xs text-slate-400 mt-1">
                Upload a scene photo or select a demonstration sample. Gemini identifies visible hazards and explicitly marks uncertain details. Never claims a medical diagnosis.
              </p>
            </div>

            <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border border-dashed border-slate-600 bg-slate-900/60 hover:bg-slate-900 cursor-pointer transition-colors">
              <Upload className="w-6 h-6 text-amber-300" />
              <span className="text-sm font-medium text-white">Upload or Capture Emergency Photo</span>
              <span className="text-xs text-slate-400">JPEG, PNG, WebP · Encrypted before mesh relay</span>
              <input type="file" accept="image/*" capture="environment" onChange={handlePhotoFileChange} className="hidden" />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SAMPLE_PHOTOS.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => loadSamplePhoto(sp.url, sp.context)}
                  className="p-2.5 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-slate-800 flex items-center gap-3 text-left"
                >
                  <img
                    src={sp.url}
                    alt={sp.title}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-lg object-cover shrink-0 bg-slate-800"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{sp.title}</div>
                    <div className="text-[11px] text-amber-300">Demo Image</div>
                  </div>
                </button>
              ))}
            </div>

            {photoDataUrl && (
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950">
                <img src={photoDataUrl} alt="Selected emergency scene" referrerPolicy="no-referrer" className="w-full max-h-64 object-cover" />
              </div>
            )}

            <div>
              <label htmlFor="photo-context" className="block text-xs font-medium text-slate-300 mb-1.5">
                Optional Witness Context
              </label>
              <input
                id="photo-context"
                type="text"
                value={photoContext}
                onChange={(e) => setPhotoContext(e.target.value)}
                placeholder="e.g., Smell of fuel, driver still inside..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-sm text-white placeholder-slate-500"
              />
            </div>

            <button
              type="button"
              disabled={!photoDataUrl || submitting}
              onClick={handleAnalyzePhoto}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
              {effectiveOnline ? 'Analyze Scene with Gemini Vision' : 'Attach & Queue Offline'}
            </button>
            {errorMsg && <p className="text-xs text-red-300">{errorMsg}</p>}
          </div>

          <div className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-white">Scene Hazard &amp; Uncertainty Report</h2>
            {!photoAnalysis ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Select or upload an image and run Gemini Vision to inspect visible hazards, uncertainty markers, and priority reasoning.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
                  <span className="text-sm font-semibold text-white">{photoAnalysis.incidentType}</span>
                  <PriorityLabel priority={photoAnalysis.priority} />
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">{photoAnalysis.summary}</p>
                <div>
                  <div className="text-xs font-semibold text-orange-300 mb-1.5">Visible Hazards</div>
                  <ul className="space-y-1 text-xs text-slate-300">
                    {(photoAnalysis.visibleHazards || []).map((h, i) => (
                      <li key={i}>· {h}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="text-xs font-semibold text-amber-300 mb-1.5">Uncertain / Unverified Observations</div>
                  <ul className="space-y-1 text-xs text-slate-300">
                    {(photoAnalysis.uncertainObservations || []).map((u, i) => (
                      <li key={i}>· {u}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200">
                  {photoAnalysis.medicalDisclaimer}
                </div>
                <button
                  type="button"
                  onClick={handleConfirmPhotoIncident}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold"
                >
                  Create Emergency Incident from Photo
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 5: QUICK TEXT REPORTING + QUICK SMS EMBED
  return (
    <div className="space-y-6">
      {connectivityBanner}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 glass-surface rounded-2xl p-6 space-y-4">
          <div>
            <h1 className="text-xl font-bold text-white">Quick Emergency Text Reporting</h1>
            <p className="text-xs text-slate-400 mt-1">
              Type in any language. Gemini Text &amp; Severity Agents extract location references, victim info, and triage priority.
            </p>
          </div>

          <div>
            <label htmlFor="quick-text-msg" className="block text-xs font-medium text-slate-300 mb-1.5">
              Describe the Emergency
            </label>
            <textarea
              id="quick-text-msg"
              rows={4}
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder="e.g., Bus skidded off bridge near KM 22, 4 people injured, heavy rain..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-sm text-white placeholder-slate-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="quick-lang" className="block text-xs font-medium text-slate-300 mb-1.5">Language</label>
              <select
                id="quick-lang"
                value={quickLang}
                onChange={(e) => setQuickLang(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
              >
                <option>Auto-detect</option>
                <option>English</option>
                <option>Telugu</option>
                <option>Hindi</option>
                <option>Tamil</option>
              </select>
            </div>
            <div>
              <label htmlFor="quick-loc" className="block text-xs font-medium text-slate-300 mb-1.5">Landmark / Road Reference</label>
              <input
                id="quick-loc"
                type="text"
                value={quickLocationRef}
                onChange={(e) => setQuickLocationRef(e.target.value)}
                placeholder="Optional landmark"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-xs text-white placeholder-slate-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!quickText.trim() || submitting}
              onClick={handleAnalyzeQuickText}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {effectiveOnline ? 'Run AI Triage' : 'Save Offline Emergency'}
            </button>
            {quickAnalysis && (
              <button
                type="button"
                onClick={handleConfirmQuickText}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold"
              >
                Dispatch Incident ({quickAnalysis.priority})
              </button>
            )}
          </div>
          {errorMsg && <p className="text-xs text-red-300">{errorMsg}</p>}

          {quickAnalysis && (
            <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">{quickAnalysis.incidentType}</span>
                <PriorityLabel priority={quickAnalysis.priority} />
              </div>
              <p className="text-slate-300">{quickAnalysis.priorityReasoning}</p>
              <div className="text-slate-400">
                Extracted Location: {quickAnalysis.extractedLocation || 'None'} · Victims: {quickAnalysis.victimCount ?? 'Not stated'}
              </div>
            </div>
          )}
        </div>

        {/* Out-of-App SMS Emergency Reporting Card */}
        <form onSubmit={handleSendQuickSms} className="lg:col-span-5 glass-surface rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white">SMS Emergency Gateway Simulator</h2>
            <p className="text-xs text-slate-400 mt-1">
              Simulates an incoming cellular SMS sent to RESQ Gateway without opening the app. Requires cellular service (does not work without signal).
            </p>
          </div>
          <div>
            <label htmlFor="sms-phone" className="block text-xs font-medium text-slate-300 mb-1.5">Sender Phone Number</label>
            <input
              id="sms-phone"
              type="text"
              value={smsPhone}
              onChange={(e) => setSmsPhone(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label htmlFor="sms-body" className="block text-xs font-medium text-slate-300 mb-1.5">SMS Body</label>
            <textarea
              id="sms-body"
              rows={3}
              value={smsText}
              onChange={(e) => setSmsText(e.target.value)}
              placeholder="SOS accident near NH65 milepost 14 two cars hurt"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-xs text-white placeholder-slate-500"
            />
          </div>
          <button
            type="submit"
            disabled={!smsText.trim() || submitting}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold"
          >
            Simulate Incoming SMS to /api/sms/webhook
          </button>
          {feedbackMsg && <p className="text-xs text-emerald-300">{feedbackMsg}</p>}
        </form>
      </div>
    </div>
  );
};
