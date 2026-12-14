/** Customer-provided delivery fields from the order print DTO, not courier routing metadata. */
export interface PrintAddressFields {
  streetAddress?: string;
  recipientArea?: string;
  upazilaNameBn?: string;
  districtNameBn?: string;
  divisionNameBn?: string;
  postOffice?: string;
  postCode?: string;
}

function normalizeAddressFragment(value: string): string {
  const latinDigits = value.replace(/[০-৯]/gu, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit)));
  return latinDigits
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Match a complete word/phrase, not a substring (e.g. Dhaka must not match Dhakkamara). */
export function printAddressContains(address: string, fragment: string | undefined): boolean {
  const normalizedAddress = normalizeAddressFragment(address);
  const normalizedFragment = fragment ? normalizeAddressFragment(fragment) : '';
  return Boolean(
    normalizedAddress && normalizedFragment &&
    ` ${normalizedAddress} `.includes(` ${normalizedFragment} `),
  );
}

function uniqueAddressParts(parts: Array<string | undefined>, priorText = ''): string[] {
  const kept: string[] = [];
  const alreadyPrinted = [priorText];
  for (const raw of parts) {
    // Fields sometimes contain a complete comma-separated address, not one locality.
    // Compare each fragment across fields so a partial repeated address is removed.
    for (const fragment of (raw ?? '').split(/[,，]/u)) {
      const part = fragment.trim();
      const normalized = normalizeAddressFragment(part);
      if (!normalized || alreadyPrinted.some((text) => printAddressContains(text, part))) continue;
      kept.push(part);
      alreadyPrinted.push(part);
    }
  }
  return kept;
}

/** Remove exact repeated comma-separated fragments, preserving all other address text. */
export function deduplicateStreetAddress(value: string | undefined): string {
  const seen = new Set<string>();
  return (value ?? '').split(/[,，]/u).map((part) => part.trim()).filter((part) => {
    const key = normalizeAddressFragment(part);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(', ');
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
