import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookmarkCheck,
  Building2,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  DollarSign,
  FileText,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Package,
  PauseCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import { RECENT_ENROUTE_SLIDES, ROAD_PHOTO_LIBRARY, interpolatePosition } from '../data/presets';
import { signInWithGoogle, signOutUser } from '../firebase';
import type {
  CarrierProfile,
  CustomerResponseRecord,
  FullShipmentBundle,
  HoldCategory,
  PrivateDossier,
  RoadUpdateItem,
  ShipmentPreview,
  ShipmentStatus,
} from '../types/shipment';
import { BillOfLadingModal } from './BillOfLadingModal';
import { SafeImage } from './SafeImage';
import { USRouteMap, formatTimeBeforeArrival } from './USRouteMap';

interface CustomerTrackingViewProps {
  carrierProfile: CarrierProfile;
  user: User | null;
  authReady: boolean;
  preview: ShipmentPreview | null;
  dossier: PrivateDossier | null;
  roadUpdates: RoadUpdateItem[];
  customerResponse: CustomerResponseRecord | null;
  savedCodes: string[];
  loading: boolean;
  dossierLoading: boolean;
  lookupError: string | null;
  onLookupTrackingCode: (code: string) => void;
  onSubmitCustomerDecision: (
    decision: 'pay_clearance' | 'wait_30_days',
    note: string,
  ) => Promise<void>;
}

const STATUS_DISPLAY: Record<
  ShipmentStatus,
  { label: string; colorClass: string; Icon: typeof Truck }
> = {
  dispatched: {
    label: 'Dispatched from Origin Hub',
    colorClass: 'text-sky-700',
    Icon: Package,
  },
  in_transit: {
    label: 'In Transit on Corridor',
    colorClass: 'text-emerald-700',
    Icon: Truck,
  },
  paused: {
    label: 'Transit Paused by Dispatch',
    colorClass: 'text-amber-700',
    Icon: PauseCircle,
  },
  customs_hold: {
    label: 'Security & Clearance Hold',
    colorClass: 'text-red-700',
    Icon: AlertTriangle,
  },
  out_for_delivery: {
    label: 'Out for Final Delivery',
    colorClass: 'text-sky-700',
    Icon: Truck,
  },
  delivered: {
    label: 'Delivered & Signed',
    colorClass: 'text-emerald-700',
    Icon: CheckCircle2,
  },
};

const HOLD_LABELS: Record<HoldCategory, string> = {
  none: 'Clear to Proceed',
  security_hold: 'Security Inspection Hold',
  road_block: 'Interstate Road Block Hold',
  customs_clearance: 'Customs Clearance Required',
  review_pending: '30-Day Company Review Active',
};

