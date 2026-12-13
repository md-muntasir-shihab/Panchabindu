import type { ExecutiveAlertCode, ExecutiveFinding, ExecutiveFindingStatus, ExecutiveRange } from '../../../../../lib/executive-contract';

export type Copy = readonly [string, string];
export const ranges: Record<ExecutiveRange, Copy> = {
  today: ['আজ', 'Today'], yesterday: ['গতকাল', 'Yesterday'], '7': ['শেষ ৭ দিন', 'Last 7 days'], '30': ['শেষ ৩০ দিন', 'Last 30 days'], '90': ['শেষ ৯০ দিন', 'Last 90 days'], custom: ['নিজস্ব সময়সীমা', 'Custom range'],
};
export const states: Record<ExecutiveFindingStatus, Copy> = {
  matched: ['অভ্যন্তরীণ মিল', 'Internal match'], unmatched: ['মিল পাওয়া যায়নি', 'Unmatched'], missing_ledger: ['লেজার এন্ট্রি নেই', 'Missing ledger entry'], duplicate: ['ডুপ্লিকেট রেফারেন্স', 'Duplicate reference'],
  amount_mismatch: ['পরিমাণে অমিল', 'Amount mismatch'], unsettled: ['আদায় বাকি', 'Unsettled receivable'], unverified: ['বাহ্যিক যাচাই নেই', 'External verification unavailable'], unbalanced: ['জার্নাল ভারসাম্যহীন', 'Unbalanced journal'],
};
export const checks: Record<ExecutiveFinding['check'], Copy> = {
  cod: ['কুরিয়ার সিওডি', 'Courier COD'], payout: ['ভেন্ডর পেআউট', 'Vendor payout'], refund: ['রিফান্ড রেকর্ড', 'Refund record'], payment: ['ম্যানুয়াল পেমেন্ট রিভিউ', 'Manual payment review'],
  delivery_journal: ['ডেলিভারি জার্নাল', 'Delivery journal'], journal_balance: ['জার্নাল ডেবিট/ক্রেডিট', 'Journal debits/credits'], order_line: ['অর্ডার লাইনের স্ন্যাপশট', 'Order line snapshot'],
  payment_journal: ['পেমেন্ট জার্নাল', 'Payment journal'], expense_journal: ['খরচের জার্নাল', 'Expense journal'], payout_journal: ['পেআউট জার্নাল', 'Payout journal'],
  remittance_journal: ['রেমিট্যান্স জার্নাল', 'Remittance journal'], refund_journal: ['রিফান্ড জার্নাল', 'Refund journal'],
};
export const layers: Record<ExecutiveFinding['layer'], Copy> = { operational: ['অপারেশনাল', 'Operational'], accounting: ['অ্যাকাউন্টিং', 'Accounting'], external: ['ব্যাংক / এমএফএস', 'Bank / MFS'] };
export const alertCopy: Record<ExecutiveAlertCode, { title: Copy; next: Copy }> = {
  sales_drop: { title: ['বিক্রি কমেছে', 'Delivered sales fell'], next: ['অর্ডার ও বিক্রির চ্যানেল পর্যালোচনা করুন।', 'Review order volume and channel mix.'] },
  expense_spike: { title: ['খরচ বেড়েছে', 'Recorded expenses rose'], next: ['নতুন খরচ এবং ক্যাম্পেইন যাচাই করুন।', 'Check new expense and campaign entries.'] },
  negative_margin: { title: ['প্ল্যাটফর্ম মার্জিন ঋণাত্মক', 'Negative platform margin'], next: ['সরবরাহকারী পাওনা ও ছাড় মিলিয়ে দেখুন।', 'Review supplier payable and discounts.'] },
  status_rate: { title: ['রিটার্ন বা বাতিল বেড়েছে', 'Return or cancellation rate rose'], next: ['অর্ডারের কারণ ও চ্যানেল পর্যালোচনা করুন।', 'Investigate order reasons and channels.'] },
  stock_low: { title: ['স্টক কম', 'Low stock'], next: ['প্রভাবিত ভ্যারিয়েন্টের মজুত যাচাই করুন।', 'Review the affected variants for replenishment.'] },
  stock_out: { title: ['স্টক শেষ', 'Out of stock'], next: ['প্রভাবিত ভ্যারিয়েন্টের প্রাপ্যতা যাচাই করুন।', 'Confirm availability before promoting these variants.'] },
  payout_backlog: { title: ['পেআউট অপেক্ষমাণ', 'Payout backlog'], next: ['অনুরোধের বয়স এবং হোল্ড লেজার মিলিয়ে দেখুন।', 'Review request age and matching ledger holds.'] },
  cod_overdue: { title: ['কুরিয়ার সিওডি দীর্ঘদিন বাকি', 'Aged courier COD'], next: ['ডেলিভারি প্রমাণ ও রেমিট্যান্স বিবরণী মিলিয়ে দেখুন।', 'Compare delivery evidence against remittance statements.'] },
  payment_pending: { title: ['পেমেন্ট যাচাই অপেক্ষমাণ', 'Payment verification pending'], next: ['দাবিকৃত পেমেন্ট প্রাপ্তির প্রমাণ মিলিয়ে দেখুন।', 'Review claimed payments against receipt evidence.'] },
  reconciliation_gap: { title: ['হিসাবে অমিল', 'Reconciliation discrepancies'], next: ['অমিল রেকর্ডের প্রমাণ দেখুন; স্বয়ংক্রিয়ভাবে কোনো সংশোধন হবে না।', 'Review the underlying records; no repair is performed automatically.'] },
  api_failures: { title: ['স্টোরফ্রন্ট এপিআই ব্যর্থতা', 'Reported storefront API failures'], next: ['অ্যানালিটিক্সে সম্মতিভিত্তিক ব্যর্থতার তথ্য দেখুন।', 'Inspect consented storefront error reports in Analytics.'] },
  notification_failures: { title: ['নোটিফিকেশন ব্যর্থতা', 'Recorded notification failures'], next: ['ইমেইল ও এসএমএস লগ পর্যালোচনা করুন।', 'Inspect email and SMS evidence before retrying.'] },
  security_lockouts: { title: ['অ্যাডমিন অ্যাকাউন্ট লক হয়েছে', 'Recorded admin account lockouts'], next: ['ইউজার ও রোলের অডিট লগ যাচাই করুন।', 'Review the Users & Roles audit log before unlocking any account.'] },
};