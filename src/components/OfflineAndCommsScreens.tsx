import React, { useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Database,
  Lock,
  MessageSquare,
  Radio,
  RefreshCw,
  Shield,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { IncidentRecord, ScreenId, SmsMessage } from '../types';
import { ANDROID_KOTLIN_FILES } from '../lib/androidCompanionSpec';
import { PriorityLabel, StatusLabel } from './PriorityTag';

interface OfflineAndCommsScreensProps {
  activeScreen: ScreenId;
  effectiveOnline: boolean;
  browserOnline: boolean;
  demoOfflineSimulated: boolean;
  onToggleDemoOffline: () => void;
  incidents: IncidentRecord[];
  seenPacketCount: number;
  onSyncQueueNow: () => Promise<void>;
  onSimulateRelayHop: (incidentId: string, deviceName: string, transport: 'BLE' | 'WIFI_DIRECT') => Promise<string | null>;
  smsInbox: SmsMessage[];
  onSubmitSmsWebhook: (phone: string, text: string) => Promise<void>;
  onSelectIncident: (id: string) => void;
  onNavigate: (s: ScreenId) => void;
}

export const OfflineAndCommsScreens: React.FC<OfflineAndCommsScreensProps> = ({
  activeScreen,
  effectiveOnline,
  browserOnline,
  demoOfflineSimulated,
  onToggleDemoOffline,
  incidents,
  seenPacketCount,
  onSyncQueueNow,
  onSimulateRelayHop,
  smsInbox,
  onSubmitSmsWebhook,
  onSelectIncident,
  onNavigate,
}) => {
  const [syncing, setSyncing] = useState(false);
  const [bleStatus, setBleStatus] = useState<string>('Ready to probe Web Bluetooth API or run browser mesh simulation');
  const [relayNotice, setRelayNotice] = useState<string | null>(null);
  const [selectedKotlinTab, setSelectedKotlinTab] = useState(0);
  const [smsPhone, setSmsPhone] = useState('+91-90001-33489');
  const [smsBody, setSmsBody] = useState('SOS flood water entered ground floor near Bridge 4 East Sector 2 elderly inside');
  const [smsBusy, setSmsBusy] = useState(false);
  const [smsErr, setSmsErr] = useState<string | null>(null);

  const queuedIncidents = incidents.filter((i) => !i.syncedToServer || i.status === 'QUEUED');

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSyncQueueNow();
    } finally {
      setSyncing(false);
    }
  };

  const handleProbeWebBluetooth = async () => {
    const nav = navigator as Navigator & { bluetooth?: { requestDevice: (opts: unknown) => Promise<{ name?: string }> } };
    if (!nav.bluetooth) {
      setBleStatus('Web Bluetooth API is unavailable in this browser/iframe. Use the [SIMULATED] BLE Mesh Relay below or the Android Kotlin Companion Layer.');
      return;
    }
    try {
      setBleStatus('Requesting Bluetooth Low Energy device scan...');
      const dev = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
      setBleStatus(`Connected to real BLE peripheral: ${dev.name || 'Unnamed GATT Node'}`);
    } catch (e) {
      setBleStatus(e instanceof Error ? e.message : 'BLE scan cancelled or blocked by browser permissions.');
    }
  };

  // SCREEN 8: OFFLINE CONNECTIVITY DASHBOARD
  if (activeScreen === 'offline') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="glass-surface rounded-2xl p-5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">Effective Network State</span>
              {effectiveOnline ? <Wifi className="w-4 h-4 text-emerald-400" /> : <WifiOff className="w-4 h-4 text-amber-400" />}
            </div>
            <div className="text-xl font-bold text-white">{effectiveOnline ? 'Online' : 'Offline Mode'}</div>
            <div className="text-xs text-slate-400">
              Hardware browser online: {browserOnline ? 'Yes' : 'No'} · Simulated disconnect: {demoOfflineSimulated ? 'Active' : 'Off'}
            </div>
          </div>

          <div className="glass-surface rounded-2xl p-5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">IndexedDB Outbox Queue</span>
              <Database className="w-4 h-4 text-sky-400" />
            </div>
            <div className="text-xl font-bold font-mono text-white">{queuedIncidents.length}</div>
            <div className="text-xs text-slate-400">Pending packets awaiting uplink</div>
          </div>

          <div className="glass-surface rounded-2xl p-5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">Deduplication Cache</span>
              <Shield className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-xl font-bold font-mono text-white">{seenPacketCount}</div>
            <div className="text-xs text-slate-400">Unique incident IDs guarded against loops</div>
          </div>
        </div>

        <div className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold text-white">Store-and-Forward Sync Queue</h1>
              <p className="text-xs text-slate-400">
                Incidents created offline remain encrypted in IndexedDB and auto-synchronize when internet connectivity returns.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onToggleDemoOffline}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold border ${
                  demoOfflineSimulated
                    ? 'bg-red-500/20 border-red-500/50 text-red-200'
                    : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {demoOfflineSimulated ? 'Restore Simulated Internet' : 'Simulate Internet Disconnect'}
              </button>
              <button
                type="button"
                disabled={!effectiveOnline || syncing}
                onClick={handleSync}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-2"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                Sync Outbox Now
              </button>
            </div>
          </div>

          {queuedIncidents.length === 0 ? (
            <div className="p-6 rounded-xl bg-slate-900/60 border border-slate-800 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              All local IndexedDB packets are synchronized with the coordination hub.
            </div>
          ) : (
            <div className="space-y-2.5">
              {queuedIncidents.map((q) => (
                <div key={q.id} className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-white">{q.id}</span>
                      <PriorityLabel priority={q.priority} />
                      <StatusLabel status={q.status} />
                    </div>
                    <p className="text-xs text-slate-300 mt-1">{q.description}</p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    Expires: {new Date(q.packet.expiryTime).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // SCREEN 9: BLUETOOTH RELAY SCREEN
  if (activeScreen === 'bluetooth') {
    const latest = incidents[0];
    return (
      <div className="space-y-6">
        <div className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Bluetooth className="w-5 h-5 text-sky-400" />
              <div>
                <h1 className="text-xl font-bold text-white">Bluetooth Low Energy (BLE) Mesh Relay</h1>
                <p className="text-xs text-slate-400">
                  Browser Web Bluetooth probe + clearly separated [SIMULATED] store-and-forward relay protocol.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleProbeWebBluetooth}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
            >
              Scan Real Web Bluetooth
            </button>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 text-xs text-slate-300">
            {bleStatus}
          </div>
        </div>

        {latest && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-white">Simulated Nearby Relay Nodes [SIMULATED]</h2>
              <p className="text-xs text-slate-400">
                Active Packet: <span className="font-mono text-white">{latest.id}</span> · Hops: {latest.packet.relayCount}/5 · Duplicate ID protection enforced.
              </p>

              <div className="space-y-2.5">
                {[
                  { name: 'Citizen Relay Node-A (Pixel 8)', dist: '18m · RSSI -61 dBm' },
                  { name: 'Highway Solar Beacon-04', dist: '42m · RSSI -74 dBm' },
                  { name: 'Ambulance Alpha-04 Bridge', dist: '85m · RSSI -79 dBm' },
                ].map((dev) => (
                  <div key={dev.name} className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-white">{dev.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">{dev.dist}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const err = await onSimulateRelayHop(latest.id, dev.name, 'BLE');
                        setRelayNotice(err || `[SIMULATED] Packet ${latest.id} relayed to ${dev.name}.`);
                      }}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-orange-600/85 hover:bg-orange-500 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      Relay Packet
                    </button>
                  </div>
                ))}
              </div>
              {relayNotice && <p className="text-xs text-amber-300">{relayNotice}</p>}
            </div>

            <div className="lg:col-span-6 glass-surface rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Packet Envelope &amp; Encryption</h2>
                <Lock className="w-4 h-4 text-emerald-400" />
              </div>
              <pre className="p-3.5 rounded-xl bg-[#050A14] border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto">
{JSON.stringify(
  {
    incidentId: latest.packet.incidentId,
    priority: latest.packet.priority,
    relayCount: latest.packet.relayCount,
    expiryTime: latest.packet.expiryTime,
    verificationStatus: latest.packet.verificationStatus,
    encryptionAlg: latest.packet.encryptionAlg || 'None',
    encryptedPayloadPreview: latest.packet.encryptedPayload || 'Not encrypted',
  },
  null,
  2
)}
              </pre>
            </div>
          </div>
        )}
      </div>
    );
  }

  // SCREEN 10: WI-FI DIRECT & NATIVE ANDROID COMPANION LAYER
  if (activeScreen === 'wifi-direct') {
    const activeKt = ANDROID_KOTLIN_FILES[selectedKotlinTab];
    const latest = incidents[0];
    return (
      <div className="space-y-6">
        <div className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-5 h-5 text-emerald-400" />
              <div>
                <h1 className="text-xl font-bold text-white">Wi-Fi Direct &amp; Android Companion Layer</h1>
                <p className="text-xs text-slate-400">
                  Browsers cannot independently run background Wi-Fi Direct P2P or raw SMS receivers. RESQ AI separates real native functionality into a Kotlin Android companion service.
                </p>
              </div>
            </div>
            {latest && (
              <button
                type="button"
                onClick={async () => {
                  const err = await onSimulateRelayHop(latest.id, 'Android P2P Companion (Wi-Fi Direct)', 'WIFI_DIRECT');
                  setRelayNotice(err || `[SIMULATED] High-bandwidth photo/voice packet ${latest.id} transferred via Wi-Fi Direct socket.`);
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
              >
                Simulate Wi-Fi Direct Transfer
              </button>
            )}
          </div>
          {relayNotice && <p className="text-xs text-emerald-300">{relayNotice}</p>}
        </div>

        <div className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {ANDROID_KOTLIN_FILES.map((file, i) => (
              <button
                key={file.filename}
                type="button"
                onClick={() => setSelectedKotlinTab(i)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-mono font-medium border ${
                  selectedKotlinTab === i
                    ? 'bg-sky-500/20 border-sky-400 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {file.filename}
              </button>
            ))}
          </div>
          <div className="text-xs text-slate-300">{activeKt.purpose}</div>
          <pre className="p-4 rounded-xl bg-[#050A14] border border-slate-800 text-xs font-mono text-slate-200 overflow-x-auto max-h-96">
            {activeKt.code}
          </pre>
        </div>
      </div>
    );
  }

  // SCREEN 11: SMS EMERGENCY INBOX
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 glass-surface rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-5 h-5 text-emerald-400" />
            <div>
              <h1 className="text-xl font-bold text-white">SMS Emergency Gateway Inbox</h1>
              <p className="text-xs text-slate-400">
                Receives reports via cellular SMS without requiring the RESQ app. Note: SMS requires cellular tower coverage.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {smsInbox.map((sms) => (
            <div
              key={sms.id}
              onClick={() => {
                if (sms.linkedIncidentId) {
                  onSelectIncident(sms.linkedIncidentId);
                  onNavigate('tracking');
                }
              }}
              className="p-4 rounded-xl bg-slate-900/75 hover:bg-slate-800/85 border border-slate-800 cursor-pointer transition-colors space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono font-semibold text-white">
                  {sms.senderNumber} · {sms.classification}
                </span>
                <PriorityLabel priority={sms.priority} />
              </div>
              <p className="text-xs text-slate-200">&ldquo;{sms.rawText}&rdquo;</p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
                <span>
                  Location: {sms.extractedLocation || 'Not stated'} · {sms.isDuplicate ? 'Potential Duplicate' : 'Unique'}
                </span>
                <span>
                  {sms.isSimulated ? '[SIMULATED SMS]' : 'LIVE'} · {new Date(sms.receivedAt).toLocaleTimeString()}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setSmsBusy(true);
          setSmsErr(null);
          try {
            await onSubmitSmsWebhook(smsPhone, smsBody);
            setSmsBody('');
          } catch (err) {
            setSmsErr(err instanceof Error ? err.message : 'SMS webhook failed');
          } finally {
            setSmsBusy(false);
          }
        }}
        className="lg:col-span-5 glass-surface rounded-2xl p-6 space-y-4"
      >
        <h2 className="text-base font-semibold text-white">Test SMS Webhook Endpoint [SIMULATED]</h2>
        <p className="text-xs text-slate-400">
          Posts directly to <code className="text-sky-300">POST /api/sms/webhook</code>, runs Gemini emergency parsing, and checks for duplicates.
        </p>
        <div>
          <label htmlFor="inbox-phone" className="block text-xs text-slate-300 mb-1">Sender Number</label>
          <input
            id="inbox-phone"
            type="text"
            value={smsPhone}
            onChange={(e) => setSmsPhone(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-white"
          />
        </div>
        <div>
          <label htmlFor="inbox-msg" className="block text-xs text-slate-300 mb-1">SMS Text</label>
          <textarea
            id="inbox-msg"
            rows={4}
            value={smsBody}
            onChange={(e) => setSmsBody(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
          />
        </div>
        <button
          type="submit"
          disabled={smsBusy || !smsBody.trim()}
          className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-semibold text-white inline-flex items-center justify-center gap-2"
        >
          <Radio className="w-4 h-4" />
          {smsBusy ? 'Parsing SMS...' : 'Send Simulated SMS'}
        </button>
        {smsErr && <p className="text-xs text-red-300">{smsErr}</p>}
      </form>
    </div>
  );
};
