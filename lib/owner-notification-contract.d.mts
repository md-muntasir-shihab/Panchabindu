export declare const ownerEvents: {
  new_order: readonly ['New order', 'নতুন অর্ডার']; payment_received: readonly ['Payment recorded / submitted', 'পেমেন্ট নথিভুক্ত / জমা'];
  payment_verified: readonly ['Payment verified', 'পেমেন্ট যাচাই হয়েছে']; payment_rejected: readonly ['Payment rejected', 'পেমেন্ট প্রত্যাখ্যাত'];
  order_status: readonly ['Order status changed', 'অর্ডারের অবস্থা বদলেছে']; order_cancelled: readonly ['Order cancelled', 'অর্ডার বাতিল'];
  return_requested: readonly ['Return initiated', 'রিটার্ন শুরু']; vendor_application: readonly ['Vendor onboarding application', 'ভেন্ডর অন্তর্ভুক্তির আবেদন'];
  payout_request: readonly ['Vendor payout requested', 'ভেন্ডর পেআউট অনুরোধ']; payout_payment: readonly ['Vendor payout recorded paid', 'ভেন্ডর পেআউট পরিশোধ নথিভুক্ত'];
  courier_problem: readonly ['Courier booking / COD problem', 'কুরিয়ার বুকিং / সিওডি সমস্যা']; low_stock: readonly ['Low stock', 'স্টক কম'];
  out_of_stock: readonly ['Out of stock', 'স্টক শেষ']; important_inquiry: readonly ['High-priority customer inquiry', 'গুরুত্বপূর্ণ গ্রাহক জিজ্ঞাসা'];
  financial_mismatch: readonly ['Internal financial mismatch', 'অভ্যন্তরীণ হিসাবে অমিল']; security_alert: readonly ['Admin security alert', 'অ্যাডমিন নিরাপত্তা সতর্কতা'];
  system_failure: readonly ['System / backup failure', 'সিস্টেম / ব্যাকআপ ব্যর্থতা']; abandoned_cart: readonly ['Cart abandoned', 'কার্ট অ্যাবানডনমেন্ট'];
  daily_report: readonly ['Daily sales and profit report', 'দৈনিক বিক্রয় ও মুনাফা প্রতিবেদন'];
  weekly_report: readonly ['Weekly business summary', 'সাপ্তাহিক ব্যবসার সারসংক্ষেপ'];
};


export type OwnerEvent = keyof typeof ownerEvents;
export type Channel = 'inApp' | 'push' | 'email';
export type DeliveryState = 'queued' | 'sending' | 'accepted' | 'sent' | 'delivered' | 'delayed' | 'failed' | 'bounced' | 'complained' | 'unknown' | 'cancelled';
export interface OwnerNotificationSettings {
  enabled: boolean;
  channels: Record<Channel, boolean>;
  events: Record<OwnerEvent, boolean>;
  ownerEmail: string;
  recipients: string[];
  fromEmail: string;
  reportTime: string;
}
export interface OwnerInboxItem {
  id: string;
  event: OwnerEvent;
  at: string;
  ref?: string;
  detail?: string;
  read: boolean;
}
export interface OwnerDeliveryAttempt {
  provider: 'resend' | 'brevo';
  role: 'primary' | 'fallback' | 'direct_test';
  attemptedAt: string;
  durationMs: number;
  ok: boolean;
  httpStatus?: number;
  messageId?: string;
  errorEn?: string;
}
export interface OwnerNotificationView {
  settings: OwnerNotificationSettings;
  configured: boolean;
  ready: {
    pushPublicKey: string | null;
    resend: boolean;
    brevo?: boolean;
    emailPrimary?: 'resend' | 'brevo';
    emailFallbackEnabled?: boolean;
    webhook: boolean;
    cronAuth: boolean;
  };
  queue: { pending: number; failed: number; oldestQueuedAt: string | null; issues: string[] };
  devices: Array<{ id: string; label: string; createdAt: string }>;
  history: Array<{
    id: string;
    event: OwnerEvent | 'test';
    channel: 'push' | 'email';
    at: string;
    status: DeliveryState;
    attempts: number;
    retryable: boolean;
    target: string;
    code?: string;
    providerUsed?: 'resend' | 'brevo' | null;
    primaryProvider?: 'resend' | 'brevo';
    fallbackUsed?: boolean;
    primaryFailedReason?: string | null;
    providerId?: string;
    ref?: string;
    detail?: string;
    attemptTraces?: OwnerDeliveryAttempt[];
  }>;
  lastRunAt: string | null;
  inbox: OwnerInboxItem[];
}