# Security Specification — Crestline Freight Dispatch Tracker

## 1. Data Invariants
1. Every document in `/shipments/{shipmentId}` must have a valid alphanumeric/hyphen ID (`^[A-Z0-9-]+$`, max 32 chars) matching `trackingNumber`.
2. `ownerId` on creation must strictly equal `request.auth.uid`, and `email_verified` must be `true`.
3. `ownerId`, `trackingNumber`, and `createdAt` are immutable after document creation.
4. `createdAt` (on create) and `updatedAt` (on create and update) must equal `request.time`.
5. No unauthenticated `list` queries are permitted on `/shipments`. Public customers may only `get` a single shipment by its exact private tracking link ID.
6. `checkpoints` is strictly bounded between 2 and 10 items; `liveUpdates` is strictly bounded between 0 and 12 items.
7. Once a shipment reaches `status == 'delivered'`, non-admin updates are blocked (Terminal State Locking).
8. No extra/shadow fields may be written (`hasOnly` enforced).

## 2. The "Dirty Dozen" Attack Payloads
1. Unauthenticated `create` on `/shipments/CLF-9999-US` -> PERMISSION_DENIED
2. Unauthenticated `list` on `/shipments` -> PERMISSION_DENIED
3. Unverified email user `create` (`email_verified: false`) -> PERMISSION_DENIED
4. Identity spoofing on `create` (`ownerId: "victim-uid"`) -> PERMISSION_DENIED
5. Shadow field injection (`isVerified: true` or `adminOverride: true`) -> PERMISSION_DENIED
6. Resource poisoning (2KB string in `shipmentId` or `cargoDescription`) -> PERMISSION_DENIED
7. Timestamp spoofing (`createdAt` or `updatedAt` set to client date instead of `request.time`) -> PERMISSION_DENIED
8. Cross-user update (User B updating User A's shipment) -> PERMISSION_DENIED
9. Immortality violation (mutating `ownerId`, `trackingNumber`, or `createdAt` on update) -> PERMISSION_DENIED
10. Terminal state bypass (non-admin updating a `delivered` shipment) -> PERMISSION_DENIED
11. Unbounded array attack (`liveUpdates` with 13+ items or `checkpoints` with 1 item) -> PERMISSION_DENIED
12. Privilege escalation (user writing to `/admins/{uid}`) -> PERMISSION_DENIED
