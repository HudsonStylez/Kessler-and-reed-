import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Building2,
  Check,
  Clock,
  Copy,
  DollarSign,
  ExternalLink,
  FileText,
  Globe,
  ImagePlus,
  LogIn,
  LogOut,
  MapPin,
  MessageSquare,
  Navigation,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Route,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import {
  CARRIER_DIVISION_OPTIONS,
  CORRIDOR_PRESETS,
  RECENT_ENROUTE_SLIDES,
  ROAD_PHOTO_LIBRARY,
  compressImageFile,
  generateTrackingCode,
  interpolatePosition,
  normalizeDossier,
} from '../data/presets';
import {
  ADMIN_EMAIL,
  AUTHORIZED_VERCEL_DOMAINS,
  db,
  FIREBASE_PROJECT_ID,
  handleFirestoreError,
  OperationType,
  signOutUser,
  type AuthUiError,
} from '../firebase';
import type {
  CarrierProfile,
  CheckpointCheckStatus,
  CustomerResponseRecord,
  FullShipmentBundle,
  HoldCategory,
  PrivateDossier,
  RoadUpdateItem,
  RouteCheckpoint,
  SecurityCheckStatus,
  ServiceLevel,
  ShipmentPreview,
  ShipmentStatus,
} from '../types/shipment';
import { hashTerminalPasscode } from '../utils/adminPasscode';
import { BillOfLadingModal } from './BillOfLadingModal';
import { SafeImage } from './SafeImage';
import { USRouteMap } from './USRouteMap';

interface AdminConsoleProps {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError?: AuthUiError | null;
  mapsQuotaExceeded?: boolean;
  mapsAuthFailed?: boolean;
  carrierProfile: CarrierProfile;
  shipments: ShipmentPreview[];
  activeBundle: FullShipmentBundle;
  customerResponses: CustomerResponseRecord[];
  activePasscodeHash: string;
  onSelectShipment: (trackingNumber: string) => void;
  onUpdateLocalBundle: (updated: FullShipmentBundle) => void;
  onUpdateLocalCarrierProfile: (updated: CarrierProfile) => void;
  onPreviewCustomerLink: (trackingNumber: string) => void;
  onUpdatePasscodeHash: (nextHash: string) => Promise<boolean>;
  onUpdateCustomerResponse: (
    shipmentCode: string,
    targetUserId: string,
    adminStatus: CustomerResponseRecord['adminStatus'],
    adminReply: string,
  ) => Promise<void>;
  onTriggerSignIn: () => void;
  onDismissAuthError?: () => void;
  onLockAdmin: () => void;
}

type AdminTab = 'overview' | 'stops' | 'security' | 'feed';

const HUB_QUICK_STOPS: Array<Omit<RouteCheckpoint, 'id' | 'mileMarker'>> = [
  {
    city: 'Berlin',
    state: 'DE',
    lat: 52.52,
    lng: 13.405,
    note: 'Am Nordhafen 18 Export HQ — Seal & Manifest Scan',
    checkStatus: 'cleared',
  },
  {
    city: 'Hamburg',
    state: 'DE',
    lat: 53.5511,
    lng: 9.9937,
    note: 'Elbe Export Terminal & Atlantic Container Gate',
    checkStatus: 'cleared',
  },
  {
    city: 'Newark',
    state: 'NJ',
    lat: 40.7357,
    lng: -74.1724,
    note: 'Port Newark US Customs Bonded Inspection',
    checkStatus: 'inspection',
  },
  {
    city: 'Chicago',
    state: 'IL',
    lat: 41.8781,
    lng: -87.6298,
    note: 'Midwest Line-Haul Relay & Axle Checkup',
    checkStatus: 'cleared',
  },
  {
    city: 'Des Moines',
    state: 'IA',
    lat: 41.5868,
    lng: -93.625,
    note: 'I-80 Central Plains Security & Fuel Checkpoint',
    checkStatus: 'pending',
  },
  {
    city: 'Omaha',
    state: 'NE',
    lat: 41.2814,
    lng: -95.9367,
    note: '1465 Evans St Receiving Corridor Terminal',
    checkStatus: 'pending',
  },
  {
    city: 'Denver',
    state: 'CO',
    lat: 39.7392,
    lng: -104.9903,
    note: 'Mountain Region Dispatch Relay Hub',
    checkStatus: 'cleared',
  },
  {
    city: 'Dallas',
    state: 'TX',
    lat: 32.7767,
    lng: -96.797,
    note: 'North Texas Distribution & Receiving Dock',
    checkStatus: 'pending',
  },
];

function sanitizeCheckpoints(checkpoints: RouteCheckpoint[]): RouteCheckpoint[] {
  return checkpoints.slice(0, 10).map((cp, idx) => ({
    id: (cp.id || `cp-${idx + 1}`).slice(0, 40),
    city: (cp.city || 'Relay').trim().slice(0, 60),
    state: (cp.state || 'US').trim().slice(0, 20),
    mileMarker: Math.max(0, Math.min(15000, Math.round(Number(cp.mileMarker) || 0))),
    lat: Number.isFinite(Number(cp.lat)) ? Number(cp.lat) : 41.2814,
    lng: Number.isFinite(Number(cp.lng)) ? Number(cp.lng) : -95.9367,
    note: (cp.note || 'Route Checkpoint').trim().slice(0, 160),
    checkStatus: cp.checkStatus || 'pending',
  }));
}

function buildDossierPayload(dossier: PrivateDossier, preview: ShipmentPreview) {
  const normalized = normalizeDossier(dossier);
  return {
    recipientName: normalized.recipientName.trim().slice(0, 100) || 'Consignee',
    destinationStreetAddress:
      normalized.destinationStreetAddress.trim().slice(0, 180) ||
      preview.destinationCityState ||
      'Omaha, NE 68110',
    cargoDescription: normalized.cargoDescription.trim().slice(0, 180) || 'Commercial Freight',
    weightLbs: Math.max(1, Math.min(100000, Math.round(Number(normalized.weightLbs) || 100))),
    sealNumber: normalized.sealNumber.trim().slice(0, 40) || 'DE-KR-1000',
    vehicleUnit: normalized.vehicleUnit.trim().slice(0, 60) || 'Unit KR-418',
    driverAlias: normalized.driverAlias.trim().slice(0, 60) || 'Kessler Operator',
    billOfLadingNumber:
      normalized.billOfLadingNumber.trim().slice(0, 40) || `KR-BOL-${preview.trackingNumber}`,
    deliveryInstructions: (normalized.deliveryInstructions || '').trim().slice(0, 220),
    holdTitle: (normalized.holdTitle || 'No Active Clearance Hold').trim().slice(0, 140),
    clearanceFeeUsd: Math.max(
      0,
      Math.min(100000, Math.round(Number(normalized.clearanceFeeUsd) || 0)),
    ),
    clearancePaid: Boolean(normalized.clearancePaid),
    releaseRequirements: (normalized.releaseRequirements || '').trim().slice(0, 400),
    waitReviewDays: Math.max(
      1,
      Math.min(90, Math.round(Number(normalized.waitReviewDays) || 30)),
    ),
    reshipmentFeeUsd: Math.max(
      0,
      Math.min(100000, Math.round(Number(normalized.reshipmentFeeUsd) || 0)),
    ),
    securityCheckStatus: normalized.securityCheckStatus,
    securityFacility: (normalized.securityFacility || '').trim().slice(0, 120),
    securityCheckNote: (normalized.securityCheckNote || '').trim().slice(0, 300),
    securityOfficerRef: (normalized.securityOfficerRef || '').trim().slice(0, 80),
    lastCheckupLabel: (normalized.lastCheckupLabel || '').trim().slice(0, 60),
    allowWaitReviewOption: Boolean(normalized.allowWaitReviewOption),
  };
}

