export type EmergencyPriority = 'Critical' | 'High' | 'Medium' | 'Low';

export type IncidentStatus =
  | 'CREATED'
  | 'QUEUED'
  | 'RELAYED'
  | 'DELIVERED'
  | 'RECEIVED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'NO_RESPONSE'
  | 'RESOLVED';

export type ActivationMethod =
  | 'SOS_BUTTON'
  | 'VOICE_SOS'
  | 'PHOTO_ANALYSIS'
  | 'QUICK_TEXT'
  | 'SMS_GATEWAY';

export type ConnectivityMode =
  | 'ONLINE'
  | 'OFFLINE'
  | 'BLE_MESH'
  | 'WIFI_DIRECT'
  | 'SMS_CELLULAR';

export type AppMode = 'EMERGENCY_USER' | 'RESPONDER_DASHBOARD';

export type ScreenId =
  | 'home'
  | 'sos'
  | 'voice'
  | 'photo'
  | 'text'
  | 'ai-analysis'
  | 'tracking'
  | 'offline'
  | 'bluetooth'
  | 'wifi-direct'
  | 'sms'
  | 'hospitals'
  | 'hospital-ack'
  | 'rescue-teams'
  | 'translate'
  | 'cross-report'
  | 'history'
  | 'settings';

export interface GeoLocation {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  label?: string;
  source: 'GPS' | 'SMS_TEXT' | 'MANUAL' | 'SIMULATED';
}

export interface RelayHop {
  hopId: string;
  deviceName: string;
  deviceType: 'Citizen Phone' | 'Relay Beacon' | 'Ambulance Node' | 'Gateway Bridge';
  transport: 'BLE' | 'WIFI_DIRECT' | 'HTTPS' | 'SMS';
  timestamp: string;
  rssi?: number;
  encrypted: boolean;
  simulated: boolean;
}

export interface DeliveryProofEvent {
  id: string;
  timestamp: string;
  status: IncidentStatus;
  actor: string;
  endpoint: string;
  note: string;
  simulated: boolean;
}

export interface ConfidenceDetail {
  field: string;
  value: string;
  confidence: number; // 0 to 100
  verified: boolean;
  source: string;
}

export interface AIAnalysisResult {
  incidentType: string;
  summary: string;
  priority: EmergencyPriority;
  priorityReasoning: string;
  detectedLanguage: string;
  originalText?: string;
  translatedText?: string;
  extractedLocation?: string;
  victimCount?: number | null;
  injuryDetails?: string | null;
  visibleHazards?: string[];
  uncertainObservations?: string[];
  medicalDisclaimer?: string;
  confidenceItems: ConfidenceDetail[];
  analyzedAt: string;
  modelUsed: string;
}

export interface EmergencyPacket {
  incidentId: string;
  timestamp: string;
  priority: EmergencyPriority;
  messageContent: string;
  location: GeoLocation | null;
  attachmentRefs: string[];
  language: string;
  relayCount: number;
  expiryTime: string;
  verificationStatus: 'UNVERIFIED' | 'AI_TRIAGED' | 'HUMAN_VERIFIED' | 'FLAGGED_CONFLICT';
  encryptedPayload?: string;
  encryptionAlg?: string;
}

export interface IncidentRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  method: ActivationMethod;
  status: IncidentStatus;
  priority: EmergencyPriority;
  humanOverriddenPriority?: EmergencyPriority;
  overrideReason?: string;
  description: string;
  location: GeoLocation | null;
  connectivityAtCreation: ConnectivityMode;
  victimCount: number | null;
  injuryDetails: string | null;
  language: string;
  photoDataUrl?: string;
  audioTranscript?: string;
  senderPhone?: string;
  packet: EmergencyPacket;
  aiAnalysis?: AIAnalysisResult;
  relayChain: RelayHop[];
  deliveryProof: DeliveryProofEvent[];
  assignedHospitalId?: string;
  hospitalAckStatus?: 'NONE' | 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'NO_RESPONSE' | 'ESCALATED';
  hospitalAckDeadline?: string;
  assignedTeamId?: string;
  mergedSourceIds?: string[];
  isSimulated: boolean;
  syncedToServer: boolean;
}

export interface Hospital {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address: string;
  specialties: string[];
  icuBedsAvailable: number;
  erWaitMinutes: number;
  traumaLevel: 'Level I' | 'Level II' | 'Rural Stabilization';
  contactEndpoint: string;
  isSimulatedEndpoint: boolean;
  acceptingEmergencies: boolean;
}

export interface RescueTeam {
  id: string;
  callsign: string;
  type: 'ALS Ambulance' | 'Trauma Helicopter' | 'Mountain Rescue' | 'Volunteer First Aid';
  status: 'AVAILABLE' | 'EN_ROUTE' | 'ON_SCENE' | 'OFF_DUTY';
  lat: number;
  lng: number;
  assignedIncidentId?: string;
  equipment: string[];
  etaMinutes?: number;
}

export interface SmsMessage {
  id: string;
  senderNumber: string;
  rawText: string;
  receivedAt: string;
  extractedLocation?: string;
  classification: string;
  priority: EmergencyPriority;
  linkedIncidentId?: string;
  isDuplicate: boolean;
  isSimulated: boolean;
}

export interface CrossReportFusionResult {
  consolidatedSummary: string;
  recommendedPriority: EmergencyPriority;
  duplicatePairs: { idA: string; idB: string; similarityReason: string }[];
  contradictions: { topic: string; details: string; requiresHumanVerification: boolean }[];
  missingInformation: string[];
  misinformationRisk: 'LOW' | 'MEDIUM' | 'HIGH';
  misinformationNotes: string;
  sourceReportIds: string[];
  generatedAt: string;
}

export interface AppSettings {
  ackTimeoutSeconds: number;
  encryptLocalPackets: boolean;
  retentionDays: number;
  minimizePersonalData: boolean;
  preferredLanguage: string;
  demoOfflineSimulated: boolean;
}
