import type {
  CarrierProfile,
  FullShipmentBundle,
  RoadUpdateItem,
  RouteCheckpoint,
} from '../types/shipment';

export const DEFAULT_CARRIER_PROFILE: CarrierProfile = {
  legalName: 'Kessler & Reed Spedition GmbH',
  shortName: 'Kessler & Reed',
  registrationLine: 'EORI: DE-492817403 · USDOT #3849201 · MC-1492803-C',
  berlinHqAddress: 'Am Nordhafen 18, 10557 Berlin, Germany',
  usBranchSummary:
    'Newark Port Gateway (NJ) · Chicago Line-Haul Desk (IL) · Omaha Midwest Relay (NE)',
  dispatchPhone: '+49 30 555-0184 · (402) 555-0148',
  dispatchEmail: 'dispatch@kessler-reed.com',
  coverageNote: '$2,500,000 Transatlantic & Interstate Cargo Coverage',
};

export interface CarrierDivisionOption {
  id: string;
  carrierName: string;
  branchLabel: string;
}

export const CARRIER_DIVISION_OPTIONS: CarrierDivisionOption[] = [
  {
    id: 'berlin-omaha',
    carrierName: 'Kessler & Reed Spedition GmbH',
    branchLabel: 'Berlin HQ · Transatlantic & Omaha Relay',
  },
  {
    id: 'newark-gateway',
    carrierName: 'Kessler & Reed North America',
    branchLabel: 'Port Newark Customs & East Coast Desk',
  },
  {
    id: 'midwest-haul',
    carrierName: 'Kessler & Reed Midwest Line-Haul',
    branchLabel: 'Chicago Hub · I-80 Corridor Division',
  },
  {
    id: 'priority-express',
    carrierName: 'Kessler & Reed Priority Express',
    branchLabel: 'Dedicated Air-to-Road Courier Unit',
  },
];

export interface RoadPhotoAsset {
  id: string;
  label: string;
  checkpointType: RoadUpdateItem['checkpointType'];
  imageUrl: string;
}

export const ROAD_PHOTO_LIBRARY: RoadPhotoAsset[] = [
  {
    id: 'berlin-hq',
    label: 'Berlin Am Nordhafen HQ',
    checkpointType: 'hub',
    imageUrl: '/src/assets/images/loc_berlin_hq_1797596076685.jpg',
  },
  {
    id: 'hamburg-port',
    label: 'Hamburg Elbe Export Terminal',
    checkpointType: 'hub',
    imageUrl: '/src/assets/images/loc_hamburg_port_1797596080024.jpg',
  },
  {
    id: 'newark-gateway',
    label: 'Port Newark Customs Gateway',
    checkpointType: 'inspection',
    imageUrl: '/src/assets/images/loc_newark_gateway_1797596078207.jpg',
  },
  {
    id: 'highway',
    label: 'Interstate Line-Haul Transit',
    checkpointType: 'highway',
    imageUrl: '/src/assets/images/checkpoint_interstate_midwest_1797593636756.jpg',
  },
  {
    id: 'inspection',
    label: 'Midwest Weigh & Relay Station',
    checkpointType: 'inspection',
    imageUrl: '/src/assets/images/checkpoint_weigh_station_1797593637355.jpg',
  },
  {
    id: 'approach',
    label: 'Metropolitan Corridor Approach',
    checkpointType: 'approach',
    imageUrl: '/src/assets/images/checkpoint_urban_approach_1797593635449.jpg',
  },
  {
    id: 'omaha-dock',
    label: 'Omaha Commercial Receiving Bay',
    checkpointType: 'handoff',
    imageUrl: '/src/assets/images/loc_omaha_receiving_1797596079865.jpg',
  },
  {
    id: 'handoff',
    label: 'Receiving Dock Custody Scan',
    checkpointType: 'handoff',
    imageUrl: '/src/assets/images/checkpoint_delivery_handoff_1797593637336.jpg',
  },
  {
    id: 'bay-dispatch',
    label: 'Origin Terminal Loading Bay',
    checkpointType: 'hub',
    imageUrl: '/src/assets/images/checkpoint_hub_dispatch_1797593637006.jpg',
  },
];

