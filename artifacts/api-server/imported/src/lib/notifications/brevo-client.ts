// Server-only Brevo (formerly Sendinblue) transactional email adapter.
// The API key comes from the encrypted credential vault (BREVO_API_KEY)
// or process.env.BREVO_API_KEY and is never logged, returned, or echoed to the browser.

import { extractEmailAddress, isEmailAddress } from './resend-client';

const DEFAULT_BREVO_BASE_URL = 'https://api.brevo.com/v3';
const REQUEST_TIMEOUT_MS = 8_000;

export interface BrevoEmailInput {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  idempotencyKey?: string;
}

export interface BrevoEmailResult {
  ok: boolean;
  messageId?: string;
  errorEn?: string;
  httpStatus?: number;
}

/** Parses `Display Name <sender@domain.com>` or `sender@domain.com` into Brevo's sender object. */
export function parseBrevoSender(rawFrom: string): { email: string; name?: string } | null {
  const trimmed = rawFrom.trim();
  const angleMatch = /^(.*?)<([^>]+)>$/.exec(trimmed);
  if (angleMatch) {
    const name = angleMatch[1]!.trim().replace(/^["']|["']$/g, '').trim();
    const email = angleMatch[2]!.trim();
    if (!isEmailAddress(email)) return null;
    return name ? { email, name: name.slice(0, 120) } : { email };
  }
  if (!isEmailAddress(trimmed)) return null;
  return { email: trimmed };
}

function describeBrevoFailure(status: number, providerMessage: string | null): string {
  if (status === 401) return 'Brevo rejected the API key. Paste a valid xkeysib- key in the control center.';
  if (status === 402) return `Brevo account credit or plan limit reached (402)${providerMessage ? `: ${providerMessage}` : '.'}`;
  if (status === 403) return `Brevo refused the request (403)${providerMessage ? `: ${providerMessage}` : ' — verify your sender/domain and IP whitelist in Brevo.'}`;
  if (status === 400 || status === 422) return `Brevo rejected the message (${status})${providerMessage ? `: ${providerMessage}` : '.'}`;
  if (status === 429) return 'Brevo rate limit reached (429). Try again shortly.';
  if (status >= 500) return `Brevo service error (HTTP ${status}). Try again later.`;
  return `Brevo returned HTTP ${status}${providerMessage ? `: ${providerMessage}` : '.'}`;
}

export async function sendBrevoEmail(input: BrevoEmailInput): Promise<BrevoEmailResult> {
  const apiKey = input.apiKey.trim();
  const recipient = extractEmailAddress(input.to);
  const sender = parseBrevoSender(input.from);

  if (!apiKey) return { ok: false, errorEn: 'The Brevo API key is not configured.' };
  if (!sender) return { ok: false, errorEn: 'A valid sender email address is required for Brevo.' };
  if (!isEmailAddress(recipient)) return { ok: false, errorEn: 'A valid recipient email address is required.' };
  if (!input.subject.trim()) return { ok: false, errorEn: 'An email subject is required.' };

  const baseUrl = (process.env.BREVO_API_BASE_URL || DEFAULT_BREVO_BASE_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}/smtp/email`, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(input.idempotencyKey ? { 'X-Idempotency-Key': input.idempotencyKey } : {}),
      },
      redirect: 'error',
      body: JSON.stringify({
        sender,
        to: [{ email: recipient }],
        subject: input.subject.trim(),
        textContent: input.text,
      }),
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => null)) as
      | { messageId?: unknown; message?: unknown; code?: unknown }
      | null;
    const providerMessage =
      typeof payload?.message === 'string'
        ? payload.message.slice(0, 160)
        : typeof payload?.code === 'string'
        ? payload.code.slice(0, 160)
        : null;

    if (!response.ok) {
      return {
        ok: false,
        httpStatus: response.status,
        errorEn: describeBrevoFailure(response.status, providerMessage),
      };
    }

    const messageId = typeof payload?.messageId === 'string' ? payload.messageId.trim() : '';
    if (!messageId) {
      return { ok: false, errorEn: 'Brevo accepted the request without returning a messageId.' };
    }
    return { ok: true, messageId };
  } catch {
    return {
      ok: false,
      errorEn: controller.signal.aborted
        ? `The Brevo request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`
        : 'Could not reach the Brevo API.',
    };
  } finally {
    clearTimeout(timer);
  }
}
