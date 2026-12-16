// Unified Email Primary -> Fallback Router (Resend & Brevo).
// Strictly enforces single-active-provider delivery: ONLY Primary is called first;
// Fallback is attempted ONLY when Primary fails (or is disabled/unconfigured) AND
// Fallback is enabled & configured. Never sends duplicate emails across both providers.

import { sendResendEmail } from './resend-client';
import { sendBrevoEmail } from './brevo-client';

export type EmailProviderId = 'resend' | 'brevo';

export interface EmailRoutingConfig {
  resendEnabled: boolean;
  brevoEnabled: boolean;
  primaryProvider: EmailProviderId;
  fallbackEnabled: boolean;
}

export interface EmailAttemptTrace {
  provider: EmailProviderId;
  role: 'primary' | 'fallback' | 'direct_test';
  attemptedAt: string;
  durationMs: number;
  ok: boolean;
  httpStatus?: number;
  messageId?: string;
  errorEn?: string;
}

export interface RoutedEmailResult {
  ok: boolean;
  primaryProvider: EmailProviderId;
  usedProvider: EmailProviderId | null;
  fallbackUsed: boolean;
  primaryFailedReason: string | null;
  messageId?: string;
  httpStatus?: number;
  errorEn?: string;
  attempts: EmailAttemptTrace[];
}

export interface RoutedEmailInput {
  from: string;
  to: string;
  subject: string;
  text: string;
  idempotencyKey?: string;
  routing: EmailRoutingConfig;
  keys: {
    resend: string | null;
    brevo: string | null;
  };
  /** When set, bypasses routing to test one specific provider directly. */
  forceProvider?: EmailProviderId;
}

export function otherEmailProvider(provider: EmailProviderId): EmailProviderId {
  return provider === 'resend' ? 'brevo' : 'resend';
}

export function emailProviderLabel(provider: EmailProviderId): string {
  return provider === 'resend' ? 'Resend' : 'Brevo';
}

function isProviderEnabled(routing: EmailRoutingConfig, provider: EmailProviderId): boolean {
  return provider === 'resend' ? routing.resendEnabled : routing.brevoEnabled;
}

async function callEmailProvider(
  provider: EmailProviderId,
  apiKey: string,
  input: Pick<RoutedEmailInput, 'from' | 'to' | 'subject' | 'text' | 'idempotencyKey'>,
  role: EmailAttemptTrace['role']
): Promise<EmailAttemptTrace> {
  const startedAt = Date.now();
  const attemptedAt = new Date(startedAt).toISOString();
  const result =
    provider === 'resend'
      ? await sendResendEmail({
          apiKey,
          from: input.from,
          to: input.to,
          subject: input.subject,
          text: input.text,
          idempotencyKey: input.idempotencyKey,
        })
      : await sendBrevoEmail({
          apiKey,
          from: input.from,
          to: input.to,
          subject: input.subject,
          text: input.text,
          idempotencyKey: input.idempotencyKey,
        });

  return {
    provider,
    role,
    attemptedAt,
    durationMs: Math.max(0, Date.now() - startedAt),
    ok: result.ok,
    httpStatus: result.httpStatus,
    messageId: result.messageId,
    errorEn: result.errorEn,
  };
}

export async function sendRoutedEmail(input: RoutedEmailInput): Promise<RoutedEmailResult> {
  const primary = input.routing.primaryProvider;
  const fallback = otherEmailProvider(primary);
  const attempts: EmailAttemptTrace[] = [];

  // Direct single-provider test mode (does not trigger fallback).
  if (input.forceProvider) {
    const target = input.forceProvider;
    const key = input.keys[target]?.trim() ?? '';
    if (!key) {
      const errorEn = `The ${emailProviderLabel(target)} API key is not configured.`;
      attempts.push({
        provider: target,
        role: 'direct_test',
        attemptedAt: new Date().toISOString(),
        durationMs: 0,
        ok: false,
        errorEn,
      });
      return {
        ok: false,
        primaryProvider: target,
        usedProvider: target,
        fallbackUsed: false,
        primaryFailedReason: errorEn,
        errorEn,
        attempts,
      };
    }

    const trace = await callEmailProvider(target, key, input, 'direct_test');
    attempts.push(trace);
    return {
      ok: trace.ok,
      primaryProvider: target,
      usedProvider: target,
      fallbackUsed: false,
      primaryFailedReason: trace.ok ? null : trace.errorEn ?? `${emailProviderLabel(target)} failed.`,
      messageId: trace.messageId,
      httpStatus: trace.httpStatus,
      errorEn: trace.errorEn,
      attempts,
    };
  }

  // Step 1: Attempt Primary provider ONLY.
  const primaryEnabled = isProviderEnabled(input.routing, primary);
  const primaryKey = input.keys[primary]?.trim() ?? '';
  let primaryFailedReason: string;
  let primaryHttpStatus: number | undefined;

  if (primaryEnabled && primaryKey) {
    const primaryTrace = await callEmailProvider(primary, primaryKey, input, 'primary');
    attempts.push(primaryTrace);
    if (primaryTrace.ok) {
      // Primary succeeded — NEVER touch Fallback (zero duplicates).
      return {
        ok: true,
        primaryProvider: primary,
        usedProvider: primary,
        fallbackUsed: false,
        primaryFailedReason: null,
        messageId: primaryTrace.messageId,
        attempts,
      };
    }
    primaryFailedReason = primaryTrace.errorEn ?? `${emailProviderLabel(primary)} failed.`;
    primaryHttpStatus = primaryTrace.httpStatus;
  } else if (!primaryEnabled) {
    primaryFailedReason = `${emailProviderLabel(primary)} (primary) is disabled in admin settings.`;
  } else {
    primaryFailedReason = `The ${emailProviderLabel(primary)} API key is not configured.`;
  }

  // Step 2: Attempt Fallback ONLY if enabled & configured.
  const fallbackEnabled = input.routing.fallbackEnabled && isProviderEnabled(input.routing, fallback);
  const fallbackKey = input.keys[fallback]?.trim() ?? '';

  if (fallbackEnabled && fallbackKey) {
    const fallbackTrace = await callEmailProvider(fallback, fallbackKey, input, 'fallback');
    attempts.push(fallbackTrace);
    if (fallbackTrace.ok) {
      return {
        ok: true,
        primaryProvider: primary,
        usedProvider: fallback,
        fallbackUsed: true,
        primaryFailedReason,
        messageId: fallbackTrace.messageId,
        attempts,
      };
    }
    return {
      ok: false,
      primaryProvider: primary,
      usedProvider: fallback,
      fallbackUsed: true,
      primaryFailedReason,
      httpStatus: fallbackTrace.httpStatus ?? primaryHttpStatus,
      errorEn: `Primary (${emailProviderLabel(primary)}): ${primaryFailedReason} | Fallback (${emailProviderLabel(fallback)}): ${fallbackTrace.errorEn ?? 'failed'}`,
      attempts,
    };
  }

  return {
    ok: false,
    primaryProvider: primary,
    usedProvider: primaryEnabled && primaryKey ? primary : null,
    fallbackUsed: false,
    primaryFailedReason,
    httpStatus: primaryHttpStatus,
    errorEn: primaryFailedReason,
    attempts,
  };
}