export interface CorridorPreset {
  id: string;
  label: string;
  originLabel: string;
  destinationCityState: string;
  defaultStreetAddress: string;
  totalDistanceMiles: number;
  serviceLevel: FullShipmentBundle['preview']['serviceLevel'];
  checkpoints: RouteCheckpoint[];
}

export const CORRIDOR_PRESETS: CorridorPreset[] = [
  {
    id: 'ber-oma',
    label: 'Berlin, Germany to Omaha, NE (Transatlantic + I-80)',
    originLabel: 'Berlin, Germany',
    destinationCityState: 'Omaha, NE 68110',
    defaultStreetAddress: '1465 Evans St, Omaha, Nebraska 68110',
    totalDistanceMiles: 5274,
    serviceLevel: 'Priority Transatlantic Express',
    checkpoints: [
      {
        id: 'cp-1',
        city: 'Berlin',
        state: 'DE',
        mileMarker: 0,
        lat: 52.52,
        lng: 13.405,
        note: 'Am Nordhafen 18 Export Hub — Seal & Manifest Verified',
        checkStatus: 'cleared',
      },
      {
        id: 'cp-2',
        city: 'Hamburg',
        state: 'DE',
        mileMarker: 179,
        lat: 53.5511,
        lng: 9.9937,
        note: 'Elbe Export Terminal & Atlantic Container Loading',
        checkStatus: 'cleared',
      },
      {
        id: 'cp-3',
        city: 'Newark',
        state: 'NJ',
        mileMarker: 4020,
        lat: 40.7357,
        lng: -74.1724,
        note: 'Port Newark US Customs Bonded Clearance',
        checkStatus: 'cleared',
      },
      {
        id: 'cp-4',
        city: 'Chicago',
        state: 'IL',
        mileMarker: 4808,
        lat: 41.8781,
        lng: -87.6298,
        note: 'Midwest Line-Haul Relay & Axle Inspection',
        checkStatus: 'inspection',
      },
      {
        id: 'cp-5',
        city: 'Omaha',
        state: 'NE',
        mileMarker: 5274,
        lat: 41.2814,
        lng: -95.9367,
        note: 'Omaha North Receiving Corridor (Final Delivery)',
        checkStatus: 'pending',
      },
    ],
  },
  {
    id: 'den-chi',
    label: 'Denver, CO to Chicago, IL (I-80 / I-76 Corridor)',
    originLabel: 'Denver, CO',
    destinationCityState: 'Chicago, IL 60646',
    defaultStreetAddress: '6100 W Touhy Ave, Chicago, IL 60646',
    totalDistanceMiles: 1004,
    serviceLevel: 'Priority Dedicated',
    checkpoints: [
      { id: 'cp-1', city: 'Denver', state: 'CO', mileMarker: 0, lat: 39.7392, lng: -104.9903, note: 'Mountain Hub Dispatch', checkStatus: 'cleared' },
      { id: 'cp-2', city: 'North Platte', state: 'NE', mileMarker: 268, lat: 41.1239, lng: -100.7654, note: 'I-80 Eastbound Fuel & Seal Check', checkStatus: 'cleared' },
      { id: 'cp-3', city: 'Omaha', state: 'NE', mileMarker: 536, lat: 41.2565, lng: -95.9345, note: 'Missouri River Weigh & Relay', checkStatus: 'cleared' },
      { id: 'cp-4', city: 'Des Moines', state: 'IA', mileMarker: 675, lat: 41.5868, lng: -93.625, note: 'Central Plains Line-Haul Scan', checkStatus: 'cleared' },
      { id: 'cp-5', city: 'Chicago', state: 'IL', mileMarker: 1004, lat: 41.8781, lng: -87.6298, note: 'Midwest Private Receiving Terminal', checkStatus: 'pending' },
    ],
  },
  {
    id: 'lax-dal',
    label: 'Los Angeles, CA to Dallas, TX (I-10 / I-20 Corridor)',
    originLabel: 'Los Angeles, CA',
    destinationCityState: 'Dallas, TX 75207',
    defaultStreetAddress: '2140 Stemmons Fwy, Dallas, TX 75207',
    totalDistanceMiles: 1435,
    serviceLevel: 'Express Line Haul',
    checkpoints: [
      { id: 'cp-1', city: 'Los Angeles', state: 'CA', mileMarker: 0, lat: 34.0522, lng: -118.2437, note: 'Pacific Basin Cargo Gate', checkStatus: 'cleared' },
      { id: 'cp-2', city: 'Phoenix', state: 'AZ', mileMarker: 372, lat: 33.4484, lng: -112.074, note: 'Sonoran Corridor Inspection', checkStatus: 'cleared' },
      { id: 'cp-3', city: 'El Paso', state: 'TX', mileMarker: 802, lat: 31.7619, lng: -106.485, note: 'West Texas Relay Hub', checkStatus: 'pending' },
      { id: 'cp-4', city: 'Abilene', state: 'TX', mileMarker: 1252, lat: 32.4487, lng: -99.7331, note: 'I-20 Eastbound Express Scan', checkStatus: 'pending' },
      { id: 'cp-5', city: 'Dallas', state: 'TX', mileMarker: 1435, lat: 32.7767, lng: -96.797, note: 'North Texas Distribution Dock', checkStatus: 'pending' },
    ],
  },
  {
    id: 'atl-ewr',
    label: 'Atlanta, GA to Newark, NJ (I-85 / I-95 Corridor)',
    originLabel: 'Atlanta, GA',
    destinationCityState: 'Newark, NJ 07114',
    defaultStreetAddress: '140 Port Newark Blvd, Newark, NJ 07114',
    totalDistanceMiles: 862,
    serviceLevel: 'Standard Private Freight',
    checkpoints: [
      { id: 'cp-1', city: 'Atlanta', state: 'GA', mileMarker: 0, lat: 33.749, lng: -84.388, note: 'Southeast Freight Terminal', checkStatus: 'cleared' },
      { id: 'cp-2', city: 'Charlotte', state: 'NC', mileMarker: 245, lat: 35.2271, lng: -80.8431, note: 'Piedmont Relay Checkpoint', checkStatus: 'cleared' },
      { id: 'cp-3', city: 'Richmond', state: 'VA', mileMarker: 534, lat: 37.5407, lng: -77.436, note: 'I-95 Northbound Weigh Station', checkStatus: 'pending' },
      { id: 'cp-4', city: 'Baltimore', state: 'MD', mileMarker: 682, lat: 39.2904, lng: -76.6122, note: 'Chesapeake Corridor Approach', checkStatus: 'pending' },
      { id: 'cp-5', city: 'Newark', state: 'NJ', mileMarker: 862, lat: 40.7357, lng: -74.1724, note: 'Tri-State Port Gateway Dock', checkStatus: 'pending' },
    ],
  },
];

