/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AdminConsole } from './components/AdminConsole';
import { AdminTerminalModal } from './components/AdminTerminalModal';
import { CustomerTrackingView } from './components/CustomerTrackingView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header, type AppViewMode, type CustomerPageMode } from './components/Header';
import {
  DEFAULT_ADMIN_PASSCODE_HASH,
  getLocalPasscodeHash,
  setLocalPasscodeHash,
} from './utils/adminPasscode';
import {
  DEFAULT_BERLIN_OMAHA_BUNDLE,
  DEFAULT_CARRIER_PROFILE,
  RECENT_ENROUTE_SLIDES,
  normalizeDossier,
} from './data/presets';
import {
  ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
} from './firebase';
import type {
  CarrierProfile,
  CustomerResponseRecord,
  FullShipmentBundle,
  PrivateDossier,
  RoadUpdateItem,
  ShipmentPreview,
} from './types/shipment';

function getInitialTrackingParam(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('track');
  return raw ? raw.trim().toUpperCase() : null;
}

function createInitialShowcaseMap(): Record<string, FullShipmentBundle> {
  const map: Record<string, FullShipmentBundle> = {};
  for (const slide of RECENT_ENROUTE_SLIDES) {
    map[slide.preview.trackingNumber] = slide;
  }
  return map;
}

