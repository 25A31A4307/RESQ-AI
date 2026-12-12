import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, Radio, ShieldAlert, XCircle } from 'lucide-react';
import type { EmergencyPriority, IncidentStatus } from '../types';

export const PriorityLabel: React.FC<{ priority: EmergencyPriority }> = ({ priority }) => {
  const styles: Record<EmergencyPriority, { color: string; Icon: React.ElementType }> = {
    Critical: { color: 'text-red-400', Icon: ShieldAlert },
    High: { color: 'text-orange-400', Icon: AlertTriangle },
    Medium: { color: 'text-amber-300', Icon: Clock },
    Low: { color: 'text-sky-300', Icon: CheckCircle2 },
  };
  const { color, Icon } = styles[priority];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide whitespace-nowrap ${color}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{priority} Priority</span>
    </span>
  );
};

export const StatusLabel: React.FC<{ status: IncidentStatus }> = ({ status }) => {
  const map: Record<IncidentStatus, { color: string; text: string; Icon: React.ElementType }> = {
    CREATED: { color: 'text-slate-300', text: 'Created', Icon: Clock },
    QUEUED: { color: 'text-amber-300', text: 'Queued Offline', Icon: Clock },
    RELAYED: { color: 'text-orange-400', text: 'Mesh Relayed', Icon: Radio },
    DELIVERED: { color: 'text-sky-300', text: 'Delivered to Hub', Icon: CheckCircle2 },
    RECEIVED: { color: 'text-indigo-300', text: 'Hospital Received', Icon: CheckCircle2 },
    ACCEPTED: { color: 'text-emerald-400', text: 'Hospital Accepted', Icon: CheckCircle2 },
    REJECTED: { color: 'text-red-400', text: 'Hospital Rejected', Icon: XCircle },
    NO_RESPONSE: { color: 'text-orange-400', text: 'No Response (Escalated)', Icon: AlertTriangle },
    RESOLVED: { color: 'text-emerald-300', text: 'Resolved', Icon: CheckCircle2 },
  };
  const item = map[status] || map.CREATED;
  const Icon = item.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${item.color}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{item.text}</span>
    </span>
  );
};
