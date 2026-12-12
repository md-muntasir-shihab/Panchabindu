/**
 * Shared Bangladeshi phone normalization for the Messaging Hub surfaces.
 *
 * Stored phones arrive as `+8801XXXXXXXXX`, `8801XXXXXXXXX`, `01XXXXXXXXX` and
 * occasionally with Bangla digits (hand-typed inquiries). Every messaging screen
 * must group by the same canonical `01XXXXXXXXX` value, otherwise one customer
 * splits into three threads.
 */
interface NormalizedBdPhone {
  local: string | null;
  e164: string | null;
}

export function normalizeBdPhone(raw: string): NormalizedBdPhone {
  const banglaDigits = '০১২৩৪৫৬৭৮৯';
  const ascii = raw.replace(/[০-৯]/g, (d) => String(banglaDigits.indexOf(d)));
  const digits = ascii.replace(/\D/g, '');
  let local = digits;
  if (digits.startsWith('880') && digits.length === 13) local = `0${digits.slice(3)}`;
  else if (digits.startsWith('880')) local = digits;
  else if (!digits.startsWith('0')) local = `0${digits}`;
  if (!/^01[3-9]\d{8}$/.test(local)) return { local: null, e164: null };
  return { local, e164: `+88${local}` };
}
