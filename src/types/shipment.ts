export type ShipmentStatus =
  | 'dispatched'
  | 'in_transit'
  | 'paused'
  | 'customs_hold'
  | 'out_for_delivery'
  | 'delivered';

export type HoldCategory =
  | 'none'
  | 'security_hold'
  | 'road_block'
  | 'customs_clearance'
  | 'review_pending';

export type ServiceLevel =
  | 'Priority Transatlantic Express'
  | 'Priority Dedicated'
  | 'Express Line Haul'
  | 'Standard Private Freight';

export type CheckpointCheckStatus = 'cleared' | 'inspection' | 'hold' | 'pending';

export type SecurityCheckStatus =
  | 'verified'
  | 'inspection_required'
  | 'hold_active'
  | 'cleared';

export interface RouteCheckpoint {
  id: string;
  city: string;
  state: string;
  mileMarker: number;
  lat: number;
  lng: number;
  note: string;
  checkStatus?: CheckpointCheckStatus;
}

export interface RoadUpdateItem {
  id: string;
  shipmentId: string;
  locationLabel: string;
  mileMarker: number;
  timestampLabel: string;
  caption: string;
  imageUrl: string;
  imageSourceType: 'preset' | 'url' | 'upload';
  checkpointType: 'hub' | 'highway' | 'inspection' | 'approach' | 'handoff';
  createdAt?: unknown;
}

export interface ShipmentPreview {
  trackingNumber: string;
  ownerId: string;
  carrierName: string;
  branchLabel: string;
  serviceLevel: ServiceLevel;
  originLabel: string;
  destinationCityState: string;
  totalDistanceMiles: number;
  distanceCoveredMiles: number;
  speedMph: number;
  status: ShipmentStatus;
  holdCategory: HoldCategory;
  isPaused: boolean;
  pauseReason: string;
  estimatedArrival: string;
  currentLocationLabel: string;
  checkpoints: RouteCheckpoint[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateDossier {
  recipientName: string;
  destinationStreetAddress: string;
  cargoDescription: string;
  weightLbs: number;
  sealNumber: string;
  vehicleUnit: string;
  driverAlias: string;
  billOfLadingNumber: string;
  deliveryInstructions: string;
  holdTitle: string;
  clearanceFeeUsd: number;
  clearancePaid: boolean;
  releaseRequirements: string;
  waitReviewDays: number;
  reshipmentFeeUsd: number;
  securityCheckStatus: SecurityCheckStatus;
  securityFacility: string;
  securityCheckNote: string;
  securityOfficerRef: string;
  lastCheckupLabel: string;
  allowWaitReviewOption: boolean;
  updatedAt?: unknown;
}

export interface CustomerResponseRecord {
  userId: string;
  userEmail: string;
  customerName: string;
  decision: 'pay_clearance' | 'wait_30_days' | 'acknowledge_checkup';
  note: string;
  adminStatus: 'pending_review' | 'acknowledged' | 'clearance_confirmed' | 'review_scheduled';
  adminReply: string;
  updatedAt?: unknown;
}

export interface FullShipmentBundle {
  preview: ShipmentPreview;
  dossier: PrivateDossier;
  roadUpdates: RoadUpdateItem[];
}

export interface CarrierProfile {
  legalName: string;
  shortName: string;
  registrationLine: string;
  berlinHqAddress: string;
  usBranchSummary: string;
  dispatchPhone: string;
  dispatchEmail: string;
  coverageNote: string;
  updatedAt?: unknown;
}
