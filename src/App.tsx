import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Bluetooth,
  Building2,
  Camera,
  Database,
  Download,
  GitMerge,
  History,
  Home,
  Languages,
  MapPin,
  Menu,
  MessageSquare,
  MessageSquareText,
  Mic,
  Radio,
  Settings,
  ShieldAlert,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AIAnalysisResult,
  AppMode,
  AppSettings,
  CrossReportFusionResult,
  EmergencyPriority,
  GeoLocation,
  Hospital,
  IncidentRecord,
  RescueTeam,
  ScreenId,
  SmsMessage,
} from './types';
import {
  fetchInitialState,
  patchIncidentOnServer,
  resetDemoDataOnServer,
  respondFromHospital,
  submitSmsToWebhook,
  syncIncidentsToServer,
  updateRescueTeam,
} from './lib/apiClient';
import {
  appendSimulatedRelayHop,
  buildEmergencyRecord,
  recommendHospitals,
} from './lib/relayProtocol';
import {
  clearAllLocalRecords,
  getAllIncidentsFromIDB,
  getSeenPacketCount,
  loadSettings,
  markPacketSeen,
  purgeExpiredLocalRecords,
  saveAllIncidentsToIDB,
  saveIncidentToIDB,
  saveSettings,
} from './lib/storage';
import { useOnlineStatus } from './lib/useOnlineStatus';
import { usePWAInstall } from './lib/usePWAInstall';
import { DemoSimulatorBar, type DemoActionKey } from './components/DemoSimulatorBar';
import { EmergencyActivationScreens } from './components/EmergencyActivationScreens';
import { TrackingAndAIScreens } from './components/TrackingAndAIScreens';
import { OfflineAndCommsScreens } from './components/OfflineAndCommsScreens';
import { HospitalAndResponderScreens } from './components/HospitalAndResponderScreens';

const EMERGENCY_NAV_ITEMS: { id: ScreenId; label: string; Icon: React.ElementType }[] = [
  { id: 'home', label: 'Activation Hub', Icon: Home },
  { id: 'sos', label: 'SOS Beacon', Icon: AlertOctagon },
  { id: 'voice', label: 'Voice SOS', Icon: Mic },
  { id: 'photo', label: 'Photo Analysis', Icon: Camera },
  { id: 'text', label: 'Quick Text', Icon: MessageSquareText },
  { id: 'ai-analysis', label: 'AI Analysis', Icon: ShieldAlert },
  { id: 'tracking', label: 'Live Tracking', Icon: Radio },
  { id: 'offline', label: 'Offline Queue', Icon: Database },
  { id: 'bluetooth', label: 'BLE Mesh Relay', Icon: Bluetooth },
  { id: 'wifi-direct', label: 'Wi-Fi Direct', Icon: Smartphone },
  { id: 'sms', label: 'SMS Inbox', Icon: MessageSquare },
  { id: 'hospitals', label: 'Hospitals', Icon: Building2 },
  { id: 'translate', label: 'Multilingual', Icon: Languages },
  { id: 'history', label: 'History', Icon: History },
  { id: 'settings', label: 'Privacy & Settings', Icon: Settings },
];

const RESPONDER_NAV_ITEMS: { id: ScreenId; label: string; Icon: React.ElementType }[] = [
  { id: 'rescue-teams', label: 'Operations & Teams', Icon: Activity },
  { id: 'hospital-ack', label: 'Hospital Ack Desk', Icon: Building2 },
  { id: 'cross-report', label: 'Cross-Report Fusion', Icon: GitMerge },
  { id: 'ai-analysis', label: 'AI Triage & Override', Icon: ShieldAlert },
  { id: 'tracking', label: 'Incident Tracking', Icon: Radio },
  { id: 'sms', label: 'SMS Gateway Inbox', Icon: MessageSquare },
  { id: 'hospitals', label: 'Hospital Routing', Icon: MapPin },
  { id: 'history', label: 'Incident Archive', Icon: History },
  { id: 'settings', label: 'System Settings', Icon: Settings },
];