export const DEFAULT_DOSSIER_SECURITY_FIELDS = {
  securityCheckStatus: 'verified' as const,
  securityFacility: 'Port Newark Bonded Customs Gateway',
  securityCheckNote:
    'Tamper-evident cargo seal verified intact; axle weight and export manifest cleared for US interstate corridor.',
  securityOfficerRef: 'Inspector M. Weber · EU-4419',
  lastCheckupLabel: 'Dec 18, 2026 · 10:15 EST',
  allowWaitReviewOption: true,
};

export function normalizeDossier(raw: Partial<FullShipmentBundle['dossier']> | null | undefined): FullShipmentBundle['dossier'] {
  const base = DEFAULT_BERLIN_OMAHA_BUNDLE.dossier;
  return {
    ...base,
    ...(raw || {}),
    securityCheckStatus: raw?.securityCheckStatus || DEFAULT_DOSSIER_SECURITY_FIELDS.securityCheckStatus,
    securityFacility: raw?.securityFacility ?? DEFAULT_DOSSIER_SECURITY_FIELDS.securityFacility,
    securityCheckNote: raw?.securityCheckNote ?? DEFAULT_DOSSIER_SECURITY_FIELDS.securityCheckNote,
    securityOfficerRef: raw?.securityOfficerRef ?? DEFAULT_DOSSIER_SECURITY_FIELDS.securityOfficerRef,
    lastCheckupLabel: raw?.lastCheckupLabel ?? DEFAULT_DOSSIER_SECURITY_FIELDS.lastCheckupLabel,
    allowWaitReviewOption:
      typeof raw?.allowWaitReviewOption === 'boolean' ? raw.allowWaitReviewOption : true,
  };
}

