// Server-only Resend adapter. The API key comes from the encrypted credential vault
// (or the RESEND_API_KEY env var) and is never logged, returned or echoed to the browser.

const DEFAULT_BASE_URL = 'https://api.resend.com';
const REQUEST_TIMEOUT_MS = 8_000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface ResendEmailInput {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  idempotencyKey?: string;
}

export interface ResendEmailResult {
  ok: boolean;
  messageId?: string;
  errorEn?: string;
  httpStatus?: number;
}

export function isEmailAddress(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

/** Accepts either `name@domain.com` or `Display Name <name@domain.com>`. */
export function extractEmailAddress(value: string): string {
  const match = /<([^>]+)>/.exec(value);
  return (match ? match[1]! : value).trim();
}

function describeResendFailure(status: number, providerMessage: string | null): string {
  if (status === 401) return 'Resend rejected the API key. Paste a valid re_ key in the control center.';
  // 403 is usually an unverified FROM domain or a send-to restriction on a free account:
  // surface Resend's own message so the owner knows what to fix in their Resend dashboard.
  if (status === 403) return `Resend refused the request (403)${providerMessage ? `: ${providerMessage}` : ' — verify the sender domain and recipient rules in the Resend dashboard'}.`;
  if (status === 404) return 'Resend endpoint not found. Check the API base URL.';
  if (status === 422) return `Resend rejected the message (422)${providerMessage ? `: ${providerMessage}` : '.'}`;
  if (status === 429) return 'Resend rate limit reached (429). Try again shortly.';
  if (status >= 500) return `Resend service error (HTTP ${status}). Try again later.`;
  return `Resend returned HTTP ${status}${providerMessage ? `: ${providerMessage}` : '.'}`;
}

export async function sendResendEmail(input: ResendEmailInput): Promise<ResendEmailResult> {
  const apiKey = input.apiKey.trim();
  const recipient = extractEmailAddress(input.to);
  if (!apiKey) return { ok: false, errorEn: 'The Resend API key is not configured.' };
  if (!input.from.trim()) return { ok: false, errorEn: 'A sender email address is required.' };
  if (!isEmailAddress(recipient)) return { ok: false, errorEn: 'A valid recipient email address is required.' };
  if (!input.subject.trim()) return { ok: false, errorEn: 'An email subject is required.' };

  const baseUrl = (process.env.RESEND_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', ...(input.idempotencyKey ? { 'Idempotency-Key': input.idempotencyKey } : {}) },
      redirect: 'error',
      body: JSON.stringify({
        from: input.from.trim(),
        to: [recipient],
        subject: input.subject.trim(),
        text: input.text,
      }),
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => null)) as
      | { id?: unknown; message?: unknown; error?: unknown }
      | null;
    const providerMessage =
      typeof payload?.message === 'string'
        ? payload.message.slice(0, 160)
        : typeof payload?.error === 'string'
        ? payload.error.slice(0, 160)
        : null;

    if (!response.ok) return { ok: false, httpStatus: response.status, errorEn: describeResendFailure(response.status, providerMessage) };
    if (typeof payload?.id !== 'string' || !payload.id) {
      return { ok: false, errorEn: 'Resend accepted the request without returning a message id.' };
    }
    return { ok: true, messageId: payload.id };
  } catch {
    return {
      ok: false,
      errorEn: controller.signal.aborted
        ? `The Resend request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`
        : 'Could not reach the Resend API.',
    };
  } finally {
    clearTimeout(timer);
  }
}
