# ভেন্ডর ও পেআউট — সীমিত পুনঃপরীক্ষা (২০২৬-১২-১১)

**Branch:** `audit/preview-auth-default-2026-12-10` · **অবস্থা:** স্থানীয় পরিবর্তন; commit, push বা deploy নয়। `.kilo/` আগে থেকেই untracked ছিল, স্পর্শ করা হয়নি। Node v26.13.1-এ পরীক্ষা; repository/CI Node 22.x নির্ধারণ করে।

## পরিসর ও data flow

- `/vendor` → `/api/vendor/payouts` → `vendorRequestPayout` → `requestVendorPayout`; caller-এর vendorId session থেকে, role/capability এবং CSRF পরীক্ষা route/service-এ।
- `/admin` Vendors → `vendors-unified-panel.tsx` → `vendor-payouts-ledger-panel.tsx` (CSRF-সংযুক্ত `adminFetch`) → `/api/admin/vendor-payouts` → `vendor-payout-register.ts` → `phase4b-service.ts`। পুরোনো `/api/admin/workspace` payout operations একই domain service সরাসরি ডাকে।
- `/api/admin/vendors` → `vendor-admin-service.ts`-এর bulk payout dry-run/commit → `adminDirectVendorSettlement`। Export, overview, commission history ও vendor workspace এই ledger/payout-ই পড়ে। Super-admin GET/POST access এবং staff rejection HTTP contract-এ পরীক্ষা করা হয়েছে।
- `readPhase4BStore`/`writePhase4BStore` → `local-json-store` → `withRuntimePersistence`। Disposable fixture-এ OS temp `.data`-তে serialized JSON transaction; production configuration-এ Supabase runtime JSON documents ও revision-ভিত্তিক commit RPC। Relational vendor table বা বাস্তব ব্যাংক settlement পরীক্ষা হয়নি।

## পুনরুৎপাদিত সমস্যা ও পরিবর্তন

| ID | আগে কী ঘটেছে (isolated fixture) | পরিবর্তন ও যাচাই |
| --- | --- | --- |
| VP-11 | ৫০,০০০ পয়সার direct payout-এ ৫০,০০১ পয়সা fee-তেও HTTP ২০১ এবং `netPaidPoisha=0`। | Domain-এ fee ≤ amount; bulk import dry-run-ও আগেই error দেখায়। Excessive fee-তে কোনো settlement লেখা হয় না। |
| VP-12 | একই vendor-এর settled TrxID আবার direct বা approved→paid flow-এ গ্রহণ করত। | Domain-এ vendor-scoped, trim/case-insensitive paid-reference check; repeated reference-এ ৪০০, balance অপরিবর্তিত। আলাদা vendor-এর একই reference এই guard আটকায় না। |
| VP-13 | পুরোনো workspace route-এ rejected payout আবার reject করে পুনরায় hold release করা যেত (HTTP ২০০)। | Shared domain-এ requested→approved, requested/approved→rejected, approved→paid transition বাধ্যতামূলক। Unit test-এর পুরোনো requested→paid অনুমান approval-first flow-এ সংশোধিত। |
| VP-14 | Bulk import-এ একই vendor-এর দুটি row পৃথকভাবে affordable, সম্মিলিতভাবে নয়: `validCount=2`, `committedCount=1`, তবুও HTTP ২০০। | Row-by-row cumulative balance preflight; combined overdraw-তে entire import ৪০০, কোনো payout লেখা হয় না। Unexpected later settlement failure-ও `success:false` দেয়, runtime transaction rollback হয়। |

## এই run-এ চালানো পরীক্ষা

- Admin vendor/payout HTTP suites: **২২/২২ PASS** (baseline ১৫/১৫); সঙ্গে admin workspace roundtrip ৭/৭, সম্মিলিত **২৯/২৯ PASS**। নতুন cases: fee, duplicate reference, legacy state transition, bulk partial commit, sufficiently-funded two-row success/re-import skip, simultaneous requests। Concurrency case-এ একই balance-এ দুটি অনুরোধের ঠিক একটি ২০১, অন্যটি ৪০০; এটি **local JSON serialization**-এর evidence, PostgreSQL concurrency proof নয়।
- `npm run typecheck` **PASS**; `npm run test:vendors` **২৯/২৯**, `npm run test:vendors:commission` **১১/১১**, `npm run test:admin:roundtrip` **৭/৭**, `npm run test:admin:contracts` **৩/৩**।
- `isolated-domain-tests.mjs security`: **১৭/১৭ files**; `payments`: **৫/৫ files** PASS; vendor route/KYC/ownership এবং manual-courier/vendor shared consumers অন্তর্ভুক্ত।
- `/vendor` Chromium/Firefox/WebKit responsive + axe existing self-contained audit: **exit ০, findings ০**, ৯টি axe tooling CSP notice আলাদাভাবে চিহ্নিত। Authenticated `/admin` Vendors পাঁচটি tab এবং payout-register GET-এর read-only Chromium smoke **১২৮০px ও ৩৯০px-এ PASS** (`scripts/src/vendor-admin-audit-browser.mjs`)। এখানে browser থেকে কোনো payout লেখা হয়নি।
- `npm run test:vendor-profile` server ছাড়াই চালালে `127.0.0.1:3000`-তে `ECONNREFUSED`; এই standalone test নিজে server boot করে না, তাই **এই run-এ unverified**। পূর্ণ পুরোনো admin browser sweep-ও fresh unauthenticated fixture-এ shell timeout করে; তার বদলে authenticated Vendors-only smoke চালানো হয়েছে। পরিবর্তিত server files-এ ESLint **০ errors, ১৫টি warning** (`phase4b-service.ts`); warnings cleanup এই finance fix-এর বাইরে।

## খোলা ঝুঁকি / সিদ্ধান্ত

1. **Payout hold figure unreconciled:** `computeVendorEscrowBalance` লেজারের `PAYOUT_HOLD` জমায়, কিন্তু approved→paid-এ `PAYOUT_DISBURSED` শূন্য amount, ফলে hold অবশিষ্ট থাকতে পারে; direct payout-এর negative disbursement আবার unrelated hold কমাতে পারে। `payoutHoldPoisha`-নির্ভর admin/vendor KPI ও closure guard-কে reconciled দায় ধরে live payout করবেন না। নির্ভরযোগ্য hold↔payout linkage, legacy records review, GL/bank reconciliation ও migration design ছাড়া shared calculator পাল্টানো হয়নি।
2. TrxID guard একই vendor-এর **recorded paid payouts** দেখে; বাহ্যিক provider থেকে সত্যিকারের payment verified হয়েছে কি না, বা অন্য vendor/provider জুড়ে একই reference অনন্য কি না, এখানে প্রমাণিত নয়। `Date.now()`-ভিত্তিক কিছু legacy request/ledger IDs ও multi-instance idempotency আলাদাভাবে পর্যালোচনার বিষয়।
3. Production/staging PostgreSQL, Supabase Storage KYC, provider receipt ও RLS test access যাচাই হয়নি; live transaction, migration, deployment, production data পরিবর্তন করা হয়নি। পুরোনো `docs/audit` screenshot/সংখ্যা বর্তমান runtime evidence নয়।