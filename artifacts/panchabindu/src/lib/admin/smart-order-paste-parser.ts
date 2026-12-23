import { BD_DISTRICTS, BD_UPAZILAS } from '@/lib/geo/bd-geocode';
import {
  getDivisionForDistrict,
  lookupPostCode,
  resolveDirectoryDefaultsForGeo,
} from '@/lib/geo/bd-address-directory';
import { normalizeBdPhone, normalizeDigits } from '@/lib/validators';

export interface ParsedSocialOrderPaste {
  phone?: string;
  name?: string;
  streetAddress?: string;
  customerNote?: string;
  divisionId?: number;
  districtId?: number;
  upazilaId?: number;
  area?: string;
  postOffice?: string;
  postCode?: string;
  matchedLocationLabel?: string;
  fieldCount: number;
}

const DISTRICT_ALIASES: Record<string, string> = {
  chittagong: 'Chattogram',
  ctg: 'Chattogram',
  comilla: 'Cumilla',
  bogra: 'Bogura',
  barisal: 'Barishal',
  jessore: 'Jashore',
  chapainawabganj: 'Chapainawabganj',
  coxsbazar: "Cox's Bazar",
  "cox's bazar": "Cox's Bazar",
  dhaka: 'Dhaka',
  sylhet: 'Sylhet',
  rajshahi: 'Rajshahi',
  khulna: 'Khulna',
  rangpur: 'Rangpur',
  mymensingh: 'Mymensingh',
  gazipur: 'Gazipur',
  narayanganj: 'Narayanganj',
};

const NAME_LABELS = new Set([
  'নাম',
  'name',
  'customer',
  'customer name',
  'গ্রাহক',
  'গ্রাহকের নাম',
  'প্রাপক',
]);

const PHONE_LABELS = new Set([
  'ফোন',
  'মোবাইল',
  'মোবাইল নম্বর',
  'নাম্বার',
  'phone',
  'mobile',
  'cell',
  'contact',
  'call',
]);

const ADDRESS_LABELS = new Set([
  'ঠিকানা',
  'ডেলিভারি ঠিকানা',
  'address',
  'delivery address',
  'location',
  'বাসা',
]);

const NOTE_LABELS = new Set([
  'নোট',
  'বিশেষ নির্দেশনা',
  'note',
  'instruction',
  'remark',
  'remarks',
]);

const ADDRESS_HINT_RE =
  /(?:house|road|rd|block|sector|sec|flat|floor|holding|lane|avenue|bazar|market|mor|more|para|village|vill|gram|post|thana|upazila|district|বাড়ি|বাড়ি|বাসা|রোড|ব্লক|সেক্টর|ফ্ল্যাট|তলা|হোল্ডিং|লেন|বাজার|মার্কেট|মোড়|মোড়|পাড়া|পাড়া|গ্রাম|পোস্ট|থানা|উপজেলা|জেলা)/i;

function splitLabelValue(line: string): { label: string; value: string } | null {
  const sepIndex = line.search(/[:：\-–—]/);
  if (sepIndex <= 0 || sepIndex > 28) return null;
  const label = line.slice(0, sepIndex).trim().toLowerCase().replace(/\s+/g, ' ');
  const value = line.slice(sepIndex + 1).trim();
  if (!label || !value) return null;
  return { label, value };
}

function normalizeForMatch(text: string): string {
  return normalizeDigits(text)
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .trim();
}

function containsWholeToken(haystack: string, needle: string): boolean {
  if (!needle || needle.length < 3) return false;
  if (/^[a-z0-9 ]+$/.test(needle)) {
    return ` ${haystack} `.includes(` ${needle} `);
  }
  return haystack.includes(needle);
}