export const DEFAULT_BERLIN_OMAHA_BUNDLE: FullShipmentBundle = {
  preview: {
    trackingNumber: 'KRS-7419-DE',
    ownerId: 'showcase-dispatch',
    carrierName: 'Kessler & Reed Spedition GmbH',
    branchLabel: 'Berlin HQ · Transatlantic & Omaha Relay',
    serviceLevel: 'Priority Transatlantic Express',
    originLabel: 'Berlin, Germany',
    destinationCityState: 'Omaha, NE 68110',
    totalDistanceMiles: 5274,
    distanceCoveredMiles: 4465,
    speedMph: 63,
    status: 'in_transit',
    holdCategory: 'none',
    isPaused: false,
    pauseReason: '',
    estimatedArrival: 'Dec 19, 2026 · 15:15 CST',
    currentLocationLabel: 'I-80 Westbound · Approaching Chicago Relay, IL',
    checkpoints: CORRIDOR_PRESETS[0].checkpoints,
  },
  dossier: {
    recipientName: 'Evans Corridor Receiving Desk',
    destinationStreetAddress: '1465 Evans St, Omaha, Nebraska 68110',
    cargoDescription: 'Precision Industrial Calibration Crates (2 Sealed Units)',
    weightLbs: 740,
    sealNumber: 'DE-KR-88412',
    vehicleUnit: 'Unit KR-418 · Freightliner Cascadia',
    driverAlias: 'H. Lindqvist / T. Miller · DOT Certified',
    billOfLadingNumber: 'KR-BOL-2026-7419',
    deliveryInstructions:
      'Direct signature required upon arrival at 1465 Evans St receiving bay. Keep seal intact until inspection.',
    holdTitle: 'No Active Clearance Hold',
    clearanceFeeUsd: 0,
    clearancePaid: true,
    releaseRequirements:
      'Standard customs bond cleared at Port Newark Gateway. Proceed directly to Omaha receiving dock.',
    waitReviewDays: 30,
    reshipmentFeeUsd: 320,
    securityCheckStatus: 'verified',
    securityFacility: 'Port Newark Bonded Customs Gateway',
    securityCheckNote:
      'Tamper-evident seal #DE-KR-88412 verified; automated X-ray manifest and 740 lb weight matched.',
    securityOfficerRef: 'Inspector M. Weber · EU-4419',
    lastCheckupLabel: 'Dec 17, 2026 · 16:40 EST',
    allowWaitReviewOption: true,
  },
  roadUpdates: [
    {
      id: 'upd-ber-1',
      shipmentId: 'KRS-7419-DE',
      locationLabel: 'Berlin, Germany · Am Nordhafen 18 Dispatch HQ',
      mileMarker: 0,
      timestampLabel: 'Dec 14 · 07:30 CET',
      caption: 'Export consignment crated, customs-sealed (#DE-KR-88412), and dispatched toward Hamburg.',
      imageUrl: ROAD_PHOTO_LIBRARY[0].imageUrl,
      imageSourceType: 'preset',
      checkpointType: 'hub',
    },
    {
      id: 'upd-ber-2',
      shipmentId: 'KRS-7419-DE',
      locationLabel: 'Hamburg Elbe Export Terminal, Germany',
      mileMarker: 179,
      timestampLabel: 'Dec 14 · 14:10 CET',
      caption: 'Container cleared export gate 4 and staged onto transatlantic vessel manifest.',
      imageUrl: ROAD_PHOTO_LIBRARY[1].imageUrl,
      imageSourceType: 'preset',
      checkpointType: 'hub',
    },
    {
      id: 'upd-ber-3',
      shipmentId: 'KRS-7419-DE',
      locationLabel: 'Port Newark Gateway, NJ · US Customs Release',
      mileMarker: 4020,
      timestampLabel: 'Dec 17 · 16:40 EST',
      caption: 'US Customs bonded inspection cleared. Transferred onto Unit KR-418 for I-80 westbound haul.',
      imageUrl: ROAD_PHOTO_LIBRARY[2].imageUrl,
      imageSourceType: 'preset',
      checkpointType: 'inspection',
    },
    {
      id: 'upd-ber-4',
      shipmentId: 'KRS-7419-DE',
      locationLabel: 'I-80 Westbound · Midwest Line-Haul Corridor',
      mileMarker: 4465,
      timestampLabel: 'Dec 18 · 13:50 CST',
      caption: 'Unit KR-418 cruising westbound toward Chicago relay hub ahead of final leg to Omaha, NE.',
      imageUrl: ROAD_PHOTO_LIBRARY[3].imageUrl,
      imageSourceType: 'preset',
      checkpointType: 'highway',
    },
  ],
};

