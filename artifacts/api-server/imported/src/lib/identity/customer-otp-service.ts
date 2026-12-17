// Unified Customer OTP & Security Alert Dispatcher.
// Primary channel: Existing SMS Router (Android Phone SMS Gateway <-> HTTP SMS Provider).
// Automatic Fallback: Existing Email Router (Resend <-> Brevo) when email is available.
import crypto from 'node:crypto';
import {
  issueUnifiedOtpChallenge,
  verifyUnifiedOtpChallenge,
  type UnifiedOtpPurpose,
} from '../security/crypto-session';
import {
  decodeAndroidGatewayCredentials,
  getSmsRoutingSettings,
  hasAnyReadySmsChannel,
  maskPhoneForLog,
  recordSmsDeliveryLog,
  sendRoutedSms,
} from '../notifications/sms-router';
import { sendRoutedEmail } from '../notifications/email-router';
import { readPhase4CStore, readIntegrationSecret } from '../admin/phase4c-service';
import { normalizeEmail, normalizePhone } from './contact';

function isSandboxAllowed(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    (process.env.NODE_ENV === 'test' ||
      process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH === '1' ||
      process.env.PANCHABINDU_ISOLATED_PREVIEW === '1')
  );
}

function getPurposeCopy(purpose: UnifiedOtpPurpose, code: string): {
  smsText: string;
  emailSubject: string;
  emailText: string;
} {
  switch (purpose) {
    case 'claim_order':
      return {
        smsText: `Panchabindu: Apnar purono guest order claim korar OTP holo ${code}. 5 minit meyad. Kauke diben na.`,
        emailSubject: `Panchabindu — অর্ডার ক্লেইম ওটিপি কোড: ${code}`,
        emailText: `আপনার গেস্ট অর্ডার অ্যাকাউন্টে যুক্ত করার ওটিপি কোড: ${code}\nএই কোডটি ৫ মিনিটের জন্য বৈধ। নিরাপত্তার স্বার্থে কোডটি কারও সাথে শেয়ার করবেন না।`,
      };
    case 'password_reset':
      return {
        smsText: `Panchabindu: Password reset OTP holo ${code}. 5 minit meyad. Apni na chaile ignore korun.`,
        emailSubject: `Panchabindu — পাসওয়ার্ড রিসেট ওটিপি কোড: ${code}`,
        emailText: `আপনার পঞ্চবিন্দু অ্যাকাউন্টের পাসওয়ার্ড রিসেট ওটিপি কোড: ${code}\nএই কোডটি ৫ মিনিটের জন্য বৈধ। আপনি এই অনুরোধ না করে থাকলে অবহেলা করুন।`,
      };
    case '2fa_recovery':
      return {
        smsText: `Panchabindu: 2FA recovery OTP holo ${code}. 5 minit meyad. Kauke diben na.`,
        emailSubject: `Panchabindu — 2FA রিকভারি ওটিপি কোড: ${code}`,
        emailText: `আপনার অ্যাকাউন্টের 2FA রিকভারি ওটিপি কোড: ${code}\nএই কোডটি ৫ মিনিটের জন্য বৈধ।`,
      };
    case 'admin_phone_edit':
      return {
        smsText: `Panchabindu: Account primary phone update verification OTP holo ${code}. 5 minit meyad.`,
        emailSubject: `Panchabindu — প্রাইমারি ফোন নম্বর পরিবর্তন ওটিপি: ${code}`,
        emailText: `অ্যাডমিন সহায়তায় আপনার নিবন্ধিত মোবাইল নম্বর পরিবর্তনের যাচাইকরণ ওটিপি কোড: ${code}\nএই কোডটি ৫ মিনিটের জন্য বৈধ।`,
      };
    case 'email_change':
      return {
        smsText: `Panchabindu: Email verification OTP holo ${code}. 5 minit meyad.`,
        emailSubject: `Panchabindu — ইমেইল যাচাইকরণ ওটিপি কোড: ${code}`,
        emailText: `আপনার নতুন ইমেইল ঠিকানা যাচাই করার ওটিপি কোড: ${code}\nএই কোডটি ৫ মিনিটের জন্য বৈধ।`,
      };
  }
}

function readEmailDispatchConfig(): {
  from: string;
  routing: {
    resendEnabled: boolean;
    brevoEnabled: boolean;
    primaryProvider: 'resend' | 'brevo';
    fallbackEnabled: boolean;
  };
  keys: { resend: string | null; brevo: string | null };
  ready: boolean;
} {
  const resendKey =
    readIntegrationSecret('RESEND_API_KEY')?.trim() ||
    process.env.RESEND_API_KEY?.trim() ||
    null;
  const brevoKey =
    readIntegrationSecret('BREVO_API_KEY')?.trim() ||
    process.env.BREVO_API_KEY?.trim() ||
    null;
  const from =
    process.env.EMAIL_FROM?.trim() ||
    process.env.RESEND_FROM_EMAIL?.trim() ||
    'Panchabindu <no-reply@panchabindu.com>';
  const routing = {
    resendEnabled: Boolean(resendKey),
    brevoEnabled: Boolean(brevoKey),
    primaryProvider: (resendKey ? 'resend' : 'brevo') as 'resend' | 'brevo',
    fallbackEnabled: Boolean(resendKey && brevoKey),
  };
  return {
    from,
    routing,
    keys: { resend: resendKey, brevo: brevoKey },
    ready: Boolean(resendKey || brevoKey),
  };
}

