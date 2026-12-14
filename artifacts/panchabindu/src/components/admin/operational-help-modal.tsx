'use client';

import React from 'react';
import { X, CheckCircle2, ShieldAlert, Zap, Layers } from 'lucide-react';
import type { AdminTabKey } from './admin-types';

interface OperationalHelpGuideItem {
  titleBn: string;
  titleEn: string;
  purposeBn: string;
  purposeEn: string;
  workflowBn: string[];
  workflowEn: string[];
  rulesBn: string[];
  rulesEn: string[];
}

export const OPERATIONAL_HELP_GUIDE: Record<AdminTabKey, OperationalHelpGuideItem> = {
  executive: {
    titleBn: 'ব্যবসায়িক বিশ্লেষণ', titleEn: 'Executive intelligence',
    purposeBn: 'ব্যবসার সূচক, দৈনিক ব্রিফিং ও অমিল একসাথে দেখুন।', purposeEn: 'Review business indicators, the daily briefing, and reconciliation evidence in one place.',
    workflowBn: ['ঢাকার সময়সীমা নির্বাচন করুন।', 'অমিলের প্রমাণ দেখে সংশ্লিষ্ট মডিউল খুলুন।'],
    workflowEn: ['Select an Asia/Dhaka reporting period.', 'Inspect evidence and open the owning module before acting.'],
    rulesBn: ['অভ্যন্তরীণ মিল ব্যাংক সেটেলমেন্ট নয়।', 'পর্যালোচনা কোনো আর্থিক রেকর্ড বদলায় না।'],
    rulesEn: ['An internal match is not bank settlement.', 'Review actions do not alter financial records.'],
  },
  dashboard: {
    titleBn: 'ড্যাশবোর্ড · কার্যক্রমের সারাংশ',
    titleEn: 'Dashboard · Operations overview',
    purposeBn:
      'যে কাজে মনোযোগ দরকার তা এক নজরে দেখুন। প্রতিটি সারি সংশ্লিষ্ট মডিউলে নিয়ে যায়।',
    purposeEn:
      'See what needs attention at a glance. Each row opens the workspace that owns the task.',
    workflowBn: [
      '১. “করণীয় অর্ডার” থেকে সারি বেছে ফিল্টার করা অর্ডার গ্রিড খুলুন।',
      '২. “নতুন অর্ডার” চার্টে দিন বেছে সেই দিনের অর্ডার দেখুন।',
      '৩. স্টক, রিভিউ, বার্তা, কার্ট রিকভারি ও ভেন্ডরের কাজ সংশ্লিষ্ট ট্যাব থেকে করুন। হিসাবের বিস্তারিত ফাইন্যান্সে পাবেন।',
    ],
    workflowEn: [
      '1. Open a row in Orders needing attention to jump to the filtered Orders Grid.',
      '2. Choose a date in the New orders chart to see orders placed that day.',
      '3. Handle stock, reviews, inquiries, cart recovery and vendor work in their own tabs. Open Finance for the detailed reports.',
    ],
    rulesBn: [
      '• আপনার রোলে দৃশ্যমান তথ্য থেকেই সব সংখ্যা দেখানো হয়।',
      '• নতুন অর্ডারের চার্টে ঢাকার সময় অনুযায়ী অর্ডার তৈরির তারিখ ধরা হয়। এটি বিক্রির হিসাব নয়।',
      '• লাভ-ক্ষতির হিসাব শুধু ডেলিভারি হওয়া অর্ডারের টাকা ও খরচ লেজার অনুযায়ী হিসাব করা হয়।',
    ],
    rulesEn: [
      '• Counts and totals come from the workspace data visible to your role.',
      '• The chart counts orders by date created in Dhaka time, not revenue.',
      '• P&L reflects delivered orders and recorded expense ledger entries.',
    ],
  },
  crm_contacts: {
    titleBn: 'সিআরএম ও কন্টাক্টস (CRM & Contacts)',
    titleEn: 'CRM & Contacts Directory',
    purposeBn: 'গ্রাহক ডিরেক্টরি, অর্ডার ইতিহাস, ঝুঁকি বিশ্লেষণ, পরিত্যক্ত কার্ট রিকভারি এবং ব্ল্যাকলিস্ট এক জায়গায় পরিচালনা করুন।',
    purposeEn: 'Manage the unified customer directory, order history, risk score, abandoned cart recovery, and fraud blacklist in one place.',
    workflowBn: [
      '১. কন্টাক্ট ডিরেক্টরি থেকে নাম, ফোন বা অর্ডার দিয়ে গ্রাহকের ৩৬০ প্রোফাইল দেখুন।',
      '২. পরিত্যক্ত কার্ট ট্যাব থেকে WhatsApp বা SMS রিমাইন্ডার পাঠান অথবা এক ক্লিকে অর্ডারে কনভার্ট করুন।',
      '৩. ভুয়া অর্ডার বা ফ্রড নম্বর ব্ল্যাকলিস্ট ট্যাবে যুক্ত বা অপসারণ করুন।',
    ],
    workflowEn: [
      '1. Inspect any customer 360 profile by name, phone, or order number in the Contacts Directory.',
      '2. Follow up on abandoned carts via WhatsApp/SMS or convert directly to an order.',
      '3. Add or remove fraudulent phone numbers from the Blacklist tab.',
    ],
    rulesBn: [
      '• ব্ল্যাকলিস্টেড নম্বর চেকআউট ও স্মার্ট অর্ডার এন্ট্রিতে স্বয়ংক্রিয়ভাবে সতর্কতা দেখায়।',
      '• ব্ল্যাকলিস্ট পরিবর্তন শুধুমাত্র সুপার অ্যাডমিনের জন্য সংরক্ষিত।',
    ],
    rulesEn: [
      '• Blacklisted numbers automatically flag risk during checkout and smart order entry.',
      '• Blacklist mutations are restricted to Super Admin accounts.',
    ],
  },
  orders_grid: {
    titleBn: 'অর্ডার মাস্টার গ্রিড ও ভেরিফিকেশন (Orders Grid)',
    titleEn: 'Orders Master Grid & Verification',
    purposeBn: 'সকল অর্ডারের কেন্দ্রীয় মাস্টার ড্যাশবোর্ড, ফিল্টারিং, বাল্ক একশন এবং লাইভ কুরিয়ার ট্র্যাকিং।',
    purposeEn: 'Central master dashboard for filtering, bulk state transitions, customer history and real-time courier tracking.',
    workflowBn: [
      '১. স্ট্যাটাস ড্রপডাউন ও পরবর্তী অ্যাকশন চিপস ব্যবহার করে ফিল্টার করুন।',
      '২. বাল্ক চেকবক্স দিয়ে একাধিক অর্ডার নির্বাচন করে এক ক্লিকে বুকিং বা কনফার্মেশন প্রসেস করুন।',
      '৩. কুরিয়ার ট্র্যাকিং কোডে ক্লিক করে পাঠাও/স্টিডফাস্ট লাইভ পোর্টাল থেকে ট্র্যাকিং দেখুন।',
    ],
    workflowEn: [
      '1. Filter orders using Next Action chips (Pending Call, Fix Address, Verify bKash, Ready to Pack).',
      '2. Select multiple orders for bulk courier booking or confirmation.',
      '3. Click live tracking codes to inspect real-time courier movement.',
    ],
    rulesBn: [
      '• কাস্টমার ফোন নম্বরের ইতিহাস অটোমেটিক ফ্রেড স্কোর প্রকাশ করে।',
      '• ডুপ্লিকেট অর্ডার প্রতিরোধে ২৪ ঘণ্টার ফোন অটো-গার্ড সক্রিয় রয়েছে।',
    ],
    rulesEn: [
      '• Customer phone history calculates risk score automatically.',
      '• 24-hour phone duplicate guard protects against accidental re-orders.',
    ],
  },
  smart_order_entry: {
    titleBn: 'নতুন স্মার্ট অর্ডার এন্ট্রি (Smart Order Entry)',
    titleEn: 'Smart Order Entry (Phone & Social Sales)',
    purposeBn: 'ফেসবুক/ফোন কলের গ্রাহকের জন্য দ্রুত অর্ডার প্লেসমেন্ট, অটো লাইভ প্রফিট ক্যালকুলেটর ও জেলা ক্যাসকেড।',
    purposeEn: 'Fast order placement for phone and Facebook sales agents with instant net profit calculation and address dropdowns.',
    workflowBn: [
      '১. ফোন নম্বর দিয়ে সার্চ দিলে পূর্বের কাস্টমার হিস্ট্রি ও অ্যাড্রেস লোড হবে।',
      '২. জেলা এবং উপজেলা সিলেক্ট করলে কুরিয়ার চার্জ স্বয়ংক্রিয়ভাবে হিসাব হবে।',
      '৩. পণ্য ও ভ্যারিয়েন্ট যোগ করা মাত্র ৩-স্তরীয় প্রফিট ব্রেকডাউন লাইভ দেখা যাবে।',
    ],
    workflowEn: [
      '1. Typing customer phone auto-populates past address and order history.',
      '2. Selecting District and Upazila automatically sets delivery charges.',
      '3. Live 3-tier pricing breakdown shows supplier cost, platform margin, and net profit.',
    ],
    rulesBn: [
      '• কোনো অবস্থাতেই গ্রাহক সাপ্লায়ারের আসল কেনা দাম দেখতে পারবে না।',
      '• পাইসা ইন্টিজার হিস্ট্রি নীতি অনুযায়ী বিডিটি ভগ্নাংশ গণনা নিষিদ্ধ।',
    ],
    rulesEn: [
      '• Vendor cost and margin details are strictly hidden from storefront DTOs.',
      '• Financial calculation uses integer Poisha to prevent floating-point drift.',
    ],
  },
  product_studio: {
    titleBn: 'প্রোডাক্ট ও ক্যাটাগরি স্টুডিও (Product Studio & Catalog)',
    titleEn: 'Product Studio & Catalog Management',
    purposeBn: 'মাল্টি-ভ্যারিয়েন্ট ক্যাটালগ, ৩-স্তরীয় পয়সা প্রাইসিং, ক্যাটাগরি ম্যানেজার এবং পণ্যের সংরক্ষিত সংযোগ তথ্য।',
    purposeEn: 'Catalog creation, multi-variant SKUs, 3-tier Poisha pricing, category manager and stored product linkage details.',
    workflowBn: [
      '১. নতুন পণ্য যুক্ত করুন বাটনে ক্লিক করে সাপ্লায়ার কস্ট, ভেন্ডর প্রফিট ও রিটেইল সেল প্রাইস লিখুন।',
      '২. পাবলিক SKU (ইনভয়েসের জন্য) এবং ইন্টারনাল SKU (ওয়্যারহাউস প্যাকিং স্লিপের জন্য) সেট করুন।',
      '৩. ক্যাটাগরি ম্যানেজারে স্টোরফ্রন্ট ফিল্টারের সর্ট অর্ডার পরিবর্তন করুন।',
    ],
    workflowEn: [
      '1. Click "Add New Product" to define supplier cost, supplier profit, and retail sale price.',
      '2. Set Public SKU (for invoices) and Internal Vendor SKU (for warehouse packing slips).',
      '3. Manage category display order and active visibility for storefront navigation.',
    ],
    rulesBn: [
      '• সাপ্লায়ার খরচ + ভেন্ডর লাভ = ভেন্ডর প্রদেয় (Payable)।',
      '• ভেন্ডর প্রদেয় + প্ল্যাটফর্ম মার্জিন = খুচরা সেলস প্রাইজ।',
    ],
    rulesEn: [
      '• Supplier Cost + Supplier Profit = Supplier Payable.',
      '• Supplier Payable + Platform Margin = Retail Sale Price.',
    ],
  },
  vendors: {
    titleBn: 'ভেন্ডরস — সার্বিক হিসাব, কার্ড, পেআউট ও CSV/JSON',
    titleEn: 'Vendors — Overview, Cards, Payouts & Bulk',
    purposeBn: 'স্টোর-টু-ভেন্ডর সম্পূর্ণ হিসাব (শুধুমাত্র দেখার জন্য), ভেন্ডর প্রোফাইল কার্ড, পোর্টাল অনুমতি ও দৃশ্যমানতা নিয়ন্ত্রণ, পেআউট ও এসক্রো লেজার, অনুমোদন কিউ এবং CSV/JSON বাল্ক ইমপোর্ট-এক্সপোর্ট এক জায়গায়।',
    purposeEn: 'Unified Vendors dashboard with read-only store-to-vendor accounting overview, sortable partner cards with 360° drawer, payouts & escrow ledger, QC approvals, and CSV/JSON bulk import/export.',
    workflowBn: [
      '১. সার্বিক হিসাব ট্যাব (শুধু দেখার জন্য): স্টোরের মজুদ মূল্য, ভেন্ডরের আয়, পরিশোধিত টাকা, এসক্রো ওয়াটারফল, কমিশন ও রিটার্ন ডেবিট দেখুন (কোনো এডিট নেই)।',
      '২. ভেন্ডর কার্ড ও ৩৬০° ট্যাবে কার্ড সাজিয়ে যেকোনো কার্ডে ক্লিক করলে পূর্ণ প্রোফাইল, পোর্টাল অনুমতি ও দৃশ্যমানতা (Visibility) সুইচ খুলবে।',
      '৩. পেআউট ও এসক্রো ট্যাবে সরাসরি পরিশোধ (পার্সোনাল/মার্চেন্ট/BEFTN), মেকার-চেকার অনুমোদন, ৭-দিন ম্যাচুরিটি এবং ৪-মুখী রিটার্ন সম্পন্ন করুন।',
      '৪. অনুমোদন ও স্টক কিউতে চালান QC ও দাম প্রস্তাব রিভিউ করুন এবং CSV/JSON ট্যাবে ২-ধাপের ড্রাই-রানসহ বাল্ক ইমপোর্ট-এক্সপোর্ট করুন।',
    ],
    workflowEn: [
      '1. Overview tab (strictly read-only): inspect store stock valuation, earnings, payouts, escrow waterfall, commissions, and return debits.',
      '2. Vendor Cards & 360°: sort/filter cards and click any card to manage profile, portal capabilities, and server-enforced visibility switches.',
      '3. Payouts & Escrow: record direct payouts, approve Maker-Checker holds, promote 7-day escrow maturity, and settle 4-way returns.',
      '4. Approvals & Bulk: review stock QC/price proposals and export/import profiles, payouts, or ledger via 2-step dry-run CSV/JSON.',
    ],
    rulesBn: [
      '• সার্বিক হিসাব ট্যাব সম্পূর্ণ অপরিবর্তনযোগ্য (Read-Only)।',
      '• পোর্টাল অনুমতি ও দৃশ্যমানতা (Visibility) সার্ভার-সাইডেও যাচাই হয়।',
      '• পেআউট “paid” না হওয়া পর্যন্ত পরিশোধিত ধরা হয় না এবং TrxID বাধ্যতামূলক।',
    ],
    rulesEn: [
      '• Overview tab is strictly read-only with no edit controls.',
      '• Both portal capabilities and section visibility flags are enforced server-side.',
      '• Only the paid payout state settles balances, requiring a mandatory TrxID.',
    ],
  },
  courier_360: {
    titleBn: 'কুরিয়ার ৩৬০, ম্যানিফেস্ট ও ৬৪ জেলার রেট (Courier 360 & Logistics Hub)',
    titleEn: 'Courier 360, Manifests & 64-District Delivery Rates',
    purposeBn: 'পাঠাও/স্টিডফাস্ট কুরিয়ারের পাওনা সিওডি ট্র্যাকিং, রেমিট্যান্স এন্ট্রি ও প্রুফ ভল্ট এবং ৬৪ জেলার চার্জ ম্যানেজমেন্ট।',
    purposeEn: 'Tracking courier COD receivables, logging bank remittance proofs, managing claims and 64-district delivery overrides.',
    workflowBn: [
      '১. ইন-ট্রানজিট ও ডেলিভারড অন-সেটেলড ব্যালেন্স কুরিয়ার অনুযায়ী ফিল্টার করে পর্যবেক্ষণ করুন।',
      '২. কুরিয়ার থেকে ব্যাংক ট্রান্সফার পাওয়ার পর রেমিট্যান্স প্রুফ এন্ট্রি ও ফাইল স্ক্যান আপলোড করুন।',
      '৩. পিকআপ চালান (Manifest) প্রিন্ট করে কুরিয়ার রাইডারের স্বাক্ষর সহ রিসিভ কপি সংরক্ষণ করুন।',
    ],
    workflowEn: [
      '1. Monitor in-transit and delivered unsettled COD balances across Pathao, Steadfast and RedX.',
      '2. Log incoming courier bank remittance statements with transaction receipt proofs.',
      '3. Generate printable pickup handover manifests with barcodes for courier rider verification.',
    ],
    rulesBn: [
      '• শর্ট-পেমেন্ট বা ঘাটতি থাকলে কুরিয়ার ক্লেম ফ্ল্যাগ চালু হবে।',
      '• রেমিট্যান্স জমা হওয়া মাত্র কাস্টমার অর্ডার স্ট্যাটাস "Remitted" এ উন্নীত হবে।',
    ],
    rulesEn: [
      '• Short-payments automatically trigger courier dispute claims.',
      '• Logged remittance promotes order payment status to "remitted".',
    ],
  },
  finance_product360: {
    titleBn: 'ফাইন্যান্স, মানি-ম্যাপ, ভ্যাট ও প্রোমো',
    titleEn: 'Finance, Money Map, Accounting & Promo',
    purposeBn: 'মানি ম্যাপ, লাভ-ক্ষতি (P&L), খরচ ও অ্যাড স্পেন্ড ROAS, এক্সিকিউটিভ BDT একাউন্টিং (এসক্রো দায় ও ৫% ভ্যাট), গ্রাহক রিফান্ড, প্রোমো কোড ও মার্জিন-সেফ ফ্ল্যাশ ক্যাম্পেইন।',
    purposeEn: 'Unified Money Map, Auto Net P&L, channel ROAS & Expenses, Executive BDT Accounting (Escrow Liability & 5% VAT), customer refunds, promo rules, and margin-safe flash campaigns.',
    workflowBn: [
      '১. মানি ম্যাপ, প্রফিট ও খরচ ট্যাবে কুরিয়ার ক্যাশ, অটো নেট প্রফিট, ROAS/CPO এবং খরচ ও অ্যাড স্পেন্ড লেজার পরিচালনা করুন।',
      '২. একাউন্টিং, এসক্রো দায় ও ৫% ভ্যাট ট্যাবে ভেন্ডর এসক্রো দায়, পেআউট চার্জ শিডিউল এবং গ্রাহক রিফান্ড অনুমোদন/সম্পাদন করুন।',
      '৩. প্রোমো ও ফ্ল্যাশ ক্যাম্পেইন ট্যাবে ডিসকাউন্ট কোড চালু/বন্ধ এবং মার্জিন-সেফ ফ্ল্যাশ সেল তৈরি করুন। প্রতি সেকশনের ! বাটনে বিস্তারিত সূত্র দেখুন।',
    ],
    workflowEn: [
      '1. Review Money Map, Auto Net P&L, Channel ROAS/CPO, and Expense Ledger in Tab 1.',
      '2. Audit Executive BDT Accounting, Vendor Escrow Liabilities, 5% VAT provision, Payout Fee Schedule, and Customer Refunds in Tab 2.',
      '3. Manage Promo Codes (toggle active/paused) and Margin-Safe Flash Campaigns in Tab 3. Click any ! badge for formal formula & impact.',
    ],
    rulesBn: [
      '• ৫% ভ্যাট শুধুমাত্র প্ল্যাটফর্মের নিট কমিশন মার্জিনের ওপর প্রযোজ্য, ভেন্ডর প্রদেয়ের ওপর নয়।',
      '• প্রোমো ডিসকাউন্ট ও ফ্ল্যাশ ছাড় কেবল প্ল্যাটফর্ম মার্জিন থেকে সমন্বয় হয় — ভেন্ডর প্রদেয় অক্ষুণ্ণ থাকে।',
    ],
    rulesEn: [
      '• 5% VAT applies strictly to net platform commission margin, never vendor principal.',
      '• Promo and flash discounts deduct strictly from platform margin without touching vendor payable.',
    ],
  },
  messaging_hub: {
    titleBn: 'মেসেজিং ইনবক্স ও টেমপ্লেট (Messaging)',
    titleEn: 'Messaging — Customer Inbox, Vendor Inbox & Templates',
    purposeBn: 'কাস্টমার ইনকোয়ারি, ভেন্ডর সাপোর্ট মেসেজ এবং দ্বিভাষিক অর্ডার মেসেজ টেমপ্লেট ও অটোমেশন রুলস।',
    purposeEn: 'Unified inbox for customer inquiries and vendor support threads, plus bilingual order templates and automation rules.',
    workflowBn: [
      '১. কাস্টমার ইনবক্সে স্টোরফ্রন্ট থেকে আসা মেসেজের স্ট্যাটাস, অগ্রাধিকার ও অভ্যন্তরীণ নোট আপডেট করুন।',
      '২. ভেন্ডর ইনবক্সে ভেন্ডরদের সাপোর্ট টিকিটের উত্তর দিন বা সমাধান হলে টিকিট বন্ধ করুন।',
      '৩. টেমপ্লেট ট্যাবে অর্ডারের জন্য ফ্রি wa.me / SMS মেসেজ তৈরি ও অটোমেশন রুলস পরিচালনা করুন।',
    ],
    workflowEn: [
      '1. Triage storefront customer inquiries in Customer Inbox with status, priority, and internal notes.',
      '2. Reply to or close vendor support tickets directly inside Vendor Inbox.',
      '3. Generate free wa.me / SMS order messages and manage automation rules in Templates.',
    ],
    rulesBn: [
      '• কল বা WhatsApp ডিপ-লিংক বাইরের অ্যাপে খোলে; স্বয়ংক্রিয়ভাবে কোনো মেসেজ পাঠানো হয় না।',
      '• অটোমেশন রুলস ডিফল্টে Dry-Run মোডে থাকে এবং কিল-সুইচ দিয়ে তাৎক্ষণিক বন্ধ করা যায়।',
    ],
    rulesEn: [
      '• Call and WhatsApp links open externally; no customer message is dispatched silently.',
      '• Automation rules default to Dry-Run and can be halted immediately via the global kill-switch.',
    ],
  },
  visitor_analytics: {
    titleBn: 'ভিজিটর ও পণ্য অ্যানালিটিক্স',
    titleEn: 'Visitor & Product Analytics',
    purposeBn: 'সম্মতিভিত্তিক স্টোরফ্রন্ট ট্রাফিক, পণ্য আগ্রহ, রূপান্তর ফানেল ও ইভেন্ট স্টোরেজ পর্যবেক্ষণ করুন।',
    purposeEn: 'Review consent-gated storefront traffic, product interest, conversion funnel, and event storage.',
    workflowBn: [
      '১. আজ, ৭ দিন বা ৩০ দিনের সময়সীমা বেছে নিয়ে ভিজিটর ও অর্ডার কনভার্সন দেখুন।',
      '২. ট্রাফিক ট্রেন্ড, শীর্ষ পণ্য, রেফারার, ডিভাইস, লোকেশন ও পিক আওয়ার বিশ্লেষণ করুন।',
      '৩. ডাউনলোড CSV দিয়ে নির্বাচিত সময়সীমার দৈনিক ট্রাফিক এক্সপোর্ট করুন।',
    ],
    workflowEn: [
      '1. Select Today, 7 days, or 30 days to review visitors and server-backed order conversion.',
      '2. Explore traffic trends, top products, referrers, devices, geography, and peak hours.',
      '3. Download a CSV export of daily traffic for the selected period.',
    ],
    rulesBn: [
      '• ভিজিটর সম্মতি না দিলে কোনো অ্যানালিটিক্স ইভেন্ট সংগ্রহ বা তৃতীয়-পক্ষের পিক্সেল চালু হয় না।',
      '• কনভার্সন ফানেলের অর্ডার সংখ্যা সার্ভারের অর্ডার রেকর্ড থেকে আসে।',
    ],
    rulesEn: [
      '• No analytics events are collected and no third-party pixel runs before visitor consent.',
      '• Conversion funnel order counts come from server order records.',
    ],
  },
  sync_health: {
    titleBn: 'সিঙ্ক ও কানেক্টিভিটি হেলথ',
    titleEn: 'Sync & Connectivity Health',
    purposeBn: 'Supabase, Vercel, কুরিয়ার, স্টোরেজ ও API ব্রিজের লাইভ অবস্থা যাচাই এবং Google Sheets ওয়ান-ওয়ে মিরর সিঙ্ক।',
    purposeEn: 'System & Security hub for live infrastructure diagnostics, event storage telemetry, and 8-tab Google Sheets mirror sync.',
    workflowBn: [
      '১. লাইভ হেলথ ট্যাবে Supabase RPC ল্যাটেন্সি, Vercel রানটাইম, ইভেন্ট স্টোরেজ ক্যাপাসিটি, JS এরর ও Env ক্রেডেনশিয়াল অবস্থা দেখুন।',
      '২. Google Sheets সিঙ্ক ট্যাবে ইনক্রিমেন্টাল বা ফুল রিসিঙ্ক চালান, ৮-ট্যাব JSON স্ন্যাপশট ডাউনলোড করুন অথবা Code.gs ওয়েবঅ্যাপ সেটআপ করুন।',
      '৩. Visitor Analytics মেনু থেকে আজ / ৭ দিন / ৩০ দিনের ভিজিটর, শীর্ষ পণ্যের গড় ডুয়েল সময়, কনভার্সন ফানেল ও ২৪ ঘণ্টার হিটম্যাপ বিশ্লেষণ করুন।',
    ],
    workflowEn: [
      '1. Inspect live Supabase RPC latency, Vercel runtime, event storage cap, JS error count, and env readiness in Live Health.',
      '2. Run Incremental or Full Resync in Google Sheets Sync, download an 8-tab JSON snapshot, or copy Code.gs.',
      '3. Open Visitor Analytics from System & Security for Today/7d/30d traffic, product dwell stats, server-backed conversion funnel, and Dhaka hourly heatmap.',
    ],
    rulesBn: [
      '• ডায়াগনস্টিকে কখনোই কোনো API Key বা সিক্রেটের আসল মান দেখানো হয় না এবং গুগল শিট সিঙ্ক strictly One-Way Mirror।',
      '• ভিজিটর সম্মতি ছাড়া কোনো অ্যানালিটিক্স ইভেন্ট সংগ্রহ হয় না এবং ফানেল রেভিনিউ সবসময় সার্ভার অর্ডার থেকে গণনা হয়।',
    ],
    rulesEn: [
      '• Diagnostics never expose raw API secrets, and Google Sheets mirror is strictly one-way.',
      '• Analytics collects nothing without visitor consent and funnel orders/revenue come strictly from server order records.',
    ],
  },
  packaging: {
    titleBn: 'প্যাকেজিং ও QC ওয়ার্কফ্লো',
    titleEn: 'Packaging & QC Workflow',
    purposeBn: 'অর্ডারের পণ্য বাছাই, পরিমাণ ও ভ্যারিয়েন্ট যাচাই, QC চেকলিস্ট সম্পন্ন এবং ডিসপ্যাচ প্রস্তুতি নথিভুক্ত করুন।',
    purposeEn: 'Pick order items, verify quantities and variants, record QC checklist progress, and prepare the order for dispatch.',
    workflowBn: [
      '১. প্যাকিং কিউ থেকে সক্রিয় অর্ডার বেছে নিন।',
      '২. অর্ডারের পণ্য, ভ্যারিয়েন্ট, পরিমাণ ও গ্রাহকের নির্দেশনা মিলিয়ে প্রতিটি চেক সম্পন্ন করুন।',
      '৩. প্যাকেজিং অবস্থা আপডেট করে QC অগ্রগতি সেভ করুন।',
      '৪. কাগজের চেকলিস্ট দরকার হলে আলাদা প্রিন্ট ও ইনভয়েস অংশ থেকে সেটি প্রিন্ট করুন।',
    ],
    workflowEn: [
      '1. Choose an active order from the packing queue.',
      '2. Verify each item, variant, quantity, and customer instruction against the checklist.',
      '3. Update the packing status and save QC progress.',
      '4. Print a paper checklist separately from Print & Invoice when needed.',
    ],
    rulesBn: [
      '• প্যাকেজিং ও QC সেভ করা প্রিন্ট কিউ বা প্রিন্ট অ্যাকশনের ওপর নির্ভরশীল নয়।',
      '• এই অংশে শুধু অপারেশনাল অর্ডার তথ্য দেখানো হয়; পেমেন্ট TrxID এখানে থাকে না।',
    ],
    rulesEn: [
      '• Packaging and QC updates do not depend on the print queue or any print action.',
      '• This workspace shows operational order data only; payment TrxIDs are not shown here.',
    ],
  },
  print_engine: {
    titleBn: 'প্রিন্ট ইঞ্জিন ও ইনভয়েস স্টুডিও (Print Engine & Invoice Studio)',
    titleEn: 'Print Engine & Invoice Studio (A4)',
    purposeBn: 'A4 প্রথম পাতায় গ্রাহক ইনভয়েস ও কুরিয়ার স্টিকার, দ্বিতীয় পাতায় সুপার অ্যাডমিনের অভ্যন্তরীণ কপি।',
    purposeEn: 'A4 invoice and courier label on the first page, with the Super Admin internal report on the second.',
    workflowBn: [
      '১. অর্ডার সেকশন বা প্রিন্ট ইঞ্জিনে প্রিন্ট করার জন্য অর্ডার সিলেক্ট করুন।',
      '২. A4 প্রিন্ট বা প্রতিটি অর্ডারের আলাদা PDF ডাউনলোড করুন।',
      '৩. স্টিকার প্রথম পাতা থেকে কাটুন; দ্বিতীয় পাতা অভ্যন্তরীণ ব্যবহারে রাখুন।',
    ],
    workflowEn: [
      '1. Select orders for single or bulk operational printing.',
      '2. Print A4 or download a separate PDF for each order.',
      '3. Detach the courier sticker from page one; keep the internal page private.',
    ],
    rulesBn: [
      '• গ্রাহক কপিতে ইন্টারনাল ভেন্ডর SKU এবং সাপ্লায়ার কেনা দাম সম্পূর্ণ গোপন থাকবে।',
      '• ইন্টারনাল SKU, হিসাব কপি ও কাগজে টিক দেওয়ার খালি প্যাকিং চেকলিস্ট কেবল সুপার অ্যাডমিনের অভ্যন্তরীণ কপিতে থাকবে।',
      '• ডিজিটাল প্যাকেজিং ও QC কাজ আলাদা প্যাকেজিং ওয়ার্কফ্লোতে করুন; সেটি প্রিন্ট কিউ থেকে স্বাধীন।',
    ],
    rulesEn: [
      '• Customer copy strictly redacts internal vendor SKUs and supplier cost fields.',
      '• Internal SKUs, accounting information, and the blank paper packing checklist stay on the Super Admin internal copy.',
      '• Record digital packing and QC in the separate Packaging workflow; it is independent of the print queue.',
    ],
  },
  phase5_readiness: {
    titleBn: 'প্রি-লঞ্চ অডিট ও সিকিউরিটি রিপোর্টস (Pre-Launch Audit & Security)',
    titleEn: 'Pre-Launch Audit, Security & Go-Live Readiness Center',
    purposeBn: 'প্রোডাকশন লাইভ হওয়ার আগে ১২-দফা সিকিউরিটি ও ফাইনান্সিয়াল অডিট চেক, রোল টেস্ট ও লাইফসাইকেল ড্রাই-রান।',
    purposeEn: 'Automated 12-point security and financial audit gate, role inspection matrix, and 9-stage lifecycle dry-run test.',
    workflowBn: [
      '১. অডিট ড্যাশবোর্ডে ১২টি চেকের স্টেটাস দেখুন (RLS, Integer Poisha, RBAC, Dup Guard)।',
      '২. রোল পারমিশন স্যানিটাইজারে ৫টি রোলের ডাটা গোপন রাখার পরীক্ষা চালান।',
      '৩. ৯-ধাপের ফুল অর্ডার ড্রাই-রান টেস্টে সিমুলেট করে নিশ্চিত হোন।',
    ],
    workflowEn: [
      '1. Inspect 12 automated checks (RLS policies, integer Poisha math, RBAC, duplicate guards).',
      '2. Execute role isolation tests across Super Admin, Marketing, Operations, Finance, and Vendor.',
      '3. Run full 9-stage order lifecycle dry-run to verify money & inventory integrity.',
    ],
    rulesBn: [
      '• ১২/১২ পয়েন্ট পাস না করা পর্যন্ত অ্যাপ প্রোডাকশন মোডে নেওয়া নিষেধ।',
      '• ভেন্ডর এবং মার্কেটিং রোল কখনো প্রাইভেট অ্যাকাউন্টিং রিপোর্ট দেখতে পারবে না।',
    ],
    rulesEn: [
      '• 100% (12/12) audit score required before production deployment.',
      '• Vendor and Marketing roles are restricted from accessing financial accounting ledgers.',
    ],
  },
  users_and_rbac: {
    titleBn: 'ইউজার ও RBAC সিকিউরিটি ম্যাট্রিক্স (Users & Access Control)',
    titleEn: 'Users & Access Control (RBAC)',
    purposeBn: 'অ্যাডমিন ইউজার একাউন্ট তৈরি, টেম্পোরারি পাসওয়ার্ড, রোল পারমিশন এডিটর এবং অডিট ট্রেইল।',
    purposeEn: 'Admin user creation, temporary password generation, RBAC policy editor, and append-only audit trail.',
    workflowBn: [
      '১. স্টাফ অ্যাকাউন্ট তৈরি বা পরিচালনা করুন। ভেন্ডরের লগইন ভেন্ডর প্রোফাইলে পরিচালিত হয়।',
      '২. রোল ম্যাট্রিক্সে সুপার অ্যাডমিন, মার্কেটিং ম্যানেজার, সাপ্লাই ও প্যাকেজিং ম্যানেজার এবং সাপ্লায়ার / ভেন্ডরের সংরক্ষিত নিয়ম দেখুন।',
      '৩. সাম্প্রতিক পরিবর্তন অডিট লগে দেখুন। নিজের প্রোফাইল ও পাসওয়ার্ডের জন্য নিজের নিরাপত্তা বিভাগ ব্যবহার করুন।',
    ],
    workflowEn: [
      '1. Create or manage staff accounts. Vendor logins are managed in Vendors → Profile.',
      '2. Review stored rules for Super Admin, Marketing Manager, Supply & Packaging Manager, and Vendor / Supplier.',
      '3. Review recent changes in Audit log. Use My security for your own profile and password.',
    ],
    rulesBn: [
      '• শুধুমাত্র সুপার অ্যাডমিন ইউজার তৈরি ও পাসওয়ার্ড রিসেট করতে পারবেন।',
      '• এই পেজ থেকে অডিট লগ সম্পাদনা বা মুছে ফেলা যায় না।',
    ],
    rulesEn: [
      '• Only Super Admin can provision users or issue password resets.',
      '• The audit log is read-only on this page.',
    ],
  },

  control_center: {
    titleBn: 'কন্ট্রোল সেন্টার ও সিকিউরিটি (Control Center & Security)',
    titleEn: 'Super Admin Control Center, Credentials Vault & Scheduled Jobs',
    purposeBn: 'ডায়নামিক স্টোর ব্র্যান্ডিং, মেইনটেন্যান্স মোড টগল, এনক্রিপ্টেড ক্রেডেনশিয়াল ভল্ট এবং ক্রন জবস।',
    purposeEn: 'Dynamic store branding, maintenance mode control, encrypted API credentials vault, and background scheduled cron jobs.',
    workflowBn: [
      '১. ব্র্যান্ডের নাম, হেল্পলাইন ফোন নম্বর এবং ফ্রি ডেলিভারি সীমা পরিবর্তন করুন।',
      '২. সাইট আপগ্রেডের সময় মেইনটেন্যান্স মোড সুইচে ক্লিক করে অ্যাপ সুরক্ষিত করুন।',
      '৩. কুরিয়ার এপিআই কি ও সিক্রেট টোকেন মাস্কড ভল্টে এনক্রিপ্ট করে সংরক্ষণ করুন।',
    ],
    workflowEn: [
      '1. Update brand name, support phone line, and free delivery thresholds.',
      '2. Toggle maintenance mode during core system updates or database migrations.',
      '3. Save encrypted API keys (Steadfast, Pathao, bKash) into masked credentials vault.',
    ],
    rulesBn: [
      '• এপিআই সিক্রেট কখনো ব্রাউজার বান্ডেল বা ক্লায়েন্ট রেসপন্সে প্রকাশ করা যাবে না।',
      '• সিস্টেমের সম্পূর্ণ ডেটাবেস JSON ব্যাকআপ হিসেবে এনক্রিপ্ট ডাউনলোডযোগ্য।',
    ],
    rulesEn: [
      '• API secrets are encrypted server-side and never exposed to browser bundles.',
      '• Full JSON backup incorporates SHA-256 integrity checksum verification.',
    ],
  },
};

