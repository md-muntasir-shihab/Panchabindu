/**
 * Shared monochrome avatar for inbox/history list rows and detail headers.
 * Renders crisp two-character initials for names or the last 2 tabular digits for numeric phone tails.
 */
export function MessageAvatar({
  label,
  size = 'md',
  tone = 'solid',
}: {
  label: string;
  size?: 'sm' | 'md';
  tone?: 'solid' | 'subtle';
}) {
  const clean = label.trim();
  const isNumericOnly = /^\+?[\d০-৯\s\-()]+$/.test(clean);
  let badgeText = '?';
  if (isNumericOnly) {
    const digits = clean.replace(/[^\d০-৯]/g, '');
    badgeText = digits.slice(-2) || '?';
  } else {
    const parts = clean.split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? '?';
    const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
    badgeText = `${first}${last}`.toUpperCase();
  }
  const dim = size === 'sm' ? 'w-8 h-8 text-[11px]' : 'w-10 h-10 text-sm';
  const surfaceCls =
    tone === 'subtle'
      ? 'bg-surface text-ink border border-border'
      : 'bg-ink text-bg border border-ink';
  return (
    <span
      aria-hidden="true"
      className={`${dim} shrink-0 rounded-[var(--radius-md)] ${surfaceCls} ${isNumericOnly ? 'font-mono tabular-nums' : ''} font-semibold flex items-center justify-center`}
    >
      {badgeText}
    </span>
  );
}
