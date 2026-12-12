import React, { useState } from 'react';
import { ChevronDown, ChevronUp, PlayCircle, RotateCcw } from 'lucide-react';

export type DemoActionKey =
  | 'accident_detected'
  | 'user_sends_sos'
  | 'internet_disconnected'
  | 'nearby_receives'
  | 'relayed_two_devices'
  | 'internet_restored'
  | 'delivered_dashboard'
  | 'hospital_receives'
  | 'hospital_accepts'
  | 'hospital_no_response'
  | 'escalate_hospital'
  | 'merge_multiple_reports';

interface DemoSimulatorBarProps {
  onTriggerDemoAction: (action: DemoActionKey) => Promise<void> | void;
  onResetDemo: () => Promise<void> | void;
  lastDemoEvent: string | null;
  demoOfflineSimulated: boolean;
}

const DEMO_STEPS: { key: DemoActionKey; label: string }[] = [
  { key: 'accident_detected', label: '1. Accident Detected' },
  { key: 'user_sends_sos', label: '2. User Sends SOS' },
  { key: 'internet_disconnected', label: '3. Internet Disconnected' },
  { key: 'nearby_receives', label: '4. Nearby Device Receives SOS' },
  { key: 'relayed_two_devices', label: '5. Relayed Through 2 Devices' },
  { key: 'internet_restored', label: '6. Internet Restored' },
  { key: 'delivered_dashboard', label: '7. Delivered to Rescue Hub' },
  { key: 'hospital_receives', label: '8. Hospital Receives Report' },
  { key: 'hospital_accepts', label: '9. Hospital Accepts Request' },
  { key: 'hospital_no_response', label: '10. Hospital No Response' },
  { key: 'escalate_hospital', label: '11. Escalate to Alternate' },
  { key: 'merge_multiple_reports', label: '12. Merge Duplicate Reports' },
];

export const DemoSimulatorBar: React.FC<DemoSimulatorBarProps> = ({
  onTriggerDemoAction,
  onResetDemo,
  lastDemoEvent,
  demoOfflineSimulated,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const handleClick = async (key: DemoActionKey) => {
    setBusyKey(key);
    try {
      await onTriggerDemoAction(key);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      aria-label="Hackathon Demonstration Simulator"
      className="glass-surface rounded-2xl p-3.5 sm:p-4 border border-amber-500/25"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <PlayCircle className="w-5 h-5 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-semibold text-white">
              <span>Demonstration Mode Simulator</span>
              <span className="text-amber-300 font-normal">· All actions below are clearly labelled [SIMULATED]</span>
            </div>
            {lastDemoEvent && (
              <p className="text-xs text-slate-300 truncate mt-0.5">{lastDemoEvent}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetDemo}
            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Demo
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {expanded ? 'Hide 12 Scenarios' : 'Open 12 Scenarios'}
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 pt-3 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {DEMO_STEPS.map((step) => {
            const isActiveOffline = step.key === 'internet_disconnected' && demoOfflineSimulated;
            return (
              <button
                key={step.key}
                type="button"
                disabled={busyKey !== null}
                onClick={() => handleClick(step.key)}
                className={`min-h-[42px] px-3 py-2 rounded-lg text-left text-xs font-medium transition-colors border ${
                  isActiveOffline
                    ? 'bg-red-500/20 border-red-500/50 text-red-200'
                    : 'bg-slate-900/70 hover:bg-slate-800 border-slate-700/80 text-slate-200'
                } disabled:opacity-50`}
              >
                <span className="block truncate">{busyKey === step.key ? 'Running...' : step.label}</span>
                <span className="block text-[10px] text-amber-400/90 mt-0.5">[SIMULATED]</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