// Recent En-Route Showcase Packages for Homepage Slide Carousel
export const RECENT_ENROUTE_SLIDES: FullShipmentBundle[] = [
  DEFAULT_BERLIN_OMAHA_BUNDLE,
  {
    preview: {
      trackingNumber: 'KRS-5028-US',
      ownerId: 'showcase-dispatch',
      carrierName: 'Kessler & Reed North America',
      branchLabel: 'Port Newark Customs & East Coast Desk',
      serviceLevel: 'Priority Dedicated',
      originLabel: 'Hamburg, Germany',
      destinationCityState: 'Chicago, IL 60646',
      totalDistanceMiles: 4808,
      distanceCoveredMiles: 4020,
      speedMph: 0,
      status: 'customs_hold',
      holdCategory: 'customs_clearance',
      isPaused: true,
      pauseReason: 'Security & Road Block Clearance Hold at Port Newark Gate 3.',
      estimatedArrival: 'Pending Road Clearance',
      currentLocationLabel: 'Port Newark Bonded Inspection Gate, NJ',
      checkpoints: CORRIDOR_PRESETS[0].checkpoints.slice(1, 4).map((cp, idx) => ({
        ...cp,
        checkStatus: idx === 2 ? 'hold' : 'cleared',
      })),
    },
    dossier: {
      recipientName: 'Northside Precision Lab',
      destinationStreetAddress: '6100 W Touhy Ave, Chicago, IL 60646',
      cargoDescription: 'High-Voltage Optical Switchgear (1 Crate)',
      weightLbs: 510,
      sealNumber: 'DE-KR-50281',
      vehicleUnit: 'Unit KR-309 · Volvo VNL',
      driverAlias: 'K. Vance · DOT Certified',
      billOfLadingNumber: 'KR-BOL-2026-5028',
      deliveryInstructions: 'Requires clearance release prior to I-80 westbound departure.',
      holdTitle: 'Security & Interstate Road Clearance Hold',
      clearanceFeeUsd: 485,
      clearancePaid: false,
      releaseRequirements:
        '1. Settle $485.00 bonded road clearance fee to proceed immediately.\n2. Confirm consignee receiving bay contact.\n3. Or select 30-day company review before re-dispatch at revised freight rate.',
      waitReviewDays: 30,
      reshipmentFeeUsd: 340,
      securityCheckStatus: 'hold_active',
      securityFacility: 'Port Newark Customs Inspection Bay 3, NJ',
      securityCheckNote:
        'Secondary bonded corridor scan flagged for interstate road clearance release prior to I-80 dispatch.',
      securityOfficerRef: 'Supervisor D. Kowalski · CBP-NJ-882',
      lastCheckupLabel: 'Dec 18, 2026 · 10:15 EST',
      allowWaitReviewOption: true,
    },
    roadUpdates: [
      {
        id: 'upd-5028-1',
        shipmentId: 'KRS-5028-US',
        locationLabel: 'Hamburg Elbe Port, DE',
        mileMarker: 179,
        timestampLabel: 'Dec 15 · 09:00 CET',
        caption: 'Export container verified and dispatched for North Atlantic crossing.',
        imageUrl: ROAD_PHOTO_LIBRARY[1].imageUrl,
        imageSourceType: 'preset',
        checkpointType: 'hub',
      },
      {
        id: 'upd-5028-2',
        shipmentId: 'KRS-5028-US',
        locationLabel: 'Port Newark Customs Inspection, NJ',
        mileMarker: 4020,
        timestampLabel: 'Dec 18 · 10:15 EST',
        caption: 'Held at Gate 3 inspection bay pending road clearance settlement.',
        imageUrl: ROAD_PHOTO_LIBRARY[2].imageUrl,
        imageSourceType: 'preset',
        checkpointType: 'inspection',
      },
    ],
  },
  {
    preview: {
      trackingNumber: 'KRS-3194-US',
      ownerId: 'showcase-dispatch',
      carrierName: 'Kessler & Reed Midwest Line-Haul',
      branchLabel: 'Chicago Hub · I-80 Corridor Division',
      serviceLevel: 'Express Line Haul',
      originLabel: 'Denver, CO',
      destinationCityState: 'Chicago, IL 60646',
      totalDistanceMiles: 1004,
      distanceCoveredMiles: 912,
      speedMph: 58,
      status: 'out_for_delivery',
      holdCategory: 'none',
      isPaused: false,
      pauseReason: '',
      estimatedArrival: 'Dec 18, 2026 · 18:10 CST',
      currentLocationLabel: 'I-80 / I-294 Corridor · Approaching Chicago Metro',
      checkpoints: CORRIDOR_PRESETS[1].checkpoints,
    },
    dossier: {
      recipientName: 'Midwest Logistics Terminal',
      destinationStreetAddress: '6100 W Touhy Ave, Chicago, IL 60646',
      cargoDescription: 'Medical Diagnostic Modules (3 Sealed Cases)',
      weightLbs: 420,
      sealNumber: 'US-KR-31940',
      vehicleUnit: 'Unit KR-204 · Sprinter Express',
      driverAlias: 'R. Callahan · DOT Certified',
      billOfLadingNumber: 'KR-BOL-2026-3194',
      deliveryInstructions: 'Deliver to Bay 2 receiving clerk with photo scan.',
      holdTitle: 'No Active Hold',
      clearanceFeeUsd: 0,
      clearancePaid: true,
      releaseRequirements: 'Cleared for final-mile metropolitan approach.',
      waitReviewDays: 30,
      reshipmentFeeUsd: 210,
      securityCheckStatus: 'cleared',
      securityFacility: 'Chicago I-80 Relay & Weigh Facility',
      securityCheckNote:
        'All diagnostic crates verified intact; temperature and tamper seals passed final corridor check.',
      securityOfficerRef: 'Inspector R. Soto · IL-319',
      lastCheckupLabel: 'Dec 18, 2026 · 15:40 CST',
      allowWaitReviewOption: true,
    },
    roadUpdates: [
      {
        id: 'upd-3194-1',
        shipmentId: 'KRS-3194-US',
        locationLabel: 'Denver Terminal Bay 4, CO',
        mileMarker: 0,
        timestampLabel: 'Dec 17 · 06:00 MST',
        caption: 'Dispatched eastbound from Denver regional facility.',
        imageUrl: ROAD_PHOTO_LIBRARY[8].imageUrl,
        imageSourceType: 'preset',
        checkpointType: 'hub',
      },
      {
        id: 'upd-3194-2',
        shipmentId: 'KRS-3194-US',
        locationLabel: 'Chicago Metropolitan Approach, IL',
        mileMarker: 912,
        timestampLabel: 'Dec 18 · 16:45 CST',
        caption: 'Express van entering metro approach corridor ahead of final delivery.',
        imageUrl: ROAD_PHOTO_LIBRARY[5].imageUrl,
        imageSourceType: 'preset',
        checkpointType: 'approach',
      },
    ],
  },
];

