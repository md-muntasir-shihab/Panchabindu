/**
 * Shared monochrome avatar for inbox/history list rows and detail headers.
 * Deliberately not multi-coloured: keeps the admin inboxes in one professional visual language.
 */
export function MessageAvatar({
  label,
  size = 'md',
}: {
  label: string;
  size?: 'sm' | 'md';
}) {
  const clean = label.trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  const initials = `${first}${last}`.toUpperCase();
  const dim = size === 'sm' ? 'w-8 h-8 text-[11px]' : 'w-10 h-10 text-sm';
  return (
    <span
      aria-hidden="true"
      className={`${dim} shrink-0 rounded-[var(--radius-md)] bg-ink text-bg font-semibold flex items-center justify-center`}
    >
      {initials}
    </span>
  );
}
