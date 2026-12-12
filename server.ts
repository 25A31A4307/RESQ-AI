import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { SEED_HOSPITALS, SEED_INCIDENTS, SEED_RESCUE_TEAMS, SEED_SMS_INBOX } from './server/data.ts';
import type {
  AIAnalysisResult,
  CrossReportFusionResult,
  DeliveryProofEvent,
  EmergencyPriority,
  Hospital,
  IncidentRecord,
  IncidentStatus,
  RescueTeam,
  SmsMessage,
} from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Server-side in-memory store seeded with clearly labelled simulated demo incidents
let incidents: IncidentRecord[] = structuredClone(SEED_INCIDENTS);
let hospitals: Hospital[] = structuredClone(SEED_HOSPITALS);
let rescueTeams: RescueTeam[] = structuredClone(SEED_RESCUE_TEAMS);
let smsInbox: SmsMessage[] = structuredClone(SEED_SMS_INBOX);

function formatAiError(err: unknown): { status: number; message: string; code: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY is not configured')) {
    return {
      status: 503,
      code: 'MISSING_API_KEY',
      message: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: 'Gemini API rate limit or quota exceeded. Try again shortly or verify billing tier.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      message: 'Gemini API key rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  return {
    status: 500,
    code: 'AI_PROCESSING_ERROR',
    message: msg || 'Failed to process request with Gemini AI.',
  };
}

async function analyzeEmergencyTextWithGemini(params: {
  text: string;
  languageHint?: string;
  locationText?: string;
}): Promise<AIAnalysisResult> {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Analyze this emergency report carefully. Never invent missing facts, victim counts, or injuries that are not explicitly stated. If something is unclear or unverified, explicitly list it in uncertainObservations.

Emergency report:
"""
${params.text}
"""
Language hint: ${params.languageHint || 'auto-detect'}
Reported GPS/Location context: ${params.locationText || 'Not provided'}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are the RESQ AI Emergency Intelligence engine. Classify emergencies accurately, detect language, translate non-English text to English while preserving the original, extract explicit victim counts and injuries ONLY when stated (otherwise return null), and assign a severity priority (Critical, High, Medium, or Low) with clear reasoning.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          incidentType: { type: Type.STRING },
          summary: { type: Type.STRING },
          priority: { type: Type.STRING, enum: ['Critical', 'High', 'Medium', 'Low'] },
          priorityReasoning: { type: Type.STRING },
          detectedLanguage: { type: Type.STRING },
          translatedText: { type: Type.STRING },
          extractedLocation: { type: Type.STRING },
          victimCount: { type: Type.INTEGER, nullable: true },
          injuryDetails: { type: Type.STRING, nullable: true },
          visibleHazards: { type: Type.ARRAY, items: { type: Type.STRING } },
          uncertainObservations: { type: Type.ARRAY, items: { type: Type.STRING } },
          confidenceItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                field: { type: Type.STRING },
                value: { type: Type.STRING },
                confidence: { type: Type.INTEGER },
                verified: { type: Type.BOOLEAN },
                source: { type: Type.STRING },
              },
              required: ['field', 'value', 'confidence', 'verified', 'source'],
            },
          },
        },
        required: [
          'incidentType',
          'summary',
          'priority',
          'priorityReasoning',
          'detectedLanguage',
          'confidenceItems',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    incidentType: parsed.incidentType || 'Unclassified Emergency',
    summary: parsed.summary || params.text,
    priority: (parsed.priority as EmergencyPriority) || 'High',
    priorityReasoning: parsed.priorityReasoning || 'Assigned from submitted emergency description.',
    detectedLanguage: parsed.detectedLanguage || params.languageHint || 'Unknown',
    originalText: params.text,
    translatedText: parsed.translatedText || params.text,
    extractedLocation: parsed.extractedLocation || params.locationText || undefined,
    victimCount: typeof parsed.victimCount === 'number' ? parsed.victimCount : null,
    injuryDetails: parsed.injuryDetails || null,
    visibleHazards: Array.isArray(parsed.visibleHazards) ? parsed.visibleHazards : [],
    uncertainObservations: Array.isArray(parsed.uncertainObservations) ? parsed.uncertainObservations : [],
    medicalDisclaimer: 'AI triage supports dispatch prioritization only and is not a medical diagnosis.',
    confidenceItems: Array.isArray(parsed.confidenceItems) ? parsed.confidenceItems : [],
    analyzedAt: new Date().toISOString(),
    modelUsed: 'gemini-4-hydrogen',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'RESQ AI Coordination Server',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      timestamp: new Date().toISOString(),
    });
  });

  // --- INCIDENTS & SYNC ---
  app.get('/api/incidents', (_req, res) => {
    res.json({ incidents });
  });

  app.post('/api/incidents', (req, res) => {
    const incoming = req.body as IncidentRecord;
    if (!incoming || !incoming.id) {
      return res.status(400).json({ error: 'Incident payload with valid id is required.' });
    }
    const existingIdx = incidents.findIndex((i) => i.id === incoming.id);
    const updated: IncidentRecord = {
      ...incoming,
      syncedToServer: true,
      updatedAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      incidents[existingIdx] = updated;
    } else {
      incidents.unshift(updated);
    }
    res.status(201).json({ incident: updated });
  });

  app.post('/api/incidents/sync', (req, res) => {
    const batch = Array.isArray(req.body?.incidents) ? (req.body.incidents as IncidentRecord[]) : [];
    const syncedIds: string[] = [];
    for (const item of batch) {
      if (!item?.id) continue;
      const nowIso = new Date().toISOString();
      const idx = incidents.findIndex((x) => x.id === item.id);
      const nextStatus = item.status === 'QUEUED' || item.status === 'CREATED' || item.status === 'RELAYED'
        ? 'DELIVERED'
        : item.status;
      const proofExists = item.deliveryProof?.some((p) => p.status === 'DELIVERED');
      const nextProof = proofExists
        ? item.deliveryProof
        : [
            ...(item.deliveryProof || []),
            {
              id: `PRF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: nowIso,
              status: 'DELIVERED' as const,
              actor: 'RESQ Sync Gateway',
              endpoint: '/api/incidents/sync',
              note: 'Synchronized from local IndexedDB offline store-and-forward queue',
              simulated: item.isSimulated,
            },
          ];
      const mergedRecord: IncidentRecord = {
        ...item,
        status: nextStatus,
        syncedToServer: true,
        updatedAt: nowIso,
        deliveryProof: nextProof,
      };
      if (idx >= 0) {
        incidents[idx] = mergedRecord;
      } else {
        incidents.unshift(mergedRecord);
      }
      syncedIds.push(item.id);
    }
    res.json({ syncedIds, totalIncidents: incidents.length, incidents });
  });

  app.patch('/api/incidents/:id', (req, res) => {
    const idx = incidents.findIndex((i) => i.id === req.params.id);
    if (idx < 0) {
      return res.status(404).json({ error: 'Incident not found.' });
    }
    incidents[idx] = {
      ...incidents[idx],
      ...req.body,
      updatedAt: new Date().toISOString(),
    };
    res.json({ incident: incidents[idx] });
  });

  app.post('/api/demo/reset', (_req, res) => {
    incidents = structuredClone(SEED_INCIDENTS);
    hospitals = structuredClone(SEED_HOSPITALS);
    rescueTeams = structuredClone(SEED_RESCUE_TEAMS);
    smsInbox = structuredClone(SEED_SMS_INBOX);
    res.json({ incidents, hospitals, rescueTeams, smsInbox });
  });

  // --- HOSPITALS & RESCUE TEAMS ---
  app.get('/api/hospitals', (_req, res) => {
    res.json({ hospitals });
  });

  app.post('/api/hospitals/:id/respond', (req, res) => {
    const { incidentId, decision, note } = req.body as {
      incidentId: string;
      decision: 'ACCEPTED' | 'REJECTED' | 'NO_RESPONSE';
      note?: string;
    };
    const hosp = hospitals.find((h) => h.id === req.params.id);
    const incIdx = incidents.findIndex((i) => i.id === incidentId);
    if (!hosp || incIdx < 0) {
      return res.status(404).json({ error: 'Hospital or incident not found.' });
    }
    const nowIso = new Date().toISOString();
    const inc = incidents[incIdx];
    const nextStatus: IncidentStatus =
      decision === 'ACCEPTED' ? 'ACCEPTED' : decision === 'REJECTED' ? 'REJECTED' : 'NO_RESPONSE';
    let nextHospitalId = inc.assignedHospitalId;
    let ackStatus: IncidentRecord['hospitalAckStatus'] = decision;
    const proofEntries: DeliveryProofEvent[] = [
      ...inc.deliveryProof,
      {
        id: `PRF-${Date.now()}`,
        timestamp: nowIso,
        status: nextStatus,
        actor: hosp.name,
        endpoint: hosp.contactEndpoint,
        note:
          note ||
          (decision === 'ACCEPTED'
            ? `[SIMULATED HOSPITAL ACK] ${hosp.name} accepted trauma transfer.`
            : decision === 'REJECTED'
              ? `[SIMULATED HOSPITAL REJECT] ${hosp.name} declined transfer; recommending alternate.`
              : `[TIMEOUT] No response from ${hosp.name} within SLA window.`),
        simulated: true,
      },
    ];

    let recommendedAlternate: Hospital | undefined;
    if (decision === 'NO_RESPONSE' || decision === 'REJECTED') {
      recommendedAlternate = hospitals.find((h) => h.id !== hosp.id && h.acceptingEmergencies && h.icuBedsAvailable > 0);
      if (recommendedAlternate) {
        nextHospitalId = recommendedAlternate.id;
        ackStatus = 'ESCALATED';
        proofEntries.push({
          id: `PRF-${Date.now() + 1}`,
          timestamp: nowIso,
          status: 'RECEIVED',
          actor: recommendedAlternate.name,
          endpoint: recommendedAlternate.contactEndpoint,
          note: `[AUTO-ESCALATION] Rerouted emergency request to ${recommendedAlternate.name}.`,
          simulated: true,
        });
      }
    }

    incidents[incIdx] = {
      ...inc,
      status: decision === 'ACCEPTED' ? 'ACCEPTED' : nextStatus,
      assignedHospitalId: nextHospitalId,
      hospitalAckStatus: ackStatus,
      updatedAt: nowIso,
      deliveryProof: proofEntries,
    };

    res.json({ incident: incidents[incIdx], recommendedAlternate });
  });

  app.get('/api/resources', (_req, res) => {
    res.json({ rescueTeams });
  });

  app.patch('/api/resources/:id', (req, res) => {
    const idx = rescueTeams.findIndex((t) => t.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Rescue team not found.' });
    rescueTeams[idx] = { ...rescueTeams[idx], ...req.body };
    res.json({ team: rescueTeams[idx] });
  });

  // --- SMS GATEWAY & INBOX ---
  app.get('/api/sms', (_req, res) => {
    res.json({ smsInbox });
  });

  app.post('/api/sms/webhook', async (req, res) => {
    try {
      const { senderNumber, text, isSimulated = true } = req.body as {
        senderNumber?: string;
        text?: string;
        isSimulated?: boolean;
      };
      if (!senderNumber || !text?.trim()) {
        return res.status(400).json({ error: 'senderNumber and text are required.' });
      }

      let aiResult: AIAnalysisResult | null = null;
      let aiErrorMsg: string | null = null;
      try {
        aiResult = await analyzeEmergencyTextWithGemini({ text });
      } catch (e) {
        aiErrorMsg = e instanceof Error ? e.message : 'AI parser unavailable';
      }

      const lower = text.toLowerCase();
      const duplicateMatch = incidents.find((inc) => {
        const incLower = inc.description.toLowerCase();
        return (
          (lower.includes('nh65') || lower.includes('milepost 14')) &&
          (incLower.includes('nh-65') || incLower.includes('milepost 14'))
        );
      });

      const nowIso = new Date().toISOString();
      const incidentId = `RESQ-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const priority: EmergencyPriority = aiResult?.priority || (lower.includes('fire') || lower.includes('crash') || lower.includes('bleed') ? 'Critical' : 'High');

      const newIncident: IncidentRecord = {
        id: incidentId,
        createdAt: nowIso,
        updatedAt: nowIso,
        method: 'SMS_GATEWAY',
        status: 'DELIVERED',
        priority,
        description: text.trim(),
        location: aiResult?.extractedLocation
          ? { lat: 17.4368, lng: 78.3999, label: `${aiResult.extractedLocation} (SMS Text)`, source: 'SMS_TEXT' }
          : null,
        connectivityAtCreation: 'SMS_CELLULAR',
        victimCount: aiResult?.victimCount ?? null,
        injuryDetails: aiResult?.injuryDetails ?? null,
        language: aiResult?.detectedLanguage || 'Unknown',
        senderPhone: senderNumber,
        aiAnalysis: aiResult || undefined,
        packet: {
          incidentId,
          timestamp: nowIso,
          priority,
          messageContent: text.trim(),
          location: aiResult?.extractedLocation
            ? { lat: 17.4368, lng: 78.3999, label: `${aiResult.extractedLocation} (SMS Text)`, source: 'SMS_TEXT' }
            : null,
          attachmentRefs: [],
          language: aiResult?.detectedLanguage || 'Unknown',
          relayCount: 0,
          expiryTime: new Date(Date.now() + 3 * 3600_000).toISOString(),
          verificationStatus: duplicateMatch ? 'FLAGGED_CONFLICT' : aiResult ? 'AI_TRIAGED' : 'UNVERIFIED',
        },
        relayChain: [
          {
            hopId: `HOP-SMS-${Date.now()}`,
            deviceName: 'Cellular SMS Gateway',
            deviceType: 'Gateway Bridge',
            transport: 'SMS',
            timestamp: nowIso,
            encrypted: false,
            simulated: Boolean(isSimulated),
          },
        ],
        deliveryProof: [
          {
            id: `PRF-SMS-${Date.now()}`,
            timestamp: nowIso,
            status: 'DELIVERED',
            actor: 'RESQ SMS Webhook',
            endpoint: '/api/sms/webhook',
            note: duplicateMatch
              ? `Ingested via SMS gateway; flagged as potential duplicate of ${duplicateMatch.id}`
              : 'Ingested via SMS gateway without requiring app UI',
            simulated: Boolean(isSimulated),
          },
        ],
        isSimulated: Boolean(isSimulated),
        syncedToServer: true,
      };

      const smsEntry: SmsMessage = {
        id: `SMS-${Date.now()}`,
        senderNumber,
        rawText: text.trim(),
        receivedAt: nowIso,
        extractedLocation: aiResult?.extractedLocation,
        classification: aiResult?.incidentType || 'SMS Emergency Report',
        priority,
        linkedIncidentId: incidentId,
        isDuplicate: Boolean(duplicateMatch),
        isSimulated: Boolean(isSimulated),
      };

      incidents.unshift(newIncident);
      smsInbox.unshift(smsEntry);
      res.status(201).json({ sms: smsEntry, incident: newIncident, aiWarning: aiErrorMsg });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // --- GEMINI AI INTELLIGENCE AGENTS ---
  app.post('/api/ai/analyze-text', async (req, res) => {
    try {
      const { text, languageHint, locationText } = req.body as {
        text?: string;
        languageHint?: string;
        locationText?: string;
      };
      if (!text?.trim()) {
        return res.status(400).json({ error: 'Emergency text description is required.' });
      }
      const analysis = await analyzeEmergencyTextWithGemini({ text, languageHint, locationText });
      res.json({ analysis });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/ai/analyze-image', async (req, res) => {
    try {
      const { imageBase64, mimeType, contextNote } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        contextNote?: string;
      };
      if (!imageBase64) {
        return res.status(400).json({ error: 'Image data is required.' });
      }

      const ai = getAiClient();
      const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: cleanBase64,
              },
            },
            {
              text: `Analyze this emergency scene photograph for first-responder dispatch planning.
Additional context from reporter: ${contextNote || 'None provided'}.
CRITICAL RULES:
1. Only describe visible hazards, roadway/structural conditions, and clearly observable objects.
2. Explicitly list anything uncertain, obscured, or ambiguous in uncertainObservations.
3. NEVER claim a medical diagnosis or invent victim counts/injuries not clearly observable (leave victimCount null if not reliably countable).`,
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are the RESQ AI Image Intelligence Agent. Extract accurate scene hazards for emergency dispatchers. Never fabricate medical diagnoses or unseen casualties.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              incidentType: { type: Type.STRING },
              summary: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ['Critical', 'High', 'Medium', 'Low'] },
              priorityReasoning: { type: Type.STRING },
              victimCount: { type: Type.INTEGER, nullable: true },
              injuryDetails: { type: Type.STRING, nullable: true },
              visibleHazards: { type: Type.ARRAY, items: { type: Type.STRING } },
              uncertainObservations: { type: Type.ARRAY, items: { type: Type.STRING } },
              extractedLocation: { type: Type.STRING, nullable: true },
              confidenceItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    field: { type: Type.STRING },
                    value: { type: Type.STRING },
                    confidence: { type: Type.INTEGER },
                    verified: { type: Type.BOOLEAN },
                    source: { type: Type.STRING },
                  },
                  required: ['field', 'value', 'confidence', 'verified', 'source'],
                },
              },
            },
            required: [
              'incidentType',
              'summary',
              'priority',
              'priorityReasoning',
              'visibleHazards',
              'uncertainObservations',
              'confidenceItems',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const analysis: AIAnalysisResult = {
        incidentType: parsed.incidentType || 'Visual Scene Assessment',
        summary: parsed.summary || 'Scene analyzed.',
        priority: (parsed.priority as EmergencyPriority) || 'High',
        priorityReasoning: parsed.priorityReasoning || 'Based on visible scene hazards.',
        detectedLanguage: 'Visual',
        extractedLocation: parsed.extractedLocation || undefined,
        victimCount: typeof parsed.victimCount === 'number' ? parsed.victimCount : null,
        injuryDetails: parsed.injuryDetails || null,
        visibleHazards: Array.isArray(parsed.visibleHazards) ? parsed.visibleHazards : [],
        uncertainObservations: Array.isArray(parsed.uncertainObservations) ? parsed.uncertainObservations : [],
        medicalDisclaimer:
          'Visual scene hazard assessment only. RESQ AI never makes a medical diagnosis from photographs.',
        confidenceItems: Array.isArray(parsed.confidenceItems) ? parsed.confidenceItems : [],
        analyzedAt: new Date().toISOString(),
        modelUsed: 'gemini-4-hydrogen',
      };
      res.json({ analysis });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/ai/analyze-voice', async (req, res) => {
    try {
      const { audioBase64, mimeType, transcriptOverride, targetLanguage } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        transcriptOverride?: string;
        targetLanguage?: string;
      };

      const ai = getAiClient();
      let transcript = transcriptOverride?.trim() || '';

      if (!transcript && audioBase64) {
        const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
        const transcribeResp = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: mimeType || 'audio/webm',
                  data: cleanBase64,
                },
              },
              { text: 'Transcribe this emergency voice recording accurately in its spoken language.' },
            ],
          },
        });
        transcript = (transcribeResp.text ?? '').trim();
      }

      if (!transcript) {
        return res.status(400).json({ error: 'Audio recording or transcript text is required.' });
      }

      const analysis = await analyzeEmergencyTextWithGemini({
        text: transcript,
        languageHint: targetLanguage ? `Translate/report in ${targetLanguage}` : 'auto-detect',
      });

      res.json({
        transcript,
        analysis: {
          ...analysis,
          modelUsed: audioBase64 ? 'gemini-3.5-transcribe + gemini-4-hydrogen' : 'gemini-4-hydrogen',
        },
      });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/ai/translate', async (req, res) => {
    try {
      const { text, sourceLanguage, targetLanguage } = req.body as {
        text?: string;
        sourceLanguage?: string;
        targetLanguage?: string;
      };
      if (!text?.trim() || !targetLanguage) {
        return res.status(400).json({ error: 'text and targetLanguage are required.' });
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Translate this emergency communication accurately to ${targetLanguage}. Preserve critical numbers, locations, and urgency faithfully without adding or removing facts.
Source language hint: ${sourceLanguage || 'auto-detect'}
Original message:
"""
${text}
"""`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedSourceLanguage: { type: Type.STRING },
              targetLanguage: { type: Type.STRING },
              translatedText: { type: Type.STRING },
              criticalTermsPreserved: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['detectedSourceLanguage', 'targetLanguage', 'translatedText', 'criticalTermsPreserved'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        originalText: text,
        detectedSourceLanguage: parsed.detectedSourceLanguage || sourceLanguage || 'Auto',
        targetLanguage: parsed.targetLanguage || targetLanguage,
        translatedText: parsed.translatedText,
        criticalTermsPreserved: parsed.criticalTermsPreserved || [],
      });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/ai/cross-report', async (req, res) => {
    try {
      const { reports } = req.body as { reports?: IncidentRecord[] };
      const targetReports = Array.isArray(reports) && reports.length >= 2 ? reports : incidents.slice(0, 5);
      if (targetReports.length < 2) {
        return res.status(400).json({ error: 'At least 2 reports are needed for cross-report intelligence.' });
      }

      const ai = getAiClient();
      const compact = targetReports.map((r) => ({
        id: r.id,
        method: r.method,
        createdAt: r.createdAt,
        priority: r.priority,
        location: r.location?.label || (r.location ? `${r.location.lat}, ${r.location.lng}` : 'Unknown'),
        victimCount: r.victimCount,
        injuryDetails: r.injuryDetails,
        description: r.description,
      }));

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Compare these incoming emergency reports. Identify potential duplicate incidents referring to the same event, contradictions across witnesses, missing information needed by rescuers, and any misinformation or unverified claims requiring human verification. Generate a consolidated incident briefing while keeping source IDs traceable.

Reports JSON:
${JSON.stringify(compact, null, 2)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              consolidatedSummary: { type: Type.STRING },
              recommendedPriority: { type: Type.STRING, enum: ['Critical', 'High', 'Medium', 'Low'] },
              duplicatePairs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    idA: { type: Type.STRING },
                    idB: { type: Type.STRING },
                    similarityReason: { type: Type.STRING },
                  },
                  required: ['idA', 'idB', 'similarityReason'],
                },
              },
              contradictions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    topic: { type: Type.STRING },
                    details: { type: Type.STRING },
                    requiresHumanVerification: { type: Type.BOOLEAN },
                  },
                  required: ['topic', 'details', 'requiresHumanVerification'],
                },
              },
              missingInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
              misinformationRisk: { type: Type.STRING, enum: ['LOW', 'MEDIUM', 'HIGH'] },
              misinformationNotes: { type: Type.STRING },
              sourceReportIds: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'consolidatedSummary',
              'recommendedPriority',
              'duplicatePairs',
              'contradictions',
              'missingInformation',
              'misinformationRisk',
              'misinformationNotes',
              'sourceReportIds',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const fusion: CrossReportFusionResult = {
        consolidatedSummary: parsed.consolidatedSummary,
        recommendedPriority: parsed.recommendedPriority,
        duplicatePairs: parsed.duplicatePairs || [],
        contradictions: parsed.contradictions || [],
        missingInformation: parsed.missingInformation || [],
        misinformationRisk: parsed.misinformationRisk || 'LOW',
        misinformationNotes: parsed.misinformationNotes || '',
        sourceReportIds: parsed.sourceReportIds || compact.map((c) => c.id),
        generatedAt: new Date().toISOString(),
      };
      res.json({ fusion });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // --- VITE / STATIC FRONTEND ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RESQ AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
