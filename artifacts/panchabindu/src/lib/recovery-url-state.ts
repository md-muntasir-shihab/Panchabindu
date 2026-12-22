/**
 * Captures Supabase password-recovery URL parameters at module evaluation time
 * before SPA routing, Suspense retries, React StrictMode remounts, or
 * `history.replaceState` URL scrubbing can discard them.
 */

export interface CapturedRecoveryParams {
  accessToken: string;
  tokenHash: string;
  pkceCode: string;
  type: string;
  linkError: string;
  linkErrorCode: string;
}

const EMPTY_PARAMS: CapturedRecoveryParams = {
  accessToken: '',
  tokenHash: '',
  pkceCode: '',
  type: '',
  linkError: '',
  linkErrorCode: '',
};

let capturedParams: CapturedRecoveryParams | null = null;

function parseLocation(loc: Pick<Location, 'hash' | 'search'>): CapturedRecoveryParams {
  const hash = new URLSearchParams((loc.hash || '').replace(/^#/, ''));
  const query = new URLSearchParams(loc.search || '');
  return {
    accessToken: hash.get('access_token') || query.get('access_token') || '',
    tokenHash: query.get('token_hash') || hash.get('token_hash') || '',
    pkceCode: query.get('code') || hash.get('code') || '',
    type: (hash.get('type') || query.get('type') || '').toLowerCase(),
    linkError:
      query.get('error_description') ||
      hash.get('error_description') ||
      query.get('error') ||
      hash.get('error') ||
      '',
    linkErrorCode: query.get('error_code') || hash.get('error_code') || '',
  };
}

function isNonEmptyRecovery(params: CapturedRecoveryParams): boolean {
  return Boolean(
    params.accessToken ||
      params.tokenHash ||
      params.pkceCode ||
      params.linkError ||
      params.type === 'recovery',
  );
}

/**
 * Inspects `window.location` (or a supplied location in tests) and caches any
 * password-recovery parameters in module memory without mutating the URL.
 */
export function captureRecoveryParamsFromLocation(
  loc?: Pick<Location, 'hash' | 'search'>,
): CapturedRecoveryParams {
  const target = loc ?? (typeof window !== 'undefined' ? window.location : null);
  if (!target) {
    return capturedParams ? { ...capturedParams } : { ...EMPTY_PARAMS };
  }
  const parsed = parseLocation(target);
  if (isNonEmptyRecovery(parsed)) {
    capturedParams = parsed;
    return { ...parsed };
  }
  return capturedParams ? { ...capturedParams } : { ...EMPTY_PARAMS };
}

/**
 * Returns the cached recovery parameters, refreshing from `window.location` if
 * fresh recovery parameters are currently present in the URL.
 */
export function readCapturedRecoveryParams(
  loc?: Pick<Location, 'hash' | 'search'>,
): CapturedRecoveryParams {
  return captureRecoveryParamsFromLocation(loc);
}

/**
 * True when the current or captured URL contains a Supabase password-recovery
 * callback (implicit `#access_token=…&type=recovery`, `?token_hash=…&type=recovery`,
 * PKCE `?code=…&type=recovery`, or an expired/invalid recovery link error).
 */
export function hasRecoveryCallback(loc?: Pick<Location, 'hash' | 'search'>): boolean {
  const p = readCapturedRecoveryParams(loc);
  if (p.tokenHash) return true;
  if (p.type === 'recovery' && Boolean(p.accessToken || p.pkceCode || p.linkError)) {
    return true;
  }
  if (p.linkError && /otp_expired|email link|recovery/i.test(`${p.linkErrorCode} ${p.linkError}`)) {
    return true;
  }
  return false;
}

/** Clears cached recovery parameters once password reset completes. */
export function clearCapturedRecoveryParams(): void {
  capturedParams = null;
}

// Capture immediately on browser module load before any router redirect or URL scrub runs.
if (typeof window !== 'undefined') {
  captureRecoveryParamsFromLocation(window.location);
}
