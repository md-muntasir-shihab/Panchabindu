/** Customer-provided delivery fields from the order print DTO, not courier routing metadata. */
export interface PrintAddressFields {
  streetAddress?: string;
  recipientArea?: string;
  upazilaNameBn?: string;
  districtNameBn?: string;
  divisionNameBn?: string;
  postOffice?: string;
  postCode?: string;
  landmark?: string;
}

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/gu;
const FRAGMENT_SPLIT_RE = /[,،，;|\r\n]+/u;

/**
 * Canonicalize Bangla/English address fragments so formatting differences
 * (nukta composition, Bangla vs Latin digits, zero-width chars, punctuation)
 * are recognized as identical without corrupting distinct place names.
 */
export function normalizeAddressFragment(value: string): string {
  const cleaned = value
    .replace(ZERO_WIDTH_RE, '')
    .replace(/[০-৯]/gu, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit)));
  return cleaned
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Whitespace-collapsed key for full-fragment equivalence (e.g. "সি এন্ড বি মোড়" === "সিএন্ডবি মোড়"). */
function compactAddressKey(normalized: string): string {
  return normalized.replace(/\s+/g, '');
}

const DISPLAY_NOISE_RE = /[\u200B\uFEFF]/gu;

/** Collapse immediate duplicate adjacent tokens inside one fragment ("পঞ্চগড় পঞ্চগড়" -> "পঞ্চগড়"). */
function collapseImmediateWordRepeats(fragment: string): string {
  const cleaned = fragment.replace(DISPLAY_NOISE_RE, '').trim();
  const words = cleaned.split(/\s+/u).filter(Boolean);
  if (words.length < 2) return cleaned;
  const kept: string[] = [];
  for (const word of words) {
    const prev = kept[kept.length - 1];
    if (prev && normalizeAddressFragment(prev) === normalizeAddressFragment(word)) continue;
    kept.push(word);
  }
  return kept.join(' ');
}

/** Match a complete word/phrase or full-fragment compact key, never a short substring (Dhaka != Dhakkamara). */
export function printAddressContains(address: string, fragment: string | undefined): boolean {
  const normalizedAddress = normalizeAddressFragment(address);
  const normalizedFragment = fragment ? normalizeAddressFragment(fragment) : '';
  if (!normalizedAddress || !normalizedFragment) return false;
  if (` ${normalizedAddress} `.includes(` ${normalizedFragment} `)) return true;
  const compactAddr = compactAddressKey(normalizedAddress);
  const compactFrag = compactAddressKey(normalizedFragment);
  return compactFrag.length >= 4 && compactAddr === compactFrag;
}

function uniqueAddressParts(parts: Array<string | undefined | null>, priorText = ''): string[] {
  const kept: string[] = [];
  const seenNormalized: string[] = [];
  const seenCompact = new Set<string>();

  if (priorText.trim()) {
    for (const priorFrag of priorText.split(FRAGMENT_SPLIT_RE)) {
      const n = normalizeAddressFragment(priorFrag);
      if (n) {
        seenNormalized.push(n);
        const c = compactAddressKey(n);
        if (c.length >= 4) seenCompact.add(c);
      }
    }
    const wholePrior = normalizeAddressFragment(priorText);
    if (wholePrior) seenNormalized.push(wholePrior);
  }

  for (const raw of parts) {
    for (const fragment of (raw ?? '').split(FRAGMENT_SPLIT_RE)) {
      const part = collapseImmediateWordRepeats(fragment);
      const normalized = normalizeAddressFragment(part);
      if (!normalized) continue;
      const compact = compactAddressKey(normalized);
      const isDuplicate =
        (compact.length >= 4 && seenCompact.has(compact)) ||
        seenNormalized.some((existing) => ` ${existing} `.includes(` ${normalized} `));
      if (isDuplicate) continue;
      kept.push(part);
      seenNormalized.push(normalized);
      if (compact.length >= 4) seenCompact.add(compact);
    }
  }
  return kept;
}

/** Remove exact & whitespace-variant repeated fragments, preserving all other address text. */
export function deduplicateStreetAddress(value: string | undefined): string {
  return uniqueAddressParts([value]).join(', ');
}

/** Add only routing labels that are not already visible in the customer's address. */
export function formatPrintAddressRouteHint(address: string, parts: Array<string | undefined>): string {
  return uniqueAddressParts(parts, address).join(' → ');
}

/** Keep stored address details but avoid printing the same locality/postcode twice. */
export function formatPrintAddress(address: PrintAddressFields): string {
  return uniqueAddressParts([
    deduplicateStreetAddress(address.streetAddress),
    address.recipientArea,
    address.upazilaNameBn,
    address.districtNameBn,
    address.divisionNameBn,
    address.postOffice,
    address.postCode,
  ]).join(', ');
}

/** Structured, deduplicated address parts for Part 1 Invoice & Part 2 Courier Sticker. */
export function formatPrintAddressStructured(address: PrintAddressFields): {
  fullAddress: string;
  streetAndArea: string;
  adminRegion: string;
  postCode: string;
  landmark: string;
} {
  const streetAndArea = uniqueAddressParts([
    deduplicateStreetAddress(address.streetAddress),
    address.recipientArea,
  ]).join(', ');
  const adminRegion = uniqueAddressParts([
    address.divisionNameBn,
    address.districtNameBn,
    address.upazilaNameBn,
  ]).join(' / ');
  const fullAddress = formatPrintAddress(address);
  const postCode = (address.postCode ?? '').trim();
  const rawLandmark = (address.landmark ?? '').trim();
  const landmark = rawLandmark && !printAddressContains(fullAddress, rawLandmark) ? rawLandmark : '';
  return { fullAddress, streetAndArea, adminRegion, postCode, landmark };
}
