export type DashboardHelpKey =
  | 'dashboard_overview'
  | 'priority_operations'
  | 'queue_SHIP_OVERDUE'
  | 'queue_FIX_ADDRESS'
  | 'queue_VERIFY_BKASH_TRX'
  | 'queue_COLLECT_MANDATORY_ADVANCE'
  | 'queue_PROCESS_PENDING_RETURN'
  | 'queue_CALL_TO_CONFIRM'
  | 'queue_READY_TO_PACK'
  | 'queue_READY_TO_BOOK_COURIER'
  | 'queue_HANDOVER_TO_COURIER'
  | 'queue_AWAITING_COD_REMITTANCE'
  | 'new_orders_chart'
  | 'follow_ups_overview'
  | 'customer_operations'
  | 'product_operations'
  | 'vendor_operations'
  | 'unread_inquiries'
  | 'unrecovered_carts'
  | 'low_stock'
  | 'out_of_stock'
  | 'pending_reviews'
  | 'vendor_onboarding'
  | 'vendor_kyc'
  | 'consignment_qc'
  | 'vendor_price_proposals'
  | 'requested_payouts'
  | 'approved_payouts'
  | 'finance_overview'
  | 'net_profit_loss'
  | 'money_map'
  | 'expenses_roas';

export interface DashboardHelpEntry {
  key: DashboardHelpKey;
  categoryBn: string;
  categoryEn: string;
  titleBn: string;
  titleEn: string;
  explanationBn: string;
  explanationEn: string;
  purposeBn: string;
  purposeEn: string;
  workflowBn: readonly string[];
  workflowEn: readonly string[];
  dataSourceBn: string;
  dataSourceEn: string;
  formulaBn?: string;
  formulaEn?: string;
  usageBn: string;
  usageEn: string;
  destinationBn?: string;
  destinationEn?: string;
  permissionsBn: string;
  permissionsEn: string;
  impactBn: string;
  impactEn: string;
  warningsBn?: string;
  warningsEn?: string;
}