export async function dispatchCustomerOtp(params: {
  purpose: UnifiedOtpPurpose;
  targetKey: string;
  phone?: string | null;
  email?: string | null;
  customerId?: string;
  preferChannel?: 'sms' | 'email';
  metadata?: Record<string, string>;
}): Promise<{
  success: boolean;
  errorBn?: string;
  channelUsed?: 'sms' | 'email';
  deliveryStatus?: 'SENT_LIVE_SMS' | 'SENT_LIVE_EMAIL' | 'SANDBOX_TEST_ONLY';
  fallbackUsed?: boolean;
  expiresInSeconds?: number;
  retryAfterSeconds?: number;
  sandboxOtpCode?: string;
}> {
  const cleanPhone = params.phone ? normalizePhone(params.phone) : null;
  const cleanEmail = params.email ? normalizeEmail(params.email) : null;

  if (!cleanPhone && !cleanEmail) {
    return {
      success: false,
      errorBn: 'ওটিপি পাঠানোর জন্য সঠিক মোবাইল নম্বর বা ইমেইল ঠিকানা প্রয়োজন।',
    };
  }

  const phase4c = readPhase4CStore();
  const smsReady = Boolean(cleanPhone && hasAnyReadySmsChannel(phase4c));
  const emailCfg = readEmailDispatchConfig();
  const emailReady = Boolean(cleanEmail && emailCfg.ready);
  const sandbox = isSandboxAllowed();

  if (!smsReady && !emailReady && !sandbox) {
    return {
      success: false,
      errorBn:
        'এই মুহূর্তে এসএমএস বা ইমেইল ওটিপি চ্যানেল সক্রিয় নেই। অনুগ্রহ করে অ্যাডমিন সেটিংস থেকে চ্যানেল কনফিগার করুন অথবা সাপোর্টে যোগাযোগ করুন।',
    };
  }

  // Decide initial channel preference
  const preferredChannel: 'sms' | 'email' =
    params.preferChannel === 'email' && cleanEmail
      ? 'email'
      : cleanPhone
        ? 'sms'
        : 'email';

  const initialDeliveryStatus: 'SENT_LIVE_SMS' | 'SENT_LIVE_EMAIL' | 'SANDBOX_TEST_ONLY' =
    preferredChannel === 'sms' && smsReady
      ? 'SENT_LIVE_SMS'
      : preferredChannel === 'email' && emailReady
        ? 'SENT_LIVE_EMAIL'
        : smsReady
          ? 'SENT_LIVE_SMS'
          : emailReady
            ? 'SENT_LIVE_EMAIL'
            : 'SANDBOX_TEST_ONLY';

  const issued = issueUnifiedOtpChallenge({
    purpose: params.purpose,
    targetKey: params.targetKey,
    customerId: params.customerId,
    channel: preferredChannel,
    deliveryStatus: initialDeliveryStatus,
    metadata: params.metadata,
  });

  if (!issued.success || !issued.otpCode) {
    return {
      success: false,
      errorBn: issued.errorBn ?? 'ওটিপি তৈরি করা যায়নি।',
      retryAfterSeconds: issued.retryAfterSeconds,
    };
  }

  const copy = getPurposeCopy(params.purpose, issued.otpCode);
  let channelUsed: 'sms' | 'email' | null = null;
  let deliveryStatus: 'SENT_LIVE_SMS' | 'SENT_LIVE_EMAIL' | 'SANDBOX_TEST_ONLY' = 'SANDBOX_TEST_ONLY';
  let fallbackUsed = false;

  const trySms = async (): Promise<boolean> => {
    if (!cleanPhone || !smsReady) return false;
    try {
      const routing = getSmsRoutingSettings(phase4c);
      const androidCredentials = decodeAndroidGatewayCredentials(
        phase4c.smsGatewayCredentials?.encrypted
      );
      const httpApiKey = readIntegrationSecret('HTTP_SMS_API_KEY') ?? null;
      const result = await sendRoutedSms({
        message: {
          id: `otp-${params.purpose}-${crypto.randomBytes(6).toString('hex')}`,
          phone: cleanPhone,
          text: copy.smsText,
        },
        routing,
        androidCredentials,
        httpApiKey,
      });
      recordSmsDeliveryLog({
        orderNo: `OTP:${params.purpose}`,
        eventKey: `CUSTOMER_OTP_${params.purpose.toUpperCase()}`,
        recipientMasked: maskPhoneForLog(cleanPhone),
        primaryChannel: result.primaryChannel,
        channelUsed: result.channelUsed,
        fallbackUsed: result.fallbackUsed,
        primaryFailedReason: result.primaryFailedReason,
        status: result.status,
        providerMessageId: result.providerMessageId ?? null,
        errorEn: result.errorEn ?? null,
        attempts: result.attempts,
      });
      return result.ok;
    } catch {
      return false;
    }
  };

  const tryEmail = async (): Promise<boolean> => {
    if (!cleanEmail || !emailReady) return false;
    try {
      const result = await sendRoutedEmail({
        from: emailCfg.from,
        to: cleanEmail,
        subject: copy.emailSubject,
        text: copy.emailText,
        idempotencyKey: `otp-${params.purpose}-${crypto.randomBytes(6).toString('hex')}`,
        routing: emailCfg.routing,
        keys: emailCfg.keys,
      });
      return result.ok;
    } catch {
      return false;
    }
  };

  if (preferredChannel === 'sms') {
    if (await trySms()) {
      channelUsed = 'sms';
      deliveryStatus = 'SENT_LIVE_SMS';
    } else if (await tryEmail()) {
      channelUsed = 'email';
      deliveryStatus = 'SENT_LIVE_EMAIL';
      fallbackUsed = true;
    }
  } else {
    if (await tryEmail()) {
      channelUsed = 'email';
      deliveryStatus = 'SENT_LIVE_EMAIL';
    } else if (await trySms()) {
      channelUsed = 'sms';
      deliveryStatus = 'SENT_LIVE_SMS';
      fallbackUsed = true;
    }
  }

  if (!channelUsed) {
    if (!sandbox) {
      return {
        success: false,
        errorBn: 'ওটিপি পাঠানো যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      };
    }
    channelUsed = preferredChannel;
    deliveryStatus = 'SANDBOX_TEST_ONLY';
  }

  return {
    success: true,
    channelUsed,
    deliveryStatus,
    fallbackUsed,
    expiresInSeconds: issued.expiresInSeconds,
    sandboxOtpCode: deliveryStatus === 'SANDBOX_TEST_ONLY' ? issued.otpCode : undefined,
  };
}

export function verifyCustomerOtp(params: {
  purpose: UnifiedOtpPurpose;
  targetKey: string;
  submittedOtp: string;
  customerId?: string;
}) {
  return verifyUnifiedOtpChallenge(params);
}

/**
 * Best-effort customer notification for admin security changes (name/phone update,
 * password reset, 2FA disabled, account status change). Never throws.
 */
export async function sendCustomerSecurityAlert(params: {
  phone?: string | null;
  email?: string | null;
  subjectBn: string;
  smsText: string;
  emailText: string;
  referenceId: string;
}): Promise<{ delivered: boolean; channel: 'sms' | 'email' | 'none' }> {
  const cleanPhone = params.phone ? normalizePhone(params.phone) : null;
  const cleanEmail = params.email ? normalizeEmail(params.email) : null;

  try {
    const phase4c = readPhase4CStore();
    if (cleanPhone && hasAnyReadySmsChannel(phase4c)) {
      const routing = getSmsRoutingSettings(phase4c);
      const androidCredentials = decodeAndroidGatewayCredentials(
        phase4c.smsGatewayCredentials?.encrypted
      );
      const httpApiKey = readIntegrationSecret('HTTP_SMS_API_KEY') ?? null;
      const res = await sendRoutedSms({
        message: {
          id: `alert-${crypto.randomBytes(6).toString('hex')}`,
          phone: cleanPhone,
          text: params.smsText,
        },
        routing,
        androidCredentials,
        httpApiKey,
      });
      if (res.ok) return { delivered: true, channel: 'sms' };
    }
  } catch {
    // Fallback to email
  }

  try {
    const emailCfg = readEmailDispatchConfig();
    if (cleanEmail && emailCfg.ready) {
      const res = await sendRoutedEmail({
        from: emailCfg.from,
        to: cleanEmail,
        subject: params.subjectBn,
        text: params.emailText,
        idempotencyKey: `alert-${params.referenceId}-${crypto.randomBytes(4).toString('hex')}`,
        routing: emailCfg.routing,
        keys: emailCfg.keys,
      });
      if (res.ok) return { delivered: true, channel: 'email' };
    }
  } catch {
    // Best-effort only
  }

  return { delivered: false, channel: 'none' };
}
