import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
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
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Package,
  PauseCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { RECENT_ENROUTE_SLIDES, ROAD_PHOTO_LIBRARY, interpolatePosition } from '../data/presets';
import { signOutUser } from '../firebase';
import type {
  CarrierProfile,
  CheckpointCheckStatus,
  CustomerResponseRecord,
  FullShipmentBundle,
  HoldCategory,
  PrivateDossier,
  RoadUpdateItem,
  SecurityCheckStatus,
  ShipmentPreview,
  ShipmentStatus,
} from '../types/shipment';
import { BillOfLadingModal } from './BillOfLadingModal';
import type { CustomerPageMode } from './Header';
import { SafeImage } from './SafeImage';
import { USRouteMap, formatTimeBeforeArrival } from './USRouteMap';

interface CustomerTrackingViewProps {
  carrierProfile: CarrierProfile;
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  pageMode: CustomerPageMode;
  onChangePageMode: (mode: CustomerPageMode) => void;
  preview: ShipmentPreview | null;
  dossier: PrivateDossier | null;
  roadUpdates: RoadUpdateItem[];
  customerResponse: CustomerResponseRecord | null;
  savedCodes: string[];
  savedShipmentPreviews: Record<string, ShipmentPreview>;
  showcaseCloudPreviews: Record<string, ShipmentPreview>;
  loading: boolean;
  dossierLoading: boolean;
  lookupError: string | null;
  onLookupTrackingCode: (code: string) => void;
  onToggleSaveCode: (code: string) => Promise<void>;
  onSubmitCustomerDecision: (
    decision: 'pay_clearance' | 'wait_30_days' | 'acknowledge_checkup',
    note: string,
  ) => Promise<void>;
  onTriggerSignIn: () => void;
}

const STATUS_DISPLAY: Record<
  ShipmentStatus,
  { label: string; colorClass: string; darkColorClass: string; Icon: typeof Truck }
> = {
  dispatched: {
    label: 'Dispatched from Origin Hub',
    colorClass: 'text-sky-700',
    darkColorClass: 'text-sky-300',
    Icon: Package,
  },
  in_transit: {
    label: 'In Transit on Corridor',
    colorClass: 'text-emerald-700',
    darkColorClass: 'text-emerald-300',
    Icon: Truck,
  },
  paused: {
    label: 'Transit Paused at Checkpoint',
    colorClass: 'text-amber-700',
    darkColorClass: 'text-amber-300',
    Icon: PauseCircle,
  },
  customs_hold: {
    label: 'Security & Clearance Hold',
    colorClass: 'text-red-700',
    darkColorClass: 'text-red-300',
    Icon: AlertTriangle,
  },
  out_for_delivery: {
    label: 'Out for Final Delivery',
    colorClass: 'text-sky-700',
    darkColorClass: 'text-sky-300',
    Icon: Truck,
  },
  delivered: {
    label: 'Delivered & Signed',
    colorClass: 'text-emerald-700',
    darkColorClass: 'text-emerald-300',
    Icon: CheckCircle2,
  },
};

const HOLD_LABELS: Record<HoldCategory, string> = {
  none: 'Clear to Proceed',
  security_hold: 'Security Inspection Hold',
  road_block: 'Interstate Road Block Hold',
  customs_clearance: 'Customs Clearance Required',
  review_pending: 'Company Review Active',
};

const SECURITY_STATUS_LABELS: Record<
  SecurityCheckStatus,
  { label: string; toneClass: string }