interface OperationalHelpModalProps {
  tabKey: AdminTabKey | null;
  locale: 'bn' | 'en';
  onClose: () => void;
}

export function OperationalHelpModal({
  tabKey,
  locale,
  onClose,
}: OperationalHelpModalProps) {
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  React.useEffect(() => {
    if (!tabKey) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tabKey]);
  if (!tabKey) return null;
  const guide = OPERATIONAL_HELP_GUIDE[tabKey];
  if (!guide) return null;

  const isBn = locale === 'bn';

  return (
    <div
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="operational-help-modal-title"
        className="w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto bg-surface border border-border rounded-lg shadow-xl animate-in fade-in zoom-in-95"
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between p-4 bg-bg border-b border-border">
          <div className="flex items-center gap-2.5">
            <span className="p-1.5 rounded-full bg-accent/10 border border-accent/30 text-accent font-mono font-bold text-sm">
              !
            </span>
            <div>
              <h2 id="operational-help-modal-title" className="text-sm font-bold text-ink">
                {isBn ? guide.titleBn : guide.titleEn}
              </h2>
              <p className="text-[11px] font-mono text-muted uppercase tracking-wider">
                {isBn ? 'কার্যপ্রণালী ও ম্যানুয়াল গাইড' : 'Operational Function & Workflow Guide'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="min-w-11 min-h-11 flex items-center justify-center rounded-md border border-border bg-surface text-ink hover:bg-bg transition-colors cursor-pointer"
            title={isBn ? 'বন্ধ করুন' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
          {/* Purpose */}
          <div className="p-3 bg-bg border border-border rounded-md space-y-1">
            <div className="flex items-center gap-1.5 font-bold text-ink text-xs">
              <Zap className="w-3.5 h-3.5 text-accent" />
              <span>{isBn ? 'মূল উদ্দেশ্য ও পরিচিতি:' : 'Core Purpose & Overview:'}</span>
            </div>
            <p className="text-muted leading-relaxed">
              {isBn ? guide.purposeBn : guide.purposeEn}
            </p>
          </div>

          {/* Workflow */}
          <div className="space-y-2">
            <h3 className="font-bold text-ink text-xs flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-info" />
              <span>{isBn ? 'ধাপ-ভিত্তিক কার্যপ্রণালী (Step-by-Step Workflow):' : 'Step-by-Step Workflow:'}</span>
            </h3>
            <ul className="space-y-1.5 pl-1 text-ink">
              {(isBn ? guide.workflowBn : guide.workflowEn).map((step, idx) => (
                <li key={idx} className="flex items-start gap-2 bg-surface p-2 border border-border rounded-md">
                  <span className="font-mono text-accent font-bold shrink-0">{idx + 1}.</span>
                  <span className="leading-snug">{step.replace(/^\d+\.\s*/, '')}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Rules & Guards */}
          <div className="space-y-2">
            <h3 className="font-bold text-ink text-xs flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-success" />
              <span>{isBn ? 'সিকিউরিটি ও ফাইন্যান্সিয়াল নিয়মাবলী:' : 'Security & Financial Safeguards:'}</span>
            </h3>
            <div className="p-3 bg-surface border border-border rounded-md space-y-1 text-muted">
              {(isBn ? guide.rulesBn : guide.rulesEn).map((rule, idx) => (
                <p key={idx} className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                  <span>{rule.replace(/^•\s*/, '')}</span>
                </p>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 bg-bg border-t border-border flex items-center justify-between text-xs">
          <span className="text-[11px] font-mono text-muted">
            {isBn ? 'পঞ্চবিন্দু (Panchabindu) F-Commerce ERP' : 'Panchabindu Consignment F-Commerce ERP'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 py-1.5 bg-ink text-bg font-bold text-xs rounded-md border border-ink hover:opacity-90 transition-opacity cursor-pointer"
          >
            {isBn ? 'ঠিক আছে (Close)' : 'Got it (Close)'}
          </button>
        </div>
      </div>
    </div>
  );
}
