import type {
  AIAnalysisResult,
  CrossReportFusionResult,
  Hospital,
  IncidentRecord,
  RescueTeam,
  SmsMessage,
} from '../types';

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed with HTTP ${res.status}`);
  }
  return data as T;
}

export async function fetchInitialState() {
  const [incRes, hospRes, teamRes, smsRes, healthRes] = await Promise.all([
    fetch('/api/incidents'),
    fetch('/api/hospitals'),
    fetch('/api/resources'),
    fetch('/api/sms'),
    fetch('/api/health'),
  ]);
  const [incData, hospData, teamData, smsData, healthData] = await Promise.all([
    parseJsonOrThrow<{ incidents: IncidentRecord[] }>(incRes),
    parseJsonOrThrow<{ hospitals: Hospital[] }>(hospRes),
    parseJsonOrThrow<{ rescueTeams: RescueTeam[] }>(teamRes),
    parseJsonOrThrow<{ smsInbox: SmsMessage[] }>(smsRes),
    parseJsonOrThrow<{ ok: boolean; geminiConfigured: boolean }>(healthRes),
  ]);
  return {
    incidents: incData.incidents,
    hospitals: hospData.hospitals,
    rescueTeams: teamData.rescueTeams,
    smsInbox: smsData.smsInbox,
    geminiConfigured: healthData.geminiConfigured,
  };
}

export async function syncIncidentsToServer(incidents: IncidentRecord[]) {
  const res = await fetch('/api/incidents/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ incidents }),
  });
  return parseJsonOrThrow<{ syncedIds: string[]; incidents: IncidentRecord[] }>(res);
}

export async function patchIncidentOnServer(id: string, patch: Partial<IncidentRecord>) {
  const res = await fetch(`/api/incidents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow<{ incident: IncidentRecord }>(res);
}

export async function respondFromHospital(
  hospitalId: string,
  incidentId: string,
  decision: 'ACCEPTED' | 'REJECTED' | 'NO_RESPONSE',
  note?: string
) {
  const res = await fetch(`/api/hospitals/${encodeURIComponent(hospitalId)}/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ incidentId, decision, note }),
  });
  return parseJsonOrThrow<{ incident: IncidentRecord; recommendedAlternate?: Hospital }>(res);
}

export async function updateRescueTeam(teamId: string, patch: Partial<RescueTeam>) {
  const res = await fetch(`/api/resources/${encodeURIComponent(teamId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow<{ team: RescueTeam }>(res);
}

export async function submitSmsToWebhook(senderNumber: string, text: string, isSimulated = true) {
  const res = await fetch('/api/sms/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ senderNumber, text, isSimulated }),
  });
  return parseJsonOrThrow<{ sms: SmsMessage; incident: IncidentRecord; aiWarning?: string }>(res);
}

export async function analyzeTextWithAI(text: string, languageHint?: string, locationText?: string) {
  const res = await fetch('/api/ai/analyze-text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, languageHint, locationText }),
  });
  return parseJsonOrThrow<{ analysis: AIAnalysisResult }>(res);
}

export async function analyzeImageWithAI(imageBase64: string, mimeType: string, contextNote?: string) {
  const res = await fetch('/api/ai/analyze-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64, mimeType, contextNote }),
  });
  return parseJsonOrThrow<{ analysis: AIAnalysisResult }>(res);
}

export async function analyzeVoiceWithAI(params: {
  audioBase64?: string;
  mimeType?: string;
  transcriptOverride?: string;
  targetLanguage?: string;
}) {
  const res = await fetch('/api/ai/analyze-voice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonOrThrow<{ transcript: string; analysis: AIAnalysisResult }>(res);
}

export async function translateWithAI(text: string, targetLanguage: string, sourceLanguage?: string) {
  const res = await fetch('/api/ai/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, targetLanguage, sourceLanguage }),
  });
  return parseJsonOrThrow<{
    originalText: string;
    detectedSourceLanguage: string;
    targetLanguage: string;
    translatedText: string;
    criticalTermsPreserved: string[];
  }>(res);
}

export async function runCrossReportIntelligence(reports: IncidentRecord[]) {
  const res = await fetch('/api/ai/cross-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reports }),
  });
  return parseJsonOrThrow<{ fusion: CrossReportFusionResult }>(res);
}

export async function resetDemoDataOnServer() {
  const res = await fetch('/api/demo/reset', { method: 'POST' });
  return parseJsonOrThrow<{
    incidents: IncidentRecord[];
    hospitals: Hospital[];
    rescueTeams: RescueTeam[];
    smsInbox: SmsMessage[];
  }>(res);
}