export function CustomerTrackingView({
  carrierProfile,
  user,
  authReady,
  preview,
  dossier,
  roadUpdates,
  customerResponse,
  savedCodes,
  loading,
  dossierLoading,
  lookupError,
  onLookupTrackingCode,
  onSubmitCustomerDecision,
}: CustomerTrackingViewProps) {
  const [searchCode, setSearchCode] = useState(preview?.trackingNumber || '');
  const [copiedLink, setCopiedLink] = useState(false);
  const [lightboxUpdate, setLightboxUpdate] = useState<RoadUpdateItem | null>(null);
  const [showBolModal, setShowBolModal] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [slideOffset, setSlideOffset] = useState(0);
  const [liveSimMiles, setLiveSimMiles] = useState<number | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(false);

  useEffect(() => {
    if (preview?.trackingNumber) {
      setSearchCode(preview.trackingNumber);
    }
    setLiveSimMiles(null);
  }, [preview?.trackingNumber, preview?.distanceCoveredMiles]);

  // Smooth live movement simulation on customer screen when shipment is actively moving
  useEffect(() => {
    if (
      !preview ||
      preview.isPaused ||
      preview.status === 'paused' ||
      preview.status === 'customs_hold' ||
      preview.status === 'delivered' ||
      preview.distanceCoveredMiles >= preview.totalDistanceMiles
    ) {
      setLiveSimMiles(null);
      return;
    }

    const baseMiles = preview.distanceCoveredMiles;
    const startTime = Date.now();
    const timer = window.setInterval(() => {
      const elapsedSec = (Date.now() - startTime) / 1000;
      const simulatedDelta = Math.min(18, elapsedSec * 0.25);
      setLiveSimMiles(Math.min(preview.totalDistanceMiles, baseMiles + simulatedDelta));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    preview?.trackingNumber,
    preview?.distanceCoveredMiles,
    preview?.totalDistanceMiles,
    preview?.isPaused,
    preview?.status,
  ]);

  const displayedMiles = liveSimMiles ?? preview?.distanceCoveredMiles ?? 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = searchCode.trim().toUpperCase();
    if (!cleaned) return;
    onLookupTrackingCode(cleaned);
  };

  const handleCopyShareLink = async () => {
    if (!preview) return;
    const url = `${window.location.origin}/?track=${encodeURIComponent(preview.trackingNumber)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    try {
      await signInWithGoogle();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDecision = async (decision: 'pay_clearance' | 'wait_30_days') => {
    setSubmittingDecision(true);
    try {
      await onSubmitCustomerDecision(decision, decisionNote.trim());
    } finally {
      setSubmittingDecision(false);
    }
  };

  const statusMeta = preview
    ? preview.isPaused && preview.status !== 'delivered' && preview.status !== 'customs_hold'
      ? STATUS_DISPLAY.paused
      : STATUS_DISPLAY[preview.status]
    : null;
  const StatusIcon = statusMeta?.Icon || Truck;

  const isUnlocked = Boolean(user && user.emailVerified && preview && dossier);
  const bundleForBol: FullShipmentBundle | null =
    preview && dossier ? { preview, dossier, roadUpdates } : null;

  const liveGeoPos = preview
    ? interpolatePosition(preview.checkpoints, displayedMiles, preview.totalDistanceMiles)
    : null;

  const remainingMiles = preview
    ? Math.max(0, preview.totalDistanceMiles - displayedMiles)
    : 0;
  const previewPct =
    preview && preview.totalDistanceMiles > 0
      ? Math.min(100, Math.max(0, (displayedMiles / preview.totalDistanceMiles) * 100))
      : 0;
  const timeBeforeArrival = preview
    ? formatTimeBeforeArrival(remainingMiles, preview.speedMph, preview.isPaused, preview.status)
    : '';

  const hasHoldOrFee = Boolean(
    preview &&
      dossier &&
      (preview.holdCategory !== 'none' ||
        preview.status === 'customs_hold' ||
        (dossier.clearanceFeeUsd > 0 && !dossier.clearancePaid)),
  );

  const facilityShowcases = [
    {
      title: 'Berlin Am Nordhafen 18 HQ',
      region: 'Berlin, Germany · Export Dispatch Hub',
      imageUrl: ROAD_PHOTO_LIBRARY[0].imageUrl,
    },
    {
      title: 'Hamburg Elbe Container Terminal',
      region: 'Hamburg, Germany · Maritime Export Gate',
      imageUrl: ROAD_PHOTO_LIBRARY[1].imageUrl,
    },
    {
      title: 'Port Newark Customs Gateway',
      region: 'Newark, NJ · US Bonded Entry Hub',
      imageUrl: ROAD_PHOTO_LIBRARY[2].imageUrl,
    },
    {
      title: 'Omaha Commercial Receiving Bay',
      region: 'Omaha, NE 68110 · Midwest Final Mile',
      imageUrl: ROAD_PHOTO_LIBRARY[6].imageUrl,
    },
  ];

  return (
    <main className="no-print max-w-[1280px] mx-auto px-6 py-8 space-y-8">
      {/* Hero Banner with Atmospheric Background + Search */}
      <section
        id="track-overview"
        className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 text-white"
      >
        <div className="absolute inset-0">
          <SafeImage
            src={ROAD_PHOTO_LIBRARY[0].imageUrl}
            alt="Berlin freight dispatch headquarters"
            className="w-full h-full object-cover opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/90 to-slate-900/75" />
        </div>

        <div className="relative p-7 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-3">
            <p className="text-xs font-medium text-sky-300">
              {carrierProfile.legalName} · {carrierProfile.berlinHqAddress}
            </p>
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
              Transatlantic & US Interstate Consignment Tracking
            </h1>
            <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
              Search your unique dispatch ID to view live route progress and satellite corridor coordinates, or sign in with Google to unlock full delivery documentation, clearance options, and checkpoint photography.
            </p>
          </div>

          <div className="lg:col-span-5 bg-white/95 backdrop-blur text-slate-900 rounded-xl p-5 border border-slate-200 space-y-3">
            <form onSubmit={handleSubmit} className="space-y-3">
              <label htmlFor="tracking-search" className="block text-xs font-semibold text-slate-700">
                Enter Dispatch Tracking ID
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="tracking-search"
                    type="text"
                    value={searchCode}
                    onChange={(e) => setSearchCode(e.target.value.toUpperCase())}
                    placeholder="e.g. KRS-7419-DE"
                    className="w-full pl-10 pr-3 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Track
                </button>
              </div>
            </form>

            {user && savedCodes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1 font-medium text-slate-500 mr-1">
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  Saved:
                </span>
                {savedCodes.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onLookupTrackingCode(code)}
                    className={`font-mono px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                      preview?.trackingNumber === code
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Recent En-Route Packages Slide Display */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Recent En-Route Dispatches
            </h2>
            <p className="text-xs text-slate-500">
              Select an active corridor consignment below or search your personal tracking code above.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setSlideOffset((o) =>
                  (o - 1 + RECENT_ENROUTE_SLIDES.length) % RECENT_ENROUTE_SLIDES.length,
                )
              }
              aria-label="Previous slide"
              className="p-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSlideOffset((o) => (o + 1) % RECENT_ENROUTE_SLIDES.length)}
              aria-label="Next slide"
              className="p-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {RECENT_ENROUTE_SLIDES.map((_, idx) => {
            const slide =
              RECENT_ENROUTE_SLIDES[(idx + slideOffset) % RECENT_ENROUTE_SLIDES.length];
            const p = slide.preview;
            const pct = Math.round((p.distanceCoveredMiles / p.totalDistanceMiles) * 100);
            const isSelected = preview?.trackingNumber === p.trackingNumber;
            const thumb = slide.roadUpdates[slide.roadUpdates.length - 1]?.imageUrl || ROAD_PHOTO_LIBRARY[0].imageUrl;
            return (
              <button
                key={p.trackingNumber}
                type="button"
                onClick={() => onLookupTrackingCode(p.trackingNumber)}
                className={`text-left bg-white border rounded-xl overflow-hidden transition-colors cursor-pointer flex flex-col ${
                  isSelected
                    ? 'border-slate-900 ring-1 ring-slate-900'
                    : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <div className="relative h-28 w-full bg-slate-900">
                  <SafeImage
                    src={thumb}
                    alt={`${p.originLabel} to ${p.destinationCityState}`}
                    className="w-full h-full object-cover opacity-85"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
                  <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between text-xs text-white font-mono tabular-nums">
                    <span className="font-bold">{p.trackingNumber}</span>
                    <span>{pct}% complete</span>
                  </div>
                </div>
                <div className="p-4 space-y-1.5 flex-1">
                  <p className="text-xs text-slate-500 truncate">{p.branchLabel}</p>
                  <p className="text-sm font-semibold text-slate-900">
                    {p.originLabel} → {p.destinationCityState}
                  </p>
                  <p className="text-xs text-slate-600 truncate">
                    {p.status === 'customs_hold'
                      ? 'Clearance Hold · Action Required'
                      : p.currentLocationLabel}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {lookupError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-red-900">Tracking Record Unavailable</h2>
            <p className="text-sm text-red-800">{lookupError}</p>
          </div>
        </div>
      )}

      {loading && (
        <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4 animate-pulse">
          <div className="h-6 bg-slate-200 rounded w-1/3" />
          <div className="h-64 bg-slate-100 rounded-lg w-full" />
        </div>
      )}

      {!loading && preview && (
        <>
          {/* Vivid Public Preview Telemetry & Visual Milestone Corridor Strip (Visible Before Sign-In) */}
          <section className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Distance Covered</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {Math.round(displayedMiles).toLocaleString()} mi
                </p>
                <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  of {preview.totalDistanceMiles.toLocaleString()} mi total
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Remaining Distance</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {Math.round(remainingMiles).toLocaleString()} mi
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {previewPct.toFixed(1)}% route completed
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Time Before Arrival</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-sky-700">
                  {timeBeforeArrival}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 font-mono truncate">
                  {preview.estimatedArrival}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Live Corridor Speed</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {preview.isPaused || preview.status === 'delivered' || preview.status === 'customs_hold'
                    ? '0 mph'
                    : `${preview.speedMph} mph`}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 truncate">
                  {statusMeta?.label || preview.status}
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold text-slate-900">
                  Live Dispatch Progression ({preview.originLabel} → {preview.destinationCityState})
                </span>
                <span className="text-xs font-mono text-slate-500 truncate">
                  {preview.currentLocationLabel}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {preview.checkpoints.map((cp, idx) => {
                  const cleared = displayedMiles >= cp.mileMarker;
                  const nextCp = preview.checkpoints[idx + 1];
                  const isCurrentLeg =
                    cleared && nextCp && displayedMiles < nextCp.mileMarker;
                  return (
                    <div
                      key={cp.id}
                      className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
                        isCurrentLeg
                          ? 'bg-sky-50 border-sky-300 text-sky-950'
                          : cleared
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                        <span className="font-semibold">
                          {idx + 1}. {cp.city}, {cp.state}
                        </span>
                        {cleared ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] font-mono opacity-80 mt-0.5">
                        Mile {cp.mileMarker.toLocaleString()}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Bento Grid: Map Anchor + Live Telemetry & Hold Preview */}
          <section id="route-corridor" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-8 flex flex-col">
              <USRouteMap
                checkpoints={preview.checkpoints}
                distanceCoveredMiles={displayedMiles}
                totalDistanceMiles={preview.totalDistanceMiles}
                status={preview.status}
                isPaused={preview.isPaused}
                speedMph={preview.speedMph}
                estimatedArrival={preview.estimatedArrival}
                vehicleUnit={isUnlocked && dossier ? dossier.vehicleUnit : undefined}
                destinationStreetAddress={
                  isUnlocked && dossier ? dossier.destinationStreetAddress : undefined
                }
                trackingNumber={preview.trackingNumber}
              />
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="pb-4 border-b border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      {preview.carrierName}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyShareLink}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedLink ? 'Copied' : 'Share Link'}
                    </button>
                  </div>
                  <h2 className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {preview.trackingNumber}
                  </h2>
                  {statusMeta && (
                    <p className={`inline-flex items-center gap-1.5 text-sm font-semibold ${statusMeta.colorClass}`}>
                      <StatusIcon className="w-4 h-4 shrink-0" />
                      {statusMeta.label}
                    </p>
                  )}
                </div>

                {preview.isPaused && preview.status !== 'delivered' && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-900 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <PauseCircle className="w-4 h-4 text-amber-700 shrink-0" />
                      {HOLD_LABELS[preview.holdCategory]}
                    </p>
                    <p>{preview.pauseReason || 'Held at corridor inspection checkpoint.'}</p>
                  </div>
                )}

                <div className="space-y-3 text-sm">
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                    <span className="text-xs text-slate-500">Origin</span>
                    <span className="font-medium text-slate-900 text-right">{preview.originLabel}</span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                    <span className="text-xs text-slate-500">Destination Area</span>
                    <span className="font-medium text-slate-900 text-right">
                      {preview.destinationCityState}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                    <span className="text-xs text-slate-500">Live Coordinates</span>
                    <span className="font-mono tabular-nums text-xs text-slate-800 text-right">
                      {liveGeoPos
                        ? `${liveGeoPos.lat.toFixed(3)}°N, ${
                            liveGeoPos.lng >= 0
                              ? `${liveGeoPos.lng.toFixed(3)}°E`
                              : `${Math.abs(liveGeoPos.lng).toFixed(3)}°W`
                          }`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                    <span className="text-xs text-slate-500">Distance Covered</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 text-right">
                      {Math.round(displayedMiles).toLocaleString()} /{' '}
                      {preview.totalDistanceMiles.toLocaleString()} mi
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                    <span className="text-xs text-slate-500">Time Before Arrival</span>
                    <span className="font-mono tabular-nums text-xs font-bold text-sky-700 text-right">
                      {timeBeforeArrival}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5">
                    <span className="text-xs text-slate-500">Scheduled Arrival</span>
                    <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 text-right">
                      {preview.estimatedArrival}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 text-xs text-slate-500">
                {preview.branchLabel} · {preview.serviceLevel}
              </div>
            </div>
          </section>

          {/* Tier 2: Authenticated Consignee Dashboard, Road Clearance Fees & 30-Day Review */}
          <section id="consignee-portal" className="space-y-6">
            {!authReady ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-600">
                Checking consignee session...
              </div>
            ) : !user ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-2 max-w-2xl">
                  <div className="flex items-center gap-2 text-slate-900">
                    <Lock className="w-4 h-4 shrink-0" />
                    <h2 className="text-lg font-bold">
                      Sign In to Unlock Full Delivery Details, Clearance Options & Saved Dashboard
                    </h2>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    You are viewing the live corridor progress preview. Sign in with Google to view the verified street delivery address, cargo manifest, road clearance requirements or 30-day review options, live checkpoint photography, and printable Bill of Lading synced across your devices.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignIn}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4" />
                  {authBusy ? 'Connecting...' : 'Sign In with Google'}
                </button>
              </div>
            ) : dossierLoading ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-3 animate-pulse">
                <div className="h-5 bg-slate-200 rounded w-1/4" />
                <div className="h-24 bg-slate-100 rounded-lg w-full" />
              </div>
            ) : !dossier ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Consignee Dossier Pending Dispatch Finalization
                  </h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    Signed in as {user.email}. Full manifest records for {preview.trackingNumber} will appear once finalized by your dispatch coordinator.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => signOutUser()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            ) : (
              <>
                {/* Bento Unlocked Row: Consignee Dossier (7 cols) + Clearance & Release Options (5 cols) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
                    <div className="space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                        <div>
                          <h2 className="text-lg font-bold text-slate-900">
                            Consignee Dossier & Delivery Manifest
                          </h2>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Signed in as {user.email} · Synced across your devices
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setShowBolModal(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Bill of Lading
                          </button>
                          <button
                            type="button"
                            onClick={() => signOutUser()}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            Sign Out
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-sm">
                        <div>
                          <p className="text-xs font-medium text-slate-500 mb-1">
                            Recipient & Full Delivery Street Address
                          </p>
                          <p className="font-semibold text-slate-900">{dossier.recipientName}</p>
                          <p className="text-slate-700 mt-0.5">{dossier.destinationStreetAddress}</p>
                        </div>
                        <div>
                          <p className="text-xs font-medium text-slate-500 mb-1">Cargo Manifest</p>
                          <p className="font-semibold text-slate-900">{dossier.cargoDescription}</p>
                          <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                            {dossier.weightLbs.toLocaleString()} lbs gross weight
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-medium text-slate-500 mb-1">
                            Assigned Unit & Operator
                          </p>
                          <p className="font-semibold text-slate-900">{dossier.vehicleUnit}</p>
                          <p className="text-xs text-slate-600 mt-0.5">{dossier.driverAlias}</p>
                        </div>
                        <div>
                          <p className="text-xs font-medium text-slate-500 mb-1">
                            Seal & Bill of Lading
                          </p>
                          <p className="font-semibold font-mono text-slate-900">
                            {dossier.billOfLadingNumber}
                          </p>
                          <p className="text-xs font-mono text-slate-600 mt-0.5">
                            Seal #{dossier.sealNumber}
                          </p>
                        </div>
                      </div>
                    </div>

                    {dossier.deliveryInstructions && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">Handling Notes: </span>
                        {dossier.deliveryInstructions}
                      </div>
                    )}
                  </div>

                  {/* Clearance Fee, Security Hold, Requirements & 30-Day Review Card */}
                  <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
                        <div>
                          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                            {hasHoldOrFee ? (
                              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                            ) : (
                              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                            )}
                            Dispatch Clearance & Release
                          </h2>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {dossier.holdTitle || HOLD_LABELS[preview.holdCategory]}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                          {dossier.clearanceFeeUsd > 0
                            ? `$${dossier.clearanceFeeUsd.toLocaleString()}`
                            : 'Cleared'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 space-y-2">
                        <p className="font-semibold text-slate-900">Release Requirements</p>
                        <p className="whitespace-pre-line leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3">
                          {dossier.releaseRequirements ||
                            'No outstanding road block fees or customs documents required.'}
                        </p>
                      </div>

                      {hasHoldOrFee && !dossier.clearancePaid && (
                        <div className="space-y-3 pt-1">
                          <div className="text-xs text-slate-600 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                            <p className="font-semibold text-amber-950">
                              Choose How to Proceed
                            </p>
                            <p>
                              Settle the{' '}
                              <span className="font-mono font-semibold">
                                ${dossier.clearanceFeeUsd.toLocaleString()}
                              </span>{' '}
                              road clearance fee to resume immediately, or wait{' '}
                              <span className="font-mono font-semibold">
                                {dossier.waitReviewDays} days
                              </span>{' '}
                              for company review and confirmation before re-dispatching with a{' '}
                              <span className="font-mono font-semibold">
                                ${dossier.reshipmentFeeUsd.toLocaleString()}
                              </span>{' '}
                              new dispatch rate.
                            </p>
                          </div>

                          <input
                            type="text"
                            maxLength={240}
                            value={decisionNote}
                            onChange={(e) => setDecisionNote(e.target.value)}
                            placeholder="Optional reference or consignee note..."
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                          />

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              disabled={submittingDecision}
                              onClick={() => handleDecision('pay_clearance')}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                            >
                              <DollarSign className="w-3.5 h-3.5" />
                              Confirm Clearance (${dossier.clearanceFeeUsd.toLocaleString()})
                            </button>
                            <button
                              type="button"
                              disabled={submittingDecision}
                              onClick={() => handleDecision('wait_30_days')}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 cursor-pointer disabled:opacity-60"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Wait {dossier.waitReviewDays}-Day Review (${dossier.reshipmentFeeUsd})
                            </button>
                          </div>
                        </div>
                      )}

                      {customerResponse && (
                        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-900">
                          <span className="font-semibold">Recorded Selection: </span>
                          {customerResponse.decision === 'pay_clearance'
                            ? `Clearance settlement requested ($${dossier.clearanceFeeUsd.toLocaleString()}). Dispatch notified.`
                            : `${dossier.waitReviewDays}-day company review & re-dispatch requested ($${dossier.reshipmentFeeUsd.toLocaleString()} rate).`}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
                      <span>Clearance Status</span>
                      <span className="font-semibold text-slate-900">
                        {dossier.clearancePaid ? 'Verified & Paid' : 'Pending Resolution'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Live Road Inspection Feed & Photos */}
                <div id="road-updates" className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">
                        Live Checkpoint Feed & Location Photography
                      </h2>
                      <p className="text-sm text-slate-600 mt-0.5">
                        Verified photographic updates posted by dispatch along the route.
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {roadUpdates.length} verified updates
                    </span>
                  </div>

                  {roadUpdates.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                      <Camera className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                      <p className="text-sm font-medium text-slate-700">
                        No checkpoint photography uploaded for this consignment yet.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {[...roadUpdates]
                        .sort((a, b) => b.mileMarker - a.mileMarker)
                        .map((upd) => (
                          <article
                            key={upd.id}
                            className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                          >
                            <button
                              type="button"
                              onClick={() => setLightboxUpdate(upd)}
                              className="relative aspect-video w-full overflow-hidden bg-slate-100 cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                            >
                              <SafeImage
                                src={upd.imageUrl}
                                alt={upd.locationLabel}
                                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                              />
                            </button>
                            <div className="p-4 space-y-1.5 flex-1">
                              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 font-mono tabular-nums">
                                <span>Mile {upd.mileMarker.toLocaleString()}</span>
                                <span>{upd.timestampLabel}</span>
                              </div>
                              <h3 className="text-sm font-semibold text-slate-900">
                                {upd.locationLabel}
                              </h3>
                              <p className="text-xs text-slate-600 leading-relaxed">
                                {upd.caption}
                              </p>
                            </div>
                          </article>
                        ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* Corridor Waypoints Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Geographical Corridor Waypoints
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Relay coordinates and mileage from {preview.originLabel} to {preview.destinationCityState}.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-6">Checkpoint</th>
                    <th className="py-3 px-4 text-right">Mile Marker</th>
                    <th className="py-3 px-4">Coordinates</th>
                    <th className="py-3 px-4">Corridor Note</th>
                    <th className="py-3 px-6 text-right">Progress</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {preview.checkpoints.map((cp) => {
                    const cleared = displayedMiles >= cp.mileMarker;
                    return (
                      <tr key={cp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-6 font-medium text-slate-900 whitespace-nowrap">
                          <span className="inline-flex items-center gap-2">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {cp.city}, {cp.state}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {cp.mileMarker.toLocaleString()} mi
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                          {cp.lat.toFixed(2)}°N,{' '}
                          {cp.lng >= 0 ? `${cp.lng.toFixed(2)}°E` : `${Math.abs(cp.lng).toFixed(2)}°W`}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">{cp.note}</td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          {cleared ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Cleared
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                              <Clock className="w-3.5 h-3.5" />
                              Upcoming
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Official Location Facilities Gallery + Berlin HQ & US Branch Credentials */}
      <section id="carrier-credentials" className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {facilityShowcases.map((loc) => (
            <div
              key={loc.title}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="aspect-video bg-slate-100">
                <SafeImage
                  src={loc.imageUrl}
                  alt={loc.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-3.5">
                <p className="text-xs font-semibold text-slate-900">{loc.title}</p>
                <p className="text-xs text-slate-500 mt-0.5">{loc.region}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-5 h-5 text-slate-900 shrink-0" />
              <h2 className="text-lg font-bold text-slate-900">
                Berlin Dispatch Headquarters & US Regional Branches
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500">
              {carrierProfile.registrationLine}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 text-sm">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Berlin Headquarters</p>
              <p className="font-semibold text-slate-900">{carrierProfile.legalName}</p>
              <p className="text-xs text-slate-600 mt-0.5">{carrierProfile.berlinHqAddress}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">US Regional Branches</p>
              <p className="text-slate-800 leading-relaxed">{carrierProfile.usBranchSummary}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">International Dispatch Desk</p>
              <p className="font-mono text-slate-900">{carrierProfile.dispatchPhone}</p>
              <p className="text-xs text-slate-600 mt-0.5">{carrierProfile.dispatchEmail}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Liability & Protection</p>
              <div className="flex items-start gap-1.5">
                <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                <p className="text-slate-900 font-medium">{carrierProfile.coverageNote}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Photo Lightbox Modal */}
      {lightboxUpdate && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxUpdate(null)}
        >
          <div
            className="max-w-3xl w-full bg-white rounded-xl overflow-hidden border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{lightboxUpdate.locationLabel}</h3>
                <p className="text-xs font-mono text-slate-500">
                  Mile {lightboxUpdate.mileMarker.toLocaleString()} · {lightboxUpdate.timestampLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxUpdate(null)}
                aria-label="Close photo preview"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-video bg-slate-950">
              <SafeImage
                src={lightboxUpdate.imageUrl}
                alt={lightboxUpdate.locationLabel}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="px-5 py-4 bg-slate-50 text-sm text-slate-700">
              {lightboxUpdate.caption}
            </div>
          </div>
        </div>
      )}

      {/* Printable Bill of Lading Modal */}
      {showBolModal && bundleForBol && (
        <BillOfLadingModal
          bundle={bundleForBol}
          carrierProfile={carrierProfile}
          onClose={() => setShowBolModal(false)}
        />
      )}
    </main>
  );
}
