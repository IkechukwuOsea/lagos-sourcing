# Firestore Rules proposal — review only

Status: **Draft only. Do not publish to Firebase yet.** The user previously confirmed that the uploaded rules text matched the deployed Firebase rules on 23 December 2026. This is historical confirmation only; compare against the current live rules before deployment.

This proposal is based on the Firestore Rules text uploaded on 23 December 2026 (Pasted text(5).txt). The repository's current main branch does not contain a tracked firestore.rules file, so this draft is deliberately stored under docs/ rather than at the Firebase CLI default path.

## Changes proposed in proposed-firestore.rules

1. Adds isVerifiedVendor() and vendorIsCurrentlyVerified(vendorId) helpers.
2. Requires a currently verified vendor when:
   - a client creates an order for that vendor;
   - a vendor invoices, declines, ships or marks an order in transit;
   - a client changes an invoice to escrow_funded;
   - a vendor creates or updates shipment data.
3. Tightens shipment updates so they are only allowed for the owning vendor while the linked order is shipped or in_transit.
4. Requires item descriptions to be non-empty and at most 1,000 characters; dispute reasons are limited to 1,500 characters.
5. Tightens order-history creation: the history status must equal the order's resulting status in the same atomic write, and the order status must actually have changed (or be newly created).
6. Keeps the existing order fields and workflow statuses; it does not add vendorName to the order create whitelist.
7. Does not introduce automatic escrow release, payment settlement, arbitrary amount caps, or new financial behavior.

## Important issues this rules-only proposal does NOT solve

### A. Vendor phone-number privacy — schema migration required

The current users/{uid} document stores both public vendor listing fields and private contact details such as phone. Firestore Rules cannot hide individual fields from a reader who can read the document. The existing rule allowing clients to read verified vendor user documents therefore exposes the phone field to direct Firestore reads, even if the UI does not display it.

Required follow-up: move public listing fields to a separate vendorPublicProfiles/{uid} document and keep phone/contact details in a private document readable only by the vendor and authorized admins. Update vendor profile writes and client vendor-directory reads before tightening the users read rule.

### B. Dispute admin-notes privacy — schema migration required

The current dispute document contains adminNotes alongside fields clients and vendors need to read. Firestore Rules cannot field-mask that field. The participant read rule therefore exposes it through direct document reads.

Required follow-up: move internal notes to a separate admin-only document/collection (for example disputePrivate/{orderId}), update admin read/write code, migrate any existing notes, and only then remove adminNotes from participant-readable dispute documents.

### C. Compatibility / deployment checks required

- The user previously confirmed on 23 December 2026 that the uploaded rules text matched the deployed rules. This must be re-confirmed against the current live rules before rollout. The repository still has no tracked Firebase Rules file; this proposal remains under docs/ and is not wired to Firebase CLI deployment.
- Frontend compatibility was inspected in index.html on main: order creation, invoice, decline, cancellation, funding, shipping, in-transit, receipt confirmation, dispute creation and dispute resolution all write the order status and corresponding orderHistory entry in the same writeBatch. Shipment creation is batched with the shipped order update; marking in-transit batches the order update and shipment merge. This matches the proposal's atomic-write assumptions.
- The stricter shipment update check reads the pre-write order state; the current mark-in-transit batch moves the order from shipped to in_transit, so the pre-write state is shipped and satisfies the proposed condition.
- No Firebase Emulator Suite / Rules Playground compile or integration tests have been run. The GitHub UI JavaScript Actions workflow does not compile or prove Firestore Rules correctness.
- The draft has not been run through the Firebase Emulator Suite or the Firestore Rules Playground. GitHub's current UI JavaScript checks do not compile or prove Firestore Rules correctness.
- Existing verified vendors and active orders must be tested before deployment; de-verification intentionally blocks vendor workflow actions and blocks new client funding, while leaving client/vendor order reads available.

## Required test matrix before any deployment

| Scenario | Expected result |
|---|---|
| Unverified vendor creates or updates an order | Denied |
| Verified vendor performs an allowed workflow transition | Allowed |
| Vendor is de-verified, then attempts an order transition | Denied |
| Client funds an invoice while vendor remains verified | Allowed |
| Client attempts to fund after vendor is de-verified | Denied |
| Vendor creates shipment for own funded order and marks it shipped in the same batch | Allowed |
| Vendor updates shipment for an unrelated order | Denied |
| Vendor updates shipment after the linked order leaves shipped/in_transit | Denied |
| Participant creates history whose status does not match resulting order status | Denied |
| Participant creates a history entry without a corresponding order status change | Denied |
| Client/vendor reads another user's private profile | Denied |
| Client/vendor reads admin-only dispute notes | Denied |

The last two privacy tests cannot pass until the schema migrations in A and B are completed.

## Deployment boundary

This PR is a review artifact only. Do not copy this file into Firebase Console, do not run firebase deploy, and do not merge it as a deployment instruction. First complete the emulator tests and the two privacy schema migrations, then review a final consolidated ruleset and rollout plan.