function extractFirstBdPhone(text: string): { phone?: string; rawMatch?: string } {
  const ascii = normalizeDigits(text);
  // Linear scan for +8801..., 8801..., or 01[3-9]... with optional spaces/hyphens
  for (let i = 0; i < ascii.length; i += 1) {
    const ch = ascii.charAt(i);
    if (ch !== '+' && ch !== '8' && ch !== '0') continue;

    let start = i;
    let cursor = i;
    if (ascii.startsWith('+88', cursor)) {
      cursor += 3;
      while (cursor < ascii.length && (ascii.charAt(cursor) === ' ' || ascii.charAt(cursor) === '-')) {
        cursor += 1;
      }
    } else if (ascii.startsWith('88', cursor)) {
      cursor += 2;
      while (cursor < ascii.length && (ascii.charAt(cursor) === ' ' || ascii.charAt(cursor) === '-')) {
        cursor += 1;
      }
    } else {
      start = i;
    }

    if (ascii.charAt(cursor) !== '0' || ascii.charAt(cursor + 1) !== '1') continue;
    const third = ascii.charAt(cursor + 2);
    if (third < '3' || third > '9') continue;

    let digits = '';
    let end = cursor;
    while (end < ascii.length && digits.length < 11) {
      const c = ascii.charAt(end);
      if (c >= '0' && c <= '9') {
        digits += c;
        end += 1;
      } else if (c === ' ' || c === '-') {
        end += 1;
      } else {
        break;
      }
    }

    if (digits.length === 11) {
      const normalized = normalizeBdPhone(digits);
      if (normalized) {
        return { phone: normalized, rawMatch: ascii.slice(start, end) };
      }
    }
  }
  return {};
}

