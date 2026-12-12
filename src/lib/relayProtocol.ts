import type {
  ActivationMethod,
  AIAnalysisResult,
  ConnectivityMode,
  EmergencyPacket,
  EmergencyPriority,
  GeoLocation,
  Hospital,
  IncidentRecord,
  RelayHop,
} from '../types';

export const MAX_RELAY_HOPS = 5;
export const PACKET_TTL_HOURS = 3;

export function generateIncidentId(): string {
  const year = new Date().getFullYear();
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `RESQ-${year}-${suffix}`;
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
}

export interface HospitalRecommendation {
  hospital: Hospital;
  distanceKm: number;
  suitabilityScore: number;
  routeSummary: string;
  reasons: string[];
}

export function recommendHospitals(
  location: GeoLocation | null,
  hospitals: Hospital[],
  priority: EmergencyPriority
): HospitalRecommendation[] {
  const originLat = location?.lat ?? 17.4362;
  const originLng = location?.lng ?? 78.3991;

  return hospitals
    .map((h) => {
      const distanceKm = haversineDistanceKm(originLat, originLng, h.lat, h.lng);
      let score = 100 - distanceKm * 3.8 - h.erWaitMinutes * 1.1;
      const reasons: string[] = [`${distanceKm} km away`, `${h.icuBedsAvailable} ICU beds reported`];

      if (priority === 'Critical' && h.traumaLevel === 'Level I') {
        score += 22;
        reasons.push('Level I Trauma capability');
      } else if (priority === 'High' && h.traumaLevel !== 'Rural Stabilization') {
        score += 10;
      }
      if (!h.acceptingEmergencies || h.icuBedsAvailable === 0) {
        score -= 45;
      }

      const estimatedDriveMin = Math.max(4, Math.round(distanceKm * 2.1));
      return {
        hospital: h,
        distanceKm,
        suitabilityScore: Math.max(12, Math.min(99, Math.round(score))),
        routeSummary: `Approx. ${estimatedDriveMin} min via primary corridor (${distanceKm} km)`,
        reasons,
      };
    })
    .sort((a, b) => b.suitabilityScore - a.suitabilityScore);
}

export async function encryptPacketPayload(plaintext: string): Promise<{ cipherText: string; algorithm: string }> {
  try {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const enc = new TextEncoder();
      const key = await window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
      const bytes = new Uint8Array(encrypted);
      const b64 = btoa(String.fromCharCode(...bytes.slice(0, 48)));
      return {
        cipherText: `aesgcm:${b64}...`,
        algorithm: 'WebCrypto AES-GCM-256',
      };
    }
  } catch {
    // Fallback if non-HTTPS context blocks subtle crypto
  }
  return {
    cipherText: `b64:${btoa(unescape(encodeURIComponent(plaintext.slice(0, 64))))}`,
    algorithm: 'Base64 Envelope (Non-TLS Fallback)',
  };
}

