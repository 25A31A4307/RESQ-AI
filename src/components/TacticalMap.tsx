import React, { useMemo, useState } from 'react';
import { Building2, MapPin, Navigation, Radio } from 'lucide-react';
import type { GeoLocation, Hospital, IncidentRecord, RescueTeam } from '../types';
import { haversineDistanceKm } from '../lib/relayProtocol';

interface TacticalMapProps {
  incidents: IncidentRecord[];
  hospitals: Hospital[];
  rescueTeams: RescueTeam[];
  selectedIncidentId?: string;
  userLocation?: GeoLocation | null;
  onSelectIncident?: (id: string) => void;
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  incidents,
  hospitals,
  rescueTeams,
  selectedIncidentId,
  userLocation,
  onSelectIncident,
}) => {
  const [hoveredInfo, setHoveredInfo] = useState<string>('Select any marker to inspect coordinates and distance');

  // Bounding box around Hyderabad / Valley demo region + any user location
  const bounds = useMemo(() => {
    const lats = [
      ...hospitals.map((h) => h.lat),
      ...rescueTeams.map((t) => t.lat),
      ...incidents.filter((i) => i.location).map((i) => i.location!.lat),
    ];
    const lngs = [
      ...hospitals.map((h) => h.lng),
      ...rescueTeams.map((t) => t.lng),
      ...incidents.filter((i) => i.location).map((i) => i.location!.lng),
    ];
    if (userLocation) {
      lats.push(userLocation.lat);
      lngs.push(userLocation.lng);
    }
    const minLat = Math.min(...lats, 17.37) - 0.015;
    const maxLat = Math.max(...lats, 17.465) + 0.015;
    const minLng = Math.min(...lngs, 78.32) - 0.02;
    const maxLng = Math.max(...lngs, 78.50) + 0.02;
    return { minLat, maxLat, minLng, maxLng };
  }, [hospitals, rescueTeams, incidents, userLocation]);

  const project = (lat: number, lng: number) => {
    const x = ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * 740 + 30;
    const y = 340 - ((lat - bounds.minLat) / (bounds.maxLat - bounds.minLat)) * 300;
    return { x: Math.max(24, Math.min(776, x)), y: Math.max(24, Math.min(356, y)) };
  };

  const selectedInc = incidents.find((i) => i.id === selectedIncidentId) || incidents[0];
  const originLat = selectedInc?.location?.lat ?? userLocation?.lat ?? 17.4362;
  const originLng = selectedInc?.location?.lng ?? userLocation?.lng ?? 78.3991;

  return (
    <div className="glass-surface rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-base font-semibold text-white">Regional Tactical Coordination Map</h3>
          <p className="text-xs text-slate-400">
            Offline-resilient SVG geospatial grid · Haversine distance &amp; relay link overlay
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-red-400" /> Incident
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-emerald-400" /> Hospital
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-amber-300" /> Rescue Unit
          </span>
        </div>
      </div>

      <div className="relative w-full overflow-hidden rounded-xl bg-[#060B16] border border-slate-800/80">
        <svg viewBox="0 0 800 380" className="w-full h-64 sm:h-80 block" role="img" aria-label="Tactical emergency coordination map">
          <defs>
            <pattern id="resq-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="800" height="380" fill="url(#resq-grid)" />

          {/* Simulated arterial highway & valley corridor lines */}
          <path
            d="M 40 300 Q 240 240 420 175 T 760 95"
            fill="none"
            stroke="rgba(56, 189, 248, 0.16)"
            strokeWidth="4"
            strokeDasharray="8 6"
          />
          <path
            d="M 110 70 Q 320 140 450 220 T 720 310"
            fill="none"
            stroke="rgba(148, 163, 184, 0.12)"
            strokeWidth="2.5"
          />

          {/* Link selected incident to assigned hospital */}
          {selectedInc?.location && selectedInc.assignedHospitalId && (() => {
            const hosp = hospitals.find((h) => h.id === selectedInc.assignedHospitalId);
            if (!hosp) return null;
            const p1 = project(selectedInc.location.lat, selectedInc.location.lng);
            const p2 = project(hosp.lat, hosp.lng);
            return (
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={selectedInc.hospitalAckStatus === 'ACCEPTED' ? '#10B981' : '#F59E0B'}
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            );
          })()}

          {/* Hospitals */}
          {hospitals.map((h) => {
            const pt = project(h.lat, h.lng);
            const dist = haversineDistanceKm(originLat, originLng, h.lat, h.lng);
            return (
              <g
                key={h.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                className="cursor-pointer"
                onClick={() => setHoveredInfo(`${h.name} · ${h.traumaLevel} · ${dist} km away · ${h.icuBedsAvailable} ICU beds`)}
              >
                <rect x="-11" y="-11" width="22" height="22" rx="6" fill="#064E3B" stroke="#10B981" strokeWidth="1.5" />
                <path d="M-2 -6 H2 V-2 H6 V2 H2 V6 H-2 V2 H-6 V-2 H-2 Z" fill="#34D399" />
                <text x="15" y="4" fill="#CBD5E1" fontSize="11" fontFamily="Plus Jakarta Sans">
                  {h.id} ({dist} km)
                </text>
              </g>
            );
          })}

          {/* Rescue Teams */}
          {rescueTeams.map((t) => {
            const pt = project(t.lat, t.lng);
            return (
              <g
                key={t.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                className="cursor-pointer"
                onClick={() => setHoveredInfo(`${t.callsign} (${t.type}) · Status: ${t.status}`)}
              >
                <polygon
                  points="0,-9 8,7 -8,7"
                  fill={t.status === 'AVAILABLE' ? '#F59E0B' : '#38BDF8'}
                  stroke="#070D19"
                  strokeWidth="1.5"
                />
                <text x="12" y="4" fill="#FDE68A" fontSize="10" fontFamily="JetBrains Mono">
                  {t.callsign}
                </text>
              </g>
            );
          })}

          {/* Incidents */}
          {incidents.filter((i) => i.location).map((inc) => {
            const pt = project(inc.location!.lat, inc.location!.lng);
            const isSel = inc.id === selectedInc?.id;
            const fill =
              inc.priority === 'Critical' ? '#EF4444' : inc.priority === 'High' ? '#F97316' : '#EAB308';
            return (
              <g
                key={inc.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                className="cursor-pointer"
                onClick={() => {
                  onSelectIncident?.(inc.id);
                  setHoveredInfo(
                    `${inc.id} (${inc.priority}) · ${inc.location?.label || `${inc.location?.lat.toFixed(4)}, ${inc.location?.lng.toFixed(4)}`}`
                  );
                }}
              >
                {isSel && <circle r="18" fill="none" stroke={fill} strokeOpacity="0.45" strokeWidth="2" />}
                <circle r="9" fill={fill} stroke="#FFFFFF" strokeWidth="2" />
                <text x="13" y="-4" fill="#FFFFFF" fontSize="11" fontWeight="600" fontFamily="JetBrains Mono">
                  {inc.id}
                </text>
              </g>
            );
          })}

          {/* User GPS Marker */}
          {userLocation && (() => {
            const pt = project(userLocation.lat, userLocation.lng);
            return (
              <g
                transform={`translate(${pt.x}, ${pt.y})`}
                onClick={() => setHoveredInfo(`Your Device GPS: ${userLocation.lat.toFixed(4)}, ${userLocation.lng.toFixed(4)}`)}
              >
                <circle r="7" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="2" />
              </g>
            );
          })()}
        </svg>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
        <span className="inline-flex items-center gap-1.5 font-mono">
          <Radio className="w-3.5 h-3.5 text-sky-400" />
          {hoveredInfo}
        </span>
        {selectedInc?.location && (
          <span className="font-mono text-slate-400">
            Active Focus: {selectedInc.location.lat.toFixed(4)}, {selectedInc.location.lng.toFixed(4)}
          </span>
        )}
      </div>
    </div>
  );
};
