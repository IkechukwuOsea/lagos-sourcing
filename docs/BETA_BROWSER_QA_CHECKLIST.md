# Beta browser QA checklist

This checklist supplements the automated UI and JavaScript checks. It is intentionally a manual test plan: static checks cannot prove that browser interactions, Firebase-backed workflows, or the published Pages site work end to end.

## Test setup

- [ ] Record the test date, browser/version, device, viewport, and network used.
- [ ] Test current Chrome and at least one additional supported browser where available.
- [ ] Test narrow mobile widths (360–390 px), tablet (768 px), laptop (1024 px), and desktop (1440 px).
- [ ] Use dedicated test accounts and non-production test data. Do not use real payment details or real customer information.
- [ ] Confirm the test environment and backend are approved for testing before creating or changing records.

## Public site and startup

- [ ] Open the published GitHub Pages URL in a fresh private/incognito session.
- [ ] Repeat on mobile data and Wi-Fi; record DNS, TLS, timeout, or application errors separately.
- [ ] Reload the page and verify the startup state resolves or displays a useful error rather than remaining indefinitely blank.
- [ ] Confirm there is no unintended horizontal scrolling at each viewport width.
- [ ] Verify the browser console has no uncaught JavaScript errors or failed required module loads.

## Authentication and role separation

- [ ] Register and sign in with a dedicated client test account.
- [ ] Register and sign in with a dedicated vendor test account.
- [ ] Verify an admin account can reach only the intended admin experience.
- [ ] Verify each role lands on the correct dashboard and sees only its permitted navigation and actions.
- [ ] Sign out, reload, and verify protected dashboard content is not left visible.
- [ ] Verify the inactivity sign-out behavior and that a fresh login is required afterward.
- [ ] Confirm invalid credentials and validation failures produce understandable, accessible feedback.

## Client journey

- [ ] Find and inspect vendor listings and vendor profile details.
- [ ] Submit a sourcing request using valid test data.
- [ ] Verify required fields and invalid values are handled clearly.
- [ ] Review a vendor quote/invoice and confirm the displayed amounts are understandable.
- [ ] Exercise the simulated escrow state only with test data; do not treat it as a real payment.
- [ ] Follow order and shipment status updates through the client view.
- [ ] Test cancellation and dispute entry points where the test account and order state permit them.
- [ ] Confirm order details and printable receipt output are readable.

## Vendor journey

- [ ] Complete vendor profile details and verify the profile renders correctly.
- [ ] Test supported profile-image selection, preview, removal, and failure feedback in an approved test environment.
- [ ] Find an eligible sourcing request and submit a quote.
- [ ] Verify invoice item cost must be greater than zero and delivery cost must be supplied and non-negative.
- [ ] Verify invalid or missing amounts do not submit.
- [ ] Progress an eligible test order through sourcing and shipment updates using only the allowed state transitions.
- [ ] Confirm the vendor cannot manually skip required workflow stages.

## Admin journey

- [ ] Verify the admin dashboard and order/dispute tables render at mobile and desktop widths.
- [ ] Verify status, vendor verification, and dispute actions are available only to the intended admin role.
- [ ] Check empty, loading, error, and populated states.
- [ ] Confirm actions provide clear success/failure feedback and do not silently fail.

## Accessibility and responsive behavior

- [ ] Complete sign-in, request, quote, and settings interactions using keyboard only.
- [ ] Confirm focus indicators remain visible and tab order follows the visual order.
- [ ] Open Account Settings, tab in both directions, and verify focus remains inside the dialog.
- [ ] Close Account Settings with Escape and verify focus returns to its trigger.
- [ ] Confirm screen readers announce loading/status updates and validation errors.
- [ ] Check labels, accessible names, dialog title, table headers, and meaningful image alternatives.
- [ ] Enable reduced motion and confirm non-essential animation is reduced.
- [ ] Check controls remain usable without clipping or overlap at all listed viewport widths; touch targets should be comfortably tappable.

## Release evidence and sign-off

For each failed check, record the role, steps, expected result, actual result, browser/device, viewport, timestamp, and a screenshot with personal data removed.

- [ ] All critical journeys pass with dedicated test accounts.
- [ ] No unresolved critical or high-severity frontend defects remain.
- [ ] GitHub Actions UI/syntax checks pass on the exact release commit.
- [ ] GitHub Pages deployment succeeds for the exact release commit.
- [ ] Published site is reachable from the intended user networks.
- [ ] Backend/security review is completed separately before production use.

## Current beta blocker: client sourcing request submission

- [ ] Repeat a client request against the approved Firebase test project after the backend rules review.
- [ ] Confirm the order document and its initial `requested` history entry are both created successfully.
- [ ] Confirm a permission-denied response is no longer returned for an otherwise valid client request.

**Observed during beta preparation (11 December 2026):** the client request form rendered, but submission displayed “Permission denied by Firestore security rules.” The frontend submits an atomic batch containing an `orders` document and an `orderHistory` document. A denial of either write rejects the whole batch. The frontend cannot determine which write was denied from this generic Firebase error.

**Required manual backend handoff:** review the live Firestore rules and authenticated test-user/profile state for both collections, including the client ownership and vendor association checks. Keep the rules restrictive. Do not make broad authenticated-user write access or disable rules as a workaround. No Firebase or backend changes are included in this repository work.

## Known scope boundaries

- Escrow is a UI/workflow simulation, not payment processing. Never collect, hold, or transfer real money through it.
- Static GitHub Actions checks do not validate Firebase Authentication, Firestore permissions, storage uploads, or server-side authorization.
- Firebase configuration, Firestore rules, database/storage, payment processing, and other backend infrastructure are outside this frontend checklist and require a separate manual review.