export async function buildEmergencyRecord(params: {
  method: ActivationMethod;
  description: string;
  priority: EmergencyPriority;
  location: GeoLocation | null;
  connectivity: ConnectivityMode;
  victimCount?: number | null;
  injuryDetails?: string | null;
  language?: string;
  photoDataUrl?: string;
  audioTranscript?: string;
  senderPhone?: string;
  aiAnalysis?: AIAnalysisResult;
  encrypt?: boolean;
  isSimulated?: boolean;
  ackTimeoutSeconds?: number;
}): Promise<IncidentRecord> {
  const id = generateIncidentId();
  const nowIso = new Date().toISOString();
  const expiryTime = new Date(Date.now() + PACKET_TTL_HOURS * 3600_000).toISOString();
  const isOffline = params.connectivity !== 'ONLINE';

  const attachmentRefs: string[] = [];
  if (params.photoDataUrl) attachmentRefs.push(`photo_${id}.jpg`);
  if (params.audioTranscript) attachmentRefs.push(`audio_${id}.webm`);

  let encryptedPayload: string | undefined;
  let encryptionAlg: string | undefined;
  if (params.encrypt !== false) {
    const enc = await encryptPacketPayload(
      JSON.stringify({ id, p: params.priority, msg: params.description, loc: params.location })
    );
    encryptedPayload = enc.cipherText;
    encryptionAlg = enc.algorithm;
  }

  const packet: EmergencyPacket = {
    incidentId: id,
    timestamp: nowIso,
    priority: params.priority,
    messageContent: params.description,
    location: params.location,
    attachmentRefs,
    language: params.language || params.aiAnalysis?.detectedLanguage || 'English',
    relayCount: 0,
    expiryTime,
    verificationStatus: params.aiAnalysis ? 'AI_TRIAGED' : 'UNVERIFIED',
    encryptedPayload,
    encryptionAlg,
  };

  const initialStatus = isOffline ? 'QUEUED' : 'CREATED';

  return {
    id,
    createdAt: nowIso,
    updatedAt: nowIso,
    method: params.method,
    status: initialStatus,
    priority: params.priority,
    description: params.description,
    location: params.location,
    connectivityAtCreation: params.connectivity,
    victimCount: params.victimCount ?? params.aiAnalysis?.victimCount ?? null,
    injuryDetails: params.injuryDetails ?? params.aiAnalysis?.injuryDetails ?? null,
    language: packet.language,
    photoDataUrl: params.photoDataUrl,
    audioTranscript: params.audioTranscript,
    senderPhone: params.senderPhone,
    packet,
    aiAnalysis: params.aiAnalysis,
    relayChain: [],
    deliveryProof: [
      {
        id: `PRF-${Date.now()}`,
        timestamp: nowIso,
        status: initialStatus,
        actor: 'Citizen Device',
        endpoint: isOffline ? 'Local IndexedDB Queue' : '/api/incidents',
        note: isOffline
          ? 'No internet connectivity; packet sealed in local store-and-forward queue'
          : 'Emergency incident packet created on connected device',
        simulated: Boolean(params.isSimulated),
      },
    ],
    hospitalAckStatus: 'NONE',
    hospitalAckDeadline: new Date(Date.now() + (params.ackTimeoutSeconds ?? 300) * 1000).toISOString(),
    isSimulated: Boolean(params.isSimulated),
    syncedToServer: !isOffline,
  };
}

export function appendSimulatedRelayHop(
  incident: IncidentRecord,
  deviceName: string,
  deviceType: RelayHop['deviceType'],
  transport: RelayHop['transport']
): { updated: IncidentRecord; rejectedReason?: string } {
  if (Date.now() > new Date(incident.packet.expiryTime).getTime()) {
    return { updated: incident, rejectedReason: 'Packet expired (TTL exceeded); dropped safely.' };
  }
  if (incident.packet.relayCount >= MAX_RELAY_HOPS) {
    return { updated: incident, rejectedReason: `Max hop limit (${MAX_RELAY_HOPS}) reached; loop prevented.` };
  }
  if (incident.relayChain.some((h) => h.deviceName === deviceName)) {
    return { updated: incident, rejectedReason: `Duplicate forward blocked for ${incident.id} on ${deviceName}.` };
  }

  const nowIso = new Date().toISOString();
  const nextHop: RelayHop = {
    hopId: `HOP-${incident.relayChain.length + 1}`,
    deviceName,
    deviceType,
    transport,
    timestamp: nowIso,
    rssi: -50 - Math.floor(Math.random() * 24),
    encrypted: Boolean(incident.packet.encryptedPayload),
    simulated: true,
  };

  const updated: IncidentRecord = {
    ...incident,
    status: incident.status === 'CREATED' || incident.status === 'QUEUED' ? 'RELAYED' : incident.status,
    updatedAt: nowIso,
    packet: {
      ...incident.packet,
      relayCount: incident.packet.relayCount + 1,
    },
    relayChain: [...incident.relayChain, nextHop],
    deliveryProof: [
      ...incident.deliveryProof,
      {
        id: `PRF-RELAY-${Date.now()}`,
        timestamp: nowIso,
        status: 'RELAYED',
        actor: deviceName,
        endpoint: `${transport} Mesh Relay`,
        note: `[SIMULATED RELAY] Hop #${incident.packet.relayCount + 1} via ${transport}; dedupe ID ${incident.id} verified`,
        simulated: true,
      },
    ],
  };

  return { updated };
}
