/**
 * Strict protocol allowlist for user/admin-supplied proof URLs rendered in `<a href>`.
 * Allows only `https:`, `http:`, or single-slash site-relative paths (`/api/...`),
 * blocking `javascript:`, `data:`, `vbscript:`, and protocol-relative `//...` URLs.
 */
export function isSafeProofHref(value: string | null | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
