/**
 * Security rules verification suite covering the Dirty Dozen payloads against DRAFT_firestore.rules / firestore.rules.
 * Used as the Phase 0 verification spec for Crestline Freight Dispatch Tracker.
 */

export const DIRTY_DOZEN_CASES = [
  { name: 'unauthenticated_create', expected: 'PERMISSION_DENIED' },
  { name: 'unauthenticated_list', expected: 'PERMISSION_DENIED' },
  { name: 'unverified_email_create', expected: 'PERMISSION_DENIED' },
  { name: 'identity_spoofing_owner_id', expected: 'PERMISSION_DENIED' },
  { name: 'shadow_field_injection', expected: 'PERMISSION_DENIED' },
  { name: 'oversized_id_or_string', expected: 'PERMISSION_DENIED' },
  { name: 'client_timestamp_spoofing', expected: 'PERMISSION_DENIED' },
  { name: 'cross_user_update', expected: 'PERMISSION_DENIED' },
  { name: 'immutable_owner_or_tracking_mutation', expected: 'PERMISSION_DENIED' },
  { name: 'terminal_delivered_state_bypass', expected: 'PERMISSION_DENIED' },
  { name: 'unbounded_array_overflow', expected: 'PERMISSION_DENIED' },
  { name: 'admin_collection_privilege_escalation', expected: 'PERMISSION_DENIED' }
];