export function AdminConsole({
  user,
  authReady,
  authBusy,
  authError = null,
  mapsQuotaExceeded = false,
  mapsAuthFailed = false,
  carrierProfile,
  shipments,
  activeBundle,
  customerResponses,
  activePasscodeHash,
  onSelectShipment,
  onUpdateLocalBundle,
  onUpdateLocalCarrierProfile,
  onPreviewCustomerLink,
  onUpdatePasscodeHash,
  onUpdateCustomerResponse,
  onTriggerSignIn,
  onDismissAuthError,
  onLockAdmin,
}: AdminConsoleProps) {
  const isCloudVerified = Boolean(user && user.emailVerified);
  const isGlobalAdmin = Boolean(isCloudVerified && user?.email === ADMIN_EMAIL);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [fleetFilter, setFleetFilter] = useState('');

  const [previewDraft, setPreviewDraft] = useState<ShipmentPreview>(activeBundle.preview);
  const [dossierDraft, setDossierDraft] = useState<PrivateDossier>(
    normalizeDossier(activeBundle.dossier),
  );
  const [carrierDraft, setCarrierDraft] = useState<CarrierProfile>(carrierProfile);

  const isDirtyRef = useRef(false);
  const lastTrackingNumberRef = useRef(activeBundle.preview.trackingNumber);

  const [currentPasscodeInput, setCurrentPasscodeInput] = useState('');
  const [newPasscodeInput, setNewPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [passcodeMessage, setPasscodeMessage] = useState<string | null>(null);
  const [passcodeBusy, setPasscodeBusy] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [autoProgress, setAutoProgress] = useState(false);
  const [showNewForm, setShowNewForm] = useState(false);
  const [showBrandEditor, setShowBrandEditor] = useState(false);
  const [showBolModal, setShowBolModal] = useState(false);

  // New tracking link creator fields
  const [newTrackingCode, setNewTrackingCode] = useState(() => generateTrackingCode('KRS', 'DE'));
  const [newCorridorId, setNewCorridorId] = useState(CORRIDOR_PRESETS[0].id);
  const [newDivisionId, setNewDivisionId] = useState(CARRIER_DIVISION_OPTIONS[0].id);
  const [newRecipient, setNewRecipient] = useState('Evans Corridor Receiving Desk');
  const [newStreetAddress, setNewStreetAddress] = useState(CORRIDOR_PRESETS[0].defaultStreetAddress);
  const [newCargo, setNewCargo] = useState('Industrial Calibration Equipment (2 Crates)');
  const [newServiceLevel, setNewServiceLevel] = useState<ServiceLevel>(
    CORRIDOR_PRESETS[0].serviceLevel,
  );
  const [newWeight, setNewWeight] = useState(640);
  const [newVehicle, setNewVehicle] = useState('Unit KR-418 · Freightliner Cascadia');
  const [newDriver, setNewDriver] = useState('H. Lindqvist · DOT Certified');
  const [newEta, setNewEta] = useState('Dec 20, 2026 · 14:30 CST');
  const [creating, setCreating] = useState(false);

  // Road photo update composer
  const [photoMethod, setPhotoMethod] = useState<'preset' | 'upload' | 'url'>('preset');
  const [photoPresetUrl, setPhotoPresetUrl] = useState(ROAD_PHOTO_LIBRARY[1].imageUrl);
  const [uploadedDataUrl, setUploadedDataUrl] = useState('');
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [updateLocation, setUpdateLocation] = useState('');
  const [updateCaption, setUpdateCaption] = useState('');
  const [updateType, setUpdateType] = useState<RoadUpdateItem['checkpointType']>('highway');

  // Operator response drafts keyed by userId
  const [replyDrafts, setReplyDrafts] = useState<
    Record<string, { status: CustomerResponseRecord['adminStatus']; reply: string }>
  >({});
  const [replyBusyUserId, setReplyBusyUserId] = useState<string | null>(null);

  const previewRef = useRef(previewDraft);
  previewRef.current = previewDraft;
  const dossierRef = useRef(dossierDraft);
  dossierRef.current = dossierDraft;

  // Sync incoming bundle when switching shipments or when idle (not actively typing unsaved edits)
  useEffect(() => {
    const codeChanged = lastTrackingNumberRef.current !== activeBundle.preview.trackingNumber;
    if (codeChanged) {
      lastTrackingNumberRef.current = activeBundle.preview.trackingNumber;
      isDirtyRef.current = false;
      setAutoProgress(false);
      setPreviewDraft(activeBundle.preview);
      setDossierDraft(normalizeDossier(activeBundle.dossier));
      return;
    }

    if (!autoProgress && !isDirtyRef.current) {
      setPreviewDraft(activeBundle.preview);
      setDossierDraft(normalizeDossier(activeBundle.dossier));
    }
  }, [activeBundle, autoProgress]);

  useEffect(() => {
    setCarrierDraft(carrierProfile);
  }, [carrierProfile]);

  useEffect(() => {
    setReplyDrafts((prev) => {
      const next = { ...prev };
      for (const resp of customerResponses) {
        if (!next[resp.userId]) {
          next[resp.userId] = {
            status: resp.adminStatus || 'pending_review',
            reply: resp.adminReply || '',
          };
        }
      }
      return next;
    });
  }, [customerResponses]);

  const showToast = (msg: string) => {
    setSaveMessage(msg);
    window.setTimeout(() => setSaveMessage(null), 2800);
  };

  const updatePreview = (patch: Partial<ShipmentPreview>) => {
    isDirtyRef.current = true;
    setPreviewDraft((prev) => ({ ...prev, ...patch }));
  };

  const updateDossier = (patch: Partial<PrivateDossier>) => {
    isDirtyRef.current = true;
    setDossierDraft((prev) => ({ ...prev, ...patch }));
  };

  const filteredShipments = useMemo(() => {
    const list = isCloudVerified && shipments.length > 0 ? shipments : [activeBundle.preview];
    const term = fleetFilter.trim().toUpperCase();
    if (!term) return list;
    return list.filter(
      (item) =>
        item.trackingNumber.toUpperCase().includes(term) ||
        item.originLabel.toUpperCase().includes(term) ||
        item.destinationCityState.toUpperCase().includes(term),
    );
  }, [isCloudVerified, shipments, activeBundle.preview, fleetFilter]);

  const handleUpdateTerminalPasscode = async () => {
    setPasscodeMessage(null);
    const currentTrimmed = currentPasscodeInput.trim();
    const nextTrimmed = newPasscodeInput.trim();
    const confirmTrimmed = confirmPasscodeInput.trim();

    if (!currentTrimmed || !nextTrimmed) {
      setPasscodeMessage('Enter both your current passcode and a new passcode.');
      return;
    }
    if (nextTrimmed.length < 4 || nextTrimmed.length > 32) {
      setPasscodeMessage('New passcode must be between 4 and 32 characters.');
      return;
    }
    if (nextTrimmed !== confirmTrimmed) {
      setPasscodeMessage('New passcode confirmation does not match.');
      return;
    }

    setPasscodeBusy(true);
    try {
      const currentHash = await hashTerminalPasscode(currentTrimmed);
      if (currentHash !== activePasscodeHash) {
        setPasscodeMessage('Current terminal passcode is incorrect.');
        return;
      }
      const nextHash = await hashTerminalPasscode(nextTrimmed);
      const syncedRemote = await onUpdatePasscodeHash(nextHash);
      setCurrentPasscodeInput('');
      setNewPasscodeInput('');
      setConfirmPasscodeInput('');
      showToast(
        syncedRemote ? 'Terminal passcode updated & synced across devices' : 'Terminal passcode updated locally',
      );
      setPasscodeMessage(
        syncedRemote
          ? 'Updated and synced across your admin devices.'
          : 'Updated on this browser. Sign in with your Admin Google account to sync globally.',
      );
    } finally {
      setPasscodeBusy(false);
    }
  };

  const handleCorridorPresetSelect = (corridorId: string) => {
    setNewCorridorId(corridorId);
    const preset = CORRIDOR_PRESETS.find((c) => c.id === corridorId);
    if (preset) {
      setNewStreetAddress(preset.defaultStreetAddress);
      setNewServiceLevel(preset.serviceLevel);
    }
  };

  const persistAllChanges = async (
    nextPreview: ShipmentPreview,
    nextDossier: PrivateDossier,
    feedbackLabel = 'Changes synced across devices',
  ) => {
    if (!isCloudVerified || !user) {
      onUpdateLocalBundle({
        preview: nextPreview,
        dossier: normalizeDossier(nextDossier),
        roadUpdates: activeBundle.roadUpdates,
      });
      isDirtyRef.current = false;
      showToast(`${feedbackLabel} (sign in with Google to sync devices)`);
      return;
    }

    setSaving(true);
    const code = nextPreview.trackingNumber.trim().toUpperCase();
    const cleanCheckpoints = sanitizeCheckpoints(nextPreview.checkpoints);
    const total = Math.max(1, Math.min(15000, Math.round(Number(nextPreview.totalDistanceMiles) || 1)));
    const covered = Math.max(0, Math.min(total, Math.round(Number(nextPreview.distanceCoveredMiles) || 0)));
    const speed = Math.max(0, Math.min(600, Math.round(Number(nextPreview.speedMph) || 0)));
    const dossierPayload = buildDossierPayload(nextDossier, nextPreview);

    const previewFields = {
      carrierName: nextPreview.carrierName.trim().slice(0, 80) || 'Kessler & Reed Spedition GmbH',
      branchLabel: nextPreview.branchLabel.trim().slice(0, 100) || 'Berlin HQ & US Desk',
      serviceLevel: nextPreview.serviceLevel,
      originLabel: nextPreview.originLabel.trim().slice(0, 80) || 'Berlin, Germany',
      destinationCityState: nextPreview.destinationCityState.trim().slice(0, 80) || 'Omaha, NE 68110',
      totalDistanceMiles: total,
      distanceCoveredMiles: covered,
      speedMph: speed,
      status: nextPreview.status,
      holdCategory: nextPreview.holdCategory || 'none',
      isPaused: Boolean(nextPreview.isPaused),
      pauseReason: (nextPreview.pauseReason || '').trim().slice(0, 160),
      estimatedArrival: nextPreview.estimatedArrival.trim().slice(0, 60) || 'Scheduled',
      currentLocationLabel: nextPreview.currentLocationLabel.trim().slice(0, 120) || 'En route',
      checkpoints: cleanCheckpoints,
    };

    try {
      const shipmentRef = doc(db, 'shipments', code);
      const existingSnap = await getDoc(shipmentRef);

      if (existingSnap.exists()) {
        await updateDoc(shipmentRef, {
          ...previewFields,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(shipmentRef, {
          trackingNumber: code,
          ownerId: user.uid,
          ...previewFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        for (const upd of activeBundle.roadUpdates) {
          await setDoc(doc(db, 'shipments', code, 'roadUpdates', upd.id), {
            shipmentId: code,
            locationLabel: upd.locationLabel.slice(0, 120),
            mileMarker: Math.max(0, Math.min(15000, Math.round(upd.mileMarker || 0))),
            timestampLabel: upd.timestampLabel.slice(0, 60),
            caption: upd.caption.slice(0, 240),
            imageUrl: upd.imageUrl,
            imageSourceType: upd.imageSourceType,
            checkpointType: upd.checkpointType,
            createdAt: serverTimestamp(),
          });
        }
      }

      await setDoc(doc(db, 'shipments', code, 'private', 'dossier'), {
        ...dossierPayload,
        updatedAt: serverTimestamp(),
      });

      onUpdateLocalBundle({
        preview: {
          ...nextPreview,
          trackingNumber: code,
          totalDistanceMiles: total,
          distanceCoveredMiles: covered,
          speedMph: speed,
          checkpoints: cleanCheckpoints,
        },
        dossier: normalizeDossier(nextDossier),
        roadUpdates: activeBundle.roadUpdates,
      });

      isDirtyRef.current = false;
      showToast(feedbackLabel);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `shipments/${code}`);
    } finally {
      setSaving(false);
    }
  };

  // Optional corridor auto-progress loop for operators
  useEffect(() => {
    if (
      !autoProgress ||
      previewDraft.isPaused ||
      previewDraft.status === 'delivered' ||
      previewDraft.status === 'customs_hold'
    ) {
      return;
    }

    const tickInterval = window.setInterval(() => {
      setPreviewDraft((prev) => {
        if (prev.isPaused || prev.distanceCoveredMiles >= prev.totalDistanceMiles) {
          setAutoProgress(false);
          return prev;
        }
        const milesPerSecond = Math.max(4, (prev.speedMph || 65) / 4);
        const nextMiles = Math.min(prev.totalDistanceMiles, prev.distanceCoveredMiles + milesPerSecond);
        const pos = interpolatePosition(prev.checkpoints, nextMiles, prev.totalDistanceMiles);
        const nextStatus: ShipmentStatus =
          nextMiles >= prev.totalDistanceMiles
            ? 'delivered'
            : nextMiles >= prev.totalDistanceMiles * 0.9
              ? 'out_for_delivery'
              : 'in_transit';
        const updated: ShipmentPreview = {
          ...prev,
          distanceCoveredMiles: nextMiles,
          currentLocationLabel: pos.locationLabel,
          status: nextStatus,
        };
        if (!isCloudVerified) {
          onUpdateLocalBundle({
            preview: updated,
            dossier: dossierRef.current,
            roadUpdates: activeBundle.roadUpdates,
          });
        }
        return updated;
      });
    }, 1000);

    const syncInterval = window.setInterval(() => {
      if (isCloudVerified) {
        persistAllChanges(previewRef.current, dossierRef.current, 'Corridor position synced');
      }
    }, 10000);

    return () => {
      window.clearInterval(tickInterval);
      window.clearInterval(syncInterval);
    };
  }, [autoProgress, previewDraft.isPaused, previewDraft.status, isCloudVerified]);

  const handleDistanceChange = (miles: number) => {
    const clamped = Math.max(0, Math.min(previewDraft.totalDistanceMiles, Math.round(miles)));
    const pos = interpolatePosition(
      previewDraft.checkpoints,
      clamped,
      previewDraft.totalDistanceMiles,
    );
    let nextStatus = previewDraft.status;
    if (clamped >= previewDraft.totalDistanceMiles) {
      nextStatus = 'delivered';
    } else if (clamped === 0 && !previewDraft.isPaused) {
      nextStatus = 'dispatched';
    } else if (clamped >= previewDraft.totalDistanceMiles * 0.9 && !previewDraft.isPaused) {
      nextStatus = 'out_for_delivery';
    } else if (!previewDraft.isPaused && previewDraft.status !== 'customs_hold') {
      nextStatus = 'in_transit';
    }

    const updated: ShipmentPreview = {
      ...previewDraft,
      distanceCoveredMiles: clamped,
      currentLocationLabel: pos.locationLabel,
      status: nextStatus,
    };
    isDirtyRef.current = true;
    setPreviewDraft(updated);
    if (!isCloudVerified) {
      onUpdateLocalBundle({
        preview: updated,
        dossier: dossierDraft,
        roadUpdates: activeBundle.roadUpdates,
      });
    }
  };

  const handleJumpToStop = async (cp: RouteCheckpoint) => {
    const clamped = Math.max(0, Math.min(previewDraft.totalDistanceMiles, Math.round(cp.mileMarker)));
    const nextStatus: ShipmentStatus =
      cp.checkStatus === 'hold'
        ? 'customs_hold'
        : clamped >= previewDraft.totalDistanceMiles
          ? 'delivered'
          : clamped === 0
            ? 'dispatched'
            : clamped >= previewDraft.totalDistanceMiles * 0.9
              ? 'out_for_delivery'
              : 'in_transit';

    const updated: ShipmentPreview = {
      ...previewDraft,
      distanceCoveredMiles: clamped,
      currentLocationLabel: `${cp.city}, ${cp.state} · ${cp.note}`,
      status: nextStatus,
      isPaused: cp.checkStatus === 'hold' ? true : previewDraft.isPaused,
    };
    setPreviewDraft(updated);
    await persistAllChanges(updated, dossierDraft, `Unit positioned at ${cp.city}, ${cp.state}`);
  };

  const handleTogglePause = async () => {
    const nextPaused = !previewDraft.isPaused;
    if (nextPaused) {
      setAutoProgress(false);
    }
    const updated: ShipmentPreview = {
      ...previewDraft,
      isPaused: nextPaused,
      status: nextPaused
        ? 'paused'
        : previewDraft.distanceCoveredMiles >= previewDraft.totalDistanceMiles
          ? 'delivered'
          : 'in_transit',
      pauseReason: nextPaused
        ? previewDraft.pauseReason || 'Scheduled Carrier Rest & Customs Seal Inspection'
        : '',
    };
    setPreviewDraft(updated);
    await persistAllChanges(updated, dossierDraft, nextPaused ? 'Transit paused' : 'Transit resumed');
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setUploadedDataUrl(compressed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to process image');
    }
  };

  const handleAddRoadUpdate = async () => {
    const chosenUrl =
      photoMethod === 'upload'
        ? uploadedDataUrl
        : photoMethod === 'url'
          ? customPhotoUrl.trim()
          : photoPresetUrl;

    if (!chosenUrl) {
      showToast('Select or upload a road photo first');
      return;
    }

    const nowLabel = new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    const updateId = `upd-${Date.now()}`;
    const newEntry: RoadUpdateItem = {
      id: updateId,
      shipmentId: previewDraft.trackingNumber,
      locationLabel: (updateLocation.trim() || previewDraft.currentLocationLabel).slice(0, 120),
      mileMarker: Math.round(previewDraft.distanceCoveredMiles),
      timestampLabel: nowLabel,
      caption: (
        updateCaption.trim() ||
        `${dossierDraft.vehicleUnit} cleared Mile ${Math.round(previewDraft.distanceCoveredMiles)} with seal ${dossierDraft.sealNumber} intact.`
      ).slice(0, 240),
      imageUrl: chosenUrl,
      imageSourceType: photoMethod,
      checkpointType: updateType,
    };

    if (!isCloudVerified || !user) {
      onUpdateLocalBundle({
        preview: previewDraft,
        dossier: dossierDraft,
        roadUpdates: [...activeBundle.roadUpdates, newEntry],
      });
      setUpdateLocation('');
      setUpdateCaption('');
      setUploadedDataUrl('');
      setCustomPhotoUrl('');
      showToast('Road photo staged (sign in with Google to sync devices)');
      return;
    }

    setSaving(true);
    try {
      // Ensure parent shipment doc exists in Firestore before creating subcollection doc
      const code = previewDraft.trackingNumber.trim().toUpperCase();
      const parentSnap = await getDoc(doc(db, 'shipments', code));
      if (!parentSnap.exists()) {
        await persistAllChanges(previewDraft, dossierDraft, 'Synced consignment & road photo');
      }

      await setDoc(doc(db, 'shipments', code, 'roadUpdates', updateId), {
        shipmentId: code,
        locationLabel: newEntry.locationLabel,
        mileMarker: newEntry.mileMarker,
        timestampLabel: newEntry.timestampLabel,
        caption: newEntry.caption,
        imageUrl: newEntry.imageUrl,
        imageSourceType: newEntry.imageSourceType,
        checkpointType: newEntry.checkpointType,
        createdAt: serverTimestamp(),
      });
      setUpdateLocation('');
      setUpdateCaption('');
      setUploadedDataUrl('');
      setCustomPhotoUrl('');
      showToast('Road photo published across devices');
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `shipments/${previewDraft.trackingNumber}/roadUpdates/${updateId}`,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRoadUpdate = async (updateId: string) => {
    if (!isCloudVerified) {
      onUpdateLocalBundle({
        preview: previewDraft,
        dossier: dossierDraft,
        roadUpdates: activeBundle.roadUpdates.filter((u) => u.id !== updateId),
      });
      showToast('Road update removed');
      return;
    }

    try {
      await deleteDoc(doc(db, 'shipments', previewDraft.trackingNumber, 'roadUpdates', updateId));
      showToast('Road update removed');
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `shipments/${previewDraft.trackingNumber}/roadUpdates/${updateId}`,
      );
    }
  };

  const handleSaveCarrierProfile = async () => {
    if (!isGlobalAdmin) {
      onUpdateLocalCarrierProfile(carrierDraft);
      showToast('Carrier branding updated on this device (Admin Google login syncs globally)');
      return;
    }

    setSaving(true);
    try {
      await setDoc(doc(db, 'carrierProfiles', 'default'), {
        legalName: carrierDraft.legalName.trim().slice(0, 100),
        shortName: carrierDraft.shortName.trim().slice(0, 50),
        registrationLine: carrierDraft.registrationLine.trim().slice(0, 120),
        berlinHqAddress: carrierDraft.berlinHqAddress.trim().slice(0, 160),
        usBranchSummary: carrierDraft.usBranchSummary.trim().slice(0, 200),
        dispatchPhone: carrierDraft.dispatchPhone.trim().slice(0, 60),
        dispatchEmail: carrierDraft.dispatchEmail.trim().slice(0, 100),
        coverageNote: carrierDraft.coverageNote.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
      });
      showToast('Berlin HQ & US carrier branding synced across all devices');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'carrierProfiles/default');
    } finally {
      setSaving(false);
    }
  };

  const handleAddWaypoint = (template?: Omit<RouteCheckpoint, 'id' | 'mileMarker'>) => {
    if (previewDraft.checkpoints.length >= 10) return;
    isDirtyRef.current = true;
    const last = previewDraft.checkpoints[previewDraft.checkpoints.length - 1];
    const nextMile = (last?.mileMarker || 0) + 250;
    const newCp: RouteCheckpoint = {
      id: `cp-${Date.now()}`,
      city: template ? template.city : 'Relay Hub',
      state: template ? template.state : 'US',
      mileMarker: nextMile,
      lat: template ? template.lat : last ? Number((last.lat + 0.3).toFixed(4)) : 41.2,
      lng: template ? template.lng : last ? Number((last.lng - 2.0).toFixed(4)) : -95.9,
      note: template ? template.note : 'Custom Corridor Checkpoint',
      checkStatus: template?.checkStatus || 'pending',
    };
    const nextCheckpoints = [...previewDraft.checkpoints, newCp];
    setPreviewDraft({
      ...previewDraft,
      checkpoints: nextCheckpoints,
      totalDistanceMiles: Math.max(previewDraft.totalDistanceMiles, nextMile),
    });
  };

  const handleUpdateWaypoint = (
    idx: number,
    patch: Partial<RouteCheckpoint>,
    shouldSort = false,
  ) => {
    isDirtyRef.current = true;
    const updated = previewDraft.checkpoints.map((cp, i) => (i === idx ? { ...cp, ...patch } : cp));
    const finalStops = shouldSort ? [...updated].sort((a, b) => a.mileMarker - b.mileMarker) : updated;
    const maxMile = finalStops.reduce(
      (max, cp) => Math.max(max, Number(cp.mileMarker) || 0),
      1,
    );
    setPreviewDraft({
      ...previewDraft,
      checkpoints: finalStops,
      totalDistanceMiles: Math.max(1, maxMile),
      distanceCoveredMiles: Math.min(previewDraft.distanceCoveredMiles, Math.max(1, maxMile)),
      originLabel: finalStops[0]
        ? `${finalStops[0].city}, ${finalStops[0].state}`
        : previewDraft.originLabel,
      destinationCityState: finalStops[finalStops.length - 1]
        ? `${finalStops[finalStops.length - 1].city}, ${finalStops[finalStops.length - 1].state}`
        : previewDraft.destinationCityState,
    });
  };

  const handleSortWaypoints = () => {
    isDirtyRef.current = true;
    const sorted = [...previewDraft.checkpoints].sort((a, b) => a.mileMarker - b.mileMarker);
    const maxMile = sorted[sorted.length - 1]?.mileMarker || previewDraft.totalDistanceMiles;
    setPreviewDraft({
      ...previewDraft,
      checkpoints: sorted,
      totalDistanceMiles: Math.max(1, maxMile),
      originLabel: sorted[0] ? `${sorted[0].city}, ${sorted[0].state}` : previewDraft.originLabel,
      destinationCityState: sorted[sorted.length - 1]
        ? `${sorted[sorted.length - 1].city}, ${sorted[sorted.length - 1].state}`
        : previewDraft.destinationCityState,
    });
  };

  const handleRemoveWaypoint = (idx: number) => {
    if (previewDraft.checkpoints.length <= 2) return;
    isDirtyRef.current = true;
    const filtered = previewDraft.checkpoints.filter((_, i) => i !== idx);
    const maxMile = filtered.reduce((max, cp) => Math.max(max, Number(cp.mileMarker) || 0), 1);
    setPreviewDraft({
      ...previewDraft,
      checkpoints: filtered,
      totalDistanceMiles: Math.max(1, maxMile),
      distanceCoveredMiles: Math.min(previewDraft.distanceCoveredMiles, Math.max(1, maxMile)),
    });
  };

  const handleCreateShipment = async () => {
    if (!isCloudVerified || !user) {
      showToast('Sign in with Google first to publish new tracking codes across devices');
      return;
    }

    const cleanCode = newTrackingCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (cleanCode.length < 4 || cleanCode.length > 32) {
      showToast('Tracking code must be 4–32 characters (A-Z, 0-9, hyphens)');
      return;
    }

    const preset = CORRIDOR_PRESETS.find((c) => c.id === newCorridorId) || CORRIDOR_PRESETS[0];
    const division =
      CARRIER_DIVISION_OPTIONS.find((d) => d.id === newDivisionId) || CARRIER_DIVISION_OPTIONS[0];
    setCreating(true);

    try {
      const previewDoc: ShipmentPreview = {
        trackingNumber: cleanCode,
        ownerId: user.uid,
        carrierName: division.carrierName,
        branchLabel: division.branchLabel,
        serviceLevel: newServiceLevel,
        originLabel: preset.originLabel,
        destinationCityState: preset.destinationCityState,
        totalDistanceMiles: preset.totalDistanceMiles,
        distanceCoveredMiles: 0,
        speedMph: 64,
        status: 'dispatched',
        holdCategory: 'none',
        isPaused: false,
        pauseReason: '',
        estimatedArrival: newEta.trim().slice(0, 60) || 'Scheduled',
        currentLocationLabel: `${preset.originLabel} · Dispatch Bay`,
        checkpoints: sanitizeCheckpoints(preset.checkpoints),
      };

      await setDoc(doc(db, 'shipments', cleanCode), {
        ...previewDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const initialDossier = normalizeDossier({
        recipientName: newRecipient.trim().slice(0, 100) || 'Consignee',
        destinationStreetAddress:
          newStreetAddress.trim().slice(0, 180) || preset.defaultStreetAddress,
        cargoDescription: newCargo.trim().slice(0, 180) || 'Commercial Freight',
        weightLbs: Math.max(1, Math.min(100000, Math.round(newWeight || 400))),
        sealNumber: `DE-KR-${Math.floor(10000 + Math.random() * 89999)}`,
        vehicleUnit: newVehicle.trim().slice(0, 60) || 'Unit KR-418',
        driverAlias: newDriver.trim().slice(0, 60) || 'Kessler Operator',
        billOfLadingNumber: `KR-BOL-${cleanCode}`,
        deliveryInstructions: 'Signature required upon delivery at receiving bay.',
        holdTitle: 'No Active Clearance Hold',
        clearanceFeeUsd: 0,
        clearancePaid: true,
        releaseRequirements: 'Standard dispatch manifest verified. Cleared for corridor transit.',
        waitReviewDays: 30,
        reshipmentFeeUsd: 320,
        securityCheckStatus: 'verified',
        securityFacility: `${preset.originLabel} Export Security Desk`,
        securityCheckNote:
          'Origin crate seal inspected and manifest logged into transatlantic dispatch queue.',
        securityOfficerRef: 'Inspector M. Weber · EU-4419',
        lastCheckupLabel: new Date().toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        allowWaitReviewOption: true,
      });

      await setDoc(doc(db, 'shipments', cleanCode, 'private', 'dossier'), {
        ...buildDossierPayload(initialDossier, previewDoc),
        updatedAt: serverTimestamp(),
      });

      const updId = `upd-${Date.now()}`;
      await setDoc(doc(db, 'shipments', cleanCode, 'roadUpdates', updId), {
        shipmentId: cleanCode,
        locationLabel: `${preset.originLabel} · Dispatch Terminal`,
        mileMarker: 0,
        timestampLabel: new Date().toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
        caption: `Consignment ${cleanCode} sealed and cleared for departure.`,
        imageUrl: ROAD_PHOTO_LIBRARY[0].imageUrl,
        imageSourceType: 'preset',
        checkpointType: 'hub',
        createdAt: serverTimestamp(),
      });

      setShowNewForm(false);
      setNewTrackingCode(generateTrackingCode('KRS', 'DE'));
      onSelectShipment(cleanCode);
      showToast(`Created & published ${cleanCode}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `shipments/${cleanCode}`);
    } finally {
      setCreating(false);
    }
  };

  const handleLoadShowcaseFleetToCloud = async () => {
    if (!isCloudVerified || !user) return;
    setCreating(true);
    try {
      let firstCode = '';
      for (const bundle of RECENT_ENROUTE_SLIDES) {
        const existingSnap = await getDoc(doc(db, 'shipments', bundle.preview.trackingNumber));
        const targetCode = existingSnap.exists()
          ? bundle.preview.trackingNumber
          : bundle.preview.trackingNumber;

        const cleanCheckpoints = sanitizeCheckpoints(bundle.preview.checkpoints);
        const previewPayload: ShipmentPreview = {
          ...bundle.preview,
          trackingNumber: targetCode,
          ownerId: existingSnap.exists()
            ? (existingSnap.data() as ShipmentPreview).ownerId
            : user.uid,
          checkpoints: cleanCheckpoints,
        };

        if (!firstCode) firstCode = targetCode;

        if (!existingSnap.exists()) {
          await setDoc(doc(db, 'shipments', targetCode), {
            ...previewPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          await setDoc(doc(db, 'shipments', targetCode, 'private', 'dossier'), {
            ...buildDossierPayload(bundle.dossier, previewPayload),
            updatedAt: serverTimestamp(),
          });

          for (const upd of bundle.roadUpdates) {
            await setDoc(doc(db, 'shipments', targetCode, 'roadUpdates', upd.id), {
              shipmentId: targetCode,
              locationLabel: upd.locationLabel.slice(0, 120),
              mileMarker: Math.round(upd.mileMarker),
              timestampLabel: upd.timestampLabel.slice(0, 60),
              caption: upd.caption.slice(0, 240),
              imageUrl: upd.imageUrl,
              imageSourceType: upd.imageSourceType,
              checkpointType: upd.checkpointType,
              createdAt: serverTimestamp(),
            });
          }
        }
      }

      if (firstCode) onSelectShipment(firstCode);
      showToast('Showcase corridors synced to cloud across all devices');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'shipments');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteShipment = async (code: string) => {
    if (!isCloudVerified) return;
    try {
      await deleteDoc(doc(db, 'shipments', code));
      const remaining = shipments.filter((s) => s.trackingNumber !== code);
      if (remaining[0]) {
        onSelectShipment(remaining[0].trackingNumber);
      }
      showToast(`Deleted ${code}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `shipments/${code}`);
    }
  };

  const handleCopyShareUrl = async (code: string) => {
    const url = `${window.location.origin}/?track=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 2200);
    } catch {
      setCopiedCode(null);
    }
  };

  const handleSendCustomerReply = async (resp: CustomerResponseRecord) => {
    const draft = replyDrafts[resp.userId] || {
      status: resp.adminStatus || 'acknowledged',
      reply: resp.adminReply || '',
    };
    setReplyBusyUserId(resp.userId);
    try {
      await onUpdateCustomerResponse(
        previewDraft.trackingNumber,
        resp.userId,
        draft.status,
        draft.reply,
      );
      showToast(`Updated response for ${resp.customerName || resp.userEmail}`);
    } finally {
      setReplyBusyUserId(null);
    }
  };

  const shareUrl = `${window.location.origin}/?track=${encodeURIComponent(previewDraft.trackingNumber)}`;

  return (
    <main className="no-print max-w-[1320px] mx-auto px-6 py-8 space-y-6">
      {/* Top Dispatch Auth & Action Bar */}
      <section className="bg-slate-950 text-white rounded-2xl p-5 md:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight">
              {carrierProfile.shortName} · Operations Control Terminal
            </h1>
            <span
              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${
                isCloudVerified
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
              }`}
            >
              {isCloudVerified ? 'Cross-Device Cloud Sync Active' : 'Sign In Required for Cloud Sync'}
            </span>
          </div>
          <p className="text-xs md:text-sm text-slate-300 mt-1">
            {isCloudVerified
              ? `Signed in as ${user?.email} — create tracking codes, edit stops, log security checkups, and respond to consignees in real time.`
              : 'Terminal unlocked. Sign in with your Google Admin account to save tracking codes, stops, and checkups across all devices.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {saveMessage && (
            <span className="text-xs font-semibold text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 px-3 py-1.5 rounded-lg">
              {saveMessage}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowBrandEditor((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-100 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5" />
            Admin Settings & HQ
          </button>

          {!authReady ? (
            <span className="text-xs text-slate-400">Checking session...</span>
          ) : isCloudVerified ? (
            <>
              <button
                type="button"
                onClick={() => setShowNewForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Tracking Link
              </button>
              <button
                type="button"
                onClick={() => signOutUser()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={authBusy}
              onClick={onTriggerSignIn}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-100 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              {authBusy ? 'Connecting...' : 'Sign In with Google'}
            </button>
          )}
          <button
            type="button"
            onClick={onLockAdmin}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Lock Console
          </button>
        </div>
      </section>

      {/* Admin-Only Google Maps Usage, Quota & Firebase Auth Diagnostics */}
      {(mapsQuotaExceeded || mapsAuthFailed || authError) && (
        <section className="space-y-3">
          {mapsQuotaExceeded && (
            <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Google Maps Platform Quota Limit Reached</p>
                  <p className="text-amber-900 mt-0.5 leading-relaxed">
                    Customer-facing homepage maps automatically fall back to corridor telemetry without displaying this alert. Increase or renew your Google Maps Platform quota to restore 3D satellite tiles and Street View.
                  </p>
                </div>
              </div>
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold bg-amber-900 text-white rounded-lg hover:bg-amber-800 shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Maps Quota Guide
              </a>
            </div>
          )}

          {mapsAuthFailed && (
            <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Google Maps Domain Referrer Check</p>
                  <p className="text-amber-900 mt-0.5 leading-relaxed">
                    Verify that <span className="font-mono font-semibold">{typeof window !== 'undefined' ? window.location.hostname : 'dispatch-automation.vercel.app'}</span> (and <span className="font-mono font-semibold">https://dispatch-automation.vercel.app/*</span>) is permitted in Google Cloud Console → APIs &amp; Services → Credentials → HTTP Referrers.
                  </p>
                </div>
              </div>
            </div>
          )}

          {authError && (
            <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Firebase Authentication Notice ({authError.code})</p>
                  <p className="text-amber-900 mt-0.5 leading-relaxed">{authError.message}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {authError.unauthorizedHost && (
                  <button
                    type="button"
                    onClick={() => handleCopyShareUrl(authError.unauthorizedHost!)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-mono font-semibold bg-white border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer"
                  >
                    {copiedCode === authError.unauthorizedHost ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedCode === authError.unauthorizedHost
                      ? 'Copied Domain'
                      : `Copy ${authError.unauthorizedHost}`}
                  </button>
                )}
                {onDismissAuthError && (
                  <button
                    type="button"
                    onClick={onDismissAuthError}
                    aria-label="Dismiss auth notice"
                    className="p-1.5 text-amber-800 hover:bg-amber-100 rounded-md cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Global Berlin HQ & US Branch Branding + Passcode Customizer */}
      {showBrandEditor && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Customize Carrier Identity, Berlin HQ & Terminal Security
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Branding updates apply globally across all homepage previews, maps, Bills of Lading, and client dashboards.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowBrandEditor(false)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Carrier Legal Name
              </label>
              <input
                type="text"
                maxLength={100}
                value={carrierDraft.legalName}
                onChange={(e) => setCarrierDraft({ ...carrierDraft, legalName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Header Wordmark
              </label>
              <input
                type="text"
                maxLength={50}
                value={carrierDraft.shortName}
                onChange={(e) => setCarrierDraft({ ...carrierDraft, shortName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Registration & Authority Line
              </label>
              <input
                type="text"
                maxLength={120}
                value={carrierDraft.registrationLine}
                onChange={(e) =>
                  setCarrierDraft({ ...carrierDraft, registrationLine: e.target.value })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Berlin Headquarters Address
              </label>
              <input
                type="text"
                maxLength={160}
                value={carrierDraft.berlinHqAddress}
                onChange={(e) =>
                  setCarrierDraft({ ...carrierDraft, berlinHqAddress: e.target.value })
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                US Regional Branches
              </label>
              <input
                type="text"
                maxLength={200}
                value={carrierDraft.usBranchSummary}
                onChange={(e) =>
                  setCarrierDraft({ ...carrierDraft, usBranchSummary: e.target.value })
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Dispatch Phone
              </label>
              <input
                type="text"
                maxLength={60}
                value={carrierDraft.dispatchPhone}
                onChange={(e) => setCarrierDraft({ ...carrierDraft, dispatchPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Dispatch Email
              </label>
              <input
                type="email"
                maxLength={100}
                value={carrierDraft.dispatchEmail}
                onChange={(e) => setCarrierDraft({ ...carrierDraft, dispatchEmail: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cargo Coverage Note
              </label>
              <input
                type="text"
                maxLength={120}
                value={carrierDraft.coverageNote}
                onChange={(e) => setCarrierDraft({ ...carrierDraft, coverageNote: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveCarrierProfile}
              className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Save Carrier Branding
            </button>
          </div>

          <div className="pt-5 border-t border-slate-200 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Admin Terminal Passcode Security
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Change the passcode required after clicking the footer Google logo 10 times.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Current Passcode
                </label>
                <input
                  type="password"
                  autoComplete="off"
                  value={currentPasscodeInput}
                  onChange={(e) => setCurrentPasscodeInput(e.target.value)}
                  placeholder="Current passcode"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  New Passcode (4–32 chars)
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPasscodeInput}
                  onChange={(e) => setNewPasscodeInput(e.target.value)}
                  placeholder="Enter new passcode"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Confirm New Passcode
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPasscodeInput}
                  onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                  placeholder="Confirm new passcode"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-600">{passcodeMessage || ''}</span>
              <button
                type="button"
                disabled={passcodeBusy}
                onClick={handleUpdateTerminalPasscode}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
              >
                {passcodeBusy ? 'Updating...' : 'Update Terminal Passcode'}
              </button>
            </div>
          </div>
          <div className="pt-5 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-slate-700" />
                  Authorized Deployment Domains, Firebase Auth & Maps Status
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  All customer homepage Maps quota and platform alerts are hidden from visitors and routed here.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-600 bg-slate-100 px-2.5 py-1 rounded border border-slate-200">
                Project: {FIREBASE_PROJECT_ID}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Authorized Vercel Origins
                </p>
                {AUTHORIZED_VERCEL_DOMAINS.map((domain) => (
                  <div key={domain} className="flex items-center justify-between gap-2 font-mono text-slate-900">
                    <span className="truncate">{domain}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyShareUrl(domain)}
                      className="text-slate-500 hover:text-slate-900 shrink-0 cursor-pointer"
                      title={`Copy ${domain}`}
                    >
                      {copiedCode === domain ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                ))}
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Google Maps Platform Usage
                </p>
                <p className={`font-semibold ${mapsQuotaExceeded || mapsAuthFailed ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {mapsQuotaExceeded
                    ? 'Quota Limit Reached'
                    : mapsAuthFailed
                      ? 'Domain Referrer Check Needed'
                      : 'Active & Normal'}
                </p>
                <p className="text-slate-500 leading-snug">
                  Usage warnings never display on the public homepage.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Active Hostname
                </p>
                <p className="font-mono font-semibold text-slate-900 truncate">
                  {typeof window !== 'undefined' ? window.location.hostname : 'dispatch-automation.vercel.app'}
                </p>
                <p className="text-slate-500 leading-snug">
                  Ensure both Firebase Authorized Domains and Google Cloud HTTP referrers match.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* New Tracking Link Generator */}
      {showNewForm && isCloudVerified && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Create New Trackable Consignment & Client Link
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Immediately searchable from the homepage and syncs across all customer and operator devices.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unique Tracking Code
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newTrackingCode}
                  onChange={(e) => setNewTrackingCode(e.target.value.toUpperCase())}
                  className="flex-1 px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setNewTrackingCode(generateTrackingCode('KRS', 'DE'))}
                  title="Generate new unique code"
                  className="px-3 py-2 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 text-slate-700" />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Route Corridor Preset
              </label>
              <select
                value={newCorridorId}
                onChange={(e) => handleCorridorPresetSelect(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              >
                {CORRIDOR_PRESETS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Carrier Branch Division
              </label>
              <select
                value={newDivisionId}
                onChange={(e) => setNewDivisionId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              >
                {CARRIER_DIVISION_OPTIONS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.carrierName} — {d.branchLabel}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Consignee / Recipient
              </label>
              <input
                type="text"
                maxLength={100}
                value={newRecipient}
                onChange={(e) => setNewRecipient(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Full Delivery Street Address (Client Dashboard Protected)
              </label>
              <input
                type="text"
                maxLength={180}
                value={newStreetAddress}
                onChange={(e) => setNewStreetAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Service Tier
              </label>
              <select
                value={newServiceLevel}
                onChange={(e) => setNewServiceLevel(e.target.value as ServiceLevel)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              >
                <option value="Priority Transatlantic Express">Priority Transatlantic Express</option>
                <option value="Priority Dedicated">Priority Dedicated</option>
                <option value="Express Line Haul">Express Line Haul</option>
                <option value="Standard Private Freight">Standard Private Freight</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cargo Description
              </label>
              <input
                type="text"
                maxLength={180}
                value={newCargo}
                onChange={(e) => setNewCargo(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Weight (lbs)
              </label>
              <input
                type="number"
                min={1}
                max={100000}
                value={newWeight}
                onChange={(e) => setNewWeight(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Carrier Vehicle Unit
              </label>
              <input
                type="text"
                maxLength={60}
                value={newVehicle}
                onChange={(e) => setNewVehicle(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Driver / Operator
              </label>
              <input
                type="text"
                maxLength={60}
                value={newDriver}
                onChange={(e) => setNewDriver(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Estimated Arrival
              </label>
              <input
                type="text"
                maxLength={60}
                value={newEta}
                onChange={(e) => setNewEta(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={creating}
              onClick={handleCreateShipment}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {creating ? 'Publishing...' : 'Create & Publish Tracking Link'}
            </button>
          </div>
        </section>
      )}

      {/* Split Workspace: Fleet Selector + Tabbed Operations Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="px-5 py-4 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Active Consignments ({isCloudVerified ? shipments.length : 1})
              </h2>
              {isCloudVerified && shipments.length < 3 && (
                <button
                  type="button"
                  disabled={creating}
                  onClick={handleLoadShowcaseFleetToCloud}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                >
                  {creating ? 'Syncing...' : 'Sync Default Fleet'}
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={fleetFilter}
                onChange={(e) => setFleetFilter(e.target.value)}
                placeholder="Filter by code, origin, destination..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-200 max-h-[640px] overflow-y-auto">
            {isCloudVerified && shipments.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <Truck className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  No cloud consignments published yet.
                </p>
                <p className="text-xs text-slate-500">
                  Publish the flagship Berlin → 1465 Evans St Omaha NE route and hold corridors so customers can track them from any device.
                </p>
                <button
                  type="button"
                  disabled={creating}
                  onClick={handleLoadShowcaseFleetToCloud}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  Publish Showcase Fleet to Cloud
                </button>
              </div>
            ) : (
              filteredShipments.map((item) => {
                const isSelected = item.trackingNumber === previewDraft.trackingNumber;
                const pct =
                  item.totalDistanceMiles > 0
                    ? Math.round((item.distanceCoveredMiles / item.totalDistanceMiles) * 100)
                    : 0;
                return (
                  <div
                    key={item.trackingNumber}
                    className={`p-4 flex items-start justify-between gap-3 transition-colors ${
                      isSelected ? 'bg-slate-100/90 ring-1 ring-inset ring-slate-900' : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectShipment(item.trackingNumber)}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold font-mono text-slate-900 truncate">
                          {item.trackingNumber}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-700 shrink-0">
                          {pct}%
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {item.originLabel} → {item.destinationCityState}
                      </p>
                      <div className="mt-2 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-900 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1.5">
                        {item.isPaused ? 'Paused' : item.status.replace(/_/g, ' ')} ·{' '}
                        {Math.round(item.distanceCoveredMiles).toLocaleString()} mi
                      </p>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyShareUrl(item.trackingNumber)}
                        title="Copy tracking link"
                        className="p-1.5 text-slate-400 hover:text-slate-900 rounded cursor-pointer"
                      >
                        {copiedCode === item.trackingNumber ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {isCloudVerified && shipments.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteShipment(item.trackingNumber)}
                          title="Delete shipment"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Controls */}
        <div className="lg:col-span-8 space-y-5">
          {/* Shareable Link & Document Header */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Consignment {previewDraft.trackingNumber} · Client Share URL & Documents
                </h2>
                <p className="text-xs text-slate-500">
                  Share this tracking URL or ID with the consignee for public lookup and Google Client Dashboard access.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBolModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Bill of Lading
                </button>
                <button
                  type="button"
                  onClick={() => onPreviewCustomerLink(previewDraft.trackingNumber)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Preview Public View
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                aria-label="Shareable customer tracking URL"
                className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
              />
              <button
                type="button"
                onClick={() => handleCopyShareUrl(previewDraft.trackingNumber)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedCode === previewDraft.trackingNumber ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied Link
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Tracking Link
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Segmented Workspace Tabs */}
          <div className="bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5 shadow-sm">
            {[
              { id: 'overview' as const, label: 'Telemetry & Map', Icon: Truck },
              {
                id: 'stops' as const,
                label: `Stops (${previewDraft.checkpoints.length})`,
                Icon: Route,
              },
              { id: 'security' as const, label: 'Checkup & Clearance', Icon: ShieldCheck },
              {
                id: 'feed' as const,
                label: `Replies & Photos (${customerResponses.length})`,
                Icon: MessageSquare,
              },
            ].map(({ id, label, Icon }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    selected
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: TELEMETRY, LIVE MAP & DOSSIER */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              <USRouteMap
                checkpoints={previewDraft.checkpoints}
                distanceCoveredMiles={previewDraft.distanceCoveredMiles}
                totalDistanceMiles={previewDraft.totalDistanceMiles}
                status={previewDraft.status}
                isPaused={previewDraft.isPaused}
                speedMph={previewDraft.speedMph}
                estimatedArrival={previewDraft.estimatedArrival}
                vehicleUnit={dossierDraft.vehicleUnit}
                destinationStreetAddress={dossierDraft.destinationStreetAddress}
                trackingNumber={previewDraft.trackingNumber}
                isAdminMode
              />

              <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Corridor Progress, Transit Control & Manifest
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Adjust mileage covered, pause or resume dispatch, and update consignee delivery details.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        previewDraft.isPaused
                          ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                          : 'bg-amber-600 text-white hover:bg-amber-700'
                      }`}
                    >
                      {previewDraft.isPaused ? (
                        <>
                          <PlayCircle className="w-4 h-4" />
                          Resume Travel
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-4 h-4" />
                          Pause Travel
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={previewDraft.isPaused || previewDraft.status === 'delivered'}
                      onClick={() => setAutoProgress((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                        autoProgress
                          ? 'bg-sky-700 text-white border-sky-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      {autoProgress ? 'Stop Auto-Advance' : 'Auto-Advance Route'}
                    </button>
                  </div>
                </div>

                {/* Distance Slider */}
                <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="distance-slider" className="text-xs font-semibold text-slate-700">
                      Distance Covered on Corridor
                    </label>
                    <div className="flex items-center gap-2 font-mono tabular-nums text-sm">
                      <input
                        type="number"
                        min={0}
                        max={previewDraft.totalDistanceMiles}
                        value={Math.round(previewDraft.distanceCoveredMiles)}
                        onChange={(e) => handleDistanceChange(Number(e.target.value))}
                        className="w-24 px-2.5 py-1 text-right bg-white border border-slate-300 rounded-md font-semibold text-slate-900"
                      />
                      <span className="text-slate-500">
                        / {previewDraft.totalDistanceMiles.toLocaleString()} mi
                      </span>
                    </div>
                  </div>

                  <input
                    id="distance-slider"
                    type="range"
                    min={0}
                    max={previewDraft.totalDistanceMiles}
                    value={Math.round(previewDraft.distanceCoveredMiles)}
                    onChange={(e) => handleDistanceChange(Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {[0, 28, 50, 75, 100].map((pctPreset) => {
                      const targetMiles = Math.round(
                        (previewDraft.totalDistanceMiles * pctPreset) / 100,
                      );
                      const isActivePct =
                        previewDraft.totalDistanceMiles > 0 &&
                        Math.round(
                          (previewDraft.distanceCoveredMiles / previewDraft.totalDistanceMiles) *
                            100,
                        ) === pctPreset;
                      return (
                        <button
                          key={pctPreset}
                          type="button"
                          onClick={() => handleDistanceChange(targetMiles)}
                          className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                            isActivePct
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'text-slate-700 bg-white border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {pctPreset}%
                        </button>
                      );
                    })}
                    <span className="h-4 w-px bg-slate-200 mx-1 hidden sm:inline-block" aria-hidden="true" />
                    {[-100, -25, 25, 100, 250].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => handleDistanceChange(previewDraft.distanceCoveredMiles + delta)}
                        className="px-3 py-1.5 text-xs font-mono font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                      >
                        {delta > 0 ? `+${delta}` : delta} mi
                      </button>
                    ))}
                  </div>
                </div>

                {/* Telemetry & Consignee Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Carrier Name
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={previewDraft.carrierName}
                      onChange={(e) => updatePreview({ carrierName: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Branch / Corridor Desk
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={previewDraft.branchLabel}
                      onChange={(e) => updatePreview({ branchLabel: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Dispatch Status
                    </label>
                    <select
                      value={previewDraft.status}
                      onChange={(e) =>
                        updatePreview({
                          status: e.target.value as ShipmentStatus,
                          isPaused: e.target.value === 'paused' ? true : previewDraft.isPaused,
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="dispatched">Dispatched</option>
                      <option value="in_transit">In Transit</option>
                      <option value="paused">Paused</option>
                      <option value="customs_hold">Security / Clearance Hold</option>
                      <option value="out_for_delivery">Out for Delivery</option>
                      <option value="delivered">Delivered</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Speed (mph)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      value={previewDraft.speedMph}
                      onChange={(e) => updatePreview({ speedMph: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Estimated Arrival
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={previewDraft.estimatedArrival}
                      onChange={(e) => updatePreview({ estimatedArrival: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Current Position Label
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={previewDraft.currentLocationLabel}
                      onChange={(e) => updatePreview({ currentLocationLabel: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Consignee / Recipient
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={dossierDraft.recipientName}
                      onChange={(e) => updateDossier({ recipientName: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Full Delivery Street Address (Client Dashboard)
                    </label>
                    <input
                      type="text"
                      maxLength={180}
                      value={dossierDraft.destinationStreetAddress}
                      onChange={(e) =>
                        updateDossier({ destinationStreetAddress: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Cargo Manifest Description
                    </label>
                    <input
                      type="text"
                      maxLength={180}
                      value={dossierDraft.cargoDescription}
                      onChange={(e) => updateDossier({ cargoDescription: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Gross Weight (lbs)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={dossierDraft.weightLbs}
                      onChange={(e) => updateDossier({ weightLbs: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Customs Seal #
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={dossierDraft.sealNumber}
                      onChange={(e) => updateDossier({ sealNumber: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Assigned Carrier Unit
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={dossierDraft.vehicleUnit}
                      onChange={(e) => updateDossier({ vehicleUnit: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Operator / Driver
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={dossierDraft.driverAlias}
                      onChange={(e) => updateDossier({ driverAlias: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bill of Lading #
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={dossierDraft.billOfLadingNumber}
                      onChange={(e) => updateDossier({ billOfLadingNumber: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Pause / Corridor Advisory Notice
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={previewDraft.pauseReason}
                      placeholder="Optional notice displayed on public preview & client dashboard when paused or held"
                      onChange={(e) => updatePreview({ pauseReason: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      persistAllChanges(previewDraft, dossierDraft, 'Telemetry & manifest synced')
                    }
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? 'Syncing...' : 'Save Telemetry & Manifest'}
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: STOPS & ROUTE CHECKPOINTS */}
          {activeTab === 'stops' && (
            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-sky-700" />
                    Corridor Stops & Security Checkpoints ({previewDraft.checkpoints.length}/10)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Add customs facilities, relay yards, or road check stations. Set each stop’s check status or jump the vehicle directly to a stop.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSortWaypoints}
                    className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    Sort by Mile
                  </button>
                  <button
                    type="button"
                    disabled={previewDraft.checkpoints.length >= 10}
                    onClick={() => handleAddWaypoint()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Custom Stop
                  </button>
                </div>
              </div>

              {/* Quick Hub Insert Strip */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Quick-Add Standard Hub Stop
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {HUB_QUICK_STOPS.map((hub) => (
                    <button
                      key={`${hub.city}-${hub.state}`}
                      type="button"
                      disabled={previewDraft.checkpoints.length >= 10}
                      onClick={() => handleAddWaypoint(hub)}
                      className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded-md hover:border-slate-900 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      + {hub.city}, {hub.state}
                    </button>
                  ))}
                </div>
              </div>

              {/* Spacious Stop Cards */}
              <div className="space-y-3">
                {previewDraft.checkpoints.map((cp, idx) => (
                  <div
                    key={cp.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-md bg-slate-900 text-white text-xs font-bold flex items-center justify-center font-mono">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold text-slate-900">
                          {cp.city || 'Stop'}, {cp.state || '--'} · Mile {cp.mileMarker.toLocaleString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleJumpToStop(cp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-sky-800 bg-sky-50 border border-sky-200 rounded-md hover:bg-sky-100 cursor-pointer"
                        >
                          <Navigation className="w-3 h-3" />
                          Jump Unit Here
                        </button>
                        <button
                          type="button"
                          disabled={previewDraft.checkpoints.length <= 2}
                          onClick={() => handleRemoveWaypoint(idx)}
                          title="Remove stop"
                          className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                      <div className="col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          City / Facility
                        </label>
                        <input
                          type="text"
                          value={cp.city}
                          onChange={(e) => handleUpdateWaypoint(idx, { city: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          State / Country
                        </label>
                        <input
                          type="text"
                          value={cp.state}
                          onChange={(e) => handleUpdateWaypoint(idx, { state: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Mile Marker
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={15000}
                          value={cp.mileMarker}
                          onChange={(e) =>
                            handleUpdateWaypoint(idx, { mileMarker: Number(e.target.value) })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Latitude
                        </label>
                        <input
                          type="number"
                          step="0.0001"
                          value={cp.lat}
                          onChange={(e) =>
                            handleUpdateWaypoint(idx, { lat: Number(e.target.value) })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Longitude
                        </label>
                        <input
                          type="number"
                          step="0.0001"
                          value={cp.lng}
                          onChange={(e) =>
                            handleUpdateWaypoint(idx, { lng: Number(e.target.value) })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Stop Check Status
                        </label>
                        <select
                          value={cp.checkStatus || 'pending'}
                          onChange={(e) =>
                            handleUpdateWaypoint(idx, {
                              checkStatus: e.target.value as CheckpointCheckStatus,
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          <option value="cleared">Cleared</option>
                          <option value="inspection">Inspection Required</option>
                          <option value="hold">Security / Road Hold</option>
                          <option value="pending">Pending Arrival</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Checkpoint Note
                        </label>
                        <input
                          type="text"
                          value={cp.note}
                          onChange={(e) => handleUpdateWaypoint(idx, { note: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    const sorted = [...previewDraft.checkpoints].sort(
                      (a, b) => a.mileMarker - b.mileMarker,
                    );
                    const nextPreview = {
                      ...previewDraft,
                      checkpoints: sorted,
                    };
                    setPreviewDraft(nextPreview);
                    persistAllChanges(nextPreview, dossierDraft, 'Corridor stops saved & synced');
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving Stops...' : 'Save Corridor Stops'}
                </button>
              </div>
            </section>
          )}

          {/* TAB 3: SECURITY CHECKUP & CLEARANCE OPTIONS */}
          {activeTab === 'security' && (
            <div className="space-y-5">
              {/* Security Checkup Card */}
              <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-700" />
                      Security Checkup & Seal Verification Log
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Update inspection station readings, seal audit notes, and verifying inspector references shown on the client dashboard.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateDossier({
                        lastCheckupLabel: new Date().toLocaleString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Stamp Current Time
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Security Checkup Status
                    </label>
                    <select
                      value={dossierDraft.securityCheckStatus}
                      onChange={(e) =>
                        updateDossier({
                          securityCheckStatus: e.target.value as SecurityCheckStatus,
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="verified">Seal & Manifest Verified</option>
                      <option value="cleared">Cleared for Corridor Release</option>
                      <option value="inspection_required">Secondary Inspection Required</option>
                      <option value="hold_active">Security Hold Active</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Last Checkup Timestamp
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={dossierDraft.lastCheckupLabel}
                      onChange={(e) => updateDossier({ lastCheckupLabel: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Inspection Facility / Customs Gate
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={dossierDraft.securityFacility}
                      onChange={(e) => updateDossier({ securityFacility: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Inspecting Officer / Badge Ref
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={dossierDraft.securityOfficerRef}
                      onChange={(e) => updateDossier({ securityOfficerRef: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Security Checkup Findings & Notes
                    </label>
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={dossierDraft.securityCheckNote}
                      onChange={(e) => updateDossier({ securityCheckNote: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </section>

              {/* Clearance Hold, Fees & Options */}
              <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-600" />
                      Dispatch Holds, Road Clearance Fees & Release Options
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Configure clearance pricing, required documents, and optional review-period re-dispatch terms visible to signed-in consignees.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      const resumedPreview: ShipmentPreview = {
                        ...previewDraft,
                        holdCategory: 'none',
                        isPaused: false,
                        pauseReason: '',
                        status:
                          previewDraft.distanceCoveredMiles >= previewDraft.totalDistanceMiles
                            ? 'delivered'
                            : 'in_transit',
                      };
                      const resumedDossier: PrivateDossier = {
                        ...dossierDraft,
                        clearancePaid: true,
                        securityCheckStatus: 'cleared',
                        holdTitle: 'Clearance Verified & Transit Resumed',
                      };
                      setPreviewDraft(resumedPreview);
                      setDossierDraft(resumedDossier);
                      await persistAllChanges(
                        resumedPreview,
                        resumedDossier,
                        'Clearance verified and transit resumed',
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Mark Clearance Paid & Resume
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Hold / Stop Category
                    </label>
                    <select
                      value={previewDraft.holdCategory || 'none'}
                      onChange={(e) => {
                        const nextCat = e.target.value as HoldCategory;
                        const isHold = nextCat !== 'none';
                        updatePreview({
                          holdCategory: nextCat,
                          isPaused: isHold ? true : previewDraft.isPaused,
                          status: isHold
                            ? 'customs_hold'
                            : previewDraft.status === 'customs_hold'
                              ? 'in_transit'
                              : previewDraft.status,
                        });
                      }}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="none">No Hold — Clear to Proceed</option>
                      <option value="security_hold">Security Inspection Hold</option>
                      <option value="road_block">Interstate Road Block Hold</option>
                      <option value="customs_clearance">Customs Clearance Hold</option>
                      <option value="review_pending">Company Review Pending</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Hold / Release Headline
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={dossierDraft.holdTitle}
                      onChange={(e) => updateDossier({ holdTitle: e.target.value })}
                      placeholder="e.g. Security & Interstate Road Clearance Hold"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Road Clearance Fee (USD)
                    </label>
                    <div className="relative">
                      <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        value={dossierDraft.clearanceFeeUsd}
                        onChange={(e) =>
                          updateDossier({ clearanceFeeUsd: Number(e.target.value) })
                        }
                        className="w-full pl-8 pr-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Company Review Period (Days)
                    </label>
                    <div className="relative">
                      <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={dossierDraft.waitReviewDays}
                        onChange={(e) =>
                          updateDossier({ waitReviewDays: Number(e.target.value) })
                        }
                        className="w-full pl-8 pr-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Re-Dispatch Rate After Review (USD)
                    </label>
                    <div className="relative">
                      <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        value={dossierDraft.reshipmentFeeUsd}
                        onChange={(e) =>
                          updateDossier({ reshipmentFeeUsd: Number(e.target.value) })
                        }
                        className="w-full pl-8 pr-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Release Requirements & Clearance Instructions
                    </label>
                    <textarea
                      rows={3}
                      maxLength={400}
                      value={dossierDraft.releaseRequirements}
                      onChange={(e) => updateDossier({ releaseRequirements: e.target.value })}
                      placeholder="List required documents, clearance amount, or review instructions..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-200">
                  <div className="flex flex-wrap items-center gap-5">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dossierDraft.clearancePaid}
                        onChange={(e) => updateDossier({ clearancePaid: e.target.checked })}
                        className="rounded border-slate-300 text-slate-900"
                      />
                      Clearance Fee Verified / Paid
                    </label>

                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dossierDraft.allowWaitReviewOption}
                        onChange={(e) =>
                          updateDossier({ allowWaitReviewOption: e.target.checked })
                        }
                        className="rounded border-slate-300 text-slate-900"
                      />
                      Enable {dossierDraft.waitReviewDays}-Day Review & Re-Dispatch Option
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      persistAllChanges(
                        previewDraft,
                        dossierDraft,
                        'Security checkup & clearance options synced',
                      )
                    }
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Security & Clearance
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: CONSIGNEE INTERACTIONS & ROAD PHOTO UPDATES */}
          {activeTab === 'feed' && (
            <div className="space-y-5">
              {/* Customer Interactions & Operator Replies */}
              <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm">
                <div className="border-b border-slate-200 pb-4">
                  <h2 className="text-base font-bold text-slate-900">
                    Consignee Interactions & Operator Responses ({customerResponses.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Review customer clearance confirmations, review requests, and delivery acknowledgements, and post live replies synced to their dashboard.
                  </p>
                </div>

                {customerResponses.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4 text-center">
                    No client responses submitted for {previewDraft.trackingNumber} yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {customerResponses.map((resp) => {
                      const draft = replyDrafts[resp.userId] || {
                        status: resp.adminStatus || 'pending_review',
                        reply: resp.adminReply || '',
                      };
                      const decisionLabel =
                        resp.decision === 'pay_clearance'
                          ? 'Requested Immediate Clearance Settlement'
                          : resp.decision === 'wait_30_days'
                            ? `Selected ${dossierDraft.waitReviewDays}-Day Review & Re-Dispatch`
                            : 'Acknowledged Security Checkup & Schedule';
                      return (
                        <div
                          key={resp.userId}
                          className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-slate-900">
                                {resp.customerName || 'Consignee'}{' '}
                                <span className="text-xs font-normal text-slate-500">
                                  ({resp.userEmail || resp.userId})
                                </span>
                              </p>
                              <p className="text-xs font-semibold text-sky-700 mt-0.5">
                                {decisionLabel}
                              </p>
                              {resp.note && (
                                <p className="text-xs text-slate-700 mt-1 bg-white px-2.5 py-1.5 rounded border border-slate-200">
                                  Client Note: “{resp.note}”
                                </p>
                              )}
                            </div>
                            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700 uppercase">
                              {resp.adminStatus.replace(/_/g, ' ')}
                            </span>
                          </div>

                          {isCloudVerified && (
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-200">
                              <select
                                value={draft.status}
                                onChange={(e) =>
                                  setReplyDrafts((prev) => ({
                                    ...prev,
                                    [resp.userId]: {
                                      ...draft,
                                      status: e.target.value as CustomerResponseRecord['adminStatus'],
                                    },
                                  }))
                                }
                                className="sm:col-span-4 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                              >
                                <option value="pending_review">Pending Review</option>
                                <option value="acknowledged">Acknowledged</option>
                                <option value="clearance_confirmed">Clearance Confirmed</option>
                                <option value="review_scheduled">Review Scheduled</option>
                              </select>
                              <input
                                type="text"
                                maxLength={240}
                                value={draft.reply}
                                onChange={(e) =>
                                  setReplyDrafts((prev) => ({
                                    ...prev,
                                    [resp.userId]: {
                                      ...draft,
                                      reply: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="Write reply to consignee dashboard..."
                                className="sm:col-span-5 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                              />
                              <button
                                type="button"
                                disabled={replyBusyUserId === resp.userId}
                                onClick={() => handleSendCustomerReply(resp)}
                                className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                                {replyBusyUserId === resp.userId ? 'Sending...' : 'Update & Reply'}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Road Update Photo Publisher */}
              <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Publish Checkpoint Road Photo Update
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Attach an inspection or location photograph at Mile{' '}
                      {Math.round(previewDraft.distanceCoveredMiles).toLocaleString()}.
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(['preset', 'upload', 'url'] as const).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setPhotoMethod(method)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          photoMethod === method
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {method === 'preset'
                          ? 'Fleet Presets'
                          : method === 'upload'
                            ? 'Upload Photo'
                            : 'Image URL'}
                      </button>
                    ))}
                  </div>
                </div>

                {photoMethod === 'preset' && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {ROAD_PHOTO_LIBRARY.map((asset) => {
                      const selected = photoPresetUrl === asset.imageUrl;
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => {
                            setPhotoPresetUrl(asset.imageUrl);
                            setUpdateType(asset.checkpointType);
                          }}
                          className={`text-left rounded-lg overflow-hidden border transition-all cursor-pointer ${
                            selected
                              ? 'border-slate-900 ring-2 ring-slate-900'
                              : 'border-slate-200 hover:border-slate-400'
                          }`}
                        >
                          <div className="aspect-video bg-slate-100">
                            <SafeImage
                              src={asset.imageUrl}
                              alt={asset.label}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <p className="p-2 text-[11px] font-medium text-slate-700 leading-tight">
                            {asset.label}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                {photoMethod === 'upload' && (
                  <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-900">
                        Upload Road Photo from Device
                      </p>
                      <p className="text-xs text-slate-500">
                        Automatically optimized for fast client dashboard loading.
                      </p>
                      {uploadError && <p className="text-xs text-red-600">{uploadError}</p>}
                    </div>
                    <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      Choose Image
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileUpload}
                        className="sr-only"
                      />
                    </label>
                    {uploadedDataUrl && (
                      <div className="w-28 aspect-video rounded-lg overflow-hidden border border-slate-300 shrink-0">
                        <SafeImage
                          src={uploadedDataUrl}
                          alt="Uploaded road preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                  </div>
                )}

                {photoMethod === 'url' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      External Road Photo URL
                    </label>
                    <input
                      type="url"
                      value={customPhotoUrl}
                      placeholder="https://..."
                      onChange={(e) => setCustomPhotoUrl(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Checkpoint Stage
                    </label>
                    <select
                      value={updateType}
                      onChange={(e) =>
                        setUpdateType(e.target.value as RoadUpdateItem['checkpointType'])
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="hub">Origin / Relay Hub</option>
                      <option value="highway">Line-Haul Transit</option>
                      <option value="inspection">Security / Customs Checkup</option>
                      <option value="approach">Destination Approach</option>
                      <option value="handoff">Receiving Dock Handoff</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Location Label
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={updateLocation}
                      placeholder={previewDraft.currentLocationLabel}
                      onChange={(e) => setUpdateLocation(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Checkpoint Note
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={updateCaption}
                      placeholder="e.g. Cleared Omaha relay hub; seal intact."
                      onChange={(e) => setUpdateCaption(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleAddRoadUpdate}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4" />
                    Publish Road Photo
                  </button>
                </div>

                {activeBundle.roadUpdates.length > 0 && (
                  <div className="pt-4 border-t border-slate-200 space-y-2.5">
                    <h3 className="text-xs font-semibold text-slate-600">
                      Published Checkpoint Updates ({activeBundle.roadUpdates.length})
                    </h3>
                    {[...activeBundle.roadUpdates]
                      .sort((a, b) => b.mileMarker - a.mileMarker)
                      .map((upd) => (
                        <div
                          key={upd.id}
                          className="flex items-center justify-between gap-4 p-3 border border-slate-200 rounded-lg bg-slate-50"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-16 h-10 rounded overflow-hidden shrink-0 bg-slate-200">
                              <SafeImage
                                src={upd.imageUrl}
                                alt={upd.locationLabel}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {upd.locationLabel}
                              </p>
                              <p className="text-xs text-slate-600 truncate">
                                Mile {upd.mileMarker.toLocaleString()} · {upd.timestampLabel} —{' '}
                                {upd.caption}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteRoadUpdate(upd.id)}
                            title="Remove update"
                            className="p-1.5 text-slate-400 hover:text-red-600 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      {showBolModal && (
        <BillOfLadingModal
          bundle={{
            preview: previewDraft,
            dossier: dossierDraft,
            roadUpdates: activeBundle.roadUpdates,
          }}
          carrierProfile={carrierProfile}
          onClose={() => setShowBolModal(false)}
        />
      )}
    </main>
  );
}