function extractPostCode(textWithoutPhone: string): string | undefined {
  const ascii = normalizeDigits(textWithoutPhone);
  const matches = ascii.match(/\b[1-9]\d{3}\b/g);
  if (!matches) return undefined;
  for (const candidate of matches) {
    if (lookupPostCode(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Deterministically parses a Bengali or English FB/WhatsApp customer message into
 * Smart Order Entry fields (phone, name, BD geo cascade, street address, note).
 */
export function parseSocialOrderMessage(rawText: string): ParsedSocialOrderPaste {
  const trimmed = rawText.trim();
  if (!trimmed) return { fieldCount: 0 };

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let phone: string | undefined;
  let phoneRawMatch: string | undefined;
  let name: string | undefined;
  let customerNote: string | undefined;
  const labeledAddressParts: string[] = [];
  const remainingLines: string[] = [];

  for (const line of lines) {
    const labeled = splitLabelValue(line);
    if (labeled && PHONE_LABELS.has(labeled.label)) {
      const found = extractFirstBdPhone(labeled.value);
      if (found.phone && !phone) {
        phone = found.phone;
        phoneRawMatch = found.rawMatch;
      }
      continue;
    }
    if (labeled && NAME_LABELS.has(labeled.label)) {
      if (labeled.value.length >= 2 && !name) name = labeled.value;
      continue;
    }
    if (labeled && ADDRESS_LABELS.has(labeled.label)) {
      labeledAddressParts.push(labeled.value);
      continue;
    }
    if (labeled && NOTE_LABELS.has(labeled.label)) {
      if (!customerNote) customerNote = labeled.value;
      continue;
    }

    // Unlabeled line — check if it contains a phone number
    const foundPhone = extractFirstBdPhone(line);
    if (foundPhone.phone && !phone) {
      phone = foundPhone.phone;
      phoneRawMatch = foundPhone.rawMatch;
      const stripped = normalizeDigits(line)
        .replace(foundPhone.rawMatch ?? '', '')
        .replace(/^[\s,:\-–—]+|[\s,:\-–—]+$/g, '')
        .trim();
      if (stripped.length >= 2) {
        remainingLines.push(stripped);
      }
      continue;
    }

    remainingLines.push(line);
  }

  // Fallback phone search across full text if missed
  if (!phone) {
    const fallbackPhone = extractFirstBdPhone(trimmed);
    phone = fallbackPhone.phone;
    phoneRawMatch = fallbackPhone.rawMatch;
  }

  // Infer name & address from unlabeled lines
  const unlabeledAddressParts: string[] = [];
  for (const line of remainingLines) {
    const looksLikeAddress =
      ADDRESS_HINT_RE.test(line) ||
      line.includes(',') ||
      /\d/.test(normalizeDigits(line)) ||
      line.length > 48;

    if (!name && !looksLikeAddress && line.length >= 2 && line.length <= 48) {
      name = line;
    } else {
      unlabeledAddressParts.push(line);
    }
  }

  const addressSourceLines =
    labeledAddressParts.length > 0 ? labeledAddressParts : unlabeledAddressParts;
  const streetAddress = addressSourceLines.join(', ').replace(/\s+/g, ' ').trim() || undefined;

  // Geo resolution: 1) Postcode lookup, 2) District + Upazila/Thana match
  const asciiTrimmed = normalizeDigits(trimmed);
  const textWithoutPhone = phoneRawMatch
    ? asciiTrimmed.split(phoneRawMatch).join(' ')
    : asciiTrimmed;

  let divisionId: number | undefined;
  let districtId: number | undefined;
  let upazilaId: number | undefined;
  let area: string | undefined;
  let postOffice: string | undefined;
  let postCode: string | undefined;
  let matchedLocationLabel: string | undefined;

  const detectedPostCode = extractPostCode(textWithoutPhone);
  if (detectedPostCode) {
    const entry = lookupPostCode(detectedPostCode);
    if (entry) {
      divisionId = entry.divisionId;
      districtId = entry.districtId;
      upazilaId = entry.primaryUpazilaId;
      postCode = entry.postCode;
      postOffice = entry.postOffices[0];
      area = entry.areas[0];
      matchedLocationLabel = `${entry.primaryLocationNameEn} (${entry.postCode})`;
    }
  }

  if (!districtId || !upazilaId) {
    const normFull = normalizeForMatch(streetAddress || textWithoutPhone);

    // Match district (aliases first, then official English/Bangla names longest-first)
    let matchedDistrict = undefined as (typeof BD_DISTRICTS)[number] | undefined;
    for (const [alias, canonicalEn] of Object.entries(DISTRICT_ALIASES)) {
      if (containsWholeToken(normFull, alias)) {
        matchedDistrict = BD_DISTRICTS.find(
          (d) => d.name_en.toLowerCase() === canonicalEn.toLowerCase(),
        );
        if (matchedDistrict) break;
      }
    }
    if (!matchedDistrict) {
      const sortedDistricts = [...BD_DISTRICTS].sort(
        (a, b) => b.name_en.length - a.name_en.length,
      );
      matchedDistrict = sortedDistricts.find(
        (d) =>
          containsWholeToken(normFull, normalizeForMatch(d.name_en)) ||
          containsWholeToken(normFull, normalizeForMatch(d.name_bn)),
      );
    }

    // Match upazila / metropolitan thana (prefer within matched district, else across all)
    const candidateUpazilas = matchedDistrict
      ? BD_UPAZILAS.filter((u) => u.district_id === matchedDistrict.id)
      : BD_UPAZILAS;
    const sortedUpazilas = [...candidateUpazilas].sort(
      (a, b) => b.name_en.length - a.name_en.length,
    );
    const matchedUpazila = sortedUpazilas.find(
      (u) =>
        containsWholeToken(normFull, normalizeForMatch(u.name_en)) ||
        containsWholeToken(normFull, normalizeForMatch(u.name_bn)),
    );

    if (matchedUpazila) {
      districtId = matchedUpazila.district_id;
      upazilaId = matchedUpazila.id;
      divisionId = getDivisionForDistrict(districtId)?.id;
      const distObj = BD_DISTRICTS.find((d) => d.id === districtId);
      const defaults = resolveDirectoryDefaultsForGeo({ districtId, upazilaId });
      area = area || defaults.area;
      postOffice = postOffice || defaults.postOffice;
      postCode = postCode || defaults.postCode;
      matchedLocationLabel = distObj
        ? `${matchedUpazila.name_en}, ${distObj.name_en}`
        : matchedUpazila.name_en;
    } else if (matchedDistrict) {
      districtId = matchedDistrict.id;
      divisionId = matchedDistrict.division_id;
      const firstUpa = BD_UPAZILAS.find((u) => u.district_id === matchedDistrict.id);
      if (firstUpa) {
        upazilaId = firstUpa.id;
        const defaults = resolveDirectoryDefaultsForGeo({
          districtId: matchedDistrict.id,
          upazilaId: firstUpa.id,
        });
        area = area || defaults.area;
        postOffice = postOffice || defaults.postOffice;
        postCode = postCode || defaults.postCode;
      }
      matchedLocationLabel = matchedDistrict.name_en;
    }
  }

  let fieldCount = 0;
  if (phone) fieldCount += 1;
  if (name) fieldCount += 1;
  if (streetAddress) fieldCount += 1;
  if (districtId) fieldCount += 1;
  if (customerNote) fieldCount += 1;

  return {
    phone,
    name,
    streetAddress,
    customerNote,
    divisionId,
    districtId,
    upazilaId,
    area,
    postOffice,
    postCode,
    matchedLocationLabel,
    fieldCount,
  };
}
