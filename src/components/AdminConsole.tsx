import { useEffect, useRef, useState, type ChangeEvent } from 'react';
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
  Building2,
  Check,
  Clock,
  Copy,
  DollarSign,
  ExternalLink,
  FileText,
  ImagePlus,
  LogIn,
  LogOut,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import {
  CARRIER_DIVISION_OPTIONS,
  CORRIDOR_PRESETS,
  RECENT_ENROUTE_SLIDES,
  ROAD_PHOTO_LIBRARY,
  compressImageFile,
  generateTrackingCode,
  interpolatePosition,
} from '../data/presets';
import {
  ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from '../firebase';
import type {
  CarrierProfile,
  CustomerResponseRecord,
  FullShipmentBundle,
  HoldCategory,
  PrivateDossier,
  RoadUpdateItem,
  RouteCheckpoint,
  ServiceLevel,
  ShipmentPreview,
  ShipmentStatus,
} from '../types/shipment';
import { BillOfLadingModal } from './BillOfLadingModal';
import { SafeImage } from './SafeImage';
import { USRouteMap } from './USRouteMap';
import { hashTerminalPasscode } from '../utils/adminPasscode';

interface AdminConsoleProps {
  user: User | null;
  authReady: boolean;
  carrierProfile: CarrierProfile;
  shipments: ShipmentPreview[];
  activeBundle: FullShipmentBundle;
  customerResponses: CustomerResponseRecord[];
  isDemoMode: boolean;
  activePasscodeHash: string;
  onSelectShipment: (trackingNumber: string) => void;
  onUpdateDemoBundle: (updated: FullShipmentBundle) => void;
  onUpdateDemoCarrierProfile: (updated: CarrierProfile) => void;
  onPreviewCustomerLink: (trackingNumber: string) => void;
  onUpdatePasscodeHash: (nextHash: string) => Promise<boolean>;
  onLockAdmin: () => void;
}

export function AdminConsole({
  user,
  authReady,
  carrierProfile,
  shipments,
  activeBundle,
  customerResponses,
  isDemoMode,
  activePasscodeHash,
  onSelectShipment,
  onUpdateDemoBundle,
  onUpdateDemoCarrierProfile,
  onPreviewCustomerLink,
  onUpdatePasscodeHash,
  onLockAdmin,
}: AdminConsoleProps) {
  const [previewDraft, setPreviewDraft] = useState<ShipmentPreview>(activeBundle.preview);
  const [dossierDraft, setDossierDraft] = useState<PrivateDossier>(activeBundle.dossier);
  const [carrierDraft, setCarrierDraft] = useState<CarrierProfile>(carrierProfile);

  const [currentPasscodeInput, setCurrentPasscodeInput] = useState('');
  const [newPasscodeInput, setNewPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [passcodeMessage, setPasscodeMessage] = useState<string | null>(null);
  const [passcodeBusy, setPasscodeBusy] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [autoDrive, setAutoDrive] = useState(false);
  const [showNewForm, setShowNewForm] = useState(false);
  const [showBrandEditor, setShowBrandEditor] = useState(false);
  const [showWaypointsEditor, setShowWaypointsEditor] = useState(false);
  const [showBolModal, setShowBolModal] = useState(false);

  // New shipment creator fields
  const [newTrackingCode, setNewTrackingCode] = useState(() => generateTrackingCode('KRS', 'US'));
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

  const previewRef = useRef(previewDraft);
  previewRef.current = previewDraft;
  const dossierRef = useRef(dossierDraft);
  dossierRef.current = dossierDraft;

  useEffect(() => {
    setPreviewDraft(activeBundle.preview);
    setDossierDraft(activeBundle.dossier);
    setAutoDrive(false);
  }, [activeBundle.preview.trackingNumber]);

  useEffect(() => {
    if (!autoDrive) {
      setPreviewDraft(activeBundle.preview);
      setDossierDraft(activeBundle.dossier);
    }
  }, [activeBundle, autoDrive]);

  useEffect(() => {
    setCarrierDraft(carrierProfile);
  }, [carrierProfile]);

  const showToast = (msg: string) => {
    setSaveMessage(msg);
    setTimeout(() => setSaveMessage(null), 2500);
  };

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
        syncedRemote
          ? 'Terminal passcode updated & synced to cloud'
          : 'Terminal passcode updated locally',
      );
      setPasscodeMessage(
        syncedRemote
          ? 'Updated and synced across your admin devices.'
          : 'Updated for this browser. Sign in with your Admin Google account to sync globally.',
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
    feedbackLabel = 'Changes saved',
  ) => {
    if (!user || isDemoMode) {
      onUpdateDemoBundle({
        preview: nextPreview,
        dossier: nextDossier,
        roadUpdates: activeBundle.roadUpdates,
      });
      showToast(`${feedbackLabel} (local preview)`);
      return;
    }

    setSaving(true);
    const code = nextPreview.trackingNumber;
    const total = Math.max(1, Math.min(15000, Math.round(nextPreview.totalDistanceMiles)));
    const covered = Math.max(0, Math.min(total, Math.round(nextPreview.distanceCoveredMiles)));
    const speed = Math.max(0, Math.min(600, Math.round(nextPreview.speedMph)));

    try {
      await updateDoc(doc(db, 'shipments', code), {
        carrierName: nextPreview.carrierName.trim().slice(0, 80) || 'Kessler & Reed Spedition GmbH',
        branchLabel: nextPreview.branchLabel.trim().slice(0, 100) || 'Berlin HQ & US Desk',
        serviceLevel: nextPreview.serviceLevel,
        originLabel: nextPreview.originLabel.trim().slice(0, 80),
        destinationCityState: nextPreview.destinationCityState.trim().slice(0, 80),
        totalDistanceMiles: total,
        distanceCoveredMiles: covered,
        speedMph: speed,
        status: nextPreview.status,
        holdCategory: nextPreview.holdCategory || 'none',
        isPaused: Boolean(nextPreview.isPaused),
        pauseReason: (nextPreview.pauseReason || '').trim().slice(0, 160),
        estimatedArrival: nextPreview.estimatedArrival.trim().slice(0, 60) || 'Scheduled',
        currentLocationLabel: nextPreview.currentLocationLabel.trim().slice(0, 120) || 'En route',
        checkpoints: nextPreview.checkpoints.slice(0, 10),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'shipments', code, 'private', 'dossier'), {
        recipientName: nextDossier.recipientName.trim().slice(0, 100) || 'Consignee',
        destinationStreetAddress:
          nextDossier.destinationStreetAddress.trim().slice(0, 180) || nextPreview.destinationCityState,
        cargoDescription: nextDossier.cargoDescription.trim().slice(0, 180) || 'Freight Parcel',
        weightLbs: Math.max(1, Math.min(100000, Math.round(nextDossier.weightLbs || 100))),
        sealNumber: nextDossier.sealNumber.trim().slice(0, 40) || 'DE-KR-1000',
        vehicleUnit: nextDossier.vehicleUnit.trim().slice(0, 60) || 'Unit KR-400',
        driverAlias: nextDossier.driverAlias.trim().slice(0, 60) || 'Kessler Operator',
        billOfLadingNumber: nextDossier.billOfLadingNumber.trim().slice(0, 40) || `BOL-${code}`,
        deliveryInstructions: (nextDossier.deliveryInstructions || '').trim().slice(0, 220),
        holdTitle: (nextDossier.holdTitle || 'No Active Clearance Hold').trim().slice(0, 140),
        clearanceFeeUsd: Math.max(0, Math.min(100000, Math.round(nextDossier.clearanceFeeUsd || 0))),
        clearancePaid: Boolean(nextDossier.clearancePaid),
        releaseRequirements: (nextDossier.releaseRequirements || '').trim().slice(0, 400),
        waitReviewDays: Math.max(1, Math.min(90, Math.round(nextDossier.waitReviewDays || 30))),
        reshipmentFeeUsd: Math.max(0, Math.min(100000, Math.round(nextDossier.reshipmentFeeUsd || 0))),
        updatedAt: serverTimestamp(),
      });

      showToast(feedbackLabel);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `shipments/${code}`);
    } finally {
      setSaving(false);
    }
  };

  // Smooth auto-drive simulation loop
  useEffect(() => {
    if (
      !autoDrive ||
      previewDraft.isPaused ||
      previewDraft.status === 'delivered' ||
      previewDraft.status === 'customs_hold'
    ) {
      return;
    }

    const tickInterval = window.setInterval(() => {
      setPreviewDraft((prev) => {
        if (prev.isPaused || prev.distanceCoveredMiles >= prev.totalDistanceMiles) {
          setAutoDrive(false);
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
        if (isDemoMode || !user) {
          onUpdateDemoBundle({
            preview: updated,
            dossier: dossierRef.current,
            roadUpdates: activeBundle.roadUpdates,
          });
        }
        return updated;
      });
    }, 1000);

    const syncInterval = window.setInterval(() => {
      if (user && !isDemoMode) {
        persistAllChanges(previewRef.current, dossierRef.current, 'Simulation checkpoint synced');
      }
    }, 12000);

    return () => {
      window.clearInterval(tickInterval);
      window.clearInterval(syncInterval);
    };
  }, [autoDrive, previewDraft.isPaused, previewDraft.status, user, isDemoMode]);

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
    setPreviewDraft(updated);
    if (!user || isDemoMode) {
      onUpdateDemoBundle({
        preview: updated,
        dossier: dossierDraft,
        roadUpdates: activeBundle.roadUpdates,
      });
    }
  };

  const handleTogglePause = async () => {
    const nextPaused = !previewDraft.isPaused;
    if (nextPaused) {
      setAutoDrive(false);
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
        ? previewDraft.pauseReason || 'Scheduled Carrier Rest & Customs Seal Check'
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

    if (!user || isDemoMode) {
      onUpdateDemoBundle({
        preview: previewDraft,
        dossier: dossierDraft,
        roadUpdates: [...activeBundle.roadUpdates, newEntry],
      });
      setUpdateLocation('');
      setUpdateCaption('');
      setUploadedDataUrl('');
      setCustomPhotoUrl('');
      showToast('Road photo added (local preview)');
      return;
    }

    setSaving(true);
    try {
      await setDoc(doc(db, 'shipments', previewDraft.trackingNumber, 'roadUpdates', updateId), {
        shipmentId: newEntry.shipmentId,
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
      showToast('Road photo published');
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
    if (!user || isDemoMode) {
      onUpdateDemoBundle({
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
    if (!user || user.email !== ADMIN_EMAIL) {
      onUpdateDemoCarrierProfile(carrierDraft);
      showToast('Carrier branding updated (local preview)');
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
      showToast('Berlin HQ & US carrier branding saved');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'carrierProfiles/default');
    } finally {
      setSaving(false);
    }
  };

  const handleAddWaypoint = () => {
    if (previewDraft.checkpoints.length >= 10) return;
    const last = previewDraft.checkpoints[previewDraft.checkpoints.length - 1];
    const nextMile = (last?.mileMarker || 0) + 250;
    const newCp: RouteCheckpoint = {
      id: `cp-${Date.now()}`,
      city: 'Relay Hub',
      state: 'US',
      mileMarker: nextMile,
      lat: last ? Number((last.lat + 0.3).toFixed(4)) : 41.2,
      lng: last ? Number((last.lng - 2.0).toFixed(4)) : -95.9,
      note: 'Custom Corridor Checkpoint',
    };
    const nextCheckpoints = [...previewDraft.checkpoints, newCp];
    setPreviewDraft({
      ...previewDraft,
      checkpoints: nextCheckpoints,
      totalDistanceMiles: Math.max(previewDraft.totalDistanceMiles, nextMile),
    });
  };

  const handleUpdateWaypoint = (idx: number, patch: Partial<RouteCheckpoint>) => {
    const updated = previewDraft.checkpoints.map((cp, i) => (i === idx ? { ...cp, ...patch } : cp));
    const sorted = [...updated].sort((a, b) => a.mileMarker - b.mileMarker);
    const maxMile = sorted[sorted.length - 1]?.mileMarker || previewDraft.totalDistanceMiles;
    setPreviewDraft({
      ...previewDraft,
      checkpoints: sorted,
      totalDistanceMiles: Math.max(1, maxMile),
      distanceCoveredMiles: Math.min(previewDraft.distanceCoveredMiles, Math.max(1, maxMile)),
      originLabel: sorted[0] ? `${sorted[0].city}, ${sorted[0].state}` : previewDraft.originLabel,
      destinationCityState: sorted[sorted.length - 1]
        ? `${sorted[sorted.length - 1].city}, ${sorted[sorted.length - 1].state}`
        : previewDraft.destinationCityState,
    });
  };

  const handleRemoveWaypoint = (idx: number) => {
    if (previewDraft.checkpoints.length <= 2) return;
    const filtered = previewDraft.checkpoints.filter((_, i) => i !== idx);
    const maxMile = filtered[filtered.length - 1]?.mileMarker || 1;
    setPreviewDraft({
      ...previewDraft,
      checkpoints: filtered,
      totalDistanceMiles: Math.max(1, maxMile),
      distanceCoveredMiles: Math.min(previewDraft.distanceCoveredMiles, Math.max(1, maxMile)),
    });
  };

  const handleCreateShipment = async () => {
    if (!user) return;
    const cleanCode = newTrackingCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (cleanCode.length < 4 || cleanCode.length > 32) {
      showToast('Tracking code must be 4-32 characters (A-Z, 0-9, hyphens)');
      return;
    }

    const preset = CORRIDOR_PRESETS.find((c) => c.id === newCorridorId) || CORRIDOR_PRESETS[0];
    const division =
      CARRIER_DIVISION_OPTIONS.find((d) => d.id === newDivisionId) || CARRIER_DIVISION_OPTIONS[0];
    setCreating(true);

    try {
      await setDoc(doc(db, 'shipments', cleanCode), {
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
        checkpoints: preset.checkpoints,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'shipments', cleanCode, 'private', 'dossier'), {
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
      setNewTrackingCode(generateTrackingCode('KRS', 'US'));
      onSelectShipment(cleanCode);
      showToast(`Created tracking link ${cleanCode}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `shipments/${cleanCode}`);
    } finally {
      setCreating(false);
    }
  };

  const handleLoadSampleFleet = async () => {
    if (!user) return;
    setCreating(true);
    try {
      // 1. Flagship Berlin -> 1465 Evans St, Omaha, Nebraska 68110
      const berlinBundle = RECENT_ENROUTE_SLIDES[0];
      const defaultSnap = await getDoc(doc(db, 'shipments', 'KRS-7419-DE'));
      const code1 = defaultSnap.exists() ? generateTrackingCode('KRS', 'DE') : 'KRS-7419-DE';
      await setDoc(doc(db, 'shipments', code1), {
        ...berlinBundle.preview,
        trackingNumber: code1,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'shipments', code1, 'private', 'dossier'), {
        ...berlinBundle.dossier,
        updatedAt: serverTimestamp(),
      });
      for (const upd of berlinBundle.roadUpdates.slice(0, 2)) {
        await setDoc(doc(db, 'shipments', code1, 'roadUpdates', upd.id), {
          shipmentId: code1,
          locationLabel: upd.locationLabel,
          mileMarker: upd.mileMarker,
          timestampLabel: upd.timestampLabel,
          caption: upd.caption,
          imageUrl: upd.imageUrl,
          imageSourceType: upd.imageSourceType,
          checkpointType: upd.checkpointType,
          createdAt: serverTimestamp(),
        });
      }

      // 2. Sample Security & Road Clearance Hold Route
      const holdBundle = RECENT_ENROUTE_SLIDES[1];
      const holdSnap = await getDoc(doc(db, 'shipments', 'KRS-5028-US'));
      const code2 = holdSnap.exists() ? generateTrackingCode('KRS', 'US') : 'KRS-5028-US';
      await setDoc(doc(db, 'shipments', code2), {
        ...holdBundle.preview,
        trackingNumber: code2,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'shipments', code2, 'private', 'dossier'), {
        ...holdBundle.dossier,
        billOfLadingNumber: `KR-BOL-${code2}`,
        updatedAt: serverTimestamp(),
      });
      for (const upd of holdBundle.roadUpdates) {
        await setDoc(doc(db, 'shipments', code2, 'roadUpdates', upd.id), {
          shipmentId: code2,
          locationLabel: upd.locationLabel,
          mileMarker: upd.mileMarker,
          timestampLabel: upd.timestampLabel,
          caption: upd.caption,
          imageUrl: upd.imageUrl,
          imageSourceType: upd.imageSourceType,
          checkpointType: upd.checkpointType,
          createdAt: serverTimestamp(),
        });
      }

      onSelectShipment(code1);
      showToast('Berlin-to-Omaha & Hold Clearance sample fleet loaded');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'shipments');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteShipment = async (code: string) => {
    if (!user || isDemoMode) return;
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
      setTimeout(() => setCopiedCode(null), 2200);
    } catch {
      setCopiedCode(null);
    }
  };

  const shareUrl = `${window.location.origin}/?track=${encodeURIComponent(previewDraft.trackingNumber)}`;

  return (
    <main className="no-print max-w-[1280px] mx-auto px-6 py-8 space-y-6">
      {/* Top Dispatch Auth & Action Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {carrierProfile.shortName} · Dispatch Control Console
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {user
              ? `Signed in as ${user.email || 'Dispatcher'} — customize branding, routes, mileage, pauses, and road photos.`
              : 'Local simulation preview. Sign in with Google to persist shipments and publish live tracking links.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {saveMessage && (
            <span className="text-xs font-medium text-emerald-700 mr-2">{saveMessage}</span>
          )}
          <button
            type="button"
            onClick={() => setShowBrandEditor((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5" />
            Admin Settings & HQ
          </button>

          {!authReady ? (
            <span className="text-xs text-slate-500">Checking session...</span>
          ) : user ? (
            <>
              <button
                type="button"
                onClick={() => setShowNewForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Tracking Link
              </button>
              <button
                type="button"
                onClick={() => signOutUser()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => signInWithGoogle()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Sign In with Google
            </button>
          )}
          <button
            type="button"
            onClick={onLockAdmin}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Lock Console
          </button>
        </div>
      </section>

      {/* Global Berlin HQ & US Branch Branding Customizer */}
      {showBrandEditor && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Customize Carrier Identity, Berlin HQ & US Branches
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tailor the company name, Berlin headquarters address, US regional hubs, and dispatch desk contact.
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
        </section>
      )}

      {/* New Tracking Link Generator */}
      {showNewForm && user && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Create New Private Customer Tracking Link
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generates both the public route preview and Google-protected consignee dossier.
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
                  onClick={() => setNewTrackingCode(generateTrackingCode('KRS', 'US'))}
                  title="Regenerate unique code"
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
                Full Delivery Street Address (Google Sign-In Protected)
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
              {creating ? 'Generating Link...' : 'Create & Publish Tracking Link'}
            </button>
          </div>
        </section>
      )}

      {/* Split Workspace: Fleet List + Active Shipment Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Active Consignments ({user ? shipments.length : 1})
            </h2>
            {user && shipments.length === 0 && (
              <button
                type="button"
                disabled={creating}
                onClick={handleLoadSampleFleet}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                Load Berlin → Omaha
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {user && shipments.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <Truck className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  No saved consignments in Firestore yet.
                </p>
                <p className="text-xs text-slate-500">
                  Load the Berlin → 1465 Evans St Omaha sample route or create a custom tracking link.
                </p>
                <button
                  type="button"
                  disabled={creating}
                  onClick={handleLoadSampleFleet}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  Load Berlin → Omaha Route
                </button>
              </div>
            ) : (
              (user && shipments.length > 0 ? shipments : [activeBundle.preview]).map((item) => {
                const isSelected = item.trackingNumber === previewDraft.trackingNumber;
                const pct =
                  item.totalDistanceMiles > 0
                    ? Math.round((item.distanceCoveredMiles / item.totalDistanceMiles) * 100)
                    : 0;
                return (
                  <div
                    key={item.trackingNumber}
                    className={`p-4 flex items-start justify-between gap-3 transition-colors ${
                      isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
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
                        <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                          {pct}%
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {item.originLabel} → {item.destinationCityState}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {item.isPaused ? 'Paused' : item.status.replace(/_/g, ' ')} ·{' '}
                        {Math.round(item.distanceCoveredMiles).toLocaleString()} mi
                      </p>
                    </button>

                    {user && !isDemoMode && shipments.length > 0 && (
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
                );
              })
            )}
          </div>
        </aside>

        {/* Right Controls */}
        <div className="lg:col-span-8 space-y-6">
          {/* Shareable Link + Bill of Lading Quick Actions */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Private Tracking Link & Dispatch Documents
                </h2>
                <p className="text-xs text-slate-500">
                  Customers see live progress preview via this URL and unlock full address & photos after Google Sign-In.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBolModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Print Bill of Lading
                </button>
                <button
                  type="button"
                  onClick={() => onPreviewCustomerLink(previewDraft.trackingNumber)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Customer View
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

          {/* Live Map */}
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
          />

          {/* Distance, Pause, Brand & Dossier Editor */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Route Progress, Travel Pause & Dossier Controls
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Adjust mileage covered, pause transit, customize branch header, or edit delivery street address.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowWaypointsEditor((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Edit Waypoints ({previewDraft.checkpoints.length})
                </button>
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
                  onClick={() => setAutoDrive((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                    autoDrive
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Truck className="w-4 h-4" />
                  {autoDrive ? 'Stop Auto-Drive' : 'Auto-Drive'}
                </button>
              </div>
            </div>

            {/* Optional Custom Waypoints Editor */}
            {showWaypointsEditor && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900">
                    Custom Corridor Waypoints (2–10 stops)
                  </h3>
                  <button
                    type="button"
                    disabled={previewDraft.checkpoints.length >= 10}
                    onClick={handleAddWaypoint}
                    className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Stop
                  </button>
                </div>

                <div className="space-y-2.5">
                  {previewDraft.checkpoints.map((cp, idx) => (
                    <div
                      key={cp.id}
                      className="grid grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-lg border border-slate-200"
                    >
                      <input
                        type="text"
                        value={cp.city}
                        onChange={(e) => handleUpdateWaypoint(idx, { city: e.target.value })}
                        placeholder="City"
                        className="col-span-3 px-2 py-1 text-xs border border-slate-300 rounded"
                      />
                      <input
                        type="text"
                        value={cp.state}
                        onChange={(e) => handleUpdateWaypoint(idx, { state: e.target.value })}
                        placeholder="State/Country"
                        className="col-span-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                      <input
                        type="number"
                        min={0}
                        max={15000}
                        value={cp.mileMarker}
                        onChange={(e) =>
                          handleUpdateWaypoint(idx, { mileMarker: Number(e.target.value) })
                        }
                        placeholder="Miles"
                        className="col-span-2 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={cp.lat}
                        onChange={(e) => handleUpdateWaypoint(idx, { lat: Number(e.target.value) })}
                        placeholder="Lat"
                        className="col-span-1 px-1.5 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={cp.lng}
                        onChange={(e) => handleUpdateWaypoint(idx, { lng: Number(e.target.value) })}
                        placeholder="Lng"
                        className="col-span-1 px-1.5 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                      <input
                        type="text"
                        value={cp.note}
                        onChange={(e) => handleUpdateWaypoint(idx, { note: e.target.value })}
                        placeholder="Checkpoint note"
                        className="col-span-3 px-2 py-1 text-xs border border-slate-300 rounded"
                      />
                      <button
                        type="button"
                        disabled={previewDraft.checkpoints.length <= 2}
                        onClick={() => handleRemoveWaypoint(idx)}
                        className="col-span-1 p-1 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer flex justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Distance Slider & Increment Steps */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="distance-slider" className="text-xs font-semibold text-slate-700">
                  Distance Covered on Route
                </label>
                <div className="flex items-center gap-2 font-mono tabular-nums text-sm">
                  <input
                    type="number"
                    min={0}
                    max={previewDraft.totalDistanceMiles}
                    value={Math.round(previewDraft.distanceCoveredMiles)}
                    onChange={(e) => handleDistanceChange(Number(e.target.value))}
                    className="w-24 px-2.5 py-1 text-right bg-slate-50 border border-slate-300 rounded-md font-semibold text-slate-900"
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
                {[-100, -25, 25, 100, 250].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => handleDistanceChange(previewDraft.distanceCoveredMiles + delta)}
                    className="px-3 py-1.5 text-xs font-mono font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 cursor-pointer"
                  >
                    {delta > 0 ? `+${delta}` : delta} mi
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleDistanceChange(previewDraft.totalDistanceMiles)}
                  className="px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 cursor-pointer"
                >
                  Set 100% Arrived
                </button>
              </div>
            </div>

            {/* Preview + Private Dossier Form Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Per-Shipment Carrier Name
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={previewDraft.carrierName}
                  onChange={(e) => setPreviewDraft({ ...previewDraft, carrierName: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Branch / Corridor Header
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={previewDraft.branchLabel}
                  onChange={(e) => setPreviewDraft({ ...previewDraft, branchLabel: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Shipment Status
                </label>
                <select
                  value={previewDraft.status}
                  onChange={(e) =>
                    setPreviewDraft({
                      ...previewDraft,
                      status: e.target.value as ShipmentStatus,
                      isPaused: e.target.value === 'paused' ? true : previewDraft.isPaused,
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <option value="dispatched">Dispatched</option>
                  <option value="in_transit">In Transit</option>
                  <option value="paused">Paused</option>
                  <option value="customs_hold">Customs / Inspection Hold</option>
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
                  onChange={(e) =>
                    setPreviewDraft({ ...previewDraft, speedMph: Number(e.target.value) })
                  }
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
                  onChange={(e) =>
                    setPreviewDraft({ ...previewDraft, estimatedArrival: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Current Location Label
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={previewDraft.currentLocationLabel}
                  onChange={(e) =>
                    setPreviewDraft({ ...previewDraft, currentLocationLabel: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Consignee Name (Auth-Protected)
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={dossierDraft.recipientName}
                  onChange={(e) =>
                    setDossierDraft({ ...dossierDraft, recipientName: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Delivery Street Address (Auth-Protected)
                </label>
                <input
                  type="text"
                  maxLength={180}
                  value={dossierDraft.destinationStreetAddress}
                  onChange={(e) =>
                    setDossierDraft({
                      ...dossierDraft,
                      destinationStreetAddress: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pause / Hold Notice
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={previewDraft.pauseReason}
                  placeholder="Optional reason shown when transit is paused or held"
                  onChange={(e) =>
                    setPreviewDraft({ ...previewDraft, pauseReason: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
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
                  onChange={(e) =>
                    setDossierDraft({ ...dossierDraft, sealNumber: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  persistAllChanges(previewDraft, dossierDraft, 'Shipment progress & dossier saved')
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Progress & Dossier'}
              </button>
            </div>
          </section>

          {/* Dispatch Holds, Security Stops, Road Clearance Fees & 30-Day Review */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  Dispatch Holds, Security Stops & Clearance Fees
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure road block fees, release requirements, or 30-day review & re-dispatch rates visible to signed-in customers.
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
                    setPreviewDraft({
                      ...previewDraft,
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
                  <option value="review_pending">30-Day Company Review Pending</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hold / Stop Headline
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={dossierDraft.holdTitle}
                  onChange={(e) =>
                    setDossierDraft({ ...dossierDraft, holdTitle: e.target.value })
                  }
                  placeholder="e.g. Security & Interstate Road Clearance Hold"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Road Clearance Price (USD)
                </label>
                <div className="relative">
                  <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={dossierDraft.clearanceFeeUsd}
                    onChange={(e) =>
                      setDossierDraft({
                        ...dossierDraft,
                        clearanceFeeUsd: Number(e.target.value),
                      })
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
                      setDossierDraft({
                        ...dossierDraft,
                        waitReviewDays: Number(e.target.value),
                      })
                    }
                    className="w-full pl-8 pr-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  New Re-Dispatch Fee After Review (USD)
                </label>
                <div className="relative">
                  <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={dossierDraft.reshipmentFeeUsd}
                    onChange={(e) =>
                      setDossierDraft({
                        ...dossierDraft,
                        reshipmentFeeUsd: Number(e.target.value),
                      })
                    }
                    className="w-full pl-8 pr-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Release Requirements & Consignee Instructions
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={dossierDraft.releaseRequirements}
                  onChange={(e) =>
                    setDossierDraft({ ...dossierDraft, releaseRequirements: e.target.value })
                  }
                  placeholder="List documents, bonded road clearance fee requirements, or 30-day review terms..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dossierDraft.clearancePaid}
                  onChange={(e) =>
                    setDossierDraft({ ...dossierDraft, clearancePaid: e.target.checked })
                  }
                  className="rounded border-slate-300 text-slate-900"
                />
                Clearance Fee Verified / Paid
              </label>

              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  persistAllChanges(
                    previewDraft,
                    dossierDraft,
                    'Hold, clearance fee & requirements saved',
                  )
                }
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Hold & Clearance Settings
              </button>
            </div>

            {customerResponses.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Consignee Clearance Responses ({customerResponses.length})
                </h3>
                {customerResponses.map((resp) => (
                  <div
                    key={resp.userId}
                    className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {resp.userEmail || resp.userId} ·{' '}
                        <span className="text-sky-700">
                          {resp.decision === 'pay_clearance'
                            ? 'Requested Immediate Clearance Settlement'
                            : `Selected ${dossierDraft.waitReviewDays}-Day Review & Re-Dispatch`}
                        </span>
                      </p>
                      {resp.note && <p className="text-slate-600 mt-0.5">Note: {resp.note}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Dispatch Holds, Security Stops, Road Clearance Fees & 30-Day Review */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  Dispatch Holds, Security Stops & Clearance Fees
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure road block fees, release requirements, or 30-day review & re-dispatch rates visible to signed-in customers.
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
                    setPreviewDraft({
                      ...previewDraft,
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
                  <option value="review_pending">30-Day Company Review Pending</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hold / Stop Headline
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={dossierDraft.holdTitle}
                  onChange={(e) =>
                    setDossierDraft({ ...dossierDraft, holdTitle: e.target.value })
                  }
                  placeholder="e.g. Security & Interstate Road Clearance Hold"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Road Clearance Price (USD)
                </label>
                <div className="relative">
                  <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={dossierDraft.clearanceFeeUsd}
                    onChange={(e) =>
                      setDossierDraft({
                        ...dossierDraft,
                        clearanceFeeUsd: Number(e.target.value),
                      })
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
                      setDossierDraft({
                        ...dossierDraft,
                        waitReviewDays: Number(e.target.value),
                      })
                    }
                    className="w-full pl-8 pr-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  New Re-Dispatch Fee After Review (USD)
                </label>
                <div className="relative">
                  <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={dossierDraft.reshipmentFeeUsd}
                    onChange={(e) =>
                      setDossierDraft({
                        ...dossierDraft,
                        reshipmentFeeUsd: Number(e.target.value),
                      })
                    }
                    className="w-full pl-8 pr-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Release Requirements & Consignee Instructions
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={dossierDraft.releaseRequirements}
                  onChange={(e) =>
                    setDossierDraft({ ...dossierDraft, releaseRequirements: e.target.value })
                  }
                  placeholder="List documents, bonded road clearance fee requirements, or 30-day review terms..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dossierDraft.clearancePaid}
                  onChange={(e) =>
                    setDossierDraft({ ...dossierDraft, clearancePaid: e.target.checked })
                  }
                  className="rounded border-slate-300 text-slate-900"
                />
                Clearance Fee Verified / Paid
              </label>

              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  persistAllChanges(
                    previewDraft,
                    dossierDraft,
                    'Hold, clearance fee & requirements saved',
                  )
                }
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Hold & Clearance Settings
              </button>
            </div>

            {customerResponses.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Consignee Clearance Responses ({customerResponses.length})
                </h3>
                {customerResponses.map((resp) => (
                  <div
                    key={resp.userId}
                    className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {resp.userEmail || resp.userId} ·{' '}
                        <span className="text-sky-700">
                          {resp.decision === 'pay_clearance'
                            ? 'Requested Immediate Clearance Settlement'
                            : `Selected ${dossierDraft.waitReviewDays}-Day Review & Re-Dispatch`}
                        </span>
                      </p>
                      {resp.note && <p className="text-slate-600 mt-0.5">Note: {resp.note}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Road Update Photo Publisher (Preset + Device Upload + URL) */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Publish Checkpoint Road Photo Update
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Attach a photo at Mile {Math.round(previewDraft.distanceCoveredMiles).toLocaleString()} via fleet preset, device upload, or image URL.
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
                    Automatically optimized for fast customer loading.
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                  Published Updates ({activeBundle.roadUpdates.length})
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
                            Mile {upd.mileMarker.toLocaleString()} · {upd.timestampLabel} — {upd.caption}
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
