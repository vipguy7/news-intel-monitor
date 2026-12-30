import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, Layers, MapPin, ShieldAlert } from 'lucide-react';
import type {
  AoiSitrep,
  CategoryId,
  ConvergenceHotspot,
  MapEvent,
  MilitaryInstallation,
  TimeWindow,
  UserPreferences,
} from '../types.ts';
import { MYANMAR_CENTER, STATES_REGIONS } from '../lib/gazetteer.ts';
import { clusterMapEvents, isWithinTimeWindow } from '../lib/clustering.ts';

interface TacticalMapProps {
  events: MapEvent[];
  convergenceHotspots: ConvergenceHotspot[];
  watchZones: AoiSitrep[];
  installations: MilitaryInstallation[];
  theme: 'dark' | 'light';
  mapLayers: UserPreferences['mapLayers'];
  onToggleLayer: (layer: keyof UserPreferences['mapLayers']) => void;
  selectedCategory: CategoryId | 'all';
  selectedState: string;
  onSelectState: (state: string) => void;
  timeWindow: TimeWindow;
  onSelectTimeWindow: (w: TimeWindow) => void;
  focusedEvent: MapEvent | null;
  focusedHotspot?: ConvergenceHotspot | null;
  onSelectHotspot?: (spot: ConvergenceHotspot) => void;
  onClearFocus: () => void;
}

const WatchZoneCircles: React.FC<{
  zones: AoiSitrep[];
  visible: boolean;
}> = ({ zones, visible }) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const circlesRef = useRef<Array<{ setMap: (m: unknown) => void }>>([]);

  useEffect(() => {
    circlesRef.current.forEach((c) => c.setMap(null));
    circlesRef.current = [];
    if (!map || !visible || !mapsLib?.Circle) {
      return;
    }

    zones.forEach((zone) => {
      const strokeColor =
        zone.riskLevel === 'critical'
          ? '#EF4444'
          : zone.riskLevel === 'elevated'
          ? '#F59E0B'
          : '#0EA5E9';
      const circle = new mapsLib.Circle({
        map,
        center: { lat: zone.lat, lng: zone.lon },
        radius: zone.radiusKm * 1000,
        strokeColor,
        strokeOpacity: 0.75,
        strokeWeight: 1.5,
        fillColor: strokeColor,
        fillOpacity: zone.riskLevel === 'critical' ? 0.14 : 0.08,
        clickable: false,
      });
      circlesRef.current.push(circle);
    });

    return () => {
      circlesRef.current.forEach((c) => c.setMap(null));
      circlesRef.current = [];
    };
  }, [map, mapsLib, zones, visible]);

  return null;
};

const MapCameraController: React.FC<{
  target: { lat: number; lng: number; zoom: number } | null;
}> = ({ target }) => {
  const map = useMap();
  const lastKeyRef = useRef<string>('');

  useEffect(() => {
    if (!map || !target) return;
    const key = `${target.lat.toFixed(3)}-${target.lng.toFixed(3)}-${target.zoom}`;
    if (lastKeyRef.current === key) return;
    lastKeyRef.current = key;
    map.panTo({ lat: target.lat, lng: target.lng });
    map.setZoom(target.zoom);
  }, [map, target]);

  return null;
};

const MapZoomTracker: React.FC<{ onZoomChange: (zoom: number) => void }> = ({
  onZoomChange,
}) => {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const sync = () => {
      const z = map.getZoom();
      if (typeof z === 'number') onZoomChange(z);
    };
    sync();
    const listener = map.addListener('zoom_changed', sync);
    return () => {
      listener?.remove?.();
    };
  }, [map, onZoomChange]);
  return null;
};