export const DASHBOARD_HELP_CONTENT: Record<DashboardHelpKey, DashboardHelpEntry> = {
  dashboard_overview: {
    key: 'dashboard_overview',
    categoryBn: 'অপারেশনস কমান্ড সেন্টার',
    categoryEn: 'Operations Command Center',
    titleBn: 'কার্যক্রমের সারাংশ (Operations Overview)',
    titleEn: 'Operations Overview',
    explanationBn:
      'দৈনন্দিন অর্ডার প্রসেসিং, ৭ দিনের অর্ডার তৈরির ধারা, অপেক্ষমাণ ফলো-আপ কাজ এবং অনুমোদিত আর্থিক সংযোগের একনজর নির্দেশনা প্যানেল।',
    explanationEn:
      'A role-filtered landing summary showing urgent order queues, 7-day order creation volume, pending operational follow-ups, and authorized financial shortcuts.',
    purposeBn:
      'অ্যাডমিন টিমকে সরাসরি বুঝিয়ে দেওয়া যে আজ কোন কাজটি সবচেয়ে জরুরি এবং এক ক্লিকে সেই কাজের দায়িত্বপ্রাপ্ত মডিউলে পৌঁছে দেওয়া।',
    purposeEn:
      'Helps operations teams immediately see what requires attention and route directly to the owning workspace without duplicating full tables or forms.',
    workflowBn: [
      'উপরের হেডারে ঢাকার বর্তমান তারিখ-সময়, আপনার রোল এবং শেষ স্ন্যাপশট আপডেটের সময় দেখুন।',
      'প্রথমে অগ্রাধিকারভিত্তিক অর্ডার সারিগুলো যাচাই করে জরুরি কাজগুলো শেষ করুন।',
      'পরে অপেক্ষমাণ ফলো-আপ এবং অনুমোদিত ফাইন্যান্স শর্টকাট থেকে সংশ্লিষ্ট মডিউলে যান।',
    ],
    workflowEn: [
      'Check the Asia/Dhaka date and time, your active admin role, and the last snapshot timestamp in the header.',
      'Triage priority order queues first before moving to routine follow-up items.',
      'Click any row or chart date to open the owning module with the matching filter already applied.',
    ],
    dataSourceBn:
      'GET /api/admin/workspace থেকে প্রাপ্ত রোল-ফিল্টার করা ওয়ার্কস্পেস স্ন্যাপশট (সার্ভারে যাচাইকৃত)।',
    dataSourceEn:
      'Role-filtered workspace snapshot returned by GET /api/admin/workspace.',
    usageBn:
      'সর্বশেষ অবস্থা দেখতে রিফ্রেশ বাটন ব্যবহার করুন এবং প্রতিটি ফাংশনের বিস্তারিত জানতে পাশে থাকা ! আইকনে ক্লিক করুন।',
    usageEn:
      'Use Refresh to fetch an updated workspace snapshot and click any ! icon to inspect definitions, rules, and permissions.',
    permissionsBn:
      'সকল অ্যাডমিন ও স্টাফ রোল অনুমোদিত অংশ দেখতে পারেন; ফাইন্যান্স ও ভেন্ডর পেআউট তথ্য কেবল অনুমোদিত রোলের জন্য দৃশ্যমান।',
    permissionsEn:
      'All authorized admin/staff roles can open the desk; restricted financial, vendor, and moderation blocks follow server-side role policy.',
    impactBn:
      'অর্ডার আটকে যাওয়া কমায়, স্টক ও গ্রাহক বার্তার ফলো-আপ দ্রুত করে এবং মূল মডিউলের মধ্যে কাজের ধারাবাহিকতা বজায় রাখে।',
    impactEn:
      'Reduces order bottlenecks, speeds up follow-ups across inventory and customer service, and routes operators to the right workflow.',
    warningsBn:
      'এটি একটি স্ন্যাপশট-ভিত্তিক ওভারভিউ, লাইভ স্ট্রিম নয়। তথ্য পরিবর্তন করলে বা নতুন অর্ডার এলে Refresh বাটনে ক্লিক করে নতুন স্ন্যাপশট নিন।',
    warningsEn:
      'Displays a point-in-time workspace snapshot rather than a live stream; click Refresh after external updates or idle periods.',
  },
  priority_operations: {
    key: 'priority_operations',
    categoryBn: 'অগ্রাধিকারভিত্তিক অর্ডার সারি',
    categoryEn: 'Priority Operations Center',
    titleBn: 'করণীয় অর্ডার সারি (Priority Operations)',
    titleEn: 'Priority Operations Center',
    explanationBn:
      'যেসব অর্ডারে পরবর্তী পদক্ষেপ (Next Best Action) বাকি আছে, সেগুলোকে জরুরি গুরুত্ব অনুযায়ী ১০টি অগ্রাধিকার সারিতে সাজিয়ে দেখায়।',
    explanationEn:
      'Groups active orders that require a next operational action into 10 prioritized workflow queues.',
    purposeBn:
      'কোন অর্ডার আগে হ্যান্ডেল করতে হবে (যেমন পাঠাতে দেরি, ভুল ঠিকানা, বিকাশ যাচাই বা রিটার্ন) তা দ্রুত শনাক্ত করা।',
    purposeEn:
      'Prevents urgent fulfillment delays and payment mismatches by surfacing critical blockers ahead of routine packing and booking queues.',
    workflowBn: [
      'শূন্য সংখ্যার (0) সারিগুলো স্বয়ংক্রিয়ভাবে লুকানো থাকে যাতে শুধু বাকি থাকা কাজই চোখে পড়ে।',
      'প্রথম ৫টি সারিকে (পাঠাতে দেরি, ঠিকানা সংশোধন, পেমেন্ট যাচাই, অগ্রিম আদায়, রিটার্ন যাচাই) উচ্চ অগ্রাধিকার হিসেবে দেখানো হয়।',
      'যেকোনো সারিতে ক্লিক করলে পূর্বের সার্চ বা তারিখ ফিল্টার পরিষ্কার হয়ে নির্দিষ্ট কিউ ফিল্টারসহ অর্ডার গ্রিড খোলে।',
    ],
    workflowEn: [
      'Queues with zero pending orders are hidden automatically so only actionable work appears.',
      'The top five queues carry critical priority status due to delivery SLA, address, payment, or return risk.',
      'Clicking a queue clears stale search/date filters and opens Orders Grid filtered to that exact action.',
    ],
    dataSourceBn: 'ওয়ার্কস্পেস স্ন্যাপশটের দৃশ্যমান orders[].nextBestAction ফিল্ড।',
    dataSourceEn: 'Role-filtered orders[].nextBestAction values from the workspace snapshot.',
    formulaBn: 'প্রতি সারির সংখ্যা = count(orders where nextBestAction === queueKey)',
    formulaEn: 'Queue count = count(orders where nextBestAction === queueKey)',
    usageBn:
      'সবচেয়ে উপরের উচ্চ-অগ্রাধিকার সারিগুলো আগে শেষ করুন; সকল অর্ডার দেখতে "সব অর্ডার" বাটনে ক্লিক করুন।',
    usageEn:
      'Process high-priority rows from top to bottom, or use All orders to view the full Orders Grid.',
    destinationBn: 'অর্ডার গ্রিড (Orders Grid) → নির্বাচিত কিউ ফিল্টার',
    destinationEn: 'Orders Grid → matching queue filter',
    permissionsBn: 'অর্ডার মডিউল দেখার অনুমতিপ্রাপ্ত অ্যাডমিন ও স্টাফ রোল।',
    permissionsEn: 'Admin and staff roles with Orders read access (counts reflect role-visible orders only).',
    impactBn:
      'সময়মতো ডেলিভারি নিশ্চিত করে এবং কুরিয়ার রিটার্ন বা ভুল ডিসপ্যাচের ঝুঁকি কমায়।',
    impactEn:
      'Keeps fulfillment SLA on track and prevents shipping unverified or poorly addressed orders.',
    warningsBn:
      'এখান থেকে সরাসরি অর্ডার স্ট্যাটাস পরিবর্তন করা যায় না; প্রতিটি অ্যাকশন অর্ডার গ্রিডে সার্ভার-সাইড অনুমতির মাধ্যমে সম্পন্ন হয়।',
    warningsEn:
      'Queue rows are read-only navigation shortcuts; status transitions happen inside Orders Grid under server-side policy checks.',
  },
  queue_SHIP_OVERDUE: {
    key: 'queue_SHIP_OVERDUE',
    categoryBn: 'জরুরি অর্ডার সারি',
    categoryEn: 'Critical Order Queue',
    titleBn: 'পাঠাতে দেরি হচ্ছে (Overdue Shipments)',
    titleEn: 'Overdue Shipments',
    explanationBn:
      'যেসব অর্ডার নিশ্চিত বা প্যাক করা হলেও নির্ধারিত সময়ের মধ্যে কুরিয়ারে পাঠানো হয়নি বা হ্যান্ডওভার আটকে আছে।',
    explanationEn:
      'Orders whose fulfillment or dispatch SLA window has elapsed without courier handover.',
    purposeBn:
      'ডেলিভারি বিলম্বের কারণে গ্রাহকের অর্ডার বাতিল হওয়া ও নেতিবাচক অভিজ্ঞতা প্রতিরোধ করা।',
    purposeEn:
      'Surfaces delayed orders immediately so operations can pack, book, or hand them over to the courier.',
    workflowBn: [
      'সারিতে ক্লিক করে বিলম্বিত অর্ডারগুলো অর্ডার গ্রিডে খুলুন।',
      'প্যাকিং, কুরিয়ার বুকিং বা রাইডার হ্যান্ডওভার কোন ধাপে আটকে আছে দেখুন।',
      'প্রয়োজনীয় ডিসপ্যাচ অ্যাকশন সম্পন্ন করুন বা বিলম্বের কারণ নোট করুন।',
    ],
    workflowEn: [
      'Click the row to open overdue orders in Orders Grid.',
      'Inspect whether packing, courier booking, or rider handover is blocking dispatch.',
      'Complete the dispatch step or contact the customer if a reschedule is needed.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'SHIP_OVERDUE'",
    dataSourceEn: "Workspace orders where nextBestAction === 'SHIP_OVERDUE'.",
    usageBn: 'অন্যান্য সাধারণ সারির আগে এই বিলম্বিত অর্ডারগুলো অগ্রাধিকার দিয়ে প্রসেস করুন।',
    usageEn: 'Prioritize clearing these orders ahead of standard confirmation or packing queues.',
    destinationBn: 'অর্ডার গ্রিড → পাঠাতে দেরি হচ্ছে (SHIP_OVERDUE)',
    destinationEn: 'Orders Grid → Overdue Shipments filter',
    permissionsBn: 'দৃশ্যমান অর্ডার অনুযায়ী অ্যাডমিন ও অপারেশনস/প্যাকেজিং স্টাফ; অনুমোদিত রোল অনুযায়ী অ্যাকশন চালু থাকে।',
    permissionsEn: 'Visible to authorized admin/staff roles; mutation actions remain gated by server-side role policy.',
    impactBn: 'সময়মতো শিপমেন্ট নিশ্চিত করে এবং কাস্টমার ক্যান্সেলেশন কমায়।',
    impactEn: 'Protects delivery speed and reduces delay-driven order cancellations.',
  },
  queue_FIX_ADDRESS: {
    key: 'queue_FIX_ADDRESS',
    categoryBn: 'জরুরি অর্ডার সারি',
    categoryEn: 'Critical Order Queue',
    titleBn: 'ঠিকানা সংশোধন (Address Corrections)',
    titleEn: 'Address Corrections',
    explanationBn:
      'যেসব অর্ডারের ডেলিভারি ঠিকানা অসম্পূর্ণ, অস্পষ্ট বা কুরিয়ার জিও/পোস্টকোড ম্যাপের সাথে মিলছে না।',
    explanationEn:
      'Orders flagged with incomplete street details or unresolved courier geo fields.',
    purposeBn:
      'ভুল বা অসম্পূর্ণ ঠিকানার কারণে কুরিয়ার বুকিং ব্যর্থ হওয়া এবং পার্সেল রিটার্ন খরচ কমানো।',
    purposeEn:
      'Prevents courier booking errors and failed deliveries caused by incomplete customer addresses.',
    workflowBn: [
      'অর্ডার গ্রিডে ঠিকানা সংশোধন কিউ খুলুন।',
      'গ্রাহককে কল বা মেসেজ দিয়ে পূর্ণ সড়ক, থানা ও জেলা নিশ্চিত করুন।',
      'অর্ডার ডিটেইলস থেকে ঠিকানা ও কুরিয়ার জোন আপডেট করুন।',
    ],
    workflowEn: [
      'Open the Address Corrections queue in Orders Grid.',
      'Verify complete street address, upazila/thana, and district details with the customer.',
      'Save the corrected address and courier geo fields before booking.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'FIX_ADDRESS'",
    dataSourceEn: "Workspace orders where nextBestAction === 'FIX_ADDRESS'.",
    usageBn: 'কুরিয়ার বুকিংয়ের আগে ঠিকানা সংশোধন করে সেভ করুন।',
    usageEn: 'Update and validate address details before sending parcels to courier booking.',
    destinationBn: 'অর্ডার গ্রিড → ঠিকানা সংশোধন (FIX_ADDRESS)',
    destinationEn: 'Orders Grid → Address Corrections filter',
    permissionsBn: 'অর্ডার আপডেটের অনুমতিপ্রাপ্ত অনুমোদিত স্টাফ ও সুপার অ্যাডমিন।',
    permissionsEn: 'Authorized admin/staff roles with Orders update permissions.',
    impactBn: 'কুরিয়ার রিটার্ন লস এবং ভুল রুট ডিসপ্যাচ কমায়।',
    impactEn: 'Reduces failed delivery attempts and unrecovered courier return charges.',
  },
  queue_VERIFY_BKASH_TRX: {
    key: 'queue_VERIFY_BKASH_TRX',
    categoryBn: 'জরুরি অর্ডার সারি',
    categoryEn: 'Critical Order Queue',
    titleBn: 'পেমেন্ট যাচাই (Payment Verification)',
    titleEn: 'Payment Verification',
    explanationBn:
      'ম্যানুয়াল বিকাশ বা এমএফএস পেমেন্টের যেসব ট্রানজেকশন আইডি (TrxID) এখনো অ্যাডমিন দ্বারা যাচাই করা হয়নি।',
    explanationEn:
      'Orders with submitted manual bKash/MFS transaction claims awaiting verification.',
    purposeBn:
      'পেমেন্ট নিশ্চিত না হয়ে পার্সেল শিপ হওয়া বা ডেলিভারিম্যানের ভুল COD কালেকশন এড়ানো।',
    purposeEn:
      'Prevents unverified payment confirmations and ensures accurate COD collectible calculation.',
    workflowBn: [
      'অপেক্ষমাণ অর্ডারটি অর্ডার গ্রিডে খুলুন।',
      'জমা দেওয়া TrxID, প্রেরকের নম্বর ও টাকার পরিমাণ পরীক্ষা করুন।',
      'অনুমোদিত যাচাই প্রক্রিয়ার মাধ্যমে পেমেন্ট স্টেটমেন্ট মিলিয়ে দেখুন।',
      'অর্ডার গ্রিডের অনুমোদিত অ্যাকশন ব্যবহার করে ফলাফল রেকর্ড করুন।',
    ],
    workflowEn: [
      'Open the pending order in Orders Grid.',
      'Inspect the submitted TrxID, sender phone, and claimed amount.',
      'Verify the transaction through the approved payment verification process.',
      'Record approval or rejection using the authorized verification action.',
    ],
    dataSourceBn:
      "ওয়ার্কস্পেস স্ন্যাপশটের রোল-ফিল্টারকৃত অর্ডার (nextBestAction === 'VERIFY_BKASH_TRX') ও পেমেন্ট সাবমিশন রেকর্ড।",
    dataSourceEn:
      "Existing role-filtered order workspace (nextBestAction === 'VERIFY_BKASH_TRX') and payment submission records.",
    usageBn:
      'এই সারিতে ক্লিক করে অর্ডার গ্রিড থেকে যাচাই বাকি থাকা পেমেন্টগুলো অনুমোদন বা বাতিল করুন।',
    usageEn:
      'Click to open Orders Grid filtered to pending payment verifications and review each claim.',
    destinationBn: 'অর্ডার গ্রিড → পেমেন্ট যাচাই (VERIFY_BKASH_TRX)',
    destinationEn: 'Orders Grid → Payment Verification',
    permissionsBn:
      'সার্ভার-সাইড নীতি অনুযায়ী কেবল অনুমোদিত রোল (সাধারণত সুপার অ্যাডমিন এবং finance:update অনুমতিপ্রাপ্ত রোল) পেমেন্ট যাচাই অ্যাকশন চালাতে পারেন।',
    permissionsEn:
      'Only roles authorized by existing server-side policy may execute payment verification actions.',
    impactBn:
      'ভুয়া TrxID প্রতিরোধ করে, সঠিক অর্ডার প্রসেসিং নিশ্চিত করে এবং কুরিয়ার COD অ্যামাউন্ট সঠিকভাবে আপডেট রাখে।',
    impactEn:
      'Prevents incorrect payment confirmation, protects against fake TrxID claims, and keeps courier COD collection accurate.',
    warningsBn:
      'স্ব-অনুমোদন (Maker-Checker) নীতি অনুযায়ী নিজের এন্ট্রি করা TrxID সাধারণত অন্য অনুমোদিত রিভিউয়ার যাচাই করেন।',
    warningsEn:
      'Maker-checker policy applies when reviewing a transaction submitted by the same operator.',
  },
  queue_COLLECT_MANDATORY_ADVANCE: {
    key: 'queue_COLLECT_MANDATORY_ADVANCE',
    categoryBn: 'জরুরি অর্ডার সারি',
    categoryEn: 'Critical Order Queue',
    titleBn: 'অগ্রিম আদায় (Mandatory Advance Collection)',
    titleEn: 'Mandatory Advance Collection',
    explanationBn:
      'উচ্চ ঝুঁকি বা বাধ্যতামূলক অগ্রিম নীতিমালার আওতায় থাকা যেসব অর্ডারে এখনো অগ্রিম ডেলিভারি চার্জ বা জমানত জমা হয়নি।',
    explanationEn:
      'Orders requiring mandatory advance payment or delivery deposit before dispatch.',
    purposeBn:
      'উচ্চ ঝুঁকিপূর্ণ বা বিশেষ অর্ডারে ফেক রিফিউজাল থেকে কুরিয়ার লস কমানো।',
    purposeEn:
      'Mitigates return shipping losses on orders that require an advance deposit under store policy.',
    workflowBn: [
      'অর্ডার গ্রিডে অগ্রিম আদায় সারি খুলুন।',
      'গ্রাহকের সাথে যোগাযোগ করে নির্ধারিত অগ্রিম পাঠাতে বলুন অথবা পেমেন্ট লিংক/নম্বর শেয়ার করুন।',
      'গ্রাহক TrxID দিলে পেমেন্ট যাচাই ধাপ সম্পন্ন করুন।',
    ],
    workflowEn: [
      'Open the advance-required queue in Orders Grid.',
      'Contact the customer to collect the required advance deposit.',
      'Record and verify the submitted payment before packing or booking.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'COLLECT_MANDATORY_ADVANCE'",
    dataSourceEn: "Workspace orders where nextBestAction === 'COLLECT_MANDATORY_ADVANCE'.",
    usageBn: 'অগ্রিম নিশ্চিত না হওয়া পর্যন্ত এই অর্ডারগুলো প্যাকিং বা কুরিয়ারে পাঠাবেন না।',
    usageEn: 'Do not dispatch these orders until the required advance payment is verified.',
    destinationBn: 'অর্ডার গ্রিড → অগ্রিম আদায় (COLLECT_MANDATORY_ADVANCE)',
    destinationEn: 'Orders Grid → Mandatory Advance Collection',
    permissionsBn: 'অর্ডার ও পেমেন্ট ফলো-আপের অনুমতিপ্রাপ্ত স্টাফ এবং সুপার অ্যাডমিন।',
    permissionsEn: 'Authorized admin and operations staff; advance verification requires server finance permission.',
    impactBn: 'কুরিয়ার রিটার্ন ক্ষতি ও অকারণ পার্সেল ফেরত আসা কমায়।',
    impactEn: 'Reduces courier return losses on high-risk or advance-gated orders.',
  },
  queue_PROCESS_PENDING_RETURN: {
    key: 'queue_PROCESS_PENDING_RETURN',
    categoryBn: 'জরুরি অর্ডার সারি',
    categoryEn: 'Critical Order Queue',
    titleBn: 'রিটার্ন যাচাই (Return Review)',
    titleEn: 'Return Review',
    explanationBn:
      'যেসব অর্ডারের পার্সেল গ্রাহকের কাছ থেকে ফেরত আসার প্রক্রিয়ায় আছে বা রিটার্ন ফয়সালা (Return Resolution) বাকি।',
    explanationEn:
      'Orders in return transit or awaiting fault attribution and inventory/ledger resolution.',
    purposeBn:
      'রিটার্নকৃত পণ্যের দায় (ওয়্যারহাউস, সাপ্লায়ার, গ্রাহক নাকি কুরিয়ার) সঠিকভাবে নির্ধারণ করে স্টক ও ভেন্ডর লেজার সমন্বয় করা।',
    purposeEn:
      'Ensures returned items are inspected, stock is reconciled, and vendor/platform accounting adjustments are recorded properly.',
    workflowBn: [
      'রিটার্ন যাচাই সারি থেকে অর্ডারটি খুলুন।',
      'পার্সেলের অবস্থা যাচাই করে ভেন্ডরস/ফাইন্যান্স অনুমোদিত ৪-মুখী রিটার্ন রেজোলিউশন প্রক্রিয়া অনুসরণ করুন।',
    ],
    workflowEn: [
      'Open the Return Review queue in Orders Grid.',
      'Inspect parcel condition and complete the authorized return resolution workflow.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'PROCESS_PENDING_RETURN'",
    dataSourceEn: "Workspace orders where nextBestAction === 'PROCESS_PENDING_RETURN'.",
    usageBn: 'রিটার্ন পার্সেল অফিসে পৌঁছালে দায় নির্ধারণ ও স্টক এন্ট্রি দ্রুত সম্পন্ন করুন।',
    usageEn: 'Resolve pending returns promptly once the parcel arrives back from the courier.',
    destinationBn: 'অর্ডার গ্রিড → রিটার্ন যাচাই (PROCESS_PENDING_RETURN)',
    destinationEn: 'Orders Grid → Return Review',
    permissionsBn: 'রিটার্ন যাচাই ও আর্থিক সমন্বয় সার্ভার নীতি অনুযায়ী সুপার অ্যাডমিন/অনুমোদিত রোলের জন্য নিয়ন্ত্রিত।',
    permissionsEn: 'Visible to authorized order staff; financial return fault resolution is gated by server finance policy.',
    impactBn: 'ভেন্ডর এসক্রো ব্যালেন্স এবং ওয়্যারহাউস স্টক সঠিক রাখে।',
    impactEn: 'Protects inventory accuracy and ensures fair vendor escrow clawback or absorption.',
  },
  queue_CALL_TO_CONFIRM: {
    key: 'queue_CALL_TO_CONFIRM',
    categoryBn: 'দৈনন্দিন অর্ডার সারি',
    categoryEn: 'Operational Order Queue',
    titleBn: 'নিশ্চিতকরণ কল (Confirmation Calls)',
    titleEn: 'Customer Confirmation Calls',
    explanationBn:
      'নতুন প্লেস করা বা কল-ব্যাক চাওয়া অর্ডার, যেগুলোর গ্রাহককে ফোন করে অর্ডার, পণ্য ও ঠিকানা নিশ্চিত করা বাকি।',
    explanationEn:
      'Pending orders awaiting outbound customer phone confirmation of items, total payable, and delivery address.',
    purposeBn:
      'ভুয়া অর্ডার বা ভুল পণ্যের কনফিউশন ডিসপ্যাচের আগেই যাচাই করে নেওয়া।',
    purposeEn:
      'Verifies customer intent and order details before committing packing materials and courier pickup.',
    workflowBn: [
      'নিশ্চিতকরণ কল সারি খুলে গ্রাহকের নম্বরে কল করুন।',
      'পণ্য, পরিমাণ, মূল্য ও ঠিকানা যাচাই করে কল স্ট্যাটাস আপডেট করুন।',
      'গ্রাহক সম্মতি দিলে অর্ডার কনফার্ম স্টেজে উন্নীত করুন।',
    ],
    workflowEn: [
      'Open the Confirmation Calls queue in Orders Grid.',
      'Call the customer to verify items, payable total, and delivery address.',
      'Log the call outcome and confirm or cancel the order using authorized actions.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'CALL_TO_CONFIRM'",
    dataSourceEn: "Workspace orders where nextBestAction === 'CALL_TO_CONFIRM'.",
    usageBn: 'কল করার পর অবশ্যই কল স্ট্যাটাস এবং প্রয়োজনীয় স্টাফ নোট রেকর্ড করুন।',
    usageEn: 'Always log the call attempt status so other operators avoid duplicate calls.',
    destinationBn: 'অর্ডার গ্রিড → নিশ্চিতকরণ কল (CALL_TO_CONFIRM)',
    destinationEn: 'Orders Grid → Confirmation Calls',
    permissionsBn: 'অর্ডার কল ও কনফার্মেশন অ্যাকশন সার্ভার-সাইড পারমিশন অনুযায়ী পরিচালিত হয়।',
    permissionsEn: 'Accessible to authorized order teams; status updates follow server-side role permissions.',
    impactBn: 'ফেইক ডিসপ্যাচ কমায় এবং প্যাকিং টিমকে সঠিক অর্ডার সরবরাহ করে।',
    impactEn: 'Reduces invalid dispatches and keeps the packing pipeline accurate.',
  },
  queue_READY_TO_PACK: {
    key: 'queue_READY_TO_PACK',
    categoryBn: 'দৈনন্দিন অর্ডার সারি',
    categoryEn: 'Operational Order Queue',
    titleBn: 'প্যাকিং বাকি (Ready to Pack)',
    titleEn: 'Ready to Pack',
    explanationBn:
      'কনফার্ম হওয়া অর্ডার যেগুলোর পণ্য সংগ্রহ, কোয়ালিটি চেক, ইনভয়েস যুক্ত করা এবং পার্সেল প্যাক করা বাকি।',
    explanationEn:
      'Confirmed orders ready for warehouse picking, quality inspection, invoice insertion, and packing.',
    purposeBn:
      'প্যাকেজিং টিমকে পরিষ্কার কিউ দেওয়া যাতে কোনো কনফার্মড অর্ডার গুদামে পড়ে না থাকে।',
    purposeEn:
      'Gives warehouse and packaging teams a clear checklist of confirmed orders waiting to be packed.',
    workflowBn: [
      'প্যাকিং বাকি সারি খুলুন।',
      'পণ্য ও ভ্যারিয়েন্ট মিলিয়ে প্যাকিং সম্পন্ন করুন এবং প্যাকেজিং চেকলিস্ট/স্ট্যাটাস আপডেট করুন।',
    ],
    workflowEn: [
      'Open Ready to Pack in Orders Grid.',
      'Pick and pack the verified variants, include page-1 invoice, and mark packed.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'READY_TO_PACK'",
    dataSourceEn: "Workspace orders where nextBestAction === 'READY_TO_PACK'.",
    usageBn: 'ইনভয়েস ও প্যাকিং স্লিপের জন্য প্রিন্ট ইঞ্জিনের সাথে সমন্বয় করে কাজ করুন।',
    usageEn: 'Coordinate packing with Print Engine labels and mark packed once sealed.',
    destinationBn: 'অর্ডার গ্রিড → প্যাকিং বাকি (READY_TO_PACK)',
    destinationEn: 'Orders Grid → Ready to Pack',
    permissionsBn: 'সুপার অ্যাডমিন এবং প্যাকেজিং/অর্ডার অনুমোদিত স্টাফ।',
    permissionsEn: 'Authorized admin and packaging staff with order update rights.',
    impactBn: 'প্যাকিং গতি বাড়ায় এবং ভুল ভ্যারিয়েন্ট পাঠানো রোধ করে।',
    impactEn: 'Keeps daily fulfillment moving and reduces wrong-item packing errors.',
  },
  queue_READY_TO_BOOK_COURIER: {
    key: 'queue_READY_TO_BOOK_COURIER',
    categoryBn: 'দৈনন্দিন অর্ডার সারি',
    categoryEn: 'Operational Order Queue',
    titleBn: 'কুরিয়ার বুকিং (Courier Booking)',
    titleEn: 'Courier Booking',
    explanationBn:
      'প্যাক করা সম্পন্ন এমন অর্ডার যেগুলোতে এখনো কুরিয়ার বুকিং বা ট্র্যাকিং/কনসাইনমেন্ট আইডি যুক্ত করা হয়নি।',
    explanationEn:
      'Packed orders awaiting courier assignment, bulk CSV booking, or tracking/consignment entry.',
    purposeBn:
      'প্যাকড পার্সেলগুলোতে দ্রুত কুরিয়ার কনসাইনমেন্ট আইডি যুক্ত করে রাইডার হ্যান্ডওভারের জন্য প্রস্তুত করা।',
    purposeEn:
      'Ensures packed parcels receive courier bookings and tracking references before pickup.',
    workflowBn: [
      'কুরিয়ার বুকিং সারি খুলুন।',
      'নির্বাচিত অর্ডারগুলোতে কুরিয়ার প্রোভাইডার ও ট্র্যাকিং কোড যুক্ত করুন অথবা বাল্ক CSV এক্সপোর্ট ব্যবহার করুন।',
    ],
    workflowEn: [
      'Open the Courier Booking queue in Orders Grid.',
      'Assign courier provider and tracking/consignment details or export bulk CSV.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'READY_TO_BOOK_COURIER'",
    dataSourceEn: "Workspace orders where nextBestAction === 'READY_TO_BOOK_COURIER'.",
    usageBn: 'পাঠাও, স্টিডফাস্ট বা ডাক বিভাগের জিও ফিল্ডগুলো সঠিক আছে কি না দেখে বুকিং দিন।',
    usageEn: 'Verify district/zone and COD amount before booking with the courier.',
    destinationBn: 'অর্ডার গ্রিড → কুরিয়ার বুকিং (READY_TO_BOOK_COURIER)',
    destinationEn: 'Orders Grid → Courier Booking',
    permissionsBn: 'অর্ডার ও কুরিয়ার বুকিং অনুমতিপ্রাপ্ত স্টাফ এবং সুপার অ্যাডমিন।',
    permissionsEn: 'Authorized admin and fulfillment staff permitted to update courier booking metadata.',
    impactBn: 'পার্সেল ট্র্যাকিং সচল করে এবং রাইডার হ্যান্ডওভার সহজ করে।',
    impactEn: 'Connects packed orders to courier tracking and pickup manifests.',
  },
  queue_HANDOVER_TO_COURIER: {
    key: 'queue_HANDOVER_TO_COURIER',
    categoryBn: 'দৈনন্দিন অর্ডার সারি',
    categoryEn: 'Operational Order Queue',
    titleBn: 'কুরিয়ারে হস্তান্তর (Courier Handover)',
    titleEn: 'Courier Handover',
    explanationBn:
      'কুরিয়ার বুকিং সম্পন্ন হয়েছে এমন প্যাকড অর্ডার, যেগুলো রাইডারের হাতে তুলে দিয়ে "Shipped" অবস্থায় নেওয়া বাকি।',
    explanationEn:
      'Booked and packed parcels waiting to be handed over to the courier rider and marked shipped.',
    purposeBn:
      'পিকআপ ম্যানিফেস্ট মিলিয়ে পার্সেল কুরিয়ার রাইডারের কাছে হস্তান্তরের রেকর্ড রাখা।',
    purposeEn:
      'Ensures physical rider handover and pickup batch confirmation are recorded accurately.',
    workflowBn: [
      'কুরিয়ারে হস্তান্তর সারি খুলুন।',
      'রাইডার পার্সেল সংগ্রহ করলে ম্যানিফেস্ট বা অর্ডার গ্রিড থেকে শিপড কনফার্ম করুন।',
    ],
    workflowEn: [
      'Open Courier Handover in Orders Grid.',
      'Confirm handover once the courier rider collects the parcels and signs the pickup manifest.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'HANDOVER_TO_COURIER'",
    dataSourceEn: "Workspace orders where nextBestAction === 'HANDOVER_TO_COURIER'.",
    usageBn: 'রাইডারের নাম/ফোনসহ পিকআপ ব্যাচ নিশ্চিত করলে অর্ডারগুলো ইন-ট্রানজিট হিসেবে ট্র্যাক হবে।',
    usageEn: 'Record handover promptly so order tracking and SLA timers stay accurate.',
    destinationBn: 'অর্ডার গ্রিড → কুরিয়ারে হস্তান্তর (HANDOVER_TO_COURIER)',
    destinationEn: 'Orders Grid → Courier Handover',
    permissionsBn: 'অর্ডার ও কুরিয়ার হ্যান্ডওভারের অনুমতিপ্রাপ্ত অনুমোদিত স্টাফ ও সুপার অ্যাডমিন।',
    permissionsEn: 'Authorized fulfillment staff and Super Admin.',
    impactBn: 'পার্সেল হারানো রোধ করে এবং গ্রাহকের কাছে শিপমেন্ট স্ট্যাটাস পৌঁছে দেয়।',
    impactEn: 'Prevents unrecorded dispatches and keeps customer shipment status up to date.',
  },
  queue_AWAITING_COD_REMITTANCE: {
    key: 'queue_AWAITING_COD_REMITTANCE',
    categoryBn: 'আর্থিক ও কুরিয়ার সারি',
    categoryEn: 'Courier Settlement Queue',
    titleBn: 'সিওডি জমা বাকি (COD Remittance)',
    titleEn: 'COD Remittance',
    explanationBn:
      'গ্রাহকের কাছে ডেলিভারি সম্পন্ন হয়েছে এমন COD অর্ডার, যেগুলোর টাকা কুরিয়ার কোম্পানি থেকে এখনো ব্যাংক/বিকাশে সেটেল (Remit) রেকর্ড করা হয়নি।',
    explanationEn:
      'Delivered COD orders whose collected cash has not yet been reconciled and marked remitted from the courier.',
    purposeBn:
      'কুরিয়ারের কাছে আটকে থাকা বকেয়া নগদ টাকা শনাক্ত করে সময়মতো ব্যাংক রেমিট্যান্স মিলিয়ে নেওয়া।',
    purposeEn:
      'Tracks cash held by couriers after delivery so settlements can be reconciled without missing payments.',
    workflowBn: [
      'সারিতে ক্লিক করে সিওডি জমা বাকি অর্ডারগুলো দেখুন।',
      'কুরিয়ার ৩৬০ মডিউলে ব্যাংক স্টেটমেন্ট/TrxID মিলিয়ে রেমিট্যান্স সেটেলমেন্ট রেকর্ড করুন।',
    ],
    workflowEn: [
      'Click the row to inspect unsettled delivered COD orders.',
      'Match bank/MFS settlement statements and record remittance in Courier 360.',
    ],
    dataSourceBn: "orders[].nextBestAction === 'AWAITING_COD_REMITTANCE'",
    dataSourceEn: "Workspace orders where nextBestAction === 'AWAITING_COD_REMITTANCE'.",
    usageBn: 'ব্যাংক রেমিট্যান্স রেকর্ড না হওয়া পর্যন্ত এই সংখ্যা কুরিয়ারের কাছে বকেয়া অর্ডার নির্দেশ করে।',
    usageEn: 'Use alongside Courier 360 remittance reconciliation to settle delivered COD orders.',
    destinationBn: 'অর্ডার গ্রিড → সিওডি জমা বাকি (AWAITING_COD_REMITTANCE)',
    destinationEn: 'Orders Grid → COD Remittance',
    permissionsBn: 'অর্ডার দেখার রোল সারি দেখতে পাবেন; রেমিট্যান্স সেটেলমেন্টে সার্ভার-সাইড ফাইন্যান্স অনুমতি প্রয়োজন।',
    permissionsEn: 'Visible on authorized order snapshots; recording courier remittances requires finance permissions.',
    impactBn: 'কুরিয়ার শর্ট-পেমেন্ট ও বকেয়া ক্যাশ দ্রুত চিহ্নিত করে।',
    impactEn: 'Prevents uncollected COD balances and catches courier short-payments early.',
  },
  new_orders_chart: {
    key: 'new_orders_chart',
    categoryBn: 'অর্ডার অ্যাক্টিভিটি ও বিশ্লেষণ',
    categoryEn: 'Order Activity & Analytics',
    titleBn: 'নতুন অর্ডার — গত ৭ দিন (ঢাকার সময়)',
    titleEn: 'New Orders — Last 7 Days (Dhaka Time)',
    explanationBn:
      'এশিয়া/ঢাকা (Asia/Dhaka) সময় অঞ্চল অনুযায়ী গত ৭ পঞ্জিকা দিনে মোট কতটি নতুন অর্ডার তৈরি হয়েছে তার দৈনিক বার চার্ট।',
    explanationEn:
      'A 7-calendar-day bar chart showing how many orders were created each day in the Asia/Dhaka timezone.',
    purposeBn:
      'দৈনিক অর্ডার প্রবাহের গতি এবং আজকের নতুন অর্ডার চাপ এক নজরে বোঝা।',
    purposeEn:
      'Shows recent daily order intake trends and highlights today’s incoming order volume.',
    workflowBn: [
      'যেকোনো দিনের বারে মাউস নিন বা কীবোর্ড দিয়ে ফোকাস করে সেই দিনের সঠিক তারিখ ও অর্ডার সংখ্যা দেখুন।',
      'যেকোনো দিনের বারে ক্লিক করলে অর্ডার গ্রিড ওই নির্দিষ্ট ঢাকার তারিখে ফিল্টার হয়ে খুলবে।',
    ],
    workflowEn: [
      'Hover or focus any day bar to inspect the exact calendar date and order count.',
      'Click or press Enter on any day bar to open Orders Grid filtered to that Dhaka calendar date.',
    ],
    dataSourceBn: 'দৃশ্যমান orders[].createdAt টাইমস্ট্যাম্প (Asia/Dhaka তারিখে রূপান্তরিত)।',
    dataSourceEn: 'Role-filtered orders[].createdAt timestamps bucketed by Asia/Dhaka calendar date.',
    formulaBn: 'দৈনিক সংখ্যা = count(orders where dashboardDayKey(createdAt) === dateKey)',
    formulaEn: 'Daily count = count(orders where dashboardDayKey(createdAt) === dateKey)',
    usageBn:
      'আজকের বা বিগত ৬ দিনের অর্ডারগুলো আলাদাভাবে দেখতে চার্টের নির্দিষ্ট বার নির্বাচন করুন।',
    usageEn:
      'Click Today or any of the prior 6 days to inspect orders created on that specific date.',
    destinationBn: 'অর্ডার গ্রিড → নির্বাচিত ঢাকার তারিখ ফিল্টার',
    destinationEn: 'Orders Grid → selected Dhaka order date filter',
    permissionsBn: 'দৃশ্যমান অর্ডার অনুযায়ী সকল অনুমোদিত অ্যাডমিন ও স্টাফ রোল।',
    permissionsEn: 'Available to authorized admin/staff roles based on role-visible orders.',
    impactBn:
      'বিজ্ঞাপন ক্যাম্পেইন বা মৌসুমি চাপের দিনে কতগুলো নতুন অর্ডার আসছে তা দ্রুত শনাক্ত করতে সাহায্য করে।',
    impactEn:
      'Helps teams spot intake spikes or drops and jump directly to a specific day’s orders.',
    warningsBn:
      'সতর্কতা: এই চার্টটি তৈরি হওয়া অর্ডার সংখ্যা দেখায়—এটি ডেলিভারি হওয়া বিক্রি বা রাজস্বের হিসাব নয়। বাতিল বা পেন্ডিং অর্ডারও তৈরির তারিখে এখানে অন্তর্ভুক্ত থাকে।',
    warningsEn:
      'Important: This chart counts orders created, not delivered sales or revenue. Pending and cancelled orders placed on that date are included.',
  },
  follow_ups_overview: {
    key: 'follow_ups_overview',
    categoryBn: 'অপেক্ষমাণ কার্যক্রম ও ফলো-আপ',
    categoryEn: 'Pending Activities & Follow-ups',
    titleBn: 'অন্য অপেক্ষমাণ কাজ ও ফলো-আপ',
    titleEn: 'Pending Activities & Follow-ups',
    explanationBn:
      'গ্রাহক সেবা, পণ্য/স্টক ব্যবস্থাপনা এবং ভেন্ডর কার্যক্রমের অপেক্ষমাণ কাজগুলোকে ৩টি ভাগে গুছিয়ে দেখানো হয়।',
    explanationEn:
      'Groups non-order operational backlogs into Customer Operations, Product Operations, and Vendor Operations.',
    purposeBn:
      'অর্ডারের বাইরের জরুরি ফলো-আপ (বার্তা, কার্ট রিকভারি, স্টক শেষ, রিভিউ ও ভেন্ডর অনুমোদন) যেন চোখ এড়িয়ে না যায়।',
    purposeEn:
      'Surfaces operational tasks outside order queues so inquiries, stockouts, reviews, and vendor approvals are handled promptly.',
    workflowBn: [
      'যেসব কাজের সংখ্যা ০, সেগুলো দেখানো হয় না যাতে তালিকা পরিষ্কার ও কার্যকর থাকে।',
      'প্রতিটি আইটেম ক্লিক করলে সংশ্লিষ্ট মডিউলের সঠিক সাব-ট্যাব ও ফিল্টার খুলে যায়।',
    ],
    workflowEn: [
      'Zero-count items and empty groups are hidden automatically.',
      'Clicking any follow-up opens its owning module directly on the relevant filter.',
    ],
    dataSourceBn:
      'ওয়ার্কস্পেস স্ন্যাপশটের গ্রাহক ইনবক্স, পরিত্যক্ত কার্ট, প্রোডাক্ট ভ্যারিয়েন্ট স্টক, রিভিউ ও ভেন্ডর অনুমোদন/পেআউট রেকর্ড।',
    dataSourceEn:
      'Role-filtered workspace records for customer inquiries, abandoned carts, variant stock, reviews, vendor approvals, and payouts.',
    usageBn: 'বিভাগ অনুযায়ী অপেক্ষমাণ কাজ নির্বাচন করে সংশ্লিষ্ট টিম মডিউলে সমাধান করুন।',
    usageEn: 'Review each non-zero item and click through to complete the task in its owning module.',
    permissionsBn:
      'প্রতিটি গ্রুপ ও আইটেম সার্ভার থেকে প্রাপ্ত রোল-অনুমতি অনুযায়ী প্রদর্শিত হয় (যেমন ভেন্ডর অনুমোদন ও পেআউট কেবল সুপার অ্যাডমিনের জন্য)।',
    permissionsEn:
      'Visibility strictly follows server-side role permissions; unauthorized groups or items are never shown.',
    impactBn: 'কাস্টমার রেসপন্স টাইম, স্টক প্রাপ্যতা এবং ভেন্ডর এসএলএ উন্নত রাখে।',
    impactEn: 'Improves customer response time, prevents stockout surprises, and clears vendor backlogs.',
  },
  customer_operations: {
    key: 'customer_operations',
    categoryBn: 'গ্রাহক কার্যক্রম গ্রুপ',
    categoryEn: 'Customer Operations',
    titleBn: 'গ্রাহক কার্যক্রম (Customer Operations)',
    titleEn: 'Customer Operations',
    explanationBn:
      'গ্রাহকদের অপঠিত ইনকোয়ারি বার্তা এবং উদ্ধার না হওয়া পরিত্যক্ত কার্ট (Abandoned Carts) ফলো-আপ করার অংশ।',
    explanationEn:
      'Tracks unread storefront customer inquiries and unrecovered abandoned checkout carts.',
    purposeBn:
      'গ্রাহকের প্রশ্নের দ্রুত উত্তর দেওয়া এবং অর্ডার সম্পূর্ণ না করা গ্রাহকদের সাথে ফলো-আপ করে বিক্রয় পুনরুদ্ধার করা।',
    purposeEn:
      'Helps convert hesitant shoppers and respond quickly to incoming customer questions.',
    workflowBn: [
      'অপঠিত বার্তায় ক্লিক করে গ্রাহক ইনবক্সে উত্তর দিন বা স্ট্যাটাস আপডেট করুন।',
      'পরিত্যক্ত কার্টে ক্লিক করে সিআরএম থেকে রিমাইন্ডার বা অর্ডার রূপান্তর করুন।',
    ],
    workflowEn: [
      'Open Unread Customer Inquiries in Messaging Hub to reply or triage.',
      'Open Unrecovered Abandoned Carts in CRM & Contacts to send reminders or convert to orders.',
    ],
    dataSourceBn: 'স্ন্যাপশটের inquiries এবং phase6Overview.abandonedCarts।',
    dataSourceEn: 'Workspace snapshot inquiries and phase6Overview.abandonedCarts.',
    usageBn: 'সংখ্যা শূন্যের বেশি হলে আইটেমে ক্লিক করে ফলো-আপ শুরু করুন।',
    usageEn: 'Click any active item to jump to Customer Inbox or CRM Cart Recovery.',
    permissionsBn: 'সার্ভার স্ন্যাপশটে যেসব অ্যাডমিন/নন-ভেন্ডর রোলের জন্য এই ডেটা অনুমোদিত।',
    permissionsEn: 'Displayed only when authorized customer inquiry or CRM cart data is returned for your role.',
    impactBn: 'গ্রাহক সন্তুষ্টি ও কনভার্সন রেট বাড়ায়।',
    impactEn: 'Improves customer satisfaction and recovers missed checkout orders.',
  },
  product_operations: {
    key: 'product_operations',
    categoryBn: 'পণ্য কার্যক্রম গ্রুপ',
    categoryEn: 'Product Operations',
    titleBn: 'পণ্য কার্যক্রম (Product Operations)',
    titleEn: 'Product Operations',
    explanationBn:
      'কম স্টক ভ্যারিয়েন্ট, স্টক আউট ভ্যারিয়েন্ট এবং অনুমোদনের অপেক্ষায় থাকা ক্রেতা রিভিউ একসাথে দেখায়।',
    explanationEn:
      'Monitors low-stock variants, out-of-stock variants, and customer product reviews awaiting moderation.',
    purposeBn:
      'স্টক পুরোপুরি শেষ হওয়ার আগেই রিস্টক করা এবং গ্রাহক রিভিউ যাচাই করে স্টোরফ্রন্টে প্রকাশ করা।',
    purposeEn:
      'Prevents lost sales from depleted variants and keeps product review moderation up to date.',
    workflowBn: [
      'কম স্টক বা স্টক নেই আইটেমে ক্লিক করলে প্রোডাক্ট স্টুডিও স্টক অ্যালার্ট ফিল্টারসহ খোলে।',
      'অপেক্ষমাণ রিভিউতে ক্লিক করলে প্রোডাক্ট স্টুডিওর রিভিউ মডারেশন ট্যাব খোলে।',
    ],
    workflowEn: [
      'Click Low Stock or Out of Stock to open Product Studio filtered to stock alerts.',
      'Click Pending Product Reviews to open the Product Reviews moderation tab.',
    ],
    dataSourceBn:
      'দৃশ্যমান products[] ভ্যারিয়েন্ট স্টক তথ্য এবং অনুমোদিত moderatedReviews[]।',
    dataSourceEn:
      'Workspace products[] variant stock state and authorized moderatedReviews[].',
    usageBn: 'ভেন্ডর বা গুদাম থেকে নতুন স্টক গ্রহণ করতে এবং রিভিউ অনুমোদন করতে এই শর্টকাট ব্যবহার করুন।',
    usageEn: 'Use these items to prioritize restocking and review moderation.',
    permissionsBn:
      'স্টক সতর্কতা পণ্য দৃশ্যমানতা অনুযায়ী দেখায়; অপেক্ষমাণ রিভিউ কেবল রিভিউ মডারেশন অনুমতিপ্রাপ্ত রোলের জন্য।',
    permissionsEn:
      'Stock alerts appear for catalog-visible roles; pending reviews appear only for roles authorized to moderate reviews.',
    impactBn: 'স্টক শূন্য হওয়ার ঝুঁকি কমায় এবং পণ্যের বিশ্বাসযোগ্য রিভিউ নিশ্চিত করে।',
    impactEn: 'Prevents unexpected stockouts and maintains trustworthy storefront reviews.',
  },
  vendor_operations: {
    key: 'vendor_operations',
    categoryBn: 'ভেন্ডর কার্যক্রম গ্রুপ',
    categoryEn: 'Vendor Operations',
    titleBn: 'ভেন্ডর কার্যক্রম (Vendor Operations)',
    titleEn: 'Vendor Operations',
    explanationBn:
      'ভেন্ডর অনবোর্ডিং, KYC যাচাই, কনসাইনমেন্ট চালান QC, মূল্য প্রস্তাব, অনুরোধকৃত পেআউট এবং পরিশোধের অপেক্ষায় থাকা অনুমোদিত পেআউট।',
    explanationEn:
      'Separately tracks vendor onboarding requests, KYC verification, consignment QC lots, price proposals, requested payouts, and approved payouts awaiting settlement.',
    purposeBn:
      'ড্যাশবোর্ডে জটিল ভেন্ডর লেজার নকল না করে প্রতিটি অনুমোদন ও পেআউট কাজের আলাদা সংখ্যা ও সরাসরি শর্টকাট দেওয়া।',
    purposeEn:
      'Surfaces each vendor approval and payout queue distinctly without duplicating the full Vendors management module.',
    workflowBn: [
      'অনবোর্ডিং, KYC, চালান QC বা দাম প্রস্তাবের যেকোনো সারিতে ক্লিক করলে ভেন্ডরস → অনুমোদন ও স্টক কিউ (Approvals & QC) খোলে।',
      'পেআউট অনুরোধ বা অনুমোদিত পেআউট সারিতে ক্লিক করলে ভেন্ডরস → পেআউট ও এসক্রো (Payouts & Escrow) নির্দিষ্ট ফিল্টারসহ খোলে।',
    ],
    workflowEn: [
      'Click Onboarding, KYC, Consignment QC, or Price Proposals to open Vendors → Approvals & QC.',
      'Click Requested or Approved Payouts to open Vendors → Payouts & Escrow with that status pre-selected.',
    ],
    dataSourceBn:
      'স্ন্যাপশটের pendingVendorRequests, pendingVendorKycDocs, phase7Overview (consignmentLots, priceProposals) ও vendorEscrow.payoutRequests।',
    dataSourceEn:
      'Workspace pendingVendorRequests, pendingVendorKycDocs, phase7Overview lots/proposals, and vendorEscrow.payoutRequests.',
    usageBn: 'বিস্তারিত যাচাই, অনুমোদন ও পেমেন্ট রেফারেন্স এন্ট্রি ভেন্ডরস মডিউলের মধ্যেই সম্পন্ন করুন।',
    usageEn: 'Open the matching Vendors sub-section to execute approvals, QC checks, or payout settlements.',
    permissionsBn: 'কেবল সুপার অ্যাডমিনের জন্য দৃশ্যমান ও অনুমোদিত।',
    permissionsEn: 'Restricted strictly to Super Admin.',
    impactBn: 'ভেন্ডর স্টক সরবরাহ সচল রাখে এবং মেকার-চেকার নিয়ম মেনে সঠিক সময়ে পেআউট নিশ্চিত করে।',
    impactEn: 'Prevents vendor onboarding/stock bottlenecks and keeps maker-checker payout settlements timely.',
    warningsBn:
      'এখানে কোনো ভেন্ডর ব্যালেন্স বা পেআউট অনুমোদন করা হয় না; সকল আর্থিক ও এসক্রো হিসাবের একক উৎস হলো ভেন্ডরস মডিউল।',
    warningsEn:
      'Summary counts only; all escrow calculations, approvals, and payout settlements live exclusively in the Vendors module.',
  },
  unread_inquiries: {
    key: 'unread_inquiries',
    categoryBn: 'গ্রাহক কার্যক্রম',
    categoryEn: 'Customer Operations',
    titleBn: 'অপঠিত গ্রাহক বার্তা (Unread Customer Inquiries)',
    titleEn: 'Unread Customer Inquiries',
    explanationBn:
      'স্টোরফ্রন্টের যোগাযোগ ফর্ম থেকে আসা যেসব গ্রাহক বার্তা এখনো পড়া বা উত্তর দেওয়া হয়নি।',
    explanationEn:
      'Storefront customer contact inquiries whose status is currently unread.',
    purposeBn: 'নতুন গ্রাহক জিজ্ঞাসা দ্রুত উত্তর দিয়ে অর্ডার কনভার্সন ও বিশ্বাস বাড়ানো।',
    purposeEn: 'Ensures incoming customer questions receive timely responses.',
    workflowBn: [
      'আইটেমে ক্লিক করে মেসেজিং হাবের গ্রাহক ইনবক্স (Unread ফিল্টার) খুলুন।',
      'বার্তা পড়ে গ্রাহককে উত্তর দিন এবং স্ট্যাটাস আপডেট করুন।',
    ],
    workflowEn: [
      'Click to open Messaging Hub → Customer Inbox with Unread filter active.',
      'Review the inquiry, respond to the customer, and update its status.',
    ],
    dataSourceBn: "snapshot.inquiries যেখানে status === 'unread'",
    dataSourceEn: "Workspace snapshot.inquiries where status === 'unread'.",
    formulaBn: "সংখ্যা = count(inquiries where status === 'unread')",
    formulaEn: "Count = count(inquiries where status === 'unread')",
    usageBn: 'ইনবক্সে গিয়ে স্টাফ নোট বা রেজোলিউশন স্ট্যাটাস সেভ করলে এখান থেকে সংখ্যা কমে যাবে।',
    usageEn: 'Marking an inquiry as read or replied in Customer Inbox clears it from this count.',
    destinationBn: 'মেসেজিং → গ্রাহক ইনবক্স (অপঠিত ফিল্টার)',
    destinationEn: 'Messaging → Customer Inbox (Unread)',
    permissionsBn: 'সার্ভার থেকে ইনকোয়ারি ডেটা পাওয়া অনুমোদিত অ্যাডমিন রোল।',
    permissionsEn: 'Visible to roles receiving storefront inquiries in the workspace snapshot.',
    impactBn: 'গ্রাহকের অপেক্ষার সময় কমায় এবং অর্ডার প্রশ্ন দ্রুত সমাধান করে।',
    impactEn: 'Reduces customer wait time and converts pre-sale questions into orders.',
  },
  unrecovered_carts: {
    key: 'unrecovered_carts',
    categoryBn: 'গ্রাহক কার্যক্রম',
    categoryEn: 'Customer Operations',
    titleBn: 'ফেরানো হয়নি এমন কার্ট (Unrecovered Abandoned Carts)',
    titleEn: 'Unrecovered Abandoned Carts',
    explanationBn:
      'চেকআউটে তথ্য দিয়েও অর্ডার সম্পূর্ণ না করা গ্রাহকদের এমন কার্ট, যা এখনো অর্ডারে রূপান্তরিত (Recovered) হয়নি।',
    explanationEn:
      'Abandoned checkout sessions that have not yet been recovered into an order.',
    purposeBn: 'হারিয়ে যাওয়া সম্ভাব্য বিক্রি পুনরুদ্ধারের জন্য রিমাইন্ডার বা কল ফলো-আপ চালানো।',
    purposeEn: 'Helps the team follow up with incomplete checkouts to recover lost sales.',
    workflowBn: [
      'আইটেমে ক্লিক করে সিআরএম-এর পরিত্যক্ত কার্ট (Pending) ট্যাব খুলুন।',
      'WhatsApp বা SMS রিমাইন্ডার পাঠান অথবা গ্রাহকের সম্মতিতে অর্ডারে কনভার্ট করুন।',
    ],
    workflowEn: [
      'Click to open CRM & Contacts with Pending abandoned carts selected.',
      'Send a follow-up reminder or convert the cart to an order after customer confirmation.',
    ],
    dataSourceBn: 'snapshot.phase6Overview.abandonedCarts যেখানে isRecovered === false',
    dataSourceEn: 'Workspace phase6Overview.abandonedCarts where isRecovered === false.',
    formulaBn: 'সংখ্যা = count(abandonedCarts where !isRecovered)',
    formulaEn: 'Count = count(abandonedCarts where !isRecovered)',
    usageBn: 'গ্রাহককে বিরক্ত না করে একবার ফলো-আপ রিমাইন্ডার পাঠানোর আগে আগের লগ দেখে নিন।',
    usageEn: 'Check reminder logs in CRM before sending a WhatsApp or SMS follow-up.',
    destinationBn: 'সিআরএম ও কন্টাক্টস → পরিত্যক্ত কার্ট (Pending)',
    destinationEn: 'CRM & Contacts → Abandoned Carts (Pending)',
    permissionsBn: 'সুপার অ্যাডমিন (Phase 6 CRM ওভারভিউ প্রাপ্ত রোল)।',
    permissionsEn: 'Super Admin (roles receiving Phase 6 CRM overview from server).',
    impactBn: 'বিজ্ঞাপন খরচ ছাড়াই অতিরিক্ত অর্ডার পুনরুদ্ধার করতে সহায়তা করে।',
    impactEn: 'Recovers high-intent shoppers without additional acquisition spend.',
  },
  low_stock: {
    key: 'low_stock',
    categoryBn: 'পণ্য কার্যক্রম',
    categoryEn: 'Product Operations',
    titleBn: 'কম স্টক (Low Stock)',
    titleEn: 'Low Stock Variants',
    explanationBn:
      'আর্কাইভ করা নয় এমন সক্রিয়/ড্রাফট পণ্যের যেসব ভ্যারিয়েন্টের বিক্রয়যোগ্য স্টক (Available Stock) ১ বা তার বেশি কিন্তু নির্ধারিত সতর্কতা সীমা (Low Stock Threshold)-এর সমান বা নিচে নেমে এসেছে।',
    explanationEn:
      'Non-archived product variants with available stock above zero but at or below the product’s low-stock threshold.',
    purposeBn: 'পণ্য পুরোপুরি স্টক-আউট হওয়ার আগেই নতুন কনসাইনমেন্ট বা রিস্টকিং প্ল্যান করা।',
    purposeEn: 'Alerts merchandising and inventory teams before fast-moving variants run out completely.',
    workflowBn: [
      'আইটেমে ক্লিক করে প্রোডাক্ট স্টুডিওর স্টক সতর্কতা ফিল্টার করা তালিকা খুলুন।',
      'কোন ভ্যারিয়েন্টের বিক্রয়যোগ্য স্টক কমেছে দেখুন এবং ভেন্ডরের সাথে রিস্টকের ব্যবস্থা নিন।',
    ],
    workflowEn: [
      'Click to open Product Studio → All Products with the stock alert filter enabled.',
      'Inspect low-stock variants and coordinate restock intake with the supplier.',
    ],
    dataSourceBn: 'স্ন্যাপশটের products[] তালিকা ও summarizeVariantStock লজিক।',
    dataSourceEn: 'Workspace products[] evaluated via summarizeVariantStock.',
    formulaBn:
      'Available = max(0, OnHand - Reserved); Low Stock যখন 0 < Available <= lowStockThreshold (আর্কাইভ বাদে)',
    formulaEn:
      'Available = max(0, OnHand - Reserved); Low Stock when 0 < Available <= lowStockThreshold (excluding archived)',
    usageBn: 'নিয়মিত বিক্রি হওয়া পণ্যের স্টক সীমার নিচে নামলেই কনসাইনমেন্ট ইনটেক নিন।',
    usageEn: 'Use this alert to schedule replenishment before available units reach zero.',
    destinationBn: 'প্রোডাক্ট স্টুডিও → সকল পণ্য (স্টক অ্যালার্ট ফিল্টার)',
    destinationEn: 'Product Studio → All Products (Stock Alert filter)',
    permissionsBn: 'ক্যাটালগ ও পণ্য তালিকা দেখার অনুমতিপ্রাপ্ত অ্যাডমিন ও স্টাফ রোল।',
    permissionsEn: 'Admin and staff roles with catalog visibility.',
    impactBn: 'বিক্রি চলাকালীন হঠাৎ স্টক শেষ হয়ে যাওয়া রোধ করে।',
    impactEn: 'Prevents unexpected stockouts on active catalog variants.',
    warningsBn:
      'প্রোডাক্ট স্টুডিওর স্টক অ্যালার্ট ফিল্টার একসাথে কম স্টক ও স্টক শেষ—উভয় ভ্যারিয়েন্টই প্রদর্শন করে।',
    warningsEn:
      'The destination Stock Alert filter in Product Studio displays both low-stock and out-of-stock variants together.',
  },
  out_of_stock: {
    key: 'out_of_stock',
    categoryBn: 'পণ্য কার্যক্রম',
    categoryEn: 'Product Operations',
    titleBn: 'স্টক শেষ (Out of Stock)',
    titleEn: 'Out of Stock Variants',
    explanationBn:
      'আর্কাইভ করা নয় এমন পণ্যের যেসব ভ্যারিয়েন্টের বিক্রয়যোগ্য স্টক (Available = OnHand - Reserved) ০-তে নেমে এসেছে।',
    explanationEn:
      'Non-archived product variants whose sellable available stock has reached zero.',
    purposeBn:
      'কোন ভ্যারিয়েন্টে বর্তমানে কোনো নতুন অর্ডার নেওয়া যাচ্ছে না তা অবিলম্বে চিহ্নিত করা।',
    purposeEn:
      'Highlights variants currently blocked from checkout due to zero available stock.',
    workflowBn: [
      'আইটেমে ক্লিক করে প্রোডাক্ট স্টুডিওতে স্টক-আউট ভ্যারিয়েন্টগুলো শনাক্ত করুন।',
      'নতুন কনসাইনমেন্ট স্টক গ্রহণ করুন বা প্রযোজ্য হলে পণ্যটি আর্কাইভ/ড্রাফট করুন।',
    ],
    workflowEn: [
      'Click to open Product Studio with the stock alert filter enabled.',
      'Receive new QC-approved stock or update product visibility if discontinued.',
    ],
    dataSourceBn: 'স্ন্যাপশটের products[] তালিকা ও summarizeVariantStock লজিক।',
    dataSourceEn: 'Workspace products[] evaluated via summarizeVariantStock.',
    formulaBn: 'Available = max(0, OnHand - Reserved); Out of Stock যখন Available <= 0 (আর্কাইভ বাদে)',
    formulaEn: 'Available = max(0, OnHand - Reserved); Out of Stock when Available <= 0 (excluding archived)',
    usageBn: 'স্টক রিজার্ভড থাকায় হাতে স্টক থাকলেও Available ০ হতে পারে—তাই প্রোডাক্ট স্টুডিওতে On-Hand ও Reserved উভয়ই যাচাই করুন।',
    usageEn: 'Inspect both On-Hand and Reserved quantities in Product Studio before restocking.',
    destinationBn: 'প্রোডাক্ট স্টুডিও → সকল পণ্য (স্টক অ্যালার্ট ফিল্টার)',
    destinationEn: 'Product Studio → All Products (Stock Alert filter)',
    permissionsBn: 'ক্যাটালগ ও পণ্য তালিকা দেখার অনুমতিপ্রাপ্ত অ্যাডমিন ও স্টাফ রোল।',
    permissionsEn: 'Admin and staff roles with catalog visibility.',
    impactBn: 'স্টক-আউট পণ্যে অকারণ বিজ্ঞাপন খরচ বা অর্ডার হারানো বন্ধ করে।',
    impactEn: 'Prevents wasted ad spend on unavailable SKUs and keeps inventory status transparent.',
    warningsBn:
      'প্রোডাক্ট স্টুডিওর স্টক অ্যালার্ট ফিল্টার একসাথে কম স্টক ও স্টক শেষ—উভয় ভ্যারিয়েন্টই প্রদর্শন করে।',
    warningsEn:
      'The destination Stock Alert filter in Product Studio displays both low-stock and out-of-stock variants together.',
  },
  pending_reviews: {
    key: 'pending_reviews',
    categoryBn: 'পণ্য কার্যক্রম',
    categoryEn: 'Product Operations',
    titleBn: 'অপেক্ষমাণ পণ্যের রিভিউ (Pending Product Reviews)',
    titleEn: 'Pending Product Reviews',
    explanationBn:
      'গ্রাহকদের জমা দেওয়া পণ্যের রিভিউ যা এখনো অনুমোদন (Approved) বা বাতিল (Rejected) করা হয়নি।',
    explanationEn:
      'Customer-submitted product reviews awaiting moderation decision.',
    purposeBn: 'স্প্যাম বা অপ্রাসঙ্গিক মন্তব্য ফিল্টার করে সঠিক রিভিউ স্টোরফ্রন্টে প্রকাশ করা।',
    purposeEn: 'Ensures customer reviews are moderated before publication on product pages.',
    workflowBn: [
      'আইটেমে ক্লিক করে প্রোডাক্ট স্টুডিওর "পণ্যের রিভিউ" ট্যাব খুলুন।',
      'রিভিউ যাচাই করে Approve বা Reject অ্যাকশন দিন।',
    ],
    workflowEn: [
      'Click to open Product Studio → Product Reviews.',
      'Review rating and comment details, then approve or reject.',
    ],
    dataSourceBn:
      "স্ন্যাপশটের moderatedReviews অথবা phase6Overview.moderatedReviews যেখানে moderationStatus === 'pending' (অনুমোদিত রোলের জন্য)।",
    dataSourceEn:
      "Authorized moderatedReviews where moderationStatus === 'pending'.",
    formulaBn: "সংখ্যা = count(moderatedReviews where moderationStatus === 'pending')",
    formulaEn: "Count = count(moderatedReviews where moderationStatus === 'pending')",
    usageBn: 'শুধুমাত্র রিভিউ মডারেশনের অনুমতিপ্রাপ্ত রোলের ক্ষেত্রেই এই সংখ্যা দেখা যায়।',
    usageEn: 'Only roles authorized for review moderation see and open this item.',
    destinationBn: 'প্রোডাক্ট স্টুডিও → পণ্যের রিভিউ',
    destinationEn: 'Product Studio → Product Reviews',
    permissionsBn: 'সার্ভার নীতি অনুযায়ী catalog:update / moderate_product_review অনুমতিপ্রাপ্ত রোল।',
    permissionsEn: 'Restricted to roles authorized by server-side review moderation policy.',
    impactBn: 'স্টোরফ্রন্টে গ্রাহকদের সঠিক পণ্য ফিডব্যাক প্রদর্শন নিশ্চিত করে।',
    impactEn: 'Maintains authentic customer social proof on storefront product pages.',
  },
  vendor_onboarding: {
    key: 'vendor_onboarding',
    categoryBn: 'ভেন্ডর কার্যক্রম',
    categoryEn: 'Vendor Operations',
    titleBn: 'ভেন্ডর অনবোর্ডিং অনুরোধ (Vendor Onboarding Requests)',
    titleEn: 'Vendor Onboarding Requests',
    explanationBn:
      'নতুন ভেন্ডর অনবোর্ডিং বা ভেন্ডর প্রোফাইল/পেআউট তথ্য পরিবর্তনের অপেক্ষমাণ আবেদন।',
    explanationEn:
      'Pending vendor onboarding updates and profile or payout change requests awaiting review.',
    purposeBn: 'নতুন বা পরিবর্তন চাওয়া ভেন্ডরের তথ্য যাচাই করে অনুমোদন বা সংশোধনের ব্যবস্থা করা।',
    purposeEn: 'Ensures vendor business and payout profile changes are verified before taking effect.',
    workflowBn: [
      'আইটেমে ক্লিক করে ভেন্ডরস → অনুমোদন ও স্টক কিউ (প্রোফাইল ও KYC ফিল্টার) খুলুন।',
      'আবেদনের বিবরণ দেখে অনুমোদন বা প্রত্যাখ্যান করুন।',
    ],
    workflowEn: [
      'Click to open Vendors → Approvals & QC filtered to Profile & KYC.',
      'Inspect the submitted request details and approve or reject.',
    ],
    dataSourceBn: "snapshot.pendingVendorRequests (status === 'pending_review')।",
    dataSourceEn: "Workspace snapshot.pendingVendorRequests (filtered to 'pending_review').",
    formulaBn: 'সংখ্যা = pendingVendorRequests.length',
    formulaEn: 'Count = pendingVendorRequests.length',
    usageBn: 'বিস্তারিত ভেন্ডর ডকুমেন্ট ও প্রোফাইল যাচাই করে অনুমোদন দিন।',
    usageEn: 'Review business details carefully before approving onboarding or payout changes.',
    destinationBn: 'ভেন্ডরস → অনুমোদন ও স্টক কিউ (প্রোফাইল ও KYC)',
    destinationEn: 'Vendors → Approvals & QC (Profile & KYC)',
    permissionsBn: 'শুধুমাত্র সুপার অ্যাডমিন।',
    permissionsEn: 'Super Admin only.',
    impactBn: 'ভুয়া বা অসম্পূর্ণ ভেন্ডর অ্যাকাউন্ট প্রোফাইল সিস্টেমে ঢোকা আটকায়।',
    impactEn: 'Protects vendor onboarding integrity and payout account accuracy.',
  },
  vendor_kyc: {
    key: 'vendor_kyc',
    categoryBn: 'ভেন্ডর কার্যক্রম',
    categoryEn: 'Vendor Operations',
    titleBn: 'অপেক্ষমাণ KYC যাচাই (Pending KYC Verification)',
    titleEn: 'Pending KYC Verification',
    explanationBn:
      'ভেন্ডর পোর্টাল থেকে আপলোড করা জাতীয় পরিচয়পত্র, ট্রেড লাইসেন্স বা ব্যাংক ডকুমেন্ট যা অ্যাডমিন যাচাইয়ের অপেক্ষায় আছে।',
    explanationEn:
      'Vendor-submitted identity, trade license, or bank KYC documents awaiting verification.',
    purposeBn: 'ভেন্ডরের বৈধ পরিচয় ও মালিকানা যাচাই নিশ্চিত করা।',
    purposeEn: 'Verifies partner identity and compliance documents prior to active operations or payouts.',
    workflowBn: [
      'আইটেমে ক্লিক করে ভেন্ডরস → অনুমোদন ও স্টক কিউ (প্রোফাইল ও KYC) খুলুন।',
      'আপলোডকৃত ডকুমেন্ট পরীক্ষা করে যাচাই সম্পন্ন করুন।',
    ],
    workflowEn: [
      'Click to open Vendors → Approvals & QC (Profile & KYC).',
      'Inspect uploaded KYC documents and record verification decision.',
    ],
    dataSourceBn: "snapshot.pendingVendorKycDocs (status === 'pending_review')।",
    dataSourceEn: "Workspace snapshot.pendingVendorKycDocs (filtered to 'pending_review').",
    formulaBn: 'সংখ্যা = pendingVendorKycDocs.length',
    formulaEn: 'Count = pendingVendorKycDocs.length',
    usageBn: 'KYC ডকুমেন্ট অস্পষ্ট হলে নোটসহ বাতিল করে পুনরায় জমা দিতে বলুন।',
    usageEn: 'Reject unclear documents with an explanation so the vendor can re-upload.',
    destinationBn: 'ভেন্ডরস → অনুমোদন ও স্টক কিউ (প্রোফাইল ও KYC)',
    destinationEn: 'Vendors → Approvals & QC (Profile & KYC)',
    permissionsBn: 'শুধুমাত্র সুপার অ্যাডমিন।',
    permissionsEn: 'Super Admin only.',
    impactBn: 'পার্টনার কমপ্লায়েন্স ও নিরাপদ পেআউট প্রক্রিয়া নিশ্চিত করে।',
    impactEn: 'Strengthens vendor compliance and payout security.',
  },
  consignment_qc: {
    key: 'consignment_qc',
    categoryBn: 'ভেন্ডর কার্যক্রম',
    categoryEn: 'Vendor Operations',
    titleBn: 'কনসাইনমেন্ট স্টক QC (Consignment QC)',
    titleEn: 'Consignment QC',
    explanationBn:
      'ভেন্ডর কর্তৃক গুদামে পাঠানো স্টক চালান (Consignment Lots), যেগুলোর কোয়ালিটি চেক (QC) ও গ্রহণ অনুমোদন বাকি।',
    explanationEn:
      'Dispatched vendor consignment stock lots awaiting warehouse quality control review.',
    purposeBn: 'গুদামে আসা পণ্যের আসল সংখ্যা ও মান যাচাই করে তবেই বিক্রয়যোগ্য স্টকে যোগ করা।',
    purposeEn: 'Ensures only physically verified, QC-passed units enter sellable inventory.',
    workflowBn: [
      'আইটেমে ক্লিক করে ভেন্ডরস → অনুমোদন ও স্টক কিউ (স্টক চালান ফিল্টার) খুলুন।',
      'চালান রেফারেন্স, প্রেরিত পরিমাণ ও ক্ষতিগ্রস্ত/বাতিল পরিমাণ মিলিয়ে অনুমোদন বা প্রত্যাখ্যান করুন।',
    ],
    workflowEn: [
      'Click to open Vendors → Approvals & QC filtered to Stock Lots.',
      'Verify physical received vs. rejected quantities and approve or reject the lot.',
    ],
    dataSourceBn: "snapshot.phase7Overview.consignmentLots যেখানে status === 'pending_qc'।",
    dataSourceEn: "Workspace phase7Overview.consignmentLots where status === 'pending_qc'.",
    formulaBn: "সংখ্যা = count(consignmentLots where status === 'pending_qc')",
    formulaEn: "Count = count(consignmentLots where status === 'pending_qc')",
    usageBn: 'স্টক QC অনুমোদন করলেই কেবল বিক্রয়যোগ্য স্টক আপডেট হয়।',
    usageEn: 'Sellable variant stock increases only after the consignment lot passes QC approval.',
    destinationBn: 'ভেন্ডরস → অনুমোদন ও স্টক কিউ (স্টক চালান)',
    destinationEn: 'Vendors → Approvals & QC (Stock Lots)',
    permissionsBn: 'শুধুমাত্র সুপার অ্যাডমিন।',
    permissionsEn: 'Super Admin only.',
    impactBn: 'ত্রুটিপূর্ণ পণ্য ইনভেন্টরিতে ঢোকা বন্ধ করে এবং ভেন্ডর চালানের সঠিক রেকর্ড রাখে।',
    impactEn: 'Prevents defective stock from entering inventory and keeps consignment intake auditable.',
  },
  vendor_price_proposals: {
    key: 'vendor_price_proposals',
    categoryBn: 'ভেন্ডর কার্যক্রম',
    categoryEn: 'Vendor Operations',
    titleBn: 'ভেন্ডর মূল্য প্রস্তাব (Vendor Price Proposals)',
    titleEn: 'Vendor Price Proposals Awaiting Review',
    explanationBn:
      'ভেন্ডরের পক্ষ থেকে প্রস্তাবিত সাপ্লায়ার খরচ বা বিক্রয়মূল্য পরিবর্তনের অনুরোধ যা এখনো পর্যালোচনা করা হয়নি।',
    explanationEn:
      'Vendor-submitted supplier cost or retail sale price proposals awaiting admin review.',
    purposeBn: 'প্ল্যাটফর্মের মার্জিন ও খুচরা মূল্যের সামঞ্জস্য নষ্ট না করে ভেন্ডরের দাম প্রস্তাব যাচাই করা।',
    purposeEn: 'Protects platform margin and catalog pricing integrity before price changes take effect.',
    workflowBn: [
      'আইটেমে ক্লিক করে ভেন্ডরস → অনুমোদন ও স্টক কিউ (দাম প্রস্তাব ফিল্টার) খুলুন।',
      'বর্তমান দাম, প্রস্তাবিত খরচ ও মার্জিন প্রভাব দেখে অনুমোদন বা প্রত্যাখ্যান করুন।',
    ],
    workflowEn: [
      'Click to open Vendors → Approvals & QC filtered to Price Proposals.',
      'Compare current vs. proposed supplier cost and sale price before approving or rejecting.',
    ],
    dataSourceBn: "snapshot.phase7Overview.priceProposals যেখানে status === 'pending_review'।",
    dataSourceEn: "Workspace phase7Overview.priceProposals where status === 'pending_review'.",
    formulaBn: "সংখ্যা = count(priceProposals where status === 'pending_review')",
    formulaEn: "Count = count(priceProposals where status === 'pending_review')",
    usageBn: 'প্রস্তাবিত দাম প্ল্যাটফর্ম মার্জিনে কী প্রভাব ফেলছে তা যাচাই করে সিদ্ধান্ত নিন।',
    usageEn: 'Approve only after confirming the proposed pricing preserves healthy margin.',
    destinationBn: 'ভেন্ডরস → অনুমোদন ও স্টক কিউ (দাম প্রস্তাব)',
    destinationEn: 'Vendors → Approvals & QC (Price Proposals)',
    permissionsBn: 'শুধুমাত্র সুপার অ্যাডমিন।',
    permissionsEn: 'Super Admin only.',
    impactBn: 'ভবিষ্যৎ অর্ডারের ক্রয়-বিক্রয় মূল্য ও লাভের হার সুরক্ষিত রাখে।',
    impactEn: 'Prevents unauthorized supplier cost spikes or retail margin erosion.',
    warningsBn: 'আগে থেকে প্লেস হওয়া অর্ডারের সংরক্ষিত স্ন্যাপশট মূল্য পরিবর্তন হয় না।',
    warningsEn: 'Approved price changes apply to new orders; historical order snapshots are never altered.',
  },
  requested_payouts: {
    key: 'requested_payouts',
    categoryBn: 'ভেন্ডর পেআউট কার্যক্রম',
    categoryEn: 'Vendor Operations',
    titleBn: 'অনুরোধকৃত পেআউট (Requested Payouts)',
    titleEn: 'Requested Payouts',
    explanationBn:
      'ভেন্ডরের পক্ষ থেকে উত্তোলনযোগ্য (Available) ব্যালেন্সের বিপরীতে পাঠানো নতুন পেআউট অনুরোধ, যা এখনো অনুমোদিত হয়নি।',
    explanationEn:
      'New vendor payout requests awaiting Maker-Checker review and approval.',
    purposeBn: 'ভেন্ডরের উত্তোলনযোগ্য ব্যালেন্স ও ডিসপুট অবস্থা যাচাই করে পেআউট অনুমোদন বা বাতিল করা।',
    purposeEn: 'Enforces administrative review before payout requests are approved for disbursement.',
    workflowBn: [
      'আইটেমে ক্লিক করে ভেন্ডরস → পেআউট ও এসক্রো (Requested ফিল্টার) খুলুন।',
      'ভেন্ডরের ব্যালেন্স ও বিবরণ যাচাই করে Approve বা Reject করুন।',
    ],
    workflowEn: [
      'Click to open Vendors → Payouts & Escrow filtered to Requested.',
      'Verify vendor withdrawable balance and approve or reject the request.',
    ],
    dataSourceBn: "snapshot.vendorEscrow.payoutRequests যেখানে status === 'requested'।",
    dataSourceEn: "Workspace vendorEscrow.payoutRequests where status === 'requested'.",
    formulaBn: "সংখ্যা = count(payoutRequests where status === 'requested')",
    formulaEn: "Count = count(payoutRequests where status === 'requested')",
    usageBn: 'অনুরোধ অনুমোদন (Approved) করলে তবেই তা পরিশোধের (Settlement) ধাপে যাবে।',
    usageEn: 'Approving a request moves it to Approved Payouts Awaiting Settlement.',
    destinationBn: 'ভেন্ডরস → পেআউট ও এসক্রো (Requested)',
    destinationEn: 'Vendors → Payouts & Escrow (Requested)',
    permissionsBn: 'শুধুমাত্র সুপার অ্যাডমিন।',
    permissionsEn: 'Super Admin only.',
    impactBn: 'অননুমোদিত পেআউট প্রতিরোধ করে এবং ভেন্ডর পেমেন্ট প্রক্রিয়াকে স্বচ্ছ রাখে।',
    impactEn: 'Prevents unreviewed withdrawals and maintains maker-checker payout discipline.',
    warningsBn:
      'অনুরোধকৃত পেআউট এখনো পরিশোধিত (Paid) নয়; অনুমোদন ও টাকা হস্তান্তরের পরে আলাদাভাবে Paid রেকর্ড করতে হয়।',
    warningsEn:
      'Requested payouts have not been disbursed yet and are kept strictly separate from approved or paid totals.',
  },
  approved_payouts: {
    key: 'approved_payouts',
    categoryBn: 'ভেন্ডর পেআউট কার্যক্রম',
    categoryEn: 'Vendor Operations',
    titleBn: 'পরিশোধের অপেক্ষায় অনুমোদিত পেআউট (Approved Payouts Awaiting Settlement)',
    titleEn: 'Approved Payouts Awaiting Settlement',
    explanationBn:
      'যেসব ভেন্ডর পেআউট অনুরোধ ইতিমধ্যে অনুমোদিত (Approved) হয়েছে, কিন্তু ব্যাংক বা বিকাশে টাকা পাঠিয়ে TrxID সহ চূড়ান্ত সেটেলমেন্ট (Paid) রেকর্ড করা বাকি।',
    explanationEn:
      'Payout requests already approved for payment that still need transfer disbursement and a recorded TrxID.',
    purposeBn: 'অনুমোদিত পেআউটগুলো সময়মতো পরিশোধ করে পেমেন্ট রেফারেন্স লেজারে সংরক্ষণ করা।',
    purposeEn: 'Ensures approved vendor payouts are actually transferred and settled with proof.',
    workflowBn: [
      'আইটেমে ক্লিক করে ভেন্ডরস → পেআউট ও এসক্রো (Approved ফিল্টার) খুলুন।',
      'ব্যাংক/বিকাশে টাকা পাঠানোর পর TrxID, ফি ও বিবরণসহ Mark Paid সম্পন্ন করুন।',
    ],
    workflowEn: [
      'Click to open Vendors → Payouts & Escrow filtered to Approved.',
      'Execute the external bank/MFS transfer, then record the TrxID and fee to mark it Paid.',
    ],
    dataSourceBn: "snapshot.vendorEscrow.payoutRequests যেখানে status === 'approved'।",
    dataSourceEn: "Workspace vendorEscrow.payoutRequests where status === 'approved'.",
    formulaBn: "সংখ্যা = count(payoutRequests where status === 'approved')",
    formulaEn: "Count = count(payoutRequests where status === 'approved')",
    usageBn: 'বাস্তব ট্রান্সফার ছাড়া এবং সঠিক TrxID ব্যতীত কোনো পেআউট Paid করবেন না।',
    usageEn: 'Only mark a payout Paid after executing the transfer and obtaining a valid TrxID.',
    destinationBn: 'ভেন্ডরস → পেআউট ও এসক্রো (Approved)',
    destinationEn: 'Vendors → Payouts & Escrow (Approved)',
    permissionsBn: 'শুধুমাত্র সুপার অ্যাডমিন।',
    permissionsEn: 'Super Admin only.',
    impactBn: 'ভেন্ডর লেজারে সঠিক পরিশোধিত (Paid) হিসাব ও ক্যাশ আউটফ্লো নিশ্চিত করে।',
    impactEn: 'Finalizes vendor settlement records and keeps payout liabilities accurate.',
    warningsBn:
      'ভেন্ডরস মডিউলই পেআউট এবং এসক্রো হিসাবের একক প্রামাণিক উৎস; ড্যাশবোর্ডে কোনো বিকল্প এসক্রো হিসাব দেখানো হয় না।',
    warningsEn:
      'Vendors → Payouts & Escrow is the single authoritative ledger for payout settlements.',
  },
  finance_overview: {
    key: 'finance_overview',
    categoryBn: 'আর্থিক সারসংক্ষেপ ও বিশ্লেষণ',
    categoryEn: 'Financial Overview & Insights',
    titleBn: 'ফাইন্যান্স ও ব্যবসার সারাংশ (Finance Overview)',
    titleEn: 'Financial Overview & Business Insights',
    explanationBn:
      'আপনার রোলের অনুমতি অনুযায়ী ফাইন্যান্স মডিউলের প্রয়োজনীয় আর্থিক ও ক্যাম্পেইন শর্টকাট।',
    explanationEn:
      'Compact, strictly role-gated shortcuts to executive P&L, Money Map, or marketing expense analytics.',
    purposeBn:
      'ড্যাশবোর্ডে জটিল লেজার না বসিয়েই অনুমোদিত ব্যবহারকারীকে এক ক্লিকে আর্থিক প্রতিবেদনে পৌঁছে দেওয়া।',
    purposeEn:
      'Provides immediate access to financial insights without duplicating the Finance module or exposing restricted figures.',
    workflowBn: [
      'সুপার অ্যাডমিন নিট লাভ/লোকসান (P&L) ও মানি ম্যাপ শর্টকাট দেখতে পান।',
      'মার্কেটিং ম্যানেজার কেবল বিজ্ঞাপন খরচ ও ROAS শর্টকাট দেখতে পান।',
      'অন্যান্য অপারেশনস রোলের জন্য এই সেকশন সম্পূর্ণ গোপন থাকে।',
    ],
    workflowEn: [
      'Super Admin sees Net Profit/Loss (P&L) and Money Map shortcuts.',
      'Marketing Manager sees Expenses & ROAS shortcut only.',
      'Other staff roles without finance permission do not see this section.',
    ],
    dataSourceBn: 'সার্ভারে রোল-ফিল্টারকৃত snapshot.moneyMapPnl এবং canOpenFinance নীতি।',
    dataSourceEn: 'Server-filtered snapshot.moneyMapPnl and role-based Finance access policy.',
    usageBn: 'বিস্তারিত আর্থিক বিভাজন, ভ্যাট, রিফান্ড বা খরচ লেজার দেখতে সংশ্লিষ্ট শর্টকাটে ক্লিক করুন।',
    usageEn: 'Click any visible shortcut to open the full breakdown in the Finance module.',
    permissionsBn: 'সার্ভার-সাইড নীতি অনুযায়ী সুপার অ্যাডমিন ও অনুমোদিত মার্কেটিং ম্যানেজার।',
    permissionsEn: 'Super Admin and authorized Marketing Manager (expenses:read) only.',
    impactBn: 'গোপনীয় লাভ-ক্ষতির তথ্য অননুমোদিত রোল থেকে সুরক্ষিত রাখে।',
    impactEn: 'Protects sensitive margin and executive P&L figures across role boundaries.',
    warningsBn:
      'নগদ অনুমান (Cash Estimate) কখনো যাচাইকৃত ব্যাংক ব্যালেন্স হিসেবে বিবেচিত নয় এবং ডেলিভারড অর্ডারের হিসাব মোট অর্ডার মূল্যের সমান নয়।',
    warningsEn:
      'Delivered-order P&L differs from total placed order value, and cash estimates are not verified bank statements.',
  },
  net_profit_loss: {
    key: 'net_profit_loss',
    categoryBn: 'নির্বাহী আর্থিক হিসাব',
    categoryEn: 'Executive P&L',
    titleBn: 'নিট লাভ / নিট লোকসান (Net Profit / Net Loss)',
    titleEn: 'Net Profit / Net Loss',
    explanationBn:
      'শুধুমাত্র ডেলিভারি সম্পন্ন অর্ডারের বিক্রি থেকে সাপ্লায়ার পাওনা, প্রমো ছাড় এবং নথিভুক্ত পরিচালনা/বিজ্ঞাপন/ক্ষতি খরচ বাদ দেওয়ার পর সার্ভার কর্তৃক গণনাকৃত নিট ফলাফল।',
    explanationEn:
      'Authoritative server-calculated net result based strictly on delivered gross sales minus supplier payables, promo discounts, and logged expenses.',
    purposeBn: 'ব্যবসা প্রকৃতপক্ষে লাভজনক নাকি ক্ষতির দিকে যাচ্ছে তা একনজরে বোঝা।',
    purposeEn: 'Gives executive leadership an accurate snapshot of net profitability on delivered orders.',
    workflowBn: [
      'নিট লাভ/লোকসান কার্ডে ক্লিক করে ফাইন্যান্স → P&L ট্যাব খুলুন।',
      'সেখানে ডেলিভারি হওয়া বিক্রি ও প্রতিটি খরচের খাত বিস্তারিত দেখুন।',
    ],
    workflowEn: [
      'Click the Net Profit / Loss card to open Finance → P&L.',
      'Inspect line-by-line deductions including supplier payable, ad spend, packaging, and courier/damage losses.',
    ],
    dataSourceBn: 'সার্ভার থেকে প্রাপ্ত snapshot.moneyMapPnl.autoNetProfitPoisha এবং isNetLoss।',
    dataSourceEn: 'Server-computed snapshot.moneyMapPnl.autoNetProfitPoisha and isNetLoss.',
    formulaBn:
      'Auto Net Profit = Delivered Gross Sales - Supplier Payable - Promo Discount - Ad Spend - Packaging - Unrecovered Courier Loss - Damage Loss - Other Expenses',
    formulaEn:
      'Auto Net Profit = Delivered Gross Sales - Supplier Payable - Promo Discount - Ad Spend - Packaging - Unrecovered Courier Loss - Damage Loss - Other Expenses',
    usageBn: 'যদি স্ন্যাপশটে P&L অনুপস্থিত থাকে, তবে কোনো আনুমানিক বা শূন্য সংখ্যা দেখানো হয় না।',
    usageEn: 'Open Finance → P&L whenever you need the full revenue and cost breakdown.',
    destinationBn: 'ফাইন্যান্স → P&L',
    destinationEn: 'Finance → P&L',
    permissionsBn: 'শুধুমাত্র সুপার অ্যাডমিন।',
    permissionsEn: 'Super Admin only.',
    impactBn: 'বিজ্ঞাপন বাজেট, ছাড় সীমা ও খরচ নিয়ন্ত্রণে সঠিক সিদ্ধান্ত নিতে সাহায্য করে।',
    impactEn: 'Guides pricing, promo caps, and operating expense control.',
    warningsBn:
      'এটি কেবল ডেলিভারি হওয়া অর্ডারের ওপর ভিত্তি করে হিসাব করা—চলমান বা পেন্ডিং অর্ডারের মোট মূল্য এখানে রাজস্ব হিসেবে ধরা হয় না।',
    warningsEn:
      'Reflects delivered orders and recorded ledger expenses only; undelivered placed order totals are excluded.',
  },
  money_map: {
    key: 'money_map',
    categoryBn: 'নির্বাহী আর্থিক হিসাব',
    categoryEn: 'Executive Finance',
    titleBn: 'মানি ম্যাপ (Money Map)',
    titleEn: 'Money Map',
    explanationBn:
      'কুরিয়ারের কাছে আটকে থাকা প্রাপ্য সিওডি, ভেন্ডর এসক্রো দায়, আনুমানিক তরল নগদ ও আর্থিক প্রবাহের সম্পূর্ণ মানচিত্র।',
    explanationEn:
      'Shortcut to the Finance Money Map view covering courier COD receivables, vendor escrow obligations, and cash flow estimates.',
    purposeBn: 'কোম্পানির টাকা কোথায় আটকে আছে এবং কী পরিমাণ দায় পরিশোধযোগ্য তা দ্রুত দেখা।',
    purposeEn: 'Shows where working capital sits across couriers, vendor obligations, and estimated cash.',
    workflowBn: [
      'মানি ম্যাপ বাটনে ক্লিক করে ফাইন্যান্স → Money Map ট্যাব খুলুন।',
      'কুরিয়ার ক্যাশ, ভেন্ডর পেআউট দায় ও আনুমানিক নগদ অবস্থান পর্যালোচনা করুন।',
    ],
    workflowEn: [
      'Click Money Map to open Finance → Money Map.',
      'Review courier receivables, vendor escrow holdings, and operational cash estimates.',
    ],
    dataSourceBn: 'ফাইন্যান্স মডিউলের সার্ভার-গণনাকৃত Money Map ও এসক্রো/কুরিয়ার প্রজেকশন।',
    dataSourceEn: 'Server-computed Money Map and linked courier/escrow summaries in the Finance module.',
    usageBn: 'কুরিয়ার রেমিট্যান্স বা ভেন্ডর পেআউট পরিকল্পনার আগে মানি ম্যাপ পর্যালোচনা করুন।',
    usageEn: 'Consult Money Map before scheduling major payouts or ad budgets.',
    destinationBn: 'ফাইন্যান্স → Money Map',
    destinationEn: 'Finance → Money Map',
    permissionsBn: 'শুধুমাত্র সুপার অ্যাডমিন।',
    permissionsEn: 'Super Admin only.',
    impactBn: 'তারল্য ব্যবস্থাপনা এবং বকেয়া আদায় তদারকিতে সহায়তা করে।',
    impactEn: 'Improves liquidity awareness across receivables and payables.',
    warningsBn:
      'মানি ম্যাপের নগদ হিসাব হলো অর্ডার ও লেজারভিত্তিক আনুমানিক হিসাব—একে যাচাইকৃত ব্যাংক ব্যালেন্স হিসেবে ধরবেন না।',
    warningsEn:
      'Cash estimates inside Money Map are ledger-derived operational estimates, not verified bank account balances.',
  },
  expenses_roas: {
    key: 'expenses_roas',
    categoryBn: 'মার্কেটিং ও খরচ বিশ্লেষণ',
    categoryEn: 'Marketing & Ad Performance',
    titleBn: 'খরচ ও ROAS (Expenses & ROAS)',
    titleEn: 'Expenses & ROAS',
    explanationBn:
      'অনুমোদিত বিজ্ঞাপন খরচ (Ad Spend) লেজার এবং চ্যানেলভিত্তিক ক্যাম্পেইন পারফরম্যান্স / ROAS বিশ্লেষণ শর্টকাট।',
    explanationEn:
      'Shortcut to advertising expense records and channel campaign performance / ROAS analytics.',
    purposeBn:
      'কোন মার্কেটিং চ্যানেল বা ক্যাম্পেইনে কত খরচ হচ্ছে এবং তার রিটার্ন কেমন তা ট্র্যাক করা।',
    purposeEn: 'Allows authorized Marketing Managers to track ad spend and campaign ROAS without exposing private executive P&L.',
    workflowBn: [
      'বাটনে ক্লিক করে ফাইন্যান্স → Expenses & ROAS ট্যাব খুলুন।',
      'নতুন অ্যাড স্পেন্ড এন্ট্রি করুন এবং চ্যানেলভিত্তিক ROAS/CPO দেখুন।',
    ],
    workflowEn: [
      'Click to open Finance → Expenses.',
      'Log advertising spend entries and review channel-level campaign ROAS.',
    ],
    dataSourceBn:
      'সার্ভার-ফিল্টারকৃত expenses (মার্কেটিং ম্যানেজারের জন্য কেবল ad_spend) এবং channelRoas প্রজেকশন।',
    dataSourceEn:
      'Role-filtered workspace expenses (ad_spend only for Marketing Manager) and channelRoas summary.',
    usageBn: 'নিয়মিত বিজ্ঞাপন খরচ লগ করলে চ্যানেলভিত্তিক ক্যাম্পেইন তুলনা আপডেট থাকে।',
    usageEn: 'Keep ad spend entries updated to evaluate channel efficiency.',
    destinationBn: 'ফাইন্যান্স → খরচ ও ROAS (Expenses)',
    destinationEn: 'Finance → Expenses',
    permissionsBn:
      'expenses:read অনুমতিপ্রাপ্ত মার্কেটিং ম্যানেজার (এবং সুপার অ্যাডমিন পূর্ণ ফাইন্যান্স মডিউলে দেখতে পারেন)।',
    permissionsEn:
      'Authorized Marketing Manager with expenses:read permission (executive P&L remains hidden).',
    impactBn: 'অলাভজনক ক্যাম্পেইন বন্ধ করে লাভজনক চ্যানেলে বাজেট সরাতে সাহায্য করে।',
    impactEn: 'Helps optimize ad allocation across Facebook, Instagram, WhatsApp, and storefront channels.',
  },
};
