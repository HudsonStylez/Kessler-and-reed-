/// <reference types="google.maps" />
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  AdvancedMarker,
  AltitudeMode,
  ColorScheme,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  RenderingType,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Map3D,
  MapMode,
  Marker3D,
  Polyline3D,
  useMap3D,
} from '@vis.gl/react-google-maps/3d';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  Crosshair,
  Eye,
  Home,
  Layers,
  MapPin,
  Moon,
  Navigation,
  PauseCircle,
  Route as RouteIcon,
  Satellite,
  Sun,
  TrafficCone,
  Truck,
} from 'lucide-react';
import type { RouteCheckpoint, ShipmentStatus } from '../types/shipment';
import { interpolatePosition } from '../data/presets';

export interface USRouteMapProps {
  checkpoints: RouteCheckpoint[];
  distanceCoveredMiles: number;
  totalDistanceMiles: number;
  status: ShipmentStatus;
  isPaused: boolean;
  speedMph: number;
  estimatedArrival?: string;
  vehicleUnit?: string;
  destinationStreetAddress?: string;
  trackingNumber?: string;
  isAdminMode?: boolean;
}

type MapSurfaceMode = 'vector3d' | 'hybrid' | 'photorealistic3d' | 'streetview';
type CameraFocusMode = 'corridor' | 'unit_street' | 'destination_houses';
type StreetViewTargetMode = 'unit' | 'destination' | 'checkpoint';
type MapColorTheme = 'day' | 'night';

interface LatLngPoint {
  lat: number;
  lng: number;
}

interface ComputedSegment {
  id: string;
  kind: 'overland' | 'maritime';
  startMile: number;
  endMile: number;
  path: LatLngPoint[];
}

export function formatTimeBeforeArrival(
  remainingMiles: number,
  speedMph: number,
  isPaused: boolean,
  status: ShipmentStatus,
): string {
  if (status === 'delivered' || remainingMiles <= 0.5) {
    return 'Arrived at Destination';
  }
  if (status === 'customs_hold') {
    return 'On Clearance Hold';
  }
  if (isPaused || status === 'paused') {
    return 'Transit Paused';
  }

  const effectiveSpeed = Math.max(25, speedMph || 60);
  const totalMinutes = Math.max(1, Math.round((remainingMiles / effectiveSpeed) * 60));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;

  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m`;
  }
  return `${mins} min`;
}

function toLatLngPoint(pt: unknown): LatLngPoint | null {
  if (!pt || typeof pt !== 'object') return null;
  const candidate = pt as { lat?: number | (() => number); lng?: number | (() => number) };
  const lat = typeof candidate.lat === 'function' ? candidate.lat() : candidate.lat;
  const lng = typeof candidate.lng === 'function' ? candidate.lng() : candidate.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return null;
  }
  return { lat, lng };
}

function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function computeBearingDegrees(from: LatLngPoint, to: LatLngPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function interpolateAlongPath(
  path: LatLngPoint[],
  ratio: number,
): { point: LatLngPoint; heading: number } {
  if (path.length === 0) return { point: { lat: 41.2814, lng: -95.9367 }, heading: 0 };
  if (path.length === 1) return { point: path[0], heading: 0 };
  const clamped = Math.max(0, Math.min(1, ratio));

  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    total += haversineMeters(path[i - 1], path[i]);
    cumulative.push(total);
  }
  if (total <= 0) {
    return { point: path[0], heading: computeBearingDegrees(path[0], path[1]) };
  }

  const targetDist = clamped * total;
  for (let i = 1; i < cumulative.length; i += 1) {
    if (targetDist <= cumulative[i] || i === cumulative.length - 1) {
      const segStart = cumulative[i - 1];
      const segLen = cumulative[i] - segStart;
      const localRatio = segLen > 0 ? (targetDist - segStart) / segLen : 0;
      const a = path[i - 1];
      const b = path[i];
      return {
        point: {
          lat: a.lat + (b.lat - a.lat) * localRatio,
          lng: a.lng + (b.lng - a.lng) * localRatio,
        },
        heading: computeBearingDegrees(a, b),
      };
    }
  }
  return {
    point: path[path.length - 1],
    heading: computeBearingDegrees(path[path.length - 2], path[path.length - 1]),
  };
}

function slicePathUpToRatio(path: LatLngPoint[], ratio: number): LatLngPoint[] {
  if (path.length < 2) return path;
  const clamped = Math.max(0, Math.min(1, ratio));
  if (clamped <= 0) return [path[0]];
  if (clamped >= 1) return path;

  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    total += haversineMeters(path[i - 1], path[i]);
    cumulative.push(total);
  }
  if (total <= 0) return [path[0]];

  const targetDist = clamped * total;
  const result: LatLngPoint[] = [path[0]];
  for (let i = 1; i < path.length; i += 1) {
    if (cumulative[i] < targetDist) {
      result.push(path[i]);
    } else {
      const segStart = cumulative[i - 1];
      const segLen = cumulative[i] - segStart;
      const localRatio = segLen > 0 ? (targetDist - segStart) / segLen : 0;
      result.push({
        lat: path[i - 1].lat + (path[i].lat - path[i - 1].lat) * localRatio,
        lng: path[i - 1].lng + (path[i].lng - path[i - 1].lng) * localRatio,
      });
      break;
    }
  }
  return result;
}

function buildGeodesicArc(start: LatLngPoint, end: LatLngPoint, steps = 32): LatLngPoint[] {
  const pts: LatLngPoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const lat = start.lat + (end.lat - start.lat) * t + Math.sin(Math.PI * t) * 3.5;
    const lng = start.lng + (end.lng - start.lng) * t;
    pts.push({ lat, lng });
  }
  return pts;
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err ?? '');
  return (
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429') ||
    msg.includes('Quota')
  );
}

function detectWebGL2Support(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

interface CorridorCluster {
  kind: 'overland' | 'maritime';
  checkpoints: RouteCheckpoint[];
}

function partitionRouteClusters(checkpoints: RouteCheckpoint[]): CorridorCluster[] {
  if (checkpoints.length < 2) return [];
  const clusters: CorridorCluster[] = [];
  let currentOverland: RouteCheckpoint[] = [checkpoints[0]];

  for (let i = 1; i < checkpoints.length; i += 1) {
    const prev = checkpoints[i - 1];
    const next = checkpoints[i];
    const lngJump = Math.abs(next.lng - prev.lng);

    if (lngJump > 35) {
      if (currentOverland.length >= 2) {
        clusters.push({ kind: 'overland', checkpoints: currentOverland });
      }
      clusters.push({ kind: 'maritime', checkpoints: [prev, next] });
      currentOverland = [next];
    } else {
      currentOverland.push(next);
    }
  }

  if (currentOverland.length >= 2) {
    clusters.push({ kind: 'overland', checkpoints: currentOverland });
  }
  return clusters;
}

function LiveTrafficOverlay({ enabled }: { enabled: boolean }) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  useEffect(() => {
    if (!map || !mapsLib || !enabled) return;
    const layer = new mapsLib.TrafficLayer();
    layer.setMap(map);
    return () => {
      layer.setMap(null);
    };
  }, [map, mapsLib, enabled]);

  return null;
}

function CorridorPolylines({
  segments,
  distanceCoveredMiles,
  accentColor,
  isNightTheme,
}: {
  segments: ComputedSegment[];
  distanceCoveredMiles: number;
  accentColor: string;
  isNightTheme: boolean;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  useEffect(() => {
    if (!map || !mapsLib) return;
    const activeLines: google.maps.Polyline[] = [];

    for (const seg of segments) {
      if (seg.path.length < 2) continue;

      if (seg.kind === 'maritime') {
        const baseMaritime = new mapsLib.Polyline({
          map,
          path: seg.path,
          geodesic: true,
          strokeOpacity: 0,
          strokeWeight: 3,
          icons: [
            {
              icon: {
                path: 'M 0,-1 0,1',
                strokeOpacity: 0.65,
                scale: 2.5,
                strokeColor: isNightTheme ? '#64748B' : '#94A3B8',
              },
              offset: '0',
              repeat: '14px',
            },
          ],
          zIndex: 10,
        });
        activeLines.push(baseMaritime);

        if (distanceCoveredMiles > seg.startMile) {
          const span = Math.max(1, seg.endMile - seg.startMile);
          const ratio = Math.min(1, (distanceCoveredMiles - seg.startMile) / span);
          const donePath = slicePathUpToRatio(seg.path, ratio);
          if (donePath.length >= 2) {
            const doneMaritime = new mapsLib.Polyline({
              map,
              path: donePath,
              geodesic: true,
              strokeOpacity: 0,
              strokeWeight: 4,
              icons: [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 0.98,
                    scale: 3.2,
                    strokeColor: accentColor,
                  },
                  offset: '0',
                  repeat: '14px',
                },
              ],
              zIndex: 20,
            });
            activeLines.push(doneMaritime);
          }
        }
      } else {
        // Outer casing for vivid visual clarity
        const casingLine = new mapsLib.Polyline({
          map,
          path: seg.path,
          geodesic: true,
          strokeColor: isNightTheme ? '#0F172A' : '#FFFFFF',
          strokeOpacity: 0.88,
          strokeWeight: 8,
          zIndex: 8,
        });
        activeLines.push(casingLine);

        const remainingLine = new mapsLib.Polyline({
          map,
          path: seg.path,
          geodesic: true,
          strokeColor: isNightTheme ? '#475569' : '#64748B',
          strokeOpacity: 0.82,
          strokeWeight: 4.5,
          zIndex: 12,
        });
        activeLines.push(remainingLine);

        if (distanceCoveredMiles > seg.startMile) {
          const span = Math.max(1, seg.endMile - seg.startMile);
          const ratio = Math.min(1, (distanceCoveredMiles - seg.startMile) / span);
          const donePath = slicePathUpToRatio(seg.path, ratio);
          if (donePath.length >= 2) {
            const doneGlow = new mapsLib.Polyline({
              map,
              path: donePath,
              geodesic: true,
              strokeColor: accentColor,
              strokeOpacity: 0.3,
              strokeWeight: 12,
              zIndex: 22,
            });
            const doneLine = new mapsLib.Polyline({
              map,
              path: donePath,
              geodesic: true,
              strokeColor: accentColor,
              strokeOpacity: 1,
              strokeWeight: 5.5,
              zIndex: 25,
            });
            activeLines.push(doneGlow, doneLine);
          }
        }
      }
    }

    return () => {
      for (const line of activeLines) {
        line.setMap(null);
      }
    };
  }, [map, mapsLib, segments, distanceCoveredMiles, accentColor, isNightTheme]);

  return null;
}

function Map2DCameraCoordinator({
  focusMode,
  focusTrigger,
  autoAlign,
  pinnedCheckpoint,
  unitPosition,
  unitHeading,
  destinationPosition,
  checkpoints,
  onUserExploreChange,
}: {
  focusMode: CameraFocusMode;
  focusTrigger: number;
  autoAlign: boolean;
  pinnedCheckpoint: RouteCheckpoint | null;
  unitPosition: LatLngPoint;
  unitHeading: number;
  destinationPosition: LatLngPoint;
  checkpoints: RouteCheckpoint[];
  onUserExploreChange: (secondsRemaining: number | null) => void;
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const programmaticUntilRef = useRef<number>(0);
  const autoAlignTimerRef = useRef<number | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);

  const alignCameraNow = useCallback(
    (targetFocus: CameraFocusMode, targetCheckpoint: RouteCheckpoint | null) => {
      if (!map || !coreLib || checkpoints.length === 0) return;

      programmaticUntilRef.current = Date.now() + 800;
      onUserExploreChange(null);

      if (targetCheckpoint) {
        map.panTo({ lat: targetCheckpoint.lat, lng: targetCheckpoint.lng });
        map.setZoom(14);
        map.setTilt(45);
        return;
      }

      if (targetFocus === 'corridor') {
        const bounds = new coreLib.LatLngBounds();
        for (const cp of checkpoints) {
          bounds.extend({ lat: cp.lat, lng: cp.lng });
        }
        bounds.extend(unitPosition);
        map.fitBounds(bounds, { top: 82, right: 64, bottom: 72, left: 64 });
        map.setTilt(28);
        map.setHeading(0);
      } else if (targetFocus === 'unit_street') {
        map.panTo(unitPosition);
        map.setZoom(17);
        map.setTilt(45);
        map.setHeading(Math.round(unitHeading));
      } else if (targetFocus === 'destination_houses') {
        map.panTo(destinationPosition);
        map.setZoom(18);
        map.setTilt(45);
        map.setHeading(15);
      }
    },
    [
      map,
      coreLib,
      checkpoints,
      unitPosition.lat,
      unitPosition.lng,
      unitHeading,
      destinationPosition.lat,
      destinationPosition.lng,
      onUserExploreChange,
    ],
  );

  // Run coordinated camera alignment whenever map/coreLib initializes or focusMode/trigger/route changes
  useEffect(() => {
    alignCameraNow(focusMode, pinnedCheckpoint);
  }, [map, coreLib, focusMode, focusTrigger, pinnedCheckpoint, checkpoints, destinationPosition.lat, destinationPosition.lng]);

  // Smoothly follow moving truck when Auto-Align is active and zoomed onto unit road
  useEffect(() => {
    if (!map || !autoAlign || pinnedCheckpoint) return;
    if (focusMode === 'unit_street' && Date.now() > programmaticUntilRef.current) {
      programmaticUntilRef.current = Date.now() + 600;
      map.panTo(unitPosition);
      map.setHeading(Math.round(unitHeading));
    }
  }, [map, autoAlign, focusMode, pinnedCheckpoint, unitPosition.lat, unitPosition.lng, unitHeading]);

  // Detect manual map pan/zoom and auto-align back to the dispatch route after 4 seconds
  useEffect(() => {
    if (!map) return;

    const clearTimers = () => {
      if (autoAlignTimerRef.current) {
        window.clearTimeout(autoAlignTimerRef.current);
        autoAlignTimerRef.current = null;
      }
      if (countdownIntervalRef.current) {
        window.clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
    };

    const scheduleAutoAlign = () => {
      if (Date.now() < programmaticUntilRef.current) return;
      clearTimers();

      if (!autoAlign) {
        onUserExploreChange(-1); // Manual explore mode without countdown
        return;
      }

      let left = 4;
      onUserExploreChange(left);

      countdownIntervalRef.current = window.setInterval(() => {
        left -= 1;
        if (left > 0) {
          onUserExploreChange(left);
        } else {
          clearTimers();
        }
      }, 1000);

      autoAlignTimerRef.current = window.setTimeout(() => {
        clearTimers();
        alignCameraNow(focusMode, null);
      }, 4000);
    };

    const dragListener = map.addListener('dragstart', scheduleAutoAlign);
    const zoomListener = map.addListener('zoom_changed', scheduleAutoAlign);

    return () => {
      clearTimers();
      dragListener.remove();
      zoomListener.remove();
    };
  }, [map, autoAlign, focusMode, alignCameraNow, onUserExploreChange]);

  return null;
}

function Map3DCameraController({
  focusMode,
  focusTrigger,
  unitPosition,
  unitHeading,
  destinationPosition,
}: {
  focusMode: CameraFocusMode;
  focusTrigger: number;
  unitPosition: LatLngPoint;
  unitHeading: number;
  destinationPosition: LatLngPoint;
}) {
  const map3d = useMap3D();

  useEffect(() => {
    if (!map3d) return;

    if (focusMode === 'destination_houses') {
      map3d.flyCameraTo({
        endCamera: {
          center: { lat: destinationPosition.lat, lng: destinationPosition.lng, altitude: 25 },
          tilt: 64,
          heading: 22,
          range: 460,
          roll: 0,
        },
        durationMillis: 1200,
      });
    } else if (focusMode === 'unit_street') {
      map3d.flyCameraTo({
        endCamera: {
          center: { lat: unitPosition.lat, lng: unitPosition.lng, altitude: 30 },
          tilt: 65,
          heading: Math.round(unitHeading),
          range: 700,
          roll: 0,
        },
        durationMillis: 1100,
      });
    } else {
      map3d.flyCameraTo({
        endCamera: {
          center: { lat: unitPosition.lat, lng: unitPosition.lng, altitude: 400 },
          tilt: 52,
          heading: 10,
          range: 32000,
          roll: 0,
        },
        durationMillis: 1200,
      });
    }
  }, [
    map3d,
    focusMode,
    focusTrigger,
    destinationPosition.lat,
    destinationPosition.lng,
  ]);

  return null;
}

export function USRouteMap({
  checkpoints,
  distanceCoveredMiles,
  totalDistanceMiles,
  status,
  isPaused,
  speedMph,
  estimatedArrival,
  vehicleUnit,
  destinationStreetAddress,
  trackingNumber,
  isAdminMode = false,
}: USRouteMapProps) {
  const apiStatus = useApiLoadingStatus();
  const routesLib = useMapsLibrary('routes');
  const streetViewLib = useMapsLibrary('streetView');
  const placesLib = useMapsLibrary('places');
  const hasApiKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

  const [surfaceMode, setSurfaceMode] = useState<MapSurfaceMode>('vector3d');
  const [mapTheme, setMapTheme] = useState<MapColorTheme>('day');
  const [focusMode, setFocusMode] = useState<CameraFocusMode>('corridor');
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [autoAlign, setAutoAlign] = useState(true);
  const [exploreSecondsLeft, setExploreSecondsLeft] = useState<number | null>(null);
  const [pinnedCheckpoint, setPinnedCheckpoint] = useState<RouteCheckpoint | null>(null);
  const [showTraffic, setShowTraffic] = useState(true);
  const [selectedCheckpointId, setSelectedCheckpointId] = useState<string | null>(null);

  const [streetTargetMode, setStreetTargetMode] = useState<StreetViewTargetMode>('unit');
  const [streetCustomCheckpoint, setStreetCustomCheckpoint] = useState<RouteCheckpoint | null>(null);
  const [streetViewStatus, setStreetViewStatus] = useState<'loading' | 'ready' | 'unavailable'>(
    'loading',
  );
  const [streetViewLocationLabel, setStreetViewLocationLabel] = useState('');

  const [overlandPathsByClusterKey, setOverlandPathsByClusterKey] = useState<
    Record<string, LatLngPoint[]>
  >({});
  const [resolvedAddressCoords, setResolvedAddressCoords] = useState<
    Record<string, LatLngPoint>
  >({});
  const fetchedClusterKeysRef = useRef<Set<string>>(new Set());
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const fetchedAddressRef = useRef<Set<string>>(new Set());
  const streetViewDivRef = useRef<HTMLDivElement | null>(null);
  const streetPanoramaRef = useRef<google.maps.StreetViewPanorama | null>(null);

  useEffect(() => {
    setSelectedCheckpointId(null);
    setStreetCustomCheckpoint(null);
    setPinnedCheckpoint(null);
    setExploreSecondsLeft(null);
    setFocusTrigger((n) => n + 1);
  }, [trackingNumber]);

  const webgl2Supported = useMemo(() => detectWebGL2Support(), []);

  const isTransatlantic = useMemo(
    () => checkpoints.some((cp) => cp.lng > -30),
    [checkpoints],
  );

  const clusters = useMemo(() => partitionRouteClusters(checkpoints), [checkpoints]);

  // Fetch genuine driving road geometry for every overland corridor cluster via Route.computeRoutes
  useEffect(() => {
    if (!routesLib || clusters.length === 0) return;
    let cancelled = false;

    for (const cluster of clusters) {
      if (cluster.kind !== 'overland' || cluster.checkpoints.length < 2) continue;

      const clusterKey = cluster.checkpoints
        .map((cp) => `${cp.lat.toFixed(4)},${cp.lng.toFixed(4)}`)
        .join('|');

      if (
        fetchedClusterKeysRef.current.has(clusterKey) ||
        inFlightKeysRef.current.has(clusterKey)
      ) {
        continue;
      }

      inFlightKeysRef.current.add(clusterKey);
      const first = cluster.checkpoints[0];
      const last = cluster.checkpoints[cluster.checkpoints.length - 1];
      const mids = cluster.checkpoints.slice(1, -1).map((cp) => ({
        location: { lat: cp.lat, lng: cp.lng },
      }));

      routesLib.Route.computeRoutes({
        origin: { lat: first.lat, lng: first.lng },
        destination: { lat: last.lat, lng: last.lng },
        intermediates: mids,
        travelMode: 'DRIVING',
        routingPreference: 'TRAFFIC_AWARE',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
      })
        .then((response) => {
          inFlightKeysRef.current.delete(clusterKey);
          fetchedClusterKeysRef.current.add(clusterKey);
          if (cancelled) return;

          const rawPath = response?.routes?.[0]?.path;
          if (!rawPath || rawPath.length < 2) return;

          const normalized: LatLngPoint[] = [];
          for (const pt of rawPath) {
            const p = toLatLngPoint(pt);
            if (p) normalized.push(p);
          }

          if (normalized.length >= 2) {
            setOverlandPathsByClusterKey((prev) => ({
              ...prev,
              [clusterKey]: normalized,
            }));
          }
        })
        .catch((err) => {
          inFlightKeysRef.current.delete(clusterKey);
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [routesLib, clusters]);

  const routeSegments: ComputedSegment[] = useMemo(() => {
    return clusters.map((cluster, idx) => {
      const startCp = cluster.checkpoints[0];
      const endCp = cluster.checkpoints[cluster.checkpoints.length - 1];
      if (cluster.kind === 'maritime') {
        return {
          id: `seg-${idx}-maritime`,
          kind: 'maritime',
          startMile: startCp.mileMarker,
          endMile: endCp.mileMarker,
          path: buildGeodesicArc(
            { lat: startCp.lat, lng: startCp.lng },
            { lat: endCp.lat, lng: endCp.lng },
          ),
        };
      }
      const clusterKey = cluster.checkpoints
        .map((cp) => `${cp.lat.toFixed(4)},${cp.lng.toFixed(4)}`)
        .join('|');
      const computedPath = overlandPathsByClusterKey[clusterKey];
      return {
        id: `seg-${idx}-overland`,
        kind: 'overland',
        startMile: startCp.mileMarker,
        endMile: endCp.mileMarker,
        path:
          computedPath && computedPath.length >= 2
            ? computedPath
            : cluster.checkpoints.map((cp) => ({ lat: cp.lat, lng: cp.lng })),
      };
    });
  }, [clusters, overlandPathsByClusterKey]);

  const fallbackPos = useMemo(
    () => interpolatePosition(checkpoints, distanceCoveredMiles, totalDistanceMiles),
    [checkpoints, distanceCoveredMiles, totalDistanceMiles],
  );

  const liveVehicleState = useMemo(() => {
    for (const seg of routeSegments) {
      if (distanceCoveredMiles >= seg.startMile && distanceCoveredMiles <= seg.endMile) {
        const span = Math.max(1, seg.endMile - seg.startMile);
        const ratio = (distanceCoveredMiles - seg.startMile) / span;
        const { point, heading } = interpolateAlongPath(seg.path, ratio);
        return {
          point,
          heading,
          isMaritime: seg.kind === 'maritime',
          locationLabel: fallbackPos.locationLabel,
        };
      }
    }
    return {
      point: { lat: fallbackPos.lat, lng: fallbackPos.lng },
      heading: 270,
      isMaritime: false,
      locationLabel: fallbackPos.locationLabel,
    };
  }, [routeSegments, distanceCoveredMiles, fallbackPos]);

  const destinationCheckpoint = checkpoints[checkpoints.length - 1];

  useEffect(() => {
    const queryAddr = destinationStreetAddress?.trim();
    if (!placesLib || !queryAddr || fetchedAddressRef.current.has(queryAddr)) {
      return;
    }
    fetchedAddressRef.current.add(queryAddr);
    let cancelled = false;

    placesLib.Place.searchByText({
      textQuery: queryAddr,
      fields: ['location'],
    })
      .then((res) => {
        if (cancelled) return;
        const pt = toLatLngPoint(res?.places?.[0]?.location);
        if (pt) {
          setResolvedAddressCoords((prev) => ({ ...prev, [queryAddr]: pt }));
        }
      })
      .catch((err) => {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, destinationStreetAddress]);

  const destinationPoint: LatLngPoint = useMemo(() => {
    const queryAddr = destinationStreetAddress?.trim();
    if (queryAddr && resolvedAddressCoords[queryAddr]) {
      return resolvedAddressCoords[queryAddr];
    }
    return destinationCheckpoint
      ? { lat: destinationCheckpoint.lat, lng: destinationCheckpoint.lng }
      : { lat: 41.2814, lng: -95.9367 };
  }, [destinationStreetAddress, resolvedAddressCoords, destinationCheckpoint]);

  const streetViewTarget = useMemo(() => {
    if (streetTargetMode === 'checkpoint' && streetCustomCheckpoint) {
      return {
        point: { lat: streetCustomCheckpoint.lat, lng: streetCustomCheckpoint.lng },
        heading: 45,
        label: `${streetCustomCheckpoint.city}, ${streetCustomCheckpoint.state} (${streetCustomCheckpoint.note})`,
      };
    }
    if (streetTargetMode === 'destination') {
      return {
        point: destinationPoint,
        heading: 20,
        label:
          destinationStreetAddress ||
          `${destinationCheckpoint?.city || 'Omaha'}, ${destinationCheckpoint?.state || 'NE'} Final Receiving Corridor`,
      };
    }
    if (liveVehicleState.isMaritime) {
      const firstUSCheckpoint = checkpoints.find((cp) => cp.lng < -40) || checkpoints[0];
      return {
        point: firstUSCheckpoint
          ? { lat: firstUSCheckpoint.lat, lng: firstUSCheckpoint.lng }
          : destinationPoint,
        heading: 260,
        label: firstUSCheckpoint
          ? `${firstUSCheckpoint.city}, ${firstUSCheckpoint.state} Receiving Gateway (Live Road)`
          : 'Interstate Gateway Road View',
      };
    }
    return {
      point: liveVehicleState.point,
      heading: liveVehicleState.heading,
      label: liveVehicleState.locationLabel,
    };
  }, [
    streetTargetMode,
    streetCustomCheckpoint,
    destinationPoint,
    destinationStreetAddress,
    destinationCheckpoint,
    liveVehicleState,
    checkpoints,
  ]);

  useEffect(() => {
    if (surfaceMode !== 'streetview' || !streetViewLib || !streetViewDivRef.current) {
      return;
    }

    let cancelled = false;
    setStreetViewStatus('loading');
    setStreetViewLocationLabel(streetViewTarget.label);

    const svService = new streetViewLib.StreetViewService();
    svService
      .getPanorama({
        location: streetViewTarget.point,
        radius: 2500,
        preference: streetViewLib.StreetViewPreference.NEAREST,
        source: streetViewLib.StreetViewSource.OUTDOOR,
      })
      .then((res) => {
        if (cancelled || !streetViewDivRef.current) return;
        const panoId = res?.data?.location?.pano;
        if (!panoId) {
          setStreetViewStatus('unavailable');
          return;
        }
        if (!streetPanoramaRef.current) {
          streetPanoramaRef.current = new streetViewLib.StreetViewPanorama(
            streetViewDivRef.current,
            {
              pano: panoId,
              pov: { heading: streetViewTarget.heading, pitch: 2 },
              zoom: 1,
              addressControl: true,
              linksControl: true,
              panControl: true,
              fullscreenControl: true,
              enableCloseButton: false,
            },
          );
        } else {
          streetPanoramaRef.current.setPano(panoId);
          streetPanoramaRef.current.setPov({ heading: streetViewTarget.heading, pitch: 2 });
        }
        setStreetViewStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setStreetViewStatus('unavailable');
      });

    return () => {
      cancelled = true;
    };
  }, [
    surfaceMode,
    streetViewLib,
    streetViewTarget.point.lat,
    streetViewTarget.point.lng,
    streetViewTarget.heading,
    streetViewTarget.label,
  ]);

  useEffect(() => {
    if (surfaceMode !== 'streetview') {
      streetPanoramaRef.current = null;
    }
  }, [surfaceMode]);

  const handleSelectCameraFocus = useCallback((mode: CameraFocusMode) => {
    setPinnedCheckpoint(null);
    setExploreSecondsLeft(null);
    setFocusMode(mode);
    setFocusTrigger((n) => n + 1);
    setSurfaceMode((prev) => (prev === 'streetview' ? 'vector3d' : prev));
  }, []);

  const handleAlignNow = useCallback(() => {
    setPinnedCheckpoint(null);
    setExploreSecondsLeft(null);
    setFocusTrigger((n) => n + 1);
  }, []);

  const openCheckpointInStreetView = useCallback((cp: RouteCheckpoint) => {
    setStreetCustomCheckpoint(cp);
    setStreetTargetMode('checkpoint');
    setSelectedCheckpointId(null);
    setSurfaceMode('streetview');
  }, []);

  const remainingMiles = Math.max(0, totalDistanceMiles - distanceCoveredMiles);
  const progressPct =
    totalDistanceMiles > 0
      ? Math.min(100, Math.max(0, (distanceCoveredMiles / totalDistanceMiles) * 100))
      : 0;
  const timeBeforeArrival = useMemo(
    () => formatTimeBeforeArrival(remainingMiles, speedMph, isPaused, status),
    [remainingMiles, speedMph, isPaused, status],
  );
  const isActivelyMoving = !isPaused && status !== 'paused' && status !== 'customs_hold' && status !== 'delivered';

  const statusTone =
    isPaused || status === 'paused'
      ? {
          label: 'Transit Paused',
          color: 'text-amber-400',
          marker: '#F59E0B',
          Icon: PauseCircle,
        }
      : status === 'customs_hold'
        ? {
            label: 'Security & Customs Hold',
            color: 'text-red-400',
            marker: '#EF4444',
            Icon: AlertTriangle,
          }
        : status === 'delivered'
          ? {
              label: 'Delivered',
              color: 'text-emerald-400',
              marker: '#10B981',
              Icon: CheckCircle2,
            }
          : {
              label: 'Active Transit',
              color: 'text-sky-400',
              marker: '#0EA5E9',
              Icon: Navigation,
            };

  const StatusIcon = statusTone.Icon;
  const selectedCheckpoint = checkpoints.find((cp) => cp.id === selectedCheckpointId) || null;
  const mapsUnavailable =
    !hasApiKey ||
    apiStatus === APILoadingStatus.FAILED ||
    apiStatus === APILoadingStatus.AUTH_FAILURE;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden text-slate-100 shadow-lg">
      {/* Header Surface & Display Options */}
      <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <StatusIcon className={`w-4 h-4 shrink-0 ${statusTone.color}`} />
          <span className="text-sm font-semibold text-white">
            {isTransatlantic
              ? 'Transatlantic & US Live Geospatial Dispatch'
              : 'US Interstate Live Geospatial Dispatch'}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className={`text-xs font-medium ${statusTone.color}`}>
            {statusTone.label}
          </span>
        </div>

        {/* 4 Google Maps Display Modes + Day/Night Vivid Theme */}
        <div className="flex flex-wrap items-center gap-2">
          {surfaceMode === 'vector3d' && (
            <button
              type="button"
              onClick={() => setMapTheme((t) => (t === 'day' ? 'night' : 'day'))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:text-white transition-colors cursor-pointer"
              title="Toggle vivid day or night navigation style"
            >
              {mapTheme === 'day' ? (
                <>
                  <Moon className="w-3.5 h-3.5 text-sky-400" />
                  Night Nav
                </>
              ) : (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  Vivid Day
                </>
              )}
            </button>
          )}

          <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-800 rounded-lg border border-slate-700">
            <button
              type="button"
              onClick={() => setSurfaceMode('vector3d')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                surfaceMode === 'vector3d'
                  ? 'bg-slate-950 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              3D Vector
            </button>
            <button
              type="button"
              onClick={() => setSurfaceMode('hybrid')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                surfaceMode === 'hybrid'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Satellite className="w-3.5 h-3.5" />
              Satellite & Houses
            </button>
            <button
              type="button"
              onClick={() => setSurfaceMode('photorealistic3d')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                surfaceMode === 'photorealistic3d'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Photorealistic 3D
            </button>
            <button
              type="button"
              onClick={() => setSurfaceMode('streetview')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                surfaceMode === 'streetview'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Road View (360°)
            </button>
          </div>
        </div>
      </div>

      {/* Camera Focus & Auto-Align Controls Sub-Bar */}
      <div className="px-5 py-2.5 bg-slate-950/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleSelectCameraFocus('corridor')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              focusMode === 'corridor' && !pinnedCheckpoint && surfaceMode !== 'streetview'
                ? 'bg-slate-800 text-white border-slate-600'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            <RouteIcon className="w-3.5 h-3.5" />
            Auto-Fit Corridor
          </button>
          <button
            type="button"
            onClick={() => handleSelectCameraFocus('unit_street')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              focusMode === 'unit_street' && !pinnedCheckpoint && surfaceMode !== 'streetview'
                ? 'bg-sky-600/20 text-sky-300 border-sky-500/50'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            <Navigation className="w-3.5 h-3.5" />
            Follow Unit (Zoom 17)
          </button>
          <button
            type="button"
            onClick={() => handleSelectCameraFocus('destination_houses')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              focusMode === 'destination_houses' && !pinnedCheckpoint && surfaceMode !== 'streetview'
                ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/50'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            Destination Houses (Zoom 18)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(surfaceMode === 'vector3d' || surfaceMode === 'hybrid') && (
            <>
              <button
                type="button"
                onClick={() => setShowTraffic((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  showTraffic
                    ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                    : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                <TrafficCone className="w-3.5 h-3.5" />
                Live Traffic
              </button>
              <button
                type="button"
                onClick={() => setAutoAlign((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  autoAlign
                    ? 'bg-sky-950/60 text-sky-300 border-sky-700/60'
                    : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                Auto-Align {autoAlign ? 'ON' : 'OFF'}
              </button>
            </>
          )}

          {surfaceMode === 'streetview' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setStreetCustomCheckpoint(null);
                  setStreetTargetMode('unit');
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                  streetTargetMode === 'unit'
                    ? 'bg-amber-600 text-white border-amber-500'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
                }`}
              >
                <Truck className="w-3 h-3" />
                Unit Road View
              </button>
              <button
                type="button"
                onClick={() => {
                  setStreetCustomCheckpoint(null);
                  setStreetTargetMode('destination');
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                  streetTargetMode === 'destination'
                    ? 'bg-amber-600 text-white border-amber-500'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
                }`}
              >
                <Home className="w-3 h-3" />
                Destination Street
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Interactive Map Canvas */}
      <div className="relative w-full h-[460px] sm:h-[520px] bg-slate-950">
        {/* Floating Glass Live Distance & Time-Before-Arrival HUD */}
        {!mapsUnavailable && surfaceMode !== 'streetview' && (
          <div className="pointer-events-none absolute top-3 left-3 right-14 z-10 flex flex-wrap items-start justify-between gap-2">
            <div className="pointer-events-auto bg-slate-950/90 backdrop-blur-md border border-slate-700/80 rounded-xl px-3.5 py-2.5 shadow-xl flex flex-wrap items-center gap-4 text-xs">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                  Distance Covered
                </p>
                <p className="font-mono font-bold text-white tabular-nums text-sm">
                  {Math.round(distanceCoveredMiles).toLocaleString()} mi
                </p>
              </div>
              <div className="h-6 w-px bg-slate-800 hidden sm:block" />
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                  Remaining
                </p>
                <p className="font-mono font-semibold text-slate-200 tabular-nums text-sm">
                  {Math.round(remainingMiles).toLocaleString()} mi
                </p>
              </div>
              <div className="h-6 w-px bg-slate-800 hidden sm:block" />
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-sky-400" />
                  Time Before Arrival
                </p>
                <p className={`font-mono font-bold tabular-nums text-sm ${statusTone.color}`}>
                  {timeBeforeArrival}
                </p>
              </div>
              {estimatedArrival && (
                <>
                  <div className="h-6 w-px bg-slate-800 hidden md:block" />
                  <div className="hidden md:block">
                    <p className="text-[10px] uppercase tracking-wider text-slate-400">
                      Scheduled ETA
                    </p>
                    <p className="font-mono font-medium text-slate-200 text-xs mt-0.5">
                      {estimatedArrival}
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Auto-Align Countdown Toast when User Explores Map */}
            {exploreSecondsLeft !== null && (
              <div className="pointer-events-auto bg-slate-950/95 backdrop-blur-md border border-sky-500/60 rounded-lg px-3 py-1.5 shadow-xl flex items-center gap-2.5 text-xs">
                <span className="text-sky-200 font-medium">
                  {exploreSecondsLeft > 0
                    ? `Auto-aligning to route in ${exploreSecondsLeft}s`
                    : 'Manual map view'}
                </span>
                <button
                  type="button"
                  onClick={handleAlignNow}
                  className="px-2 py-0.5 bg-sky-500 text-slate-950 font-semibold rounded hover:bg-sky-400 cursor-pointer"
                >
                  Re-Align Route
                </button>
              </div>
            )}
          </div>
        )}

        {mapsUnavailable ? (
          isAdminMode ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3 bg-slate-950">
              <AlertTriangle className="w-7 h-7 text-amber-400" />
              <div className="space-y-1 max-w-md">
                <p className="text-sm font-semibold text-white">
                  Google Maps Viewport Diagnostic (Admin View)
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Interactive 3D buildings, satellite tiles, and Street View paused due to API quota limit, missing key, or domain referrer restriction on{' '}
                  <span className="font-mono text-slate-200">
                    {typeof window !== 'undefined' ? window.location.hostname : 'this domain'}
                  </span>
                  . Customer tracking remains clean with live telemetry fallback.
                </p>
              </div>
            </div>
          ) : (
            (() => {
              const pts = checkpoints.length >= 2
                ? checkpoints
                : [
                    { id: 'origin', city: 'Origin', state: '', mileMarker: 0, lat: 40.7, lng: -74.0, note: '' },
                    { id: 'dest', city: 'Destination', state: '', mileMarker: Math.max(1, totalDistanceMiles), lat: 41.2, lng: -95.9, note: '' },
                  ];
              const lats = pts.map((p) => p.lat);
              const lngs = pts.map((p) => p.lng);
              const minLat = Math.min(...lats);
              const maxLat = Math.max(...lats);
              const minLng = Math.min(...lngs);
              const maxLng = Math.max(...lngs);
              const latSpan = Math.max(1.5, maxLat - minLat);
              const lngSpan = Math.max(2.5, maxLng - minLng);
              const project = (lat: number, lng: number) => ({
                x: 80 + ((lng - minLng) / lngSpan) * 640,
                y: 280 - ((lat - minLat) / latSpan) * 190,
              });
              const projectedStops = pts.map((cp) => ({
                cp,
                ...project(cp.lat, cp.lng),
              }));
              const fullPointsStr = projectedStops.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
              const unitProj = project(liveVehicleState.point.lat, liveVehicleState.point.lng);

              return (
                <div className="relative w-full h-full bg-slate-950 flex flex-col justify-between p-5 select-none">
                  <div className="flex items-center justify-between gap-3 z-10">
                    <div className="bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2 text-xs">
                      <p className="text-[10px] uppercase tracking-wider text-slate-400">
                        Active Corridor Telemetry
                      </p>
                      <p className="font-mono font-semibold text-white mt-0.5">
                        {Math.round(distanceCoveredMiles).toLocaleString()} / {Math.round(totalDistanceMiles).toLocaleString()} mi · {timeBeforeArrival}
                      </p>
                    </div>
                    {estimatedArrival && (
                      <div className="bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2 text-xs text-right">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">
                          Scheduled Arrival
                        </p>
                        <p className="font-mono font-semibold text-slate-200 mt-0.5">
                          {estimatedArrival}
                        </p>
                      </div>
                    )}
                  </div>

                  <svg
                    viewBox="0 0 800 340"
                    className="w-full flex-1 max-h-[340px]"
                    role="img"
                    aria-label="Corridor telemetry route map"
                  >
                    <defs>
                      <pattern id="corridor-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
                      </pattern>
                    </defs>
                    <rect width="800" height="340" fill="url(#corridor-grid)" rx="12" />
                    <polyline
                      fill="none"
                      stroke="#334155"
                      strokeWidth="3"
                      strokeDasharray="6 6"
                      points={fullPointsStr}
                    />
                    {projectedStops.map((stop, i) => {
                      const passed = distanceCoveredMiles >= stop.cp.mileMarker;
                      const isEndpoint = i === 0 || i === projectedStops.length - 1;
                      return (
                        <g key={stop.cp.id}>
                          <circle
                            cx={stop.x}
                            cy={stop.y}
                            r={isEndpoint ? 7 : 5}
                            fill={passed ? statusTone.marker : '#1E293B'}
                            stroke="#FFFFFF"
                            strokeWidth="2"
                          />
                          <text
                            x={stop.x}
                            y={stop.y - 12}
                            textAnchor="middle"
                            fill="#CBD5E1"
                            fontSize="11"
                            fontFamily="monospace"
                          >
                            {stop.cp.city}
                          </text>
                        </g>
                      );
                    })}
                    <g>
                      <circle cx={unitProj.x} cy={unitProj.y} r="18" fill={statusTone.marker} opacity="0.22" />
                      <circle
                        cx={unitProj.x}
                        cy={unitProj.y}
                        r="8"
                        fill={statusTone.marker}
                        stroke="#FFFFFF"
                        strokeWidth="2.5"
                      />
                    </g>
                  </svg>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                    <span>{liveVehicleState.locationLabel}</span>
                    <span>
                      {liveVehicleState.point.lat.toFixed(4)}°N,{' '}
                      {liveVehicleState.point.lng >= 0
                        ? `${liveVehicleState.point.lng.toFixed(4)}°E`
                        : `${Math.abs(liveVehicleState.point.lng).toFixed(4)}°W`}
                    </span>
                  </div>
                </div>
              );
            })()
          )
        ) : surfaceMode === 'photorealistic3d' ? (
          webgl2Supported ? (
            <Map3D
              id="dispatch-3d-map"
              mode={MapMode.HYBRID}
              defaultCenter={{
                lat: liveVehicleState.point.lat,
                lng: liveVehicleState.point.lng,
                altitude: 400,
              }}
              defaultRange={28000}
              defaultTilt={56}
              defaultHeading={12}
              style={{ width: '100%', height: '100%' }}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            >
              <Map3DCameraController
                focusMode={focusMode}
                focusTrigger={focusTrigger}
                unitPosition={liveVehicleState.point}
                unitHeading={liveVehicleState.heading}
                destinationPosition={destinationPoint}
              />

              {routeSegments.map((seg) => (
                <Polyline3D
                  key={seg.id}
                  path={seg.path.map((p) => ({ lat: p.lat, lng: p.lng, altitude: 12 }))}
                  altitudeMode={AltitudeMode.RELATIVE_TO_GROUND}
                  strokeColor={seg.kind === 'maritime' ? '#38BDF8' : statusTone.marker}
                  strokeWidth={seg.kind === 'maritime' ? 4 : 6}
                  drawsOccludedSegments
                />
              ))}

              {checkpoints.map((cp, index) => {
                const passed = distanceCoveredMiles >= cp.mileMarker;
                return (
                  <Marker3D
                    key={cp.id}
                    position={{ lat: cp.lat, lng: cp.lng, altitude: 45 }}
                    altitudeMode={AltitudeMode.RELATIVE_TO_GROUND}
                    extruded
                    title={`${cp.city}, ${cp.state} · Mile ${cp.mileMarker}`}
                    onClick={() => openCheckpointInStreetView(cp)}
                  >
                    <Pin
                      background={passed ? statusTone.marker : '#1E293B'}
                      borderColor="#FFFFFF"
                      glyphColor="#FFFFFF"
                      glyphText={`${index + 1}`}
                    />
                  </Marker3D>
                );
              })}

              <Marker3D
                position={{
                  lat: liveVehicleState.point.lat,
                  lng: liveVehicleState.point.lng,
                  altitude: 65,
                }}
                altitudeMode={AltitudeMode.RELATIVE_TO_GROUND}
                extruded
                title={vehicleUnit || trackingNumber || 'Live Freight Unit'}
              >
                <Pin
                  background={statusTone.marker}
                  borderColor="#FFFFFF"
                  glyphColor="#FFFFFF"
                  glyphText="TRK"
                  scale={1.25}
                />
              </Marker3D>
            </Map3D>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3 bg-slate-950">
              <Layers className="w-7 h-7 text-sky-400" />
              <div className="space-y-1 max-w-md">
                <p className="text-sm font-semibold text-white">
                  Photorealistic 3D Tiles Require WebGL2 Hardware Acceleration
                </p>
                <p className="text-xs text-slate-400">
                  Your current browser context does not expose WebGL2. Switch to 3D Vector buildings or Satellite & Houses aerial view.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSurfaceMode('vector3d')}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-white text-slate-900 rounded-lg cursor-pointer"
                >
                  Open 3D Vector
                </button>
                <button
                  type="button"
                  onClick={() => setSurfaceMode('hybrid')}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-sky-600 text-white rounded-lg cursor-pointer"
                >
                  Open Satellite & Houses
                </button>
              </div>
            </div>
          )
        ) : surfaceMode === 'streetview' ? (
          <div className="relative w-full h-full">
            <div ref={streetViewDivRef} className="w-full h-full" />
            <div className="absolute top-3 left-3 z-10 bg-slate-950/90 border border-slate-700 rounded-lg px-3 py-2 text-xs max-w-sm pointer-events-none">
              <p className="font-semibold text-amber-300 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 shrink-0" />
                Live Google Street View Panorama
              </p>
              <p className="text-slate-200 mt-0.5 truncate">{streetViewLocationLabel}</p>
            </div>

            {streetViewStatus === 'loading' && (
              <div className="absolute inset-0 bg-slate-950/70 flex items-center justify-center text-xs text-slate-200">
                Loading 360° street panorama...
              </div>
            )}

            {streetViewStatus === 'unavailable' && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center space-y-3">
                <MapPin className="w-6 h-6 text-amber-400" />
                <div className="space-y-1 max-w-md">
                  <p className="text-sm font-semibold text-white">
                    No Outdoor Street View Panorama Within Radius
                  </p>
                  <p className="text-xs text-slate-400">
                    The active position may be on a private port dock or restricted highway ramp. Jump directly to the destination street view or switch to Satellite & Houses.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStreetCustomCheckpoint(null);
                      setStreetTargetMode('destination');
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-amber-600 text-white rounded-lg cursor-pointer"
                  >
                    View Destination Street Houses
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSurfaceMode('hybrid');
                      handleSelectCameraFocus('destination_houses');
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-slate-800 text-white border border-slate-700 rounded-lg cursor-pointer"
                  >
                    Aerial Satellite Houses
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <GoogleMap
            mapId="DEMO_MAP_ID"
            renderingType={RenderingType.VECTOR}
            colorScheme={
              surfaceMode === 'vector3d' && mapTheme === 'night'
                ? ColorScheme.DARK
                : ColorScheme.LIGHT
            }
            mapTypeId={surfaceMode === 'hybrid' ? 'hybrid' : 'roadmap'}
            defaultCenter={liveVehicleState.point}
            defaultZoom={focusMode === 'destination_houses' ? 18 : focusMode === 'unit_street' ? 17 : 4}
            defaultTilt={45}
            gestureHandling="greedy"
            streetViewControl
            mapTypeControl={false}
            fullscreenControl
            style={{ width: '100%', height: '100%' }}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          >
            <LiveTrafficOverlay enabled={showTraffic} />
            <CorridorPolylines
              segments={routeSegments}
              distanceCoveredMiles={distanceCoveredMiles}
              accentColor={statusTone.marker}
              isNightTheme={surfaceMode === 'hybrid' || mapTheme === 'night'}
            />
            <Map2DCameraCoordinator
              focusMode={focusMode}
              focusTrigger={focusTrigger}
              autoAlign={autoAlign}
              pinnedCheckpoint={pinnedCheckpoint}
              unitPosition={liveVehicleState.point}
              unitHeading={liveVehicleState.heading}
              destinationPosition={destinationPoint}
              checkpoints={checkpoints}
              onUserExploreChange={setExploreSecondsLeft}
            />

            {/* Route Checkpoint Advanced Markers */}
            {checkpoints.map((cp, index) => {
              const passed = distanceCoveredMiles >= cp.mileMarker;
              const isLast = index === checkpoints.length - 1;
              return (
                <AdvancedMarker
                  key={cp.id}
                  position={{ lat: cp.lat, lng: cp.lng }}
                  title={`${cp.city}, ${cp.state}`}
                  onClick={() => {
                    setSelectedCheckpointId(cp.id);
                    setPinnedCheckpoint(cp);
                  }}
                >
                  <Pin
                    background={isLast ? '#059669' : passed ? statusTone.marker : '#1E293B'}
                    borderColor="#FFFFFF"
                    glyphColor="#FFFFFF"
                    glyphText={isLast ? 'DST' : `${index + 1}`}
                    scale={isLast || index === 0 ? 1.15 : 0.95}
                  />
                </AdvancedMarker>
              );
            })}

            {/* Enhanced Animated Telemetry Radar & Directional Heading Unit Marker */}
            <AdvancedMarker
              position={liveVehicleState.point}
              title={vehicleUnit || trackingNumber || 'Active Dispatch Unit'}
              zIndex={70}
              onClick={() => handleSelectCameraFocus('unit_street')}
            >
              <div className="relative flex flex-col items-center cursor-pointer group">
                <div
                  className="mb-1.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/95 border border-white/80 shadow-xl text-[11px] font-semibold text-white whitespace-nowrap"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${isActivelyMoving ? 'animate-pulse' : ''}`}
                    style={{ backgroundColor: statusTone.marker }}
                  />
                  <span className="font-mono">{trackingNumber || vehicleUnit || 'UNIT'}</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-sky-300 font-mono">
                    {isActivelyMoving ? `${speedMph} mph` : statusTone.label}
                  </span>
                </div>

                <div className="relative flex items-center justify-center w-12 h-12">
                  {isActivelyMoving && (
                    <span
                      className="absolute inset-0 rounded-full animate-ping opacity-40"
                      style={{ backgroundColor: statusTone.marker }}
                    />
                  )}
                  <span
                    className="absolute inset-1 rounded-full opacity-25 border"
                    style={{
                      backgroundColor: statusTone.marker,
                      borderColor: statusTone.marker,
                    }}
                  />
                  <div
                    className="relative w-8 h-8 rounded-full border-2 border-white shadow-lg flex items-center justify-center transition-transform duration-300 group-hover:scale-110"
                    style={{
                      backgroundColor: statusTone.marker,
                      transform: `rotate(${Math.round(liveVehicleState.heading)}deg)`,
                    }}
                  >
                    <svg viewBox="0 0 24 24" className="w-4 h-4 text-white fill-current" aria-hidden="true">
                      <path d="M12 2L19 21L12 17L5 21L12 2Z" />
                    </svg>
                  </div>
                </div>
              </div>
            </AdvancedMarker>

            {/* Checkpoint Interactive InfoWindow */}
            {selectedCheckpoint && (
              <InfoWindow
                position={{ lat: selectedCheckpoint.lat, lng: selectedCheckpoint.lng }}
                onCloseClick={() => {
                  setSelectedCheckpointId(null);
                  setPinnedCheckpoint(null);
                }}
              >
                <div className="p-1.5 text-slate-900 space-y-2 max-w-[240px]">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {selectedCheckpoint.city}, {selectedCheckpoint.state}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      Mile {selectedCheckpoint.mileMarker.toLocaleString()} ·{' '}
                      {selectedCheckpoint.lat.toFixed(4)}°N,{' '}
                      {selectedCheckpoint.lng >= 0
                        ? `${selectedCheckpoint.lng.toFixed(4)}°E`
                        : `${Math.abs(selectedCheckpoint.lng).toFixed(4)}°W`}
                    </p>
                  </div>
                  <p className="text-xs text-slate-700 leading-snug">
                    {selectedCheckpoint.note}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => openCheckpointInStreetView(selectedCheckpoint)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-amber-600 text-white rounded hover:bg-amber-700 cursor-pointer"
                    >
                      Road View Here
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCheckpointId(null);
                        setPinnedCheckpoint(null);
                        setSurfaceMode('hybrid');
                        if (selectedCheckpoint.id === destinationCheckpoint?.id) {
                          handleSelectCameraFocus('destination_houses');
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                    >
                      Satellite Aerial
                    </button>
                  </div>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        )}
      </div>

      {/* Quick Waypoint Focus Bar */}
      {checkpoints.length > 0 && (
        <div className="px-5 py-2.5 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center gap-2 overflow-x-auto">
          <span className="text-[11px] font-medium text-slate-400 mr-1 shrink-0">
            Jump to Hub:
          </span>
          {checkpoints.map((cp, idx) => {
            const passed = distanceCoveredMiles >= cp.mileMarker;
            const isSelected = pinnedCheckpoint?.id === cp.id;
            return (
              <button
                key={cp.id}
                type="button"
                onClick={() => {
                  setSurfaceMode((prev) => (prev === 'streetview' ? 'vector3d' : prev));
                  setPinnedCheckpoint(cp);
                  setSelectedCheckpointId(cp.id);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  isSelected
                    ? 'bg-sky-600 text-white'
                    : passed
                      ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
                }`}
              >
                <span className="font-mono text-[10px] opacity-75">{idx + 1}.</span>
                <span>
                  {cp.city}, {cp.state}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Bottom Live GPS, Compass Bearing & Destination Street Readout */}
      <div className="px-5 py-3 bg-slate-900/95 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 text-xs text-slate-200 min-w-0">
          <Truck className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="font-medium truncate">{liveVehicleState.locationLabel}</span>
          {destinationStreetAddress && (
            <>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
              <span className="text-emerald-300 hidden sm:inline truncate">
                Target: {destinationStreetAddress}
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3.5 text-xs font-mono tabular-nums text-slate-300">
          <span>
            GPS {liveVehicleState.point.lat.toFixed(4)}°N,{' '}
            {liveVehicleState.point.lng >= 0
              ? `${liveVehicleState.point.lng.toFixed(4)}°E`
              : `${Math.abs(liveVehicleState.point.lng).toFixed(4)}°W`}
          </span>
          <span className="text-slate-600" aria-hidden="true">|</span>
          <span>HDG {Math.round(liveVehicleState.heading)}°</span>
          <span className="text-slate-600" aria-hidden="true">|</span>
          <span>{isActivelyMoving ? `${speedMph} mph` : '0 mph'}</span>
          {vehicleUnit && (
            <>
              <span className="text-slate-600" aria-hidden="true">|</span>
              <span>{vehicleUnit}</span>
            </>
          )}
          <span className="text-slate-600" aria-hidden="true">|</span>
          <span className="text-white font-semibold">{progressPct.toFixed(1)}%</span>
        </div>
      </div>

      {/* Corridor Mile Progress Track */}
      <div className="px-5 py-4 bg-slate-900 border-t border-slate-800">
        <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full transition-all duration-300 rounded-full"
            style={{
              width: `${progressPct}%`,
              backgroundColor: statusTone.marker,
            }}
          />
        </div>
        <div className="mt-2.5 flex items-center justify-between text-xs font-mono tabular-nums text-slate-400">
          <span>
            {checkpoints[0]?.city}, {checkpoints[0]?.state} (0 mi)
          </span>
          <span>
            {Math.round(remainingMiles).toLocaleString()} mi remaining · {timeBeforeArrival}
          </span>
          <span>
            {destinationCheckpoint?.city}, {destinationCheckpoint?.state} ({totalDistanceMiles.toLocaleString()} mi)
          </span>
        </div>
      </div>
    </div>
  );
}
