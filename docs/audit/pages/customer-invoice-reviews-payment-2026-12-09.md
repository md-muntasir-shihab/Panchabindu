# Customer invoice, reviews and payment details — follow-up

## Inventory and flow
- Checkout → opaque tracking page → `/account?tab=orders`; signed-in account history links to the existing `GET /api/account/orders/:orderNo/invoice` PDF route. It authenticates the session and compares the exact linked customer ID; absent/other/guest orders fail closed. No new claim-by-phone mechanism was added.
- Account history gets `reviewProducts` for delivered linked orders only from `getAuthenticatedCustomerOrders` and links to each product's existing review form. Existing `/api/reviews` authenticates, rate limits, and determines verified purchase server-side from a delivered order owned by that account. It also allows signed-in non-buyers to submit unverified reviews. Inactive/deleted products cannot currently be reviewed through their public product page.
- `phase4b-service.ts` adds current order payment reference to the customer slip, except for vendor role. PDF `order-document-mapper.ts` and `invoice-page1.ts`, and HTML `print-engine-panel.tsx`, render the reference separately from verified advance and status. The super-admin-only internal DTO carries each recorded MFS submission, its submitted amount, status and staff review note, rendered on the internal HTML and PDF page. These amounts are not added to accounting totals. Customer instructions already flow through the existing customer note field; private review notes never go to the customer DTO or QR/filename.
- Shared dependencies: customer/account and print PDFs, native print previews, admin workspace DTO and role-specific consumers. No migration or production configuration change.

## Threats and limitations
- **High, existing:** Guest or legacy phone-only orders have no secure account linkage and cannot use the invoice route; matching an unverified phone would enable IDOR. New signed-in orders should be used, or a separately designed secure claim flow is required.
- **Medium, existing:** Public product lookup currently returns reviews regardless of moderation status; moderation is not an approval gate. Do not assume these reviews are private/pending approval. This pre-existing behavior is unchanged.
- **Medium:** Customer invoice and physical customer sheet intentionally display the payment reference; anyone who receives that sheet can read it. Internal review notes remain super-admin-only. The customer copy shows the order's currently stored reference, not a complete multi-transaction history; internal page lists the recorded submissions. Check old snapshots separately: immutable archived PDFs are not rewritten.
- **Medium:** Review links require an active product page; deleted/inactive catalog items need a future order-based submission flow. Existing review API also accepts unverified reviews, even without a delivered purchase.

## Verification and operation
Synthetic tests: typecheck; print mapper/design 32/32, PDF v2 25/25, print UI 9/9, security 17/17 files, invoice ownership 2/2; build:vercel succeeded with existing chunk warnings. Browser interactions, actual courier imports and physical print not verified. No production operations, deployment or migrations were performed. গ্রাহককে লগইন করে আমার অর্ডারে যেতে হবে; ডেলিভারির পরে পণ্যের রিভিউ লিংক দেখাবে।

### Independent regression rerun (2026-12-09)
Customer invoice ownership tests 2/2; print mapper/snapshot 32/32, PDF v2 25/25, print settings 9/9, bulk PDF 8/8, bulk export 5/5, payment verification 5/5 passed. Full typecheck, contracts, security and Vercel build also passed. Synthetic automated checks do not verify a browser download, physical print, or production data. Generic review submission is still not restricted to verified delivered-order buyers.