export function AppContent() {
  const [viewMode, setViewMode] = useState<AppViewMode>('tracking');
  const [customerPage, setCustomerPage] = useState<CustomerPageMode>('homepage');
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [terminalModalOpen, setTerminalModalOpen] = useState(false);
  const [remotePasscodeHash, setRemotePasscodeHash] = useState<string | null>(null);
  const [localPasscodeHash, setLocalPasscodeHashState] = useState<string | null>(
    getLocalPasscodeHash,
  );
  const logoClickCountRef = useRef(0);
  const logoResetTimerRef = useRef<number | null>(null);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [carrierProfile, setCarrierProfile] = useState<CarrierProfile>(DEFAULT_CARRIER_PROFILE);

  const [requestedTrackCode, setRequestedTrackCode] = useState<string | null>(
    getInitialTrackingParam,
  );
  const [trackedPreview, setTrackedPreview] = useState<ShipmentPreview | null>(null);
  const [trackedExistsInFirestore, setTrackedExistsInFirestore] = useState(false);
  const [trackedDossier, setTrackedDossier] = useState<PrivateDossier | null>(null);
  const [trackedUpdates, setTrackedUpdates] = useState<RoadUpdateItem[]>([]);
  const [trackedCustomerResponse, setTrackedCustomerResponse] =
    useState<CustomerResponseRecord | null>(null);
  const [trackedLoading, setTrackedLoading] = useState(false);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [savedCodes, setSavedCodes] = useState<string[]>([]);
  const [savedCodesLoaded, setSavedCodesLoaded] = useState(false);
  const [savedShipmentPreviews, setSavedShipmentPreviews] = useState<
    Record<string, ShipmentPreview>
  >({});
  const [savedCloudExistsMap, setSavedCloudExistsMap] = useState<Record<string, boolean>>({});

  const [adminShipments, setAdminShipments] = useState<ShipmentPreview[]>([]);
  const [selectedAdminCode, setSelectedAdminCode] = useState<string>(
    DEFAULT_BERLIN_OMAHA_BUNDLE.preview.trackingNumber,
  );
  const [adminDossier, setAdminDossier] = useState<PrivateDossier | null>(null);
  const [adminUpdates, setAdminUpdates] = useState<RoadUpdateItem[]>([]);
  const [adminCustomerResponses, setAdminCustomerResponses] = useState<
    CustomerResponseRecord[]
  >([]);

  const [showcaseBundlesMap, setShowcaseBundlesMap] = useState<
    Record<string, FullShipmentBundle>
  >(createInitialShowcaseMap);
  const showcaseBundlesRef = useRef(showcaseBundlesMap);
  showcaseBundlesRef.current = showcaseBundlesMap;

  const [localResponses, setLocalResponses] = useState<Record<string, CustomerResponseRecord>>(
    {},
  );
  const localResponsesRef = useRef(localResponses);
  localResponsesRef.current = localResponses;

  // Subscribe to Firebase Auth readiness
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setCustomerPage('homepage');
      }
    });
    return unsubscribe;
  }, []);

  // Load customizable carrier branding from /carrierProfiles/default across all devices
  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'carrierProfiles', 'default'),
      (snap) => {
        if (snap.exists()) {
          setCarrierProfile(snap.data() as CarrierProfile);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'carrierProfiles/default');
      },
    );
    return unsubscribe;
  }, []);

  // Load customizable admin terminal passcode hash from /adminConfig/terminal across all devices
  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'adminConfig', 'terminal'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { passcodeHash?: string };
          if (data.passcodeHash) {
            setRemotePasscodeHash(data.passcodeHash);
          }
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'adminConfig/terminal');
      },
    );
    return unsubscribe;
  }, []);

  // Real-time public preview listener for searched/active tracking ID
  useEffect(() => {
    if (!requestedTrackCode) {
      setTrackedPreview(null);
      setTrackedExistsInFirestore(false);
      setLookupError(null);
      setTrackedLoading(false);
      return;
    }

    setTrackedLoading(true);
    setLookupError(null);
    const path = `shipments/${requestedTrackCode}`;

    const unsubscribe = onSnapshot(
      doc(db, 'shipments', requestedTrackCode),
      (snap) => {
        setTrackedLoading(false);
        if (snap.exists()) {
          setTrackedPreview(snap.data() as ShipmentPreview);
          setTrackedExistsInFirestore(true);
          setLookupError(null);
        } else if (showcaseBundlesRef.current[requestedTrackCode]) {
          setTrackedPreview(null);
          setTrackedExistsInFirestore(false);
          setLookupError(null);
        } else {
          setTrackedPreview(null);
          setTrackedExistsInFirestore(false);
          setLookupError(
            `No consignment record was found for tracking number "${requestedTrackCode}". Please check the code or contact ${carrierProfile.dispatchEmail}.`,
          );
        }
      },
      (error) => {
        setTrackedLoading(false);
        setTrackedExistsInFirestore(false);
        handleFirestoreError(error, OperationType.GET, path);
      },
    );

    return unsubscribe;
  }, [requestedTrackCode, carrierProfile.dispatchEmail]);

  // Also keep flagship default route synced from Firestore on homepage when no search is active
  const [defaultCloudPreview, setDefaultCloudPreview] = useState<ShipmentPreview | null>(null);
  const [defaultCloudExists, setDefaultCloudExists] = useState(false);

  useEffect(() => {
    const defaultCode = DEFAULT_BERLIN_OMAHA_BUNDLE.preview.trackingNumber;
    const unsubscribe = onSnapshot(
      doc(db, 'shipments', defaultCode),
      (snap) => {
        if (snap.exists()) {
          setDefaultCloudPreview(snap.data() as ShipmentPreview);
          setDefaultCloudExists(true);
        } else {
          setDefaultCloudPreview(null);
          setDefaultCloudExists(false);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `shipments/${defaultCode}`);
      },
    );
    return unsubscribe;
  }, []);

  // Load live previews for all customer savedCodes so dashboard works seamlessly across devices
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || savedCodes.length === 0) {
      setSavedShipmentPreviews({});
      setSavedCloudExistsMap({});
      return;
    }

    let cancelled = false;
    const loadSaved = async () => {
      const nextMap: Record<string, ShipmentPreview> = {};
      const nextCloudMap: Record<string, boolean> = {};
      await Promise.all(
        savedCodes.map(async (code) => {
          try {
            const snap = await getDoc(doc(db, 'shipments', code));
            if (snap.exists()) {
              nextMap[code] = snap.data() as ShipmentPreview;
              nextCloudMap[code] = true;
            } else if (showcaseBundlesRef.current[code]) {
              nextMap[code] = showcaseBundlesRef.current[code].preview;
              nextCloudMap[code] = false;
            }
          } catch {
            if (showcaseBundlesRef.current[code]) {
              nextMap[code] = showcaseBundlesRef.current[code].preview;
              nextCloudMap[code] = false;
            }
          }
        }),
      );
      if (!cancelled) {
        setSavedShipmentPreviews(nextMap);
        setSavedCloudExistsMap(nextCloudMap);
      }
    };

    loadSaved();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, savedCodes, trackedPreview]);

  const activeCustomerPreview = useMemo(() => {
    if (requestedTrackCode) {
      if (trackedExistsInFirestore && trackedPreview) {
        return trackedPreview;
      }
      if (showcaseBundlesMap[requestedTrackCode]) {
        return showcaseBundlesMap[requestedTrackCode].preview;
      }
      return null;
    }

    if (user && user.emailVerified && savedCodes.length > 0) {
      const firstSaved = savedCodes[0];
      if (savedShipmentPreviews[firstSaved]) {
        return savedShipmentPreviews[firstSaved];
      }
    }

    if (defaultCloudExists && defaultCloudPreview) {
      return defaultCloudPreview;
    }

    if (adminShipments.length > 0) {
      return (
        adminShipments.find((s) => s.trackingNumber === selectedAdminCode) ||
        adminShipments[0]
      );
    }

    return showcaseBundlesMap[DEFAULT_BERLIN_OMAHA_BUNDLE.preview.trackingNumber].preview;
  }, [
    requestedTrackCode,
    trackedExistsInFirestore,
    trackedPreview,
    user,
    savedCodes,
    savedShipmentPreviews,
    defaultCloudExists,
    defaultCloudPreview,
    adminShipments,
    selectedAdminCode,
    showcaseBundlesMap,
  ]);

  const activeCodeInFirestore = useMemo(() => {
    const code = activeCustomerPreview?.trackingNumber;
    if (!code) return false;
    if (requestedTrackCode === code) return trackedExistsInFirestore;
    if (code === DEFAULT_BERLIN_OMAHA_BUNDLE.preview.trackingNumber && defaultCloudExists) {
      return true;
    }
    if (savedCloudExistsMap[code]) return true;
    return adminShipments.some((s) => s.trackingNumber === code);
  }, [
    activeCustomerPreview?.trackingNumber,
    requestedTrackCode,
    trackedExistsInFirestore,
    defaultCloudExists,
    savedCloudExistsMap,
    adminShipments,
  ]);

  // Authenticated Consignee Dossier, Road Updates & Clearance Response (synced across devices)
  useEffect(() => {
    const code = activeCustomerPreview?.trackingNumber;
    if (!authReady || !user || !user.emailVerified || !code) {
      setTrackedDossier(null);
      setTrackedUpdates([]);
      setTrackedCustomerResponse(null);
      setDossierLoading(false);
      return;
    }

    let cancelled = false;

    const attachListeners = async () => {
      let existsInCloud = activeCodeInFirestore;
      if (!existsInCloud) {
        try {
          const checkSnap = await getDoc(doc(db, 'shipments', code));
          existsInCloud = checkSnap.exists();
        } catch {
          existsInCloud = false;
        }
      }

      if (cancelled) return;

      if (!existsInCloud) {
        const localShowcase = showcaseBundlesRef.current[code];
        if (localShowcase) {
          setTrackedDossier(normalizeDossier(localShowcase.dossier));
          setTrackedUpdates(localShowcase.roadUpdates);
          setTrackedCustomerResponse(localResponsesRef.current[code] || null);
        } else {
          setTrackedDossier(null);
          setTrackedUpdates([]);
          setTrackedCustomerResponse(null);
        }
        setDossierLoading(false);
        return;
      }

      setDossierLoading(true);
    };

    attachListeners();

    if (!activeCodeInFirestore) {
      return () => {
        cancelled = true;
      };
    }

    setDossierLoading(true);
    const unsubDossier = onSnapshot(
      doc(db, 'shipments', code, 'private', 'dossier'),
      (snap) => {
        setDossierLoading(false);
        if (snap.exists()) {
          setTrackedDossier(normalizeDossier(snap.data() as Partial<PrivateDossier>));
        } else if (showcaseBundlesRef.current[code]) {
          setTrackedDossier(normalizeDossier(showcaseBundlesRef.current[code].dossier));
        } else {
          setTrackedDossier(null);
        }
      },
      (error) => {
        setDossierLoading(false);
        handleFirestoreError(error, OperationType.GET, `shipments/${code}/private/dossier`);
      },
    );

    const updatesQuery = query(
      collection(db, 'shipments', code, 'roadUpdates'),
      where('shipmentId', '==', code),
      limit(30),
    );
    const unsubUpdates = onSnapshot(
      updatesQuery,
      (snap) => {
        const list: RoadUpdateItem[] = [];
        snap.forEach((docSnap) => {
          list.push({ ...(docSnap.data() as Omit<RoadUpdateItem, 'id'>), id: docSnap.id });
        });
        if (list.length === 0 && showcaseBundlesRef.current[code]) {
          setTrackedUpdates(showcaseBundlesRef.current[code].roadUpdates);
        } else {
          setTrackedUpdates(list);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `shipments/${code}/roadUpdates`);
      },
    );

    const unsubResponse = onSnapshot(
      doc(db, 'shipments', code, 'customerResponse', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<CustomerResponseRecord>;
          setTrackedCustomerResponse({
            userId: data.userId || user.uid,
            userEmail: data.userEmail || user.email || '',
            customerName: data.customerName || user.displayName || 'Consignee',
            decision: data.decision || 'pay_clearance',
            note: data.note || '',
            adminStatus: data.adminStatus || 'pending_review',
            adminReply: data.adminReply || '',
            updatedAt: data.updatedAt,
          });
        } else {
          setTrackedCustomerResponse(null);
        }
      },
      (error) => {
        handleFirestoreError(
          error,
          OperationType.GET,
          `shipments/${code}/customerResponse/${user.uid}`,
        );
      },
    );

    return () => {
      cancelled = true;
      unsubDossier();
      unsubUpdates();
      unsubResponse();
    };
  }, [authReady, user, activeCustomerPreview?.trackingNumber, activeCodeInFirestore]);

  // Customer Saved Tracking Codes (/customerSaves/{uid}) synced across all devices
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setSavedCodes([]);
      setSavedCodesLoaded(false);
      return;
    }

    const unsubscribe = onSnapshot(
      doc(db, 'customerSaves', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { savedCodes?: string[] };
          setSavedCodes(Array.isArray(data.savedCodes) ? data.savedCodes : []);
        } else {
          setSavedCodes([]);
        }
        setSavedCodesLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `customerSaves/${user.uid}`);
      },
    );

    return unsubscribe;
  }, [authReady, user]);

  // Auto-save looked-up tracking codes for signed-in customer dashboard
  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !user.emailVerified ||
      !savedCodesLoaded ||
      !requestedTrackCode ||
      !trackedExistsInFirestore
    ) {
      return;
    }
    if (savedCodes.includes(requestedTrackCode)) {
      return;
    }
    const nextCodes = [requestedTrackCode, ...savedCodes].slice(0, 20);
    setDoc(doc(db, 'customerSaves', user.uid), {
      savedCodes: nextCodes,
      updatedAt: serverTimestamp(),
    }).catch((error) => {
      handleFirestoreError(error, OperationType.WRITE, `customerSaves/${user.uid}`);
    });
  }, [
    authReady,
    user,
    savedCodesLoaded,
    requestedTrackCode,
    trackedExistsInFirestore,
    savedCodes,
  ]);

  // Operator shipments list (real-time across devices)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setAdminShipments([]);
      return;
    }

    const isGlobalAdmin = user.email === ADMIN_EMAIL;
    const baseCollection = collection(db, 'shipments');
    const q = isGlobalAdmin
      ? query(baseCollection, limit(50))
      : query(baseCollection, where('ownerId', '==', user.uid), limit(50));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: ShipmentPreview[] = [];
        snapshot.forEach((docSnap) => {
          items.push(docSnap.data() as ShipmentPreview);
        });
        setAdminShipments(items);
        if (items.length > 0 && !items.some((s) => s.trackingNumber === selectedAdminCode)) {
          setSelectedAdminCode(items[0].trackingNumber);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'shipments');
      },
    );

    return unsubscribe;
  }, [authReady, user]);

  // Load selected operator shipment's private dossier, road updates & customer responses
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || adminShipments.length === 0) {
      setAdminDossier(null);
      setAdminUpdates([]);
      setAdminCustomerResponses([]);
      return;
    }

    const code = selectedAdminCode;
    if (!adminShipments.some((s) => s.trackingNumber === code)) return;

    const unsubDossier = onSnapshot(
      doc(db, 'shipments', code, 'private', 'dossier'),
      (snap) => {
        setAdminDossier(
          snap.exists()
            ? normalizeDossier(snap.data() as Partial<PrivateDossier>)
            : normalizeDossier(DEFAULT_BERLIN_OMAHA_BUNDLE.dossier),
        );
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `shipments/${code}/private/dossier`);
      },
    );

    const updatesQuery = query(
      collection(db, 'shipments', code, 'roadUpdates'),
      where('shipmentId', '==', code),
      limit(30),
    );
    const unsubUpdates = onSnapshot(
      updatesQuery,
      (snap) => {
        const list: RoadUpdateItem[] = [];
        snap.forEach((docSnap) => {
          list.push({ ...(docSnap.data() as Omit<RoadUpdateItem, 'id'>), id: docSnap.id });
        });
        setAdminUpdates(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `shipments/${code}/roadUpdates`);
      },
    );

    const responsesQuery = query(
      collection(db, 'shipments', code, 'customerResponse'),
      limit(30),
    );
    const unsubResponses = onSnapshot(
      responsesQuery,
      (snap) => {
        const responses: CustomerResponseRecord[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as Partial<CustomerResponseRecord>;
          responses.push({
            userId: data.userId || docSnap.id,
            userEmail: data.userEmail || '',
            customerName: data.customerName || 'Consignee',
            decision: data.decision || 'pay_clearance',
            note: data.note || '',
            adminStatus: data.adminStatus || 'pending_review',
            adminReply: data.adminReply || '',
            updatedAt: data.updatedAt,
          });
        });
        setAdminCustomerResponses(responses);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `shipments/${code}/customerResponse`);
      },
    );

    return () => {
      unsubDossier();
      unsubUpdates();
      unsubResponses();
    };
  }, [authReady, user, selectedAdminCode, adminShipments]);

  const handleLookupTrackingCode = (code: string) => {
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    setRequestedTrackCode(cleaned);
    const nextUrl = `${window.location.pathname}?track=${encodeURIComponent(cleaned)}`;
    window.history.pushState({}, '', nextUrl);
  };

  const handleToggleSaveCode = async (code: string) => {
    if (!user || !user.emailVerified) return;
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    const exists = savedCodes.includes(cleaned);
    const nextCodes = exists
      ? savedCodes.filter((c) => c !== cleaned)
      : [cleaned, ...savedCodes].slice(0, 20);
    try {
      await setDoc(doc(db, 'customerSaves', user.uid), {
        savedCodes: nextCodes,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `customerSaves/${user.uid}`);
    }
  };

  const handlePreviewCustomerLink = (code: string) => {
    handleLookupTrackingCode(code);
    setViewMode('tracking');
    setCustomerPage('homepage');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJumpSection = useCallback((sectionId: string) => {
    window.setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  }, []);

  const handleSubmitCustomerDecision = async (
    decision: 'pay_clearance' | 'wait_30_days' | 'acknowledge_checkup',
    note: string,
  ) => {
    if (!user || !user.emailVerified || !activeCustomerPreview) return;
    const code = activeCustomerPreview.trackingNumber;

    if (!activeCodeInFirestore) {
      const localRecord: CustomerResponseRecord = {
        userId: user.uid,
        userEmail: user.email || '',
        customerName: user.displayName || 'Verified Consignee',
        decision,
        note: note.slice(0, 240),
        adminStatus: 'pending_review',
        adminReply: '',
      };
      setLocalResponses((prev) => ({ ...prev, [code]: localRecord }));
      setTrackedCustomerResponse(localRecord);
      return;
    }

    const responseRef = doc(db, 'shipments', code, 'customerResponse', user.uid);
    try {
      const existingSnap = await getDoc(responseRef);
      if (existingSnap.exists()) {
        await updateDoc(responseRef, {
          userEmail: (user.email || '').slice(0, 120),
          customerName: (user.displayName || 'Consignee').slice(0, 100),
          decision,
          note: note.slice(0, 240),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(responseRef, {
          userId: user.uid,
          userEmail: (user.email || '').slice(0, 120),
          customerName: (user.displayName || 'Consignee').slice(0, 100),
          decision,
          note: note.slice(0, 240),
          adminStatus: 'pending_review',
          adminReply: '',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `shipments/${code}/customerResponse/${user.uid}`,
      );
    }
  };

  const handleAdminUpdateCustomerResponse = async (
    shipmentCode: string,
    targetUserId: string,
    adminStatus: CustomerResponseRecord['adminStatus'],
    adminReply: string,
  ) => {
    if (!user || !user.emailVerified) return;
    const responseRef = doc(db, 'shipments', shipmentCode, 'customerResponse', targetUserId);
    try {
      await updateDoc(responseRef, {
        adminStatus,
        adminReply: adminReply.trim().slice(0, 240),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `shipments/${shipmentCode}/customerResponse/${targetUserId}`,
      );
    }
  };

  const activeAdminBundle: FullShipmentBundle = useMemo(() => {
    const cloudMatch = adminShipments.find((s) => s.trackingNumber === selectedAdminCode);
    if (user && cloudMatch) {
      return {
        preview: cloudMatch,
        dossier: adminDossier || normalizeDossier(DEFAULT_BERLIN_OMAHA_BUNDLE.dossier),
        roadUpdates: adminUpdates,
      };
    }
    return (
      showcaseBundlesMap[selectedAdminCode] ||
      showcaseBundlesMap[DEFAULT_BERLIN_OMAHA_BUNDLE.preview.trackingNumber]
    );
  }, [user, adminShipments, selectedAdminCode, adminDossier, adminUpdates, showcaseBundlesMap]);

  const activeCustomerBundleDossier = useMemo(() => {
    if (!user || !user.emailVerified || !activeCustomerPreview) return null;
    if (trackedDossier) return trackedDossier;
    const localShowcase = showcaseBundlesMap[activeCustomerPreview.trackingNumber];
    return localShowcase ? normalizeDossier(localShowcase.dossier) : null;
  }, [user, activeCustomerPreview, trackedDossier, showcaseBundlesMap]);

  const activeCustomerRoadUpdates = useMemo(() => {
    if (!user || !user.emailVerified || !activeCustomerPreview) return [];
    if (trackedUpdates.length > 0) return trackedUpdates;
    const localShowcase = showcaseBundlesMap[activeCustomerPreview.trackingNumber];
    return localShowcase ? localShowcase.roadUpdates : [];
  }, [user, activeCustomerPreview, trackedUpdates, showcaseBundlesMap]);

  const activePasscodeHash =
    remotePasscodeHash || localPasscodeHash || DEFAULT_ADMIN_PASSCODE_HASH;

  const handleFooterGoogleTap = () => {
    if (logoResetTimerRef.current) {
      window.clearTimeout(logoResetTimerRef.current);
    }
    const nextCount = logoClickCountRef.current + 1;
    logoClickCountRef.current = nextCount;

    if (nextCount >= 10) {
      logoClickCountRef.current = 0;
      setTerminalModalOpen(true);
      return;
    }

    logoResetTimerRef.current = window.setTimeout(() => {
      logoClickCountRef.current = 0;
    }, 6000);
  };

  const handleUpdatePasscodeHash = async (nextHash: string): Promise<boolean> => {
    setLocalPasscodeHash(nextHash);
    setLocalPasscodeHashState(nextHash);
    if (user && user.emailVerified && user.email === ADMIN_EMAIL) {
      try {
        await setDoc(doc(db, 'adminConfig', 'terminal'), {
          passcodeHash: nextHash,
          updatedAt: serverTimestamp(),
        });
        setRemotePasscodeHash(nextHash);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  };

  const handleExitAdmin = () => {
    setAdminUnlocked(false);
    setViewMode('tracking');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleHeaderSignIn = async () => {
    try {
      await signInWithGoogle();
      setCustomerPage('dashboard');
    } catch {
      // User closed popup or cancelled sign-in
    }
  };

  return (
    <div id="top" className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Header
        carrierProfile={carrierProfile}
        viewMode={adminUnlocked ? viewMode : 'tracking'}
        customerPage={customerPage}
        adminUnlocked={adminUnlocked}
        user={user}
        savedCount={savedCodes.length}
        onChangeCustomerPage={(page) => {
          setCustomerPage(page);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onTriggerSignIn={handleHeaderSignIn}
        onExitAdmin={handleExitAdmin}
        onJumpSection={handleJumpSection}
      />

      <div className="flex-1">
        {viewMode === 'admin' && adminUnlocked ? (
          <AdminConsole
            user={user}
            authReady={authReady}
            carrierProfile={carrierProfile}
            shipments={adminShipments}
            activeBundle={activeAdminBundle}
            customerResponses={
              adminShipments.some((s) => s.trackingNumber === activeAdminBundle.preview.trackingNumber)
                ? adminCustomerResponses
                : localResponses[activeAdminBundle.preview.trackingNumber]
                  ? [localResponses[activeAdminBundle.preview.trackingNumber]]
                  : []
            }
            activePasscodeHash={activePasscodeHash}
            onSelectShipment={(code) => setSelectedAdminCode(code)}
            onUpdateLocalBundle={(updated) =>
              setShowcaseBundlesMap((prev) => ({
                ...prev,
                [updated.preview.trackingNumber]: updated,
              }))
            }
            onUpdateLocalCarrierProfile={setCarrierProfile}
            onPreviewCustomerLink={handlePreviewCustomerLink}
            onUpdatePasscodeHash={handleUpdatePasscodeHash}
            onUpdateCustomerResponse={handleAdminUpdateCustomerResponse}
            onLockAdmin={handleExitAdmin}
          />
        ) : (
          <CustomerTrackingView
            carrierProfile={carrierProfile}
            user={user}
            authReady={authReady}
            pageMode={user && user.emailVerified ? customerPage : 'homepage'}
            onChangePageMode={setCustomerPage}
            preview={activeCustomerPreview}
            dossier={activeCustomerBundleDossier}
            roadUpdates={activeCustomerRoadUpdates}
            customerResponse={
              user && user.emailVerified
                ? trackedCustomerResponse ||
                  (activeCustomerPreview
                    ? localResponses[activeCustomerPreview.trackingNumber] || null
                    : null)
                : null
            }
            savedCodes={savedCodes}
            savedShipmentPreviews={savedShipmentPreviews}
            loading={trackedLoading}
            dossierLoading={dossierLoading}
            lookupError={lookupError}
            onLookupTrackingCode={handleLookupTrackingCode}
            onToggleSaveCode={handleToggleSaveCode}
            onSubmitCustomerDecision={handleSubmitCustomerDecision}
          />
        )}
      </div>

      <footer className="no-print border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-6 py-6 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span>
            © 2026 {carrierProfile.legalName} · {carrierProfile.berlinHqAddress}
          </span>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <span>
              {carrierProfile.registrationLine} · {carrierProfile.dispatchPhone}
            </span>
            <button
              type="button"
              onClick={handleFooterGoogleTap}
              aria-label="Google verified portal"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer select-none"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.22 7.21 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.02 14.03a7.17 7.17 0 0 1 0-4.06V6.83H1.01a11.98 11.98 0 0 0 0 10.34l4.01-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.83c1.79 0 3.4.61 4.66 1.82l3.49-3.49C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.78 1.01 6.83l4.01 3.14C6 7.02 8.75 4.83 12 4.83Z"
                />
              </svg>
              <span className="font-medium text-slate-600">Google</span>
            </button>
          </div>
        </div>
      </footer>

      <AdminTerminalModal
        isOpen={terminalModalOpen}
        expectedHash={activePasscodeHash}
        onClose={() => setTerminalModalOpen(false)}
        onUnlock={() => {
          setTerminalModalOpen(false);
          setAdminUnlocked(true);
          setViewMode('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    </div>
  );
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const GOOGLE_MAPS_LIBRARIES = ['marker', 'routes', 'streetView', 'maps3d', 'places'];

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  return (
    <ErrorBoundary>
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <APIProvider
        apiKey={GOOGLE_MAPS_API_KEY}
        language="en"
        region="US"
        libraries={GOOGLE_MAPS_LIBRARIES}
      >
        <AppContent />
      </APIProvider>
    </ErrorBoundary>
  );
}