export default function App() {
  const [appMode, setAppMode] = useState<AppMode>('EMERGENCY_USER');
  const [activeScreen, setActiveScreen] = useState<ScreenId>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const { browserOnline, effectiveOnline } = useOnlineStatus(settings.demoOfflineSimulated);
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [rescueTeams, setRescueTeams] = useState<RescueTeam[]>([]);
  const [smsInbox, setSmsInbox] = useState<SmsMessage[]>([]);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('');
  const [seenPacketCount, setSeenPacketCount] = useState<number>(0);

  const [userLocation, setUserLocation] = useState<GeoLocation | null>({
    lat: 17.4342,
    lng: 78.3975,
    label: 'Default Sector Corridor (Tap Refresh GPS for live browser location)',
    source: 'SIMULATED',
  });
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [lastDemoEvent, setLastDemoEvent] = useState<string | null>(null);

  const refreshGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError('Browser Geolocation API unavailable');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: Math.round(pos.coords.accuracy),
          label: 'Device GPS Fix',
          source: 'GPS',
        });
        setGpsLoading(false);
      },
      (err) => {
        setGpsError(`GPS fallback active (${err.message})`);
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }, []);

  // Load initial IndexedDB + server state
  useEffect(() => {
    let mounted = true;
    (async () => {
      const localList = await getAllIncidentsFromIDB();
      const seenCnt = await getSeenPacketCount();
      if (mounted) {
        setSeenPacketCount(seenCnt);
        if (localList.length > 0) {
          setIncidents(localList);
          setSelectedIncidentId(localList[0].id);
        }
      }
      try {
        const serverData = await fetchInitialState();
        if (!mounted) return;
        // Merge any unsynced local records on top of server records
        const unsyncedLocal = localList.filter((l) => !l.syncedToServer);
        const merged = [...unsyncedLocal];
        for (const sItem of serverData.incidents) {
          if (!merged.some((m) => m.id === sItem.id)) merged.push(sItem);
        }
        merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setIncidents(merged);
        setHospitals(serverData.hospitals);
        setRescueTeams(serverData.rescueTeams);
        setSmsInbox(serverData.smsInbox);
        if (merged[0]) setSelectedIncidentId((prev) => prev || merged[0].id);
        await saveAllIncidentsToIDB(merged);
      } catch {
        // Offline boot seamlessly uses IndexedDB state
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Sync queued packets automatically when connectivity returns
  const syncQueueNow = useCallback(async () => {
    if (!effectiveOnline) return;
    const unsynced = incidents.filter((i) => !i.syncedToServer || i.status === 'QUEUED');
    if (unsynced.length === 0) return;
    try {
      const res = await syncIncidentsToServer(unsynced);
      setIncidents(res.incidents);
      await saveAllIncidentsToIDB(res.incidents);
      setLastDemoEvent(`Synchronized ${res.syncedIds.length} queued offline packet(s) to rescue hub.`);
    } catch {
      // Keep in queue if server temporarily unreachable
    }
  }, [effectiveOnline, incidents]);

  useEffect(() => {
    if (effectiveOnline) {
      void syncQueueNow();
    }
  }, [effectiveOnline, syncQueueNow]);

  // 5-minute configurable hospital SLA timeout monitor
  const handleHospitalTimeoutEscalate = useCallback(
    async (incidentId: string) => {
      const target = incidents.find((i) => i.id === incidentId);
      if (!target || !target.assignedHospitalId) return;
      try {
        const res = await respondFromHospital(target.assignedHospitalId, incidentId, 'NO_RESPONSE');
        setIncidents((prev) => prev.map((x) => (x.id === incidentId ? res.incident : x)));
        await saveIncidentToIDB(res.incident);
        setLastDemoEvent(
          res.recommendedAlternate
            ? `[ESCALATED] ${target.assignedHospitalId} did not respond; rerouted ${incidentId} to ${res.recommendedAlternate.name}.`
            : `[TIMEOUT] ${incidentId} marked NO_RESPONSE.`
        );
      } catch {
        // Offline local fallback escalation
        const alt = hospitals.find((h) => h.id !== target.assignedHospitalId && h.acceptingEmergencies);
        const nowIso = new Date().toISOString();
        const updated: IncidentRecord = {
          ...target,
          status: 'NO_RESPONSE',
          assignedHospitalId: alt?.id || target.assignedHospitalId,
          hospitalAckStatus: alt ? 'ESCALATED' : 'NO_RESPONSE',
          updatedAt: nowIso,
          deliveryProof: [
            ...target.deliveryProof,
            {
              id: `PRF-ESC-${Date.now()}`,
              timestamp: nowIso,
              status: 'NO_RESPONSE',
              actor: 'RESQ SLA Monitor',
              endpoint: 'Timeout Handler',
              note: alt ? `Escalated to ${alt.name}` : 'No hospital response within timeout window',
              simulated: true,
            },
          ],
        };
        setIncidents((prev) => prev.map((x) => (x.id === incidentId ? updated : x)));
        await saveIncidentToIDB(updated);
      }
    },
    [hospitals, incidents]
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      for (const inc of incidents) {
        if (
          inc.hospitalAckStatus === 'PENDING' &&
          inc.hospitalAckDeadline &&
          now >= new Date(inc.hospitalAckDeadline).getTime()
        ) {
          void handleHospitalTimeoutEscalate(inc.id);
          break;
        }
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [incidents, handleHospitalTimeoutEscalate]);

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const handleCreateIncident = async (params: {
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
  }): Promise<IncidentRecord> => {
    const record = await buildEmergencyRecord({
      ...params,
      location: userLocation,
      connectivity: effectiveOnline ? 'ONLINE' : 'OFFLINE',
      encrypt: settings.encryptLocalPackets,
      ackTimeoutSeconds: settings.ackTimeoutSeconds,
    });

    await markPacketSeen(record.id);
    setSeenPacketCount((c) => c + 1);
    await saveIncidentToIDB(record);
    setIncidents((prev) => [record, ...prev]);
    setSelectedIncidentId(record.id);

    if (effectiveOnline) {
      try {
        const synced = await syncIncidentsToServer([record]);
        setIncidents(synced.incidents);
        await saveAllIncidentsToIDB(synced.incidents);
        const serverRecord = synced.incidents.find((x) => x.id === record.id);
        if (serverRecord) return serverRecord;
      } catch {
        // Fallback stays queued in IndexedDB
      }
    }
    return record;
  };

  const handleUpdateIncident = async (id: string, patch: Partial<IncidentRecord>) => {
    setIncidents((prev) =>
      prev.map((inc) => (inc.id === id ? { ...inc, ...patch, updatedAt: new Date().toISOString() } : inc))
    );
    const target = incidents.find((i) => i.id === id);
    if (target) await saveIncidentToIDB({ ...target, ...patch, updatedAt: new Date().toISOString() });
    if (effectiveOnline) {
      try {
        const { incident } = await patchIncidentOnServer(id, patch);
        setIncidents((prev) => prev.map((x) => (x.id === id ? incident : x)));
        await saveIncidentToIDB(incident);
      } catch {
        // ignore offline
      }
    }
  };

  const handleSimulateRelayHop = async (
    incidentId: string,
    deviceName: string,
    transport: 'BLE' | 'WIFI_DIRECT'
  ): Promise<string | null> => {
    const inc = incidents.find((i) => i.id === incidentId);
    if (!inc) return 'Incident not found.';
    const { updated, rejectedReason } = appendSimulatedRelayHop(
      inc,
      deviceName,
      transport === 'BLE' ? 'Citizen Phone' : 'Relay Beacon',
      transport
    );
    if (rejectedReason) return rejectedReason;
    setIncidents((prev) => prev.map((x) => (x.id === incidentId ? updated : x)));
    await saveIncidentToIDB(updated);
    if (effectiveOnline) {
      await patchIncidentOnServer(incidentId, {
        status: updated.status,
        packet: updated.packet,
        relayChain: updated.relayChain,
        deliveryProof: updated.deliveryProof,
      }).catch(() => undefined);
    }
    return null;
  };

  const handleAssignHospital = async (incidentId: string, hospitalId: string) => {
    const hosp = hospitals.find((h) => h.id === hospitalId);
    const target = incidents.find((i) => i.id === incidentId);
    if (!hosp || !target) return;
    const nowIso = new Date().toISOString();
    const deadline = new Date(Date.now() + settings.ackTimeoutSeconds * 1000).toISOString();
    await handleUpdateIncident(incidentId, {
      status: 'RECEIVED',
      assignedHospitalId: hospitalId,
      hospitalAckStatus: 'PENDING',
      hospitalAckDeadline: deadline,
      deliveryProof: [
        ...target.deliveryProof,
        {
          id: `PRF-HOSP-${Date.now()}`,
          timestamp: nowIso,
          status: 'RECEIVED',
          actor: hosp.name,
          endpoint: hosp.contactEndpoint,
          note: `[SIMULATED] Dispatched emergency alert to ${hosp.name}; ${settings.ackTimeoutSeconds}s acknowledgement window started`,
          simulated: true,
        },
      ],
    });
    setLastDemoEvent(`[SIMULATED] Notified ${hosp.name} for ${incidentId}.`);
  };

  const handleHospitalDecision = async (
    hospitalId: string,
    incidentId: string,
    decision: 'ACCEPTED' | 'REJECTED' | 'NO_RESPONSE'
  ) => {
    const res = await respondFromHospital(hospitalId, incidentId, decision);
    setIncidents((prev) => prev.map((x) => (x.id === incidentId ? res.incident : x)));
    await saveIncidentToIDB(res.incident);
    setLastDemoEvent(
      res.recommendedAlternate
        ? `[SIMULATED] ${hospitalId} ${decision}; escalated ${incidentId} to ${res.recommendedAlternate.name}.`
        : `[SIMULATED] Hospital ${hospitalId} marked ${incidentId} as ${decision}.`
    );
  };

  const handleAssignRescueTeam = async (
    teamId: string,
    incidentId: string,
    status: RescueTeam['status']
  ) => {
    const { team } = await updateRescueTeam(teamId, {
      status,
      assignedIncidentId: incidentId || undefined,
    });
    setRescueTeams((prev) => prev.map((t) => (t.id === teamId ? team : t)));
  };

  const handleMergeReports = async (fusion: CrossReportFusionResult) => {
    const created = await handleCreateIncident({
      method: 'QUICK_TEXT',
      description: `[FUSED MASTER REPORT] ${fusion.consolidatedSummary}`,
      priority: fusion.recommendedPriority,
      isSimulated: true,
    });
    await handleUpdateIncident(created.id, {
      mergedSourceIds: fusion.sourceReportIds,
      packet: { ...created.packet, verificationStatus: 'HUMAN_VERIFIED' },
    });
    setLastDemoEvent(`Merged ${fusion.sourceReportIds.length} reports into master incident ${created.id} while preserving originals.`);
  };

  // 12-SCENARIO DEMONSTRATION SIMULATOR HANDLER
  const handleTriggerDemoAction = async (action: DemoActionKey) => {
    const focus = incidents.find((i) => i.id === selectedIncidentId) || incidents[0];
    switch (action) {
      case 'accident_detected': {
        const inc = await handleCreateIncident({
          method: 'PHOTO_ANALYSIS',
          description: '[SIMULATED] Highway sensor + dashcam impact detected at NH-65 Curve MP 14. Engine smoke visible; 2 occupants.',
          priority: 'Critical',
          victimCount: 2,
          isSimulated: true,
        });
        setLastDemoEvent(`[SIMULATED] Accident detected and logged as ${inc.id}.`);
        setActiveScreen('tracking');
        break;
      }
      case 'user_sends_sos': {
        const inc = await handleCreateIncident({
          method: 'SOS_BUTTON',
          description: '[SIMULATED] Citizen pressed SOS emergency beacon in remote foothills dead-zone.',
          priority: 'Critical',
          isSimulated: true,
        });
        setLastDemoEvent(`[SIMULATED] User SOS packet ${inc.id} created.`);
        setActiveScreen('tracking');
        break;
      }
      case 'internet_disconnected': {
        handleUpdateSettings({ demoOfflineSimulated: true });
        setLastDemoEvent('[SIMULATED] Internet disconnected. App switched to offline IndexedDB & mesh mode.');
        setActiveScreen('offline');
        break;
      }
      case 'nearby_receives': {
        if (!focus) return;
        const msg = await handleSimulateRelayHop(focus.id, 'Nearby Witness Phone (BLE)', 'BLE');
        setLastDemoEvent(msg || `[SIMULATED] Nearby device received ${focus.id} over BLE.`);
        setActiveScreen('bluetooth');
        break;
      }
      case 'relayed_two_devices': {
        if (!focus) return;
        await handleSimulateRelayHop(focus.id, 'Relay Device #1 (Citizen Pixel)', 'BLE');
        await handleSimulateRelayHop(focus.id, 'Relay Device #2 (Ranger Wi-Fi Direct)', 'WIFI_DIRECT');
        setLastDemoEvent(`[SIMULATED] Packet ${focus.id} relayed through 2 intermediate devices.`);
        setActiveScreen('tracking');
        break;
      }
      case 'internet_restored': {
        handleUpdateSettings({ demoOfflineSimulated: false });
        setLastDemoEvent('[SIMULATED] Internet restored! Store-and-forward queue syncing to RESQ Hub.');
        setActiveScreen('offline');
        break;
      }
      case 'delivered_dashboard': {
        if (!focus) return;
        await handleUpdateIncident(focus.id, {
          status: 'DELIVERED',
          syncedToServer: true,
          deliveryProof: [
            ...focus.deliveryProof,
            {
              id: `PRF-SIM-DEL-${Date.now()}`,
              timestamp: new Date().toISOString(),
              status: 'DELIVERED',
              actor: 'RESQ Sync Gateway',
              endpoint: '/api/incidents/sync',
              note: '[SIMULATED] Delivered to Responder Operations Dashboard',
              simulated: true,
            },
          ],
        });
        setLastDemoEvent(`[SIMULATED] ${focus.id} delivered to Rescue Dashboard.`);
        setAppMode('RESPONDER_DASHBOARD');
        setActiveScreen('rescue-teams');
        break;
      }
      case 'hospital_receives': {
        if (!focus) return;
        const recs = recommendHospitals(focus.location, hospitals, focus.priority);
        const best = recs[0]?.hospital || hospitals[0];
        if (best) await handleAssignHospital(focus.id, best.id);
        setAppMode('RESPONDER_DASHBOARD');
        setActiveScreen('hospital-ack');
        break;
      }
      case 'hospital_accepts': {
        if (!focus) return;
        const hospId = focus.assignedHospitalId || hospitals[0]?.id;
        if (hospId) await handleHospitalDecision(hospId, focus.id, 'ACCEPTED');
        setActiveScreen('tracking');
        break;
      }
      case 'hospital_no_response': {
        if (!focus) return;
        const hospId = focus.assignedHospitalId || hospitals[0]?.id;
        if (hospId) await handleHospitalDecision(hospId, focus.id, 'NO_RESPONSE');
        setActiveScreen('tracking');
        break;
      }
      case 'escalate_hospital': {
        if (!focus) return;
        const alt = hospitals.find((h) => h.id !== focus.assignedHospitalId) || hospitals[1];
        if (alt) await handleAssignHospital(focus.id, alt.id);
        setLastDemoEvent(`[SIMULATED] Escalated ${focus.id} to alternate facility ${alt?.name}.`);
        setActiveScreen('hospitals');
        break;
      }
      case 'merge_multiple_reports': {
        const sampleIds = incidents.slice(0, 2).map((i) => i.id);
        await handleMergeReports({
          consolidatedSummary:
            'Fused NH-65 Milepost 14 collision briefing combining witness photo report and cellular SMS alert (2 occupants reported, engine smoke present).',
          recommendedPriority: 'Critical',
          duplicatePairs:
            sampleIds.length >= 2
              ? [{ idA: sampleIds[0], idB: sampleIds[1], similarityReason: 'Same NH-65 Milepost 14 location and timeframe' }]
              : [],
          contradictions: [],
          missingInformation: ['Exact clinical injury status pending paramedic arrival'],
          misinformationRisk: 'LOW',
          misinformationNotes: 'Corroborated across independent photo and SMS channels.',
          sourceReportIds: sampleIds,
          generatedAt: new Date().toISOString(),
        });
        setAppMode('RESPONDER_DASHBOARD');
        setActiveScreen('cross-report');
        break;
      }
    }
  };

  const handleResetDemo = async () => {
    try {
      const data = await resetDemoDataOnServer();
      setIncidents(data.incidents);
      setHospitals(data.hospitals);
      setRescueTeams(data.rescueTeams);
      setSmsInbox(data.smsInbox);
      setSelectedIncidentId(data.incidents[0]?.id || '');
      await saveAllIncidentsToIDB(data.incidents);
      handleUpdateSettings({ demoOfflineSimulated: false });
      setLastDemoEvent('Demo dataset reset to clean initial simulation state.');
    } catch {
      setLastDemoEvent('Could not reach server to reset demo data.');
    }
  };

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) || incidents[0] || null,
    [incidents, selectedIncidentId]
  );

  const navItems = appMode === 'EMERGENCY_USER' ? EMERGENCY_NAV_ITEMS : RESPONDER_NAV_ITEMS;

  return (
    <div className="min-h-screen bg-[#070D19] text-slate-50 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-14 bg-[#070D19]/90 backdrop-blur-md border-b border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => {
            setAppMode('EMERGENCY_USER');
            setActiveScreen('home');
          }}
          className="font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          RESQ AI
        </button>

        {/* Zone 2: 4 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
          <button
            type="button"
            onClick={() => setActiveScreen(appMode === 'EMERGENCY_USER' ? 'home' : 'rescue-teams')}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setActiveScreen('tracking')}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Live Tracking
          </button>
          <button
            type="button"
            onClick={() => setActiveScreen('hospitals')}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Hospitals
          </button>
          <button
            type="button"
            onClick={() => setActiveScreen('offline')}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Offline Mesh
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setAppMode('EMERGENCY_USER');
              setActiveScreen('sos');
            }}
            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            Activate SOS
          </button>
          <button
            type="button"
            aria-label="Toggle navigation drawer"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-slate-900 border border-slate-800 text-slate-200"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* Workspace Mode Switcher & PWA Install Toolbar (Below Top Bar) */}
      <div className="border-b border-slate-800/70 bg-[#0A1224] px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setAppMode('EMERGENCY_USER');
              setActiveScreen('home');
            }}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              appMode === 'EMERGENCY_USER'
                ? 'bg-red-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Emergency User Mode
          </button>
          <button
            type="button"
            onClick={() => {
              setAppMode('RESPONDER_DASHBOARD');
              setActiveScreen('rescue-teams');
            }}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              appMode === 'RESPONDER_DASHBOARD'
                ? 'bg-amber-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Simulated Responder Dashboard
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs">
          {!effectiveOnline && (
            <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
              <WifiOff className="w-3.5 h-3.5" />
              Offline Queue Active
            </span>
          )}
          {appMode === 'RESPONDER_DASHBOARD' && (
            <span className="text-amber-300 font-mono hidden sm:inline">
              [SIMULATED RESPONDER &amp; HOSPITAL CONSOLE]
            </span>
          )}
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Install App
            </button>
          )}
        </div>
      </div>

      {/* Main Layout: Sidebar + Content Viewport */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-800/80 p-4 space-y-1">
          <div className="px-3 py-2 text-[11px] font-semibold text-slate-400">
            {appMode === 'EMERGENCY_USER' ? 'Citizen Emergency Tools' : 'Responder Operations (Sim)'}
          </div>
          {navItems.map((item) => {
            const Icon = item.Icon;
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveScreen(item.id)}
                className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 transition-colors text-left ${
                  active
                    ? 'bg-slate-800 text-white border border-slate-700'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900/70'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-red-400' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden bg-black/60 backdrop-blur-sm flex">
            <div className="w-72 bg-[#0B1324] border-r border-slate-800 p-4 overflow-y-auto space-y-1">
              <div className="flex items-center justify-between pb-3 mb-2 border-b border-slate-800">
                <span className="font-display font-bold text-white">RESQ AI Screens</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 text-slate-300"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {navItems.map((item) => {
                const Icon = item.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveScreen(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 text-left ${
                      activeScreen === item.id ? 'bg-slate-800 text-white' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
          </div>
        )}

        {/* Main Screen Content */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 pb-24 lg:pb-8 space-y-6">
          <DemoSimulatorBar
            onTriggerDemoAction={handleTriggerDemoAction}
            onResetDemo={handleResetDemo}
            lastDemoEvent={lastDemoEvent}
            demoOfflineSimulated={settings.demoOfflineSimulated}
          />

          {(['home', 'sos', 'voice', 'photo', 'text'].includes(activeScreen)) && (
            <EmergencyActivationScreens
              activeScreen={activeScreen}
              onNavigate={setActiveScreen}
              effectiveOnline={effectiveOnline}
              userLocation={userLocation}
              gpsLoading={gpsLoading}
              gpsError={gpsError}
              onRefreshGps={refreshGps}
              onCreateIncident={handleCreateIncident}
              incidents={incidents}
              onSelectIncident={setSelectedIncidentId}
              onSmsCreated={(inc) => {
                setIncidents((prev) => [inc, ...prev]);
                void saveIncidentToIDB(inc);
              }}
            />
          )}

          {(['ai-analysis', 'tracking', 'translate', 'history'].includes(activeScreen)) && (
            <TrackingAndAIScreens
              activeScreen={activeScreen}
              appMode={appMode}
              incidents={incidents}
              selectedIncident={selectedIncident}
              onSelectIncident={setSelectedIncidentId}
              hospitals={hospitals}
              effectiveOnline={effectiveOnline}
              onUpdateIncident={handleUpdateIncident}
              onHospitalTimeoutEscalate={handleHospitalTimeoutEscalate}
              onNavigate={setActiveScreen}
            />
          )}

          {(['offline', 'bluetooth', 'wifi-direct', 'sms'].includes(activeScreen)) && (
            <OfflineAndCommsScreens
              activeScreen={activeScreen}
              effectiveOnline={effectiveOnline}
              browserOnline={browserOnline}
              demoOfflineSimulated={settings.demoOfflineSimulated}
              onToggleDemoOffline={() =>
                handleUpdateSettings({ demoOfflineSimulated: !settings.demoOfflineSimulated })
              }
              incidents={incidents}
              seenPacketCount={seenPacketCount}
              onSyncQueueNow={syncQueueNow}
              onSimulateRelayHop={handleSimulateRelayHop}
              smsInbox={smsInbox}
              onSubmitSmsWebhook={async (phone, text) => {
                const res = await submitSmsToWebhook(phone, text, true);
                setSmsInbox((prev) => [res.sms, ...prev]);
                setIncidents((prev) => [res.incident, ...prev]);
                await saveIncidentToIDB(res.incident);
                setSelectedIncidentId(res.incident.id);
              }}
              onSelectIncident={setSelectedIncidentId}
              onNavigate={setActiveScreen}
            />
          )}

          {(['hospitals', 'hospital-ack', 'rescue-teams', 'cross-report', 'settings'].includes(activeScreen)) && (
            <HospitalAndResponderScreens
              activeScreen={activeScreen}
              incidents={incidents}
              selectedIncident={selectedIncident}
              onSelectIncident={setSelectedIncidentId}
              hospitals={hospitals}
              rescueTeams={rescueTeams}
              userLocation={userLocation}
              effectiveOnline={effectiveOnline}
              onAssignHospital={handleAssignHospital}
              onHospitalDecision={handleHospitalDecision}
              onAssignRescueTeam={handleAssignRescueTeam}
              onMergeReports={handleMergeReports}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onPurgeExpired={async () => {
                const count = await purgeExpiredLocalRecords(settings.retentionDays);
                const fresh = await getAllIncidentsFromIDB();
                setIncidents(fresh);
                return count;
              }}
              onClearAllLocal={async () => {
                await clearAllLocalRecords();
                setIncidents([]);
                setSeenPacketCount(0);
              }}
              onNavigate={setActiveScreen}
            />
          )}
        </main>
      </div>

      {/* Mobile Thumb-Zone Bottom Bar (Strictly <= 15% mobile height) */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#0B1324]/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-4 items-center"
      >
        {[
          { id: 'home' as ScreenId, label: 'Home', Icon: Home },
          { id: 'sos' as ScreenId, label: 'SOS', Icon: AlertOctagon },
          { id: 'tracking' as ScreenId, label: 'Track', Icon: Radio },
          { id: 'hospitals' as ScreenId, label: 'Hospitals', Icon: Building2 },
        ].map((tab) => {
          const Icon = tab.Icon;
          const isAct = activeScreen === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveScreen(tab.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                isAct ? 'text-red-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