> = {
  verified: { label: 'Verified & Sealed', toneClass: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  cleared: { label: 'Security Cleared', toneClass: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  inspection_required: { label: 'Secondary Checkup', toneClass: 'text-amber-800 bg-amber-50 border-amber-200' },
  hold_active: { label: 'Clearance Hold Active', toneClass: 'text-red-800 bg-red-50 border-red-200' },
};

const CHECKPOINT_STATUS_DISPLAY: Record<
  CheckpointCheckStatus,
  { label: string; className: string }
> = {
  cleared: { label: 'Cleared', className: 'text-emerald-700' },
  inspection: { label: 'Security Checkup', className: 'text-sky-700' },
  hold: { label: 'Clearance Hold', className: 'text-red-700' },
  pending: { label: 'Scheduled', className: 'text-slate-500' },
};

const DISPATCH_REPLY_LABELS: Record<CustomerResponseRecord['adminStatus'], string> = {
  pending_review: 'Submitted · Awaiting Dispatch Desk Confirmation',
  acknowledged: 'Acknowledged by Dispatch Desk',
  clearance_confirmed: 'Clearance Confirmed · Transit Cleared',
  review_scheduled: 'Company Review & Re-Dispatch Scheduled',
};

export function CustomerTrackingView({
  carrierProfile,
  user,
  authReady,
  authBusy,
  pageMode,
  onChangePageMode,
  preview,
  dossier,
  roadUpdates,
  customerResponse,
  savedCodes,
  savedShipmentPreviews,
  showcaseCloudPreviews,
  loading,
  dossierLoading,
  lookupError,
  onLookupTrackingCode,
  onToggleSaveCode,
  onSubmitCustomerDecision,
  onTriggerSignIn,
}: CustomerTrackingViewProps) {
  const [searchCode, setSearchCode] = useState(preview?.trackingNumber || '');
  const [copiedLink, setCopiedLink] = useState(false);
  const [lightboxUpdate, setLightboxUpdate] = useState<RoadUpdateItem | null>(null);
  const [showBolModal, setShowBolModal] = useState(false);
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

  // Smooth live corridor movement updates while shipment is actively in motion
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
      const delta = Math.min(18, elapsedSec * 0.25);
      setLiveSimMiles(Math.min(preview.totalDistanceMiles, baseMiles + delta));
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
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleDecision = async (
    decision: 'pay_clearance' | 'wait_30_days' | 'acknowledge_checkup',
  ) => {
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

  const isSignedIn = Boolean(user && user.emailVerified);
  const isUnlocked = Boolean(isSignedIn && preview && dossier);
  const isSaved = Boolean(preview && savedCodes.includes(preview.trackingNumber));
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

  const securityMeta = dossier
    ? SECURITY_STATUS_LABELS[dossier.securityCheckStatus] || SECURITY_STATUS_LABELS.verified
    : null;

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

  // Shared Unified 4-Column Telemetry Strip with Integrated Progress Bar
  const renderUnifiedTelemetryBand = (activePreview: ShipmentPreview) => (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Distance Covered</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {Math.round(displayedMiles).toLocaleString()} mi
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            of {activePreview.totalDistanceMiles.toLocaleString()} mi corridor
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Remaining Distance</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {Math.round(remainingMiles).toLocaleString()} mi
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {previewPct.toFixed(1)}% route completed
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Time Before Arrival</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-sky-700">
            {timeBeforeArrival}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono truncate">
            ETA {activePreview.estimatedArrival}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Corridor Velocity & State</p>
          <p className={`mt-1.5 text-lg font-bold ${statusMeta?.colorClass || 'text-slate-900'}`}>
            {activePreview.isPaused ||
            activePreview.status === 'delivered' ||
            activePreview.status === 'customs_hold'
              ? '0 mph'
              : `${activePreview.speedMph} mph`}
          </p>
          <p className="mt-1 text-xs text-slate-600 truncate">
            {statusMeta?.label || activePreview.status}
          </p>
        </div>
      </div>
      <div className="h-1.5 w-full bg-slate-100">
        <div
          className={`h-full transition-all duration-300 ${
            activePreview.status === 'customs_hold'
              ? 'bg-red-600'
              : activePreview.isPaused
                ? 'bg-amber-500'
                : 'bg-slate-900'
          }`}
          style={{ width: `${previewPct}%` }}
        />
      </div>
    </section>
  );

  // Shared Route Milestone Rail
  const renderMilestoneRail = (activePreview: ShipmentPreview) => (
    <section className="bg-white border border-slate-200 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Live Corridor Checkpoints ({activePreview.originLabel} → {activePreview.destinationCityState})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            Active telemetry: {activePreview.currentLocationLabel}
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {activePreview.checkpoints.length} route checkpoints
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {activePreview.checkpoints.map((cp, idx) => {
          const cleared = displayedMiles >= cp.mileMarker;
          const nextCp = activePreview.checkpoints[idx + 1];
          const isCurrentLeg = cleared && nextCp && displayedMiles < nextCp.mileMarker;
          const isHold = cp.checkStatus === 'hold';
          const isInspection = cp.checkStatus === 'inspection';
          return (
            <div
              key={cp.id}
              className={`rounded-xl border p-3.5 text-xs transition-colors ${
                isHold
                  ? 'bg-red-50 border-red-200 text-red-950'
                  : isCurrentLeg
                    ? 'bg-sky-50 border-sky-300 text-sky-950'
                    : cleared
                      ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 truncate">
                  {idx + 1}. {cp.city}, {cp.state}
                </span>
                {isHold ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                ) : isInspection ? (
                  <ShieldAlert className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                ) : cleared ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </div>
              <p className="text-[11px] font-mono tabular-nums opacity-80 mt-1">
                Mile {cp.mileMarker.toLocaleString()} ·{' '}
                {cp.checkStatus
                  ? CHECKPOINT_STATUS_DISPLAY[cp.checkStatus].label
                  : cleared
                    ? 'Cleared'
                    : 'Scheduled'}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );

  // Shared Search Bar Form Block
  const renderSearchBar = (compact = false) => (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      {!compact && (
        <label htmlFor="tracking-search" className="block text-xs font-semibold text-slate-700">
          Enter Dispatch Tracking Number
        </label>
      )}
      <div className="flex flex-col sm:flex-row gap-2">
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
          Track Shipment
        </button>
      </div>
    </form>
  );

  // ---------------------------------------------------------------------------
  // AUTHENTICATED USER DASHBOARD VIEW
  // ---------------------------------------------------------------------------
  if (pageMode === 'dashboard' && isSignedIn && user) {
    return (
      <main className="no-print max-w-[1320px] mx-auto px-6 py-8 space-y-6">
        {/* Dashboard Header Shell */}
        <section className="bg-slate-950 text-white rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-sky-300">
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
              <span>Consignee Client Dashboard · Real-Time Cloud Sync</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Welcome back, {user.displayName || user.email}
            </h1>
            <p className="text-xs text-slate-300">
              {user.email} · {savedCodes.length} saved{' '}
              {savedCodes.length === 1 ? 'consignment' : 'consignments'} synchronized across devices
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
            <div className="min-w-[290px] bg-white rounded-xl p-1.5">{renderSearchBar(true)}</div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onChangePageMode('homepage')}
                className="px-3.5 py-2.5 text-xs font-semibold text-slate-100 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 whitespace-nowrap cursor-pointer"
              >
                Public Lookup
              </button>
              <button
                type="button"
                onClick={() => signOutUser()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </section>

        {/* My Saved Consignments Synced Across Devices */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">My Tracked Shipments</h2>
              <p className="text-xs text-slate-500">
                Select any consignment below to view live telemetry, security checkups, and dispatch messages.
              </p>
            </div>
            {preview && (
              <button
                type="button"
                onClick={() => onToggleSaveCode(preview.trackingNumber)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  isSaved
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                }`}
              >
                {isSaved ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5" />
                    Saved to Account
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5" />
                    Save {preview.trackingNumber}
                  </>
                )}
              </button>
            )}
          </div>

          {savedCodes.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-slate-900">
                  No saved tracking numbers yet
                </p>
                <p className="text-xs text-slate-600">
                  Search any dispatch code above or save the active consignment to keep it synced across your devices.
                </p>
              </div>
              {preview && (
                <button
                  type="button"
                  onClick={() => onToggleSaveCode(preview.trackingNumber)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  Bookmark {preview.trackingNumber}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {savedCodes.map((code) => {
                const item =
                  preview?.trackingNumber === code
                    ? preview
                    : savedShipmentPreviews[code] ||
                      showcaseCloudPreviews[code] ||
                      null;
                const isSelected = preview?.trackingNumber === code;
                const pct =
                  item && item.totalDistanceMiles > 0
                    ? Math.round((item.distanceCoveredMiles / item.totalDistanceMiles) * 100)
                    : 0;
                return (
                  <div
                    key={code}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-900 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onLookupTrackingCode(code)}
                        className="text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <p className="font-mono font-bold text-sm truncate">{code}</p>
                        <p
                          className={`text-xs truncate mt-0.5 ${
                            isSelected ? 'text-slate-300' : 'text-slate-600'
                          }`}
                        >
                          {item
                            ? `${item.originLabel} → ${item.destinationCityState}`
                            : 'Synchronized dispatch record'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleSaveCode(code)}
                        title="Remove from saved dashboard"
                        className={`p-1.5 rounded cursor-pointer ${
                          isSelected
                            ? 'text-slate-400 hover:text-white'
                            : 'text-slate-400 hover:text-red-600'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {item && (
                      <div className="space-y-1.5">
                        <div className="w-full h-1.5 rounded-full bg-slate-200/30 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              item.status === 'customs_hold'
                                ? 'bg-red-500'
                                : isSelected
                                  ? 'bg-sky-400'
                                  : 'bg-slate-900'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div
                          className={`flex items-center justify-between text-[11px] font-mono tabular-nums ${
                            isSelected ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          <span>
                            {item.status === 'customs_hold'
                              ? 'Clearance Hold'
                              : item.isPaused
                                ? 'Paused'
                                : `${pct}% covered`}
                          </span>
                          <span>{item.estimatedArrival}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {lookupError && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-5 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-red-900">Tracking Record Unavailable</h2>
              <p className="text-sm text-red-800">{lookupError}</p>
            </div>
          </div>
        )}

        {(loading || dossierLoading) && (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4 animate-pulse">
            <div className="h-6 bg-slate-200 rounded w-1/3" />
            <div className="h-72 bg-slate-100 rounded-lg w-full" />
          </div>
        )}

        {!loading && preview && (
          <>
            {renderUnifiedTelemetryBand(preview)}
            {renderMilestoneRail(preview)}

            {/* Map + Live Summary */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-8 flex flex-col">
                <USRouteMap
                  checkpoints={preview.checkpoints}
                  distanceCoveredMiles={displayedMiles}
                  totalDistanceMiles={preview.totalDistanceMiles}
                  status={preview.status}
                  isPaused={preview.isPaused}
                  speedMph={preview.speedMph}
                  estimatedArrival={preview.estimatedArrival}
                  vehicleUnit={dossier?.vehicleUnit}
                  destinationStreetAddress={dossier?.destinationStreetAddress}
                  trackingNumber={preview.trackingNumber}
                />
              </div>

              <div className="lg:col-span-4 bg-slate-950 text-white border border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="pb-4 border-b border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-400">
                        {preview.carrierName}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyShareLink}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:text-white cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedLink ? 'Copied' : 'Copy Link'}
                      </button>
                    </div>
                    <h2 className="text-2xl font-bold font-mono tabular-nums tracking-tight">
                      {preview.trackingNumber}
                    </h2>
                    {statusMeta && (
                      <p
                        className={`inline-flex items-center gap-1.5 text-sm font-semibold ${statusMeta.darkColorClass}`}
                      >
                        <StatusIcon className="w-4 h-4 shrink-0" />
                        {statusMeta.label}
                      </p>
                    )}
                  </div>

                  {preview.isPaused && preview.status !== 'delivered' && (
                    <div className="bg-amber-950/60 border border-amber-700/60 rounded-xl p-3.5 text-xs text-amber-100 space-y-1">
                      <p className="font-semibold flex items-center gap-1.5 text-amber-300">
                        <PauseCircle className="w-4 h-4 shrink-0" />
                        {HOLD_LABELS[preview.holdCategory]}
                      </p>
                      <p>{preview.pauseReason || 'Held at corridor inspection checkpoint.'}</p>
                    </div>
                  )}

                  <div className="space-y-2.5 text-sm">
                    <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800/80">
                      <span className="text-xs text-slate-400">Origin</span>
                      <span className="font-medium text-white text-right">{preview.originLabel}</span>
                    </div>
                    <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800/80">
                      <span className="text-xs text-slate-400">Delivery Address</span>
                      <span className="font-medium text-white text-right">
                        {dossier?.destinationStreetAddress || preview.destinationCityState}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800/80">
                      <span className="text-xs text-slate-400">Assigned Unit</span>
                      <span className="font-medium text-white text-right">
                        {dossier?.vehicleUnit || 'Assigned Line-Haul Unit'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800/80">
                      <span className="text-xs text-slate-400">Live Coordinates</span>
                      <span className="font-mono tabular-nums text-xs text-slate-200 text-right">
                        {liveGeoPos
                          ? `${liveGeoPos.lat.toFixed(3)}°N, ${
                              liveGeoPos.lng >= 0
                                ? `${liveGeoPos.lng.toFixed(3)}°E`
                                : `${Math.abs(liveGeoPos.lng).toFixed(3)}°W`
                            }`
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 py-1.5">
                      <span className="text-xs text-slate-400">Scheduled Arrival</span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-white text-right">
                        {preview.estimatedArrival}
                      </span>
                    </div>
                  </div>
                </div>

                {bundleForBol && (
                  <button
                    type="button"
                    onClick={() => setShowBolModal(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                    View Official Bill of Lading
                  </button>
                )}
              </div>
            </section>

            {/* Consignee Security Checkup & Clearance Options */}
            {dossier ? (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* Security Checkup & Consignment Manifest */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-5">
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          Security Checkup & Delivery Manifest
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Inspection record, tamper-seal audit, and verified delivery instructions
                        </p>
                      </div>
                      {securityMeta && (
                        <span
                          className={`text-xs font-semibold px-3 py-1 rounded-md border ${securityMeta.toneClass}`}
                        >
                          {securityMeta.label}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-sm">
                      <div>
                        <p className="text-xs font-medium text-slate-500 mb-1">
                          Recipient & Verified Street Address
                        </p>
                        <p className="font-semibold text-slate-900">{dossier.recipientName}</p>
                        <p className="text-slate-700 mt-0.5">{dossier.destinationStreetAddress}</p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500 mb-1">Cargo & Weight</p>
                        <p className="font-semibold text-slate-900">{dossier.cargoDescription}</p>
                        <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                          {dossier.weightLbs.toLocaleString()} lbs · {dossier.driverAlias}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500 mb-1">
                          Inspection Facility & Audit Timestamp
                        </p>
                        <p className="font-semibold text-slate-900">
                          {dossier.securityFacility || 'Primary Dispatch Inspection Gate'}
                        </p>
                        <p className="text-xs font-mono text-slate-600 mt-0.5">
                          {dossier.lastCheckupLabel} · {dossier.securityOfficerRef}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500 mb-1">
                          Tamper Seal & Bill of Lading
                        </p>
                        <p className="font-semibold font-mono text-slate-900">
                          {dossier.billOfLadingNumber}
                        </p>
                        <p className="text-xs font-mono text-slate-600 mt-0.5">
                          Seal #{dossier.sealNumber}
                        </p>
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5 text-xs text-slate-700">
                      <p className="font-semibold text-slate-900">Security Checkup Findings</p>
                      <p className="leading-relaxed">{dossier.securityCheckNote}</p>
                    </div>
                  </div>

                  {dossier.deliveryInstructions && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">Delivery Handling Notes: </span>
                      {dossier.deliveryInstructions}
                    </div>
                  )}
                </div>

                {/* Clearance Options & Customer Interaction Panel */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-5">
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
                      <div>
                        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                          {hasHoldOrFee ? (
                            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                          ) : (
                            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                          )}
                          Dispatch Clearance & Options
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
                      <p className="font-semibold text-slate-900">Clearance & Release Requirements</p>
                      <p className="whitespace-pre-line leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                        {dossier.releaseRequirements ||
                          'No outstanding road clearance fees or inspection documents required.'}
                      </p>
                    </div>

                    {hasHoldOrFee && !dossier.clearancePaid ? (
                      <div className="space-y-3 pt-1">
                        <div className="text-xs text-slate-700 bg-amber-50 border border-amber-200 rounded-xl p-3.5 space-y-1">
                          <p className="font-semibold text-amber-950">Select Resolution Option</p>
                          <p>
                            Confirm immediate settlement of{' '}
                            <span className="font-mono font-semibold">
                              ${dossier.clearanceFeeUsd.toLocaleString()}
                            </span>{' '}
                            for road clearance release
                            {dossier.allowWaitReviewOption
                              ? `, or wait ${dossier.waitReviewDays} days for company inspection review before re-dispatching with a $${dossier.reshipmentFeeUsd.toLocaleString()} re-dispatch tariff.`
                              : '.'}
                          </p>
                        </div>

                        <input
                          type="text"
                          maxLength={240}
                          value={decisionNote}
                          onChange={(e) => setDecisionNote(e.target.value)}
                          placeholder="Add optional reference, contact phone, or delivery note..."
                          className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                        />

                        <div
                          className={`grid grid-cols-1 ${
                            dossier.allowWaitReviewOption ? 'sm:grid-cols-2' : ''
                          } gap-2.5`}
                        >
                          <button
                            type="button"
                            disabled={submittingDecision}
                            onClick={() => handleDecision('pay_clearance')}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                          >
                            <DollarSign className="w-3.5 h-3.5" />
                            Confirm Clearance (${dossier.clearanceFeeUsd.toLocaleString()})
                          </button>
                          {dossier.allowWaitReviewOption && (
                            <button
                              type="button"
                              disabled={submittingDecision}
                              onClick={() => handleDecision('wait_30_days')}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 cursor-pointer disabled:opacity-60"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Wait {dossier.waitReviewDays}-Day Review (${dossier.reshipmentFeeUsd})
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5 pt-1">
                        <input
                          type="text"
                          maxLength={240}
                          value={decisionNote}
                          onChange={(e) => setDecisionNote(e.target.value)}
                          placeholder="Send delivery note or receiving dock contact to dispatch..."
                          className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          disabled={submittingDecision}
                          onClick={() => handleDecision('acknowledge_checkup')}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                          Send Delivery Confirmation / Receiving Note
                        </button>
                      </div>
                    )}

                    {customerResponse && (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-950 space-y-1">
                        <p className="font-semibold">
                          {customerResponse.decision === 'pay_clearance'
                            ? `Clearance settlement logged ($${dossier.clearanceFeeUsd.toLocaleString()})`
                            : customerResponse.decision === 'wait_30_days'
                              ? `${dossier.waitReviewDays}-day company review & re-dispatch requested ($${dossier.reshipmentFeeUsd.toLocaleString()})`
                              : 'Consignee receiving confirmation logged'}
                        </p>
                        {customerResponse.note && (
                          <p className="text-emerald-800">Your note: {customerResponse.note}</p>
                        )}
                        <p className="text-[11px] font-medium text-emerald-700 pt-0.5">
                          Status: {DISPATCH_REPLY_LABELS[customerResponse.adminStatus]}
                        </p>
                        {customerResponse.adminReply && (
                          <p className="text-xs text-slate-800 bg-white border border-emerald-200 rounded-lg p-2.5 mt-1">
                            Dispatch Desk: {customerResponse.adminReply}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
                    <span>Clearance Settlement</span>
                    <span className="font-semibold text-slate-900">
                      {dossier.clearancePaid ? 'Verified & Paid' : 'Action Required'}
                    </span>
                  </div>
                </div>
              </section>
            ) : (
              <section className="bg-white border border-slate-200 rounded-2xl p-6 text-sm text-slate-600">
                Consignment security manifest details are synchronizing for tracking number{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {preview.trackingNumber}
                </span>
                .
              </section>
            )}

            {/* Route Stops & Checkup Timeline */}
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Corridor Stops & Security Checkpoints
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Stop-by-stop mileage and inspection verification from {preview.originLabel} to{' '}
                    {preview.destinationCityState}.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-6">Stop / Facility</th>
                      <th className="py-3 px-4 text-right">Mile Marker</th>
                      <th className="py-3 px-4">Coordinates</th>
                      <th className="py-3 px-4">Inspection Note</th>
                      <th className="py-3 px-6 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {preview.checkpoints.map((cp) => {
                      const passed = displayedMiles >= cp.mileMarker;
                      const checkMeta = cp.checkStatus
                        ? CHECKPOINT_STATUS_DISPLAY[cp.checkStatus]
                        : passed
                          ? CHECKPOINT_STATUS_DISPLAY.cleared
                          : CHECKPOINT_STATUS_DISPLAY.pending;
                      return (
                        <tr key={cp.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-6 font-medium text-slate-900 whitespace-nowrap">
                            <span className="inline-flex items-center gap-2">
                              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              {cp.city}, {cp.state}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {cp.mileMarker.toLocaleString()} mi
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                            {cp.lat.toFixed(2)}°N,{' '}
                            {cp.lng >= 0
                              ? `${cp.lng.toFixed(2)}°E`
                              : `${Math.abs(cp.lng).toFixed(2)}°W`}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{cp.note}</td>
                          <td className="py-3 px-6 text-right whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold ${checkMeta.className}`}
                            >
                              {cp.checkStatus === 'hold' ? (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              ) : passed || cp.checkStatus === 'cleared' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <Clock className="w-3.5 h-3.5" />
                              )}
                              {checkMeta.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Live Road Photography Feed */}
            <section id="road-updates" className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    Checkpoint Feed & Location Photography
                  </h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    Verified visual dispatches logged along the corridor.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {roadUpdates.length} verified updates
                </span>
              </div>

              {roadUpdates.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
                  <Camera className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-700">
                    No checkpoint photographs have been posted for this consignment yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[...roadUpdates]
                    .sort((a, b) => b.mileMarker - a.mileMarker)
                    .map((upd) => (
                      <article
                        key={upd.id}
                        className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col"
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
                          <p className="text-xs text-slate-600 leading-relaxed">{upd.caption}</p>
                        </div>
                      </article>
                    ))}
                </div>
              )}
            </section>
          </>
        )}

        {/* Photo Lightbox Modal */}
        {lightboxUpdate && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setLightboxUpdate(null)}
          >
            <div
              className="max-w-3xl w-full bg-white rounded-2xl overflow-hidden border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {lightboxUpdate.locationLabel}
                  </h3>
                  <p className="text-xs font-mono text-slate-500">
                    Mile {lightboxUpdate.mileMarker.toLocaleString()} ·{' '}
                    {lightboxUpdate.timestampLabel}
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

  // ---------------------------------------------------------------------------
  // PUBLIC HOMEPAGE VIEW (Lookup + Live Route Preview + Strategic Sign-In Gateway)
  // ---------------------------------------------------------------------------
  return (
    <main className="no-print max-w-[1320px] mx-auto px-6 py-8 space-y-8">
      {/* Architectural Hero & Lookup Command */}
      <section
        id="track-overview"
        className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-950 text-white"
      >
        <div className="absolute inset-0">
          <SafeImage
            src={ROAD_PHOTO_LIBRARY[0].imageUrl}
            alt="Berlin freight dispatch headquarters"
            className="w-full h-full object-cover opacity-30"
          />
          <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-slate-950/92 to-slate-900/75" />
        </div>

        <div className="relative p-7 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-sky-300 font-medium">
              <span>{carrierProfile.legalName}</span>
              <span aria-hidden="true">·</span>
              <span>{carrierProfile.berlinHqAddress}</span>
            </div>
            <h1 className="text-[clamp(1.9rem,3.4vw,3rem)] font-bold tracking-tight leading-[1.12] text-white [text-wrap:balance]">
              Transatlantic & US Interstate Consignment Tracking
            </h1>
            <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
              Search your tracking code to inspect live corridor mileage, ETA, and customs checkpoints. Sign in with Google to open your personal dashboard for delivery addresses, security audits, clearance options, and dispatch replies.
            </p>
          </div>

          <div className="lg:col-span-5 bg-white text-slate-900 rounded-2xl p-5 sm:p-6 border border-slate-200 space-y-4">
            {renderSearchBar(false)}

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Quick inspect:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {RECENT_ENROUTE_SLIDES.map((s) => (
                  <button
                    key={s.preview.trackingNumber}
                    type="button"
                    onClick={() => onLookupTrackingCode(s.preview.trackingNumber)}
                    className={`px-2 py-1 font-mono text-[11px] font-semibold rounded border transition-colors cursor-pointer ${
                      preview?.trackingNumber === s.preview.trackingNumber
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {s.preview.trackingNumber}
                  </button>
                ))}
              </div>
            </div>

            {isSignedIn && (
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 truncate">
                  Signed in · {savedCodes.length} saved shipments
                </span>
                <button
                  type="button"
                  onClick={() => onChangePageMode('dashboard')}
                  className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap cursor-pointer"
                >
                  Open My Dashboard
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Live Cloud-Synced Active Corridor Showcase */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Active Corridor Dispatches</h2>
            <p className="text-xs text-slate-500">
              Select a consignment corridor below or search your tracking code above.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setSlideOffset(
                  (o) => (o - 1 + RECENT_ENROUTE_SLIDES.length) % RECENT_ENROUTE_SLIDES.length,
                )
              }
              aria-label="Previous corridor"
              className="p-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSlideOffset((o) => (o + 1) % RECENT_ENROUTE_SLIDES.length)}
              aria-label="Next corridor"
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
            const p =
              showcaseCloudPreviews[slide.preview.trackingNumber] || slide.preview;
            const pct =
              p.totalDistanceMiles > 0
                ? Math.round((p.distanceCoveredMiles / p.totalDistanceMiles) * 100)
                : 0;
            const isSelected = preview?.trackingNumber === p.trackingNumber;
            const thumb =
              slide.roadUpdates[slide.roadUpdates.length - 1]?.imageUrl ||
              ROAD_PHOTO_LIBRARY[0].imageUrl;
            return (
              <button
                key={p.trackingNumber}
                type="button"
                onClick={() => onLookupTrackingCode(p.trackingNumber)}
                className={`text-left bg-white border rounded-2xl overflow-hidden transition-colors cursor-pointer flex flex-col ${
                  isSelected
                    ? 'border-slate-900 ring-1 ring-slate-900'
                    : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <div className="relative h-32 w-full bg-slate-900">
                  <SafeImage
                    src={thumb}
                    alt={`${p.originLabel} to ${p.destinationCityState}`}
                    className="w-full h-full object-cover opacity-85"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/30 to-transparent" />
                  <div className="absolute bottom-2.5 left-4 right-4 flex items-center justify-between text-xs text-white font-mono tabular-nums">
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
        <div className="bg-red-50 border border-red-200 rounded-2xl p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-red-900">Tracking Record Unavailable</h2>
            <p className="text-sm text-red-800">{lookupError}</p>
          </div>
        </div>
      )}

      {loading && (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4 animate-pulse">
          <div className="h-6 bg-slate-200 rounded w-1/3" />
          <div className="h-64 bg-slate-100 rounded-lg w-full" />
        </div>
      )}

      {!loading && preview && (
        <>
          {renderUnifiedTelemetryBand(preview)}
          {renderMilestoneRail(preview)}

          {/* Asymmetric Map + High-Contrast Public Dispatch Brief */}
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

            <div className="lg:col-span-4 bg-slate-950 text-white border border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="pb-4 border-b border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400">
                      {preview.carrierName}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyShareLink}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:text-white cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedLink ? 'Copied' : 'Share Link'}
                    </button>
                  </div>
                  <h2 className="text-2xl font-bold font-mono tabular-nums tracking-tight">
                    {preview.trackingNumber}
                  </h2>
                  {statusMeta && (
                    <p
                      className={`inline-flex items-center gap-1.5 text-sm font-semibold ${statusMeta.darkColorClass}`}
                    >
                      <StatusIcon className="w-4 h-4 shrink-0" />
                      {statusMeta.label}
                    </p>
                  )}
                </div>

                {preview.isPaused && preview.status !== 'delivered' && (
                  <div className="bg-amber-950/60 border border-amber-700/60 rounded-xl p-3.5 text-xs text-amber-100 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5 text-amber-300">
                      <PauseCircle className="w-4 h-4 shrink-0" />
                      {HOLD_LABELS[preview.holdCategory]}
                    </p>
                    <p>{preview.pauseReason || 'Held at corridor inspection checkpoint.'}</p>
                  </div>
                )}

                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800/80">
                    <span className="text-xs text-slate-400">Origin</span>
                    <span className="font-medium text-white text-right">{preview.originLabel}</span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800/80">
                    <span className="text-xs text-slate-400">Destination Area</span>
                    <span className="font-medium text-white text-right">
                      {preview.destinationCityState}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800/80">
                    <span className="text-xs text-slate-400">Live Coordinates</span>
                    <span className="font-mono tabular-nums text-xs text-slate-200 text-right">
                      {liveGeoPos
                        ? `${liveGeoPos.lat.toFixed(3)}°N, ${
                            liveGeoPos.lng >= 0
                              ? `${liveGeoPos.lng.toFixed(3)}°E`
                              : `${Math.abs(liveGeoPos.lng).toFixed(3)}°W`
                          }`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-800/80">
                    <span className="text-xs text-slate-400">Time Before Arrival</span>
                    <span className="font-mono tabular-nums text-xs font-bold text-sky-300 text-right">
                      {timeBeforeArrival}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1.5">
                    <span className="text-xs text-slate-400">Scheduled Arrival</span>
                    <span className="font-mono tabular-nums text-xs font-semibold text-white text-right">
                      {preview.estimatedArrival}
                    </span>
                  </div>
                </div>

                {!isSignedIn && (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-2 text-xs text-slate-300">
                    <p className="font-semibold text-white flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                      Client Dashboard Access
                    </p>
                    <p className="leading-relaxed text-slate-400">
                      Sign in with Google to view verified street delivery address, security checkup reports, clearance settlement options, and live checkpoint photos.
                    </p>
                  </div>
                )}
              </div>

              {!isSignedIn ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={onTriggerSignIn}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {authBusy ? 'Connecting...' : 'Sign In for Full Controls'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onChangePageMode('dashboard');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  Open Client Dashboard
                </button>
              )}
            </div>
          </section>

          {/* Consignee Account Gateway */}
          <section id="consignee-portal">
            {!authReady ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-sm text-slate-600">
                Checking consignee session...
              </div>
            ) : !isSignedIn ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-7 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-2 max-w-2xl">
                  <div className="flex items-center gap-2 text-slate-900">
                    <Lock className="w-4 h-4 shrink-0" />
                    <h2 className="text-lg font-bold">
                      Sign In to Open Your Client Dashboard & Full Consignment Controls
                    </h2>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Access your private dashboard synced across devices—including verified delivery street addresses, security checkup reports, road clearance options, live checkpoint photography, dispatch desk messages, and your printable Bill of Lading.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={onTriggerSignIn}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4" />
                  {authBusy ? 'Connecting...' : 'Sign In with Google'}
                </button>
              </div>
            ) : (
              <div className="bg-slate-900 text-white rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-sky-300">
                    Authenticated Session · {user?.email}
                  </p>
                  <h2 className="text-lg font-bold">
                    Full Security Checkup, Clearance & Delivery Controls Ready
                  </h2>
                  <p className="text-xs text-slate-300">
                    Switch to your personal Client Dashboard to manage saved shipments, review checkup findings, and message the dispatch desk.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onChangePageMode('dashboard');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-2 px-5 py-3 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  Open My Dashboard
                </button>
              </div>
            )}
          </section>
        </>
      )}

      {/* Official Location Facilities Gallery + Berlin HQ & US Branch Credentials */}
      <section id="carrier-credentials" className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {facilityShowcases.map((loc) => (
            <div
              key={loc.title}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
            >
              <div className="aspect-video bg-slate-100">
                <SafeImage
                  src={loc.imageUrl}
                  alt={loc.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4">
                <p className="text-xs font-semibold text-slate-900">{loc.title}</p>
                <p className="text-xs text-slate-500 mt-0.5">{loc.region}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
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
    </main>
  );
}