export function generateTrackingCode(prefix = 'KRS', suffix = 'US'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  for (let i = 0; i < 4; i++) {
    part += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `${prefix}-${part}-${suffix}`;
}

export function interpolatePosition(
  checkpoints: RouteCheckpoint[],
  distanceCoveredMiles: number,
  totalDistanceMiles: number,
): { lat: number; lng: number; locationLabel: string; segmentIndex: number } {
  if (!checkpoints.length) {
    return { lat: 41.2814, lng: -95.9367, locationLabel: 'Interstate Dispatch Corridor', segmentIndex: 0 };
  }
  if (distanceCoveredMiles <= 0) {
    const first = checkpoints[0];
    return {
      lat: first.lat,
      lng: first.lng,
      locationLabel: `${first.city}, ${first.state} · Origin Terminal`,
      segmentIndex: 0,
    };
  }
  if (distanceCoveredMiles >= totalDistanceMiles) {
    const last = checkpoints[checkpoints.length - 1];
    return {
      lat: last.lat,
      lng: last.lng,
      locationLabel: `${last.city}, ${last.state} · Destination Terminal`,
      segmentIndex: checkpoints.length - 1,
    };
  }

  for (let i = 0; i < checkpoints.length - 1; i++) {
    const a = checkpoints[i];
    const b = checkpoints[i + 1];
    if (distanceCoveredMiles >= a.mileMarker && distanceCoveredMiles <= b.mileMarker) {
      const span = Math.max(1, b.mileMarker - a.mileMarker);
      const t = (distanceCoveredMiles - a.mileMarker) / span;
      const lat = a.lat + (b.lat - a.lat) * t;
      const lng = a.lng + (b.lng - a.lng) * t;
      const label =
        t < 0.25
          ? `Departing ${a.city}, ${a.state}`
          : t > 0.75
            ? `Approaching ${b.city}, ${b.state}`
            : `En route ${a.city}, ${a.state} → ${b.city}, ${b.state}`;
      return { lat, lng, locationLabel: label, segmentIndex: i };
    }
  }

  const last = checkpoints[checkpoints.length - 1];
  return {
    lat: last.lat,
    lng: last.lng,
    locationLabel: `${last.city}, ${last.state}`,
    segmentIndex: checkpoints.length - 1,
  };
}

export async function compressImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode the selected image.'));
    image.src = dataUrl;
  });

  const maxWidth = 840;
  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const targetWidth = Math.max(1, Math.round(img.width * scale));
  const targetHeight = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for photo compression.');
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let compressed = canvas.toDataURL('image/jpeg', 0.72);
  if (compressed.length > 240000) {
    compressed = canvas.toDataURL('image/jpeg', 0.5);
  }
  if (compressed.length > 255000) {
    throw new Error('Compressed image is still too large. Please pick a smaller photo.');
  }
  return compressed;
}