export const TacticalMap: React.FC<TacticalMapProps> = ({
  events,
  convergenceHotspots,
  watchZones,
  installations,
  theme,
  mapLayers,
  onToggleLayer,
  selectedCategory,
  selectedState,
  onSelectState,
  timeWindow,
  onSelectTimeWindow,
  focusedEvent,
  focusedHotspot,
  onSelectHotspot,
  onClearFocus,
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [mapZoom, setMapZoom] = useState(6);
  const [manualTarget, setManualTarget] = useState<{ lat: number; lng: number; zoom: number } | null>(null);
  const [activeMarker, setActiveMarker] = useState<
    | { kind: 'event'; data: MapEvent }
    | { kind: 'convergence'; data: ConvergenceHotspot }
    | { kind: 'installation'; data: MilitaryInstallation }
    | null
  >(null);

  useEffect(() => {
    if (focusedEvent) {
      setActiveMarker({ kind: 'event', data: focusedEvent });
    }
  }, [focusedEvent]);

  useEffect(() => {
    if (focusedHotspot) {
      setActiveMarker({ kind: 'convergence', data: focusedHotspot });
      setManualTarget({ lat: focusedHotspot.lat, lng: focusedHotspot.lon, zoom: 9 });
    }
  }, [focusedHotspot]);

  const normalizedState = selectedState || 'all';

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (ev.origin === 'earthquake' && !mapLayers.earthquakes) return false;
      if (ev.origin !== 'earthquake' && !mapLayers.incidents) return false;
      if (selectedCategory !== 'all' && ev.category !== selectedCategory) return false;
      if (normalizedState !== 'all' && ev.state !== normalizedState) return false;
      if (!isWithinTimeWindow(ev.date, timeWindow)) return false;
      return true;
    });
  }, [events, mapLayers.earthquakes, mapLayers.incidents, selectedCategory, normalizedState, timeWindow]);

  const clusteredMarkers = useMemo(
    () => clusterMapEvents(filteredEvents.slice(0, 180), mapZoom),
    [filteredEvents, mapZoom]
  );

  const cameraTarget = useMemo(() => {
    if (manualTarget) return manualTarget;
    if (focusedEvent) {
      return { lat: focusedEvent.lat, lng: focusedEvent.lon, zoom: 9 };
    }
    if (normalizedState !== 'all' && STATES_REGIONS[normalizedState]) {
      const s = STATES_REGIONS[normalizedState];
      return { lat: s.lat, lng: s.lon, zoom: 7 };
    }
    return null;
  }, [manualTarget, focusedEvent, normalizedState]);

  const safeExternalUrl = (url: string) => {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
    } catch {
      return '';
    }
  };

  if (!apiKey) {
    return (
      <div className="flex h-[460px] flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center">
        <MapPin className="h-8 w-8 text-slate-400" />
        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
          Google Maps key is not configured
        </p>
        <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
          Set VITE_GOOGLE_MAPS_API_KEY in Settings &gt; Secrets to activate geographical news trends.
        </p>
      </div>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Geographical News Trends
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            · {filteredEvents.length} plotted
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 p-0.5">
            {(['24h', '7d', '14d', 'all'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onSelectTimeWindow(w)}
                className={`rounded-md px-2 py-1 text-[11px] font-mono uppercase transition-colors ${
                  timeWindow === w
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {w}
              </button>
            ))}
          </div>

          <select
            aria-label="Focus Myanmar state or region"
            value={normalizedState}
            onChange={(e) => {
              setManualTarget(null);
              onClearFocus();
              onSelectState(e.target.value);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">All States &amp; Regions</option>
            {Object.keys(STATES_REGIONS).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-950 p-0.5">
            {(
              [
                ['incidents', 'Reports'],
                ['convergence', 'Clusters'],
                ['watchZones', 'Zones'],
                ['installations', 'Bases'],
                ['earthquakes', 'Quakes'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onToggleLayer(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mapLayers[key]
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Explicit-height Map Container (CF2) */}
      <div className="relative h-[440px] w-full md:h-[500px]">
        <APIProvider apiKey={apiKey} language="en" region="MM">
          <GoogleMap
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            defaultCenter={MYANMAR_CENTER}
            defaultZoom={6}
            colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            style={{ width: '100%', height: '100%' }}
            onClick={() => {
              setActiveMarker(null);
              onClearFocus();
            }}
          >
            <WatchZoneCircles zones={watchZones} visible={mapLayers.watchZones} />
            <MapCameraController target={cameraTarget} />
            <MapZoomTracker onZoomChange={setMapZoom} />

            {/* Zoom-aware Clustered Incident & Earthquake Markers */}
            {clusteredMarkers.map((cluster) =>
              cluster.count > 1 ? (
                <AdvancedMarker
                  key={cluster.id}
                  position={{ lat: cluster.lat, lng: cluster.lon }}
                  onClick={() => {
                    setManualTarget({
                      lat: cluster.lat,
                      lng: cluster.lon,
                      zoom: Math.min(11, mapZoom + 2),
                    });
                  }}
                  title={`${cluster.count} reports in ${cluster.state} (click to zoom)`}
                  zIndex={12 + cluster.maxSeverity}
                >
                  <div
                    className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-xs font-mono font-semibold text-white shadow-lg transition-transform hover:scale-110 cursor-pointer"
                    style={{ backgroundColor: cluster.color }}
                  >
                    {cluster.count}
                  </div>
                </AdvancedMarker>
              ) : (
                <AdvancedMarker
                  key={cluster.events[0].id}
                  position={{ lat: cluster.lat, lng: cluster.lon }}
                  onClick={() => setActiveMarker({ kind: 'event', data: cluster.events[0] })}
                  title={cluster.events[0].title}
                  zIndex={cluster.maxSeverity}
                >
                  <div
                    className="flex items-center justify-center rounded-full border-2 border-white/90 shadow-md transition-transform hover:scale-125 cursor-pointer"
                    style={{
                      width: cluster.maxSeverity >= 9 ? 16 : 12,
                      height: cluster.maxSeverity >= 9 ? 16 : 12,
                      backgroundColor: cluster.color,
                    }}
                  />
                </AdvancedMarker>
              )
            )}

            {/* Convergence Cluster Markers (click zooms & filters feed) */}
            {mapLayers.convergence &&
              convergenceHotspots.map((spot) => (
                <AdvancedMarker
                  key={spot.id}
                  position={{ lat: spot.lat, lng: spot.lon }}
                  onClick={() => {
                    setActiveMarker({ kind: 'convergence', data: spot });
                    setManualTarget({ lat: spot.lat, lng: spot.lon, zoom: 9 });
                  }}
                  title={`Convergence near ${spot.nearestTownship || 'Myanmar'}`}
                  zIndex={20}
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-amber-300 bg-amber-500/90 text-[11px] font-mono font-semibold text-slate-950 shadow-lg cursor-pointer">
                    {spot.eventCount}
                  </div>
                </AdvancedMarker>
              ))}

            {/* Military Installations */}
            {mapLayers.installations &&
              installations.map((inst) => (
                <AdvancedMarker
                  key={inst.name}
                  position={{ lat: inst.lat, lng: inst.lon }}
                  onClick={() => setActiveMarker({ kind: 'installation', data: inst })}
                  title={inst.name}
                  zIndex={5}
                >
                  <div className="flex h-5 w-5 items-center justify-center rounded-sm border border-slate-200 bg-slate-800 text-[9px] font-mono font-bold text-sky-300 cursor-pointer">
                    {inst.type === 'airbase' ? 'A' : 'HQ'}
                  </div>
                </AdvancedMarker>
              ))}

            {/* InfoWindow */}
            {activeMarker?.kind === 'event' && (
              <InfoWindow
                position={{ lat: activeMarker.data.lat, lng: activeMarker.data.lon }}
                onCloseClick={() => {
                  setActiveMarker(null);
                  onClearFocus();
                }}
              >
                <div className="max-w-xs p-1 text-slate-900">
                  <div className="text-[11px] font-medium text-slate-500">
                    {activeMarker.data.categoryLabel} · {activeMarker.data.source}
                  </div>
                  <p className="mt-1 text-sm font-semibold leading-snug font-myanmar">
                    {activeMarker.data.title}
                  </p>
                  <div className="mt-1.5 text-xs text-slate-600">
                    {activeMarker.data.location} ({activeMarker.data.state}) ·{' '}
                    {activeMarker.data.date.slice(0, 10)}
                  </div>
                  {activeMarker.data.privacyDelayed && (
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-amber-700">
                      <ShieldAlert className="h-3 w-3 shrink-0" />
                      <span>Coordinates rounded to protect humanitarian sites.</span>
                    </div>
                  )}
                  {safeExternalUrl(activeMarker.data.url) && (
                    <a
                      href={safeExternalUrl(activeMarker.data.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline"
                    >
                      Open source
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </InfoWindow>
            )}

            {activeMarker?.kind === 'convergence' && (
              <InfoWindow
                position={{ lat: activeMarker.data.lat, lng: activeMarker.data.lon }}
                onCloseClick={() => setActiveMarker(null)}
              >
                <div className="max-w-xs p-1 text-slate-900">
                  <div className="text-[11px] font-medium text-amber-700">
                    Convergence Hotspot · Score {activeMarker.data.convergenceScore}
                  </div>
                  <p className="mt-1 text-sm font-semibold">
                    Near {activeMarker.data.nearestTownship || 'Myanmar'} ({activeMarker.data.state})
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    {activeMarker.data.eventCount} signals: {activeMarker.data.signalTypes.join(', ')}
                  </p>
                  {onSelectHotspot && (
                    <button
                      type="button"
                      onClick={() => onSelectHotspot(activeMarker.data)}
                      className="mt-2 inline-flex items-center rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                    >
                      Filter feed near hotspot
                    </button>
                  )}
                </div>
              </InfoWindow>
            )}

            {activeMarker?.kind === 'installation' && (
              <InfoWindow
                position={{ lat: activeMarker.data.lat, lng: activeMarker.data.lon }}
                onCloseClick={() => setActiveMarker(null)}
              >
                <div className="max-w-xs p-1 text-slate-900">
                  <div className="text-[11px] font-medium text-slate-500">
                    {activeMarker.data.type === 'airbase' ? 'Airbase' : 'Command HQ'} ·{' '}
                    {activeMarker.data.state}
                  </div>
                  <p className="mt-1 text-sm font-semibold">{activeMarker.data.name}</p>
                  <p className="mt-1 text-xs text-slate-600">{activeMarker.data.notes}</p>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        </APIProvider>
      </div>

      {/* Subtle legend footer */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200 dark:border-slate-800 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
          Airstrike
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
          Scorched Earth
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-yellow-500" />
          Ground Movement
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-violet-500" />
          Indirect Fire
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
          Humanitarian
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-cyan-500" />
          Earthquake
        </span>
        <span className="ml-auto text-[11px] text-slate-500">
          Humanitarian camp coordinates are area-rounded.
        </span>
      </div>
    </section>
  );
};
