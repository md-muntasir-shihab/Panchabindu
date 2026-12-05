#!/usr/bin/env node
// Generates the searchable Bangladesh address, post-code, post-office & area
// directory from the imported Bangladesh_All_Locations_PostCodes_Courier JSON.
// Explicitly strips all courier charges, ETAs and provider mappings per product spec.
//
// Usage:
//   node scripts/src/generate-bd-address-directory.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const jsonPath = path.join(
  root,
  'public/assets/aistudio/Bangladesh_All_Locations_PostCodes_Courier_AI_Studio_b5b87f3e.json'
);
const geocodePath = path.join(root, 'artifacts/api-server/imported/src/lib/geo/bd-geocode.ts');

const outApiPath = path.join(
  root,
  'artifacts/api-server/imported/src/lib/geo/bd-address-directory.ts'
);
const outWebPath = path.join(
  root,
  'artifacts/panchabindu/src/lib/geo/bd-address-directory.ts'
);

const rawJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const geocodeSource = fs.readFileSync(geocodePath, 'utf8');

function extractConstArray(source, constName) {
  const marker = `export const ${constName}`;
  const startIdx = source.indexOf(marker);
  if (startIdx < 0) throw new Error(`Cannot find ${constName} in bd-geocode.ts`);
  const eqIdx = source.indexOf('=', startIdx);
  const arrStart = source.indexOf('[', eqIdx);
  let depth = 0;
  for (let i = arrStart; i < source.length; i++) {
    const ch = source[i];
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        const cleanJson = source.slice(arrStart, i + 1).replace(/,\s*([\]}])/g, '$1');
        return JSON.parse(cleanJson);
      }
    }
  }
  throw new Error(`Unterminated array for ${constName}`);
}

const BD_DISTRICTS = extractConstArray(geocodeSource, 'BD_DISTRICTS');
const BD_UPAZILAS = extractConstArray(geocodeSource, 'BD_UPAZILAS');

function normalizeGeoName(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Authoritative division names matching BD_DISTRICTS.division_id (1..8)
const DIVISION_BASE = [
  { id: 1, slug: 'div_chattogram', name_en: 'Chattogram', name_bn: 'চট্টগ্রাম' },
  { id: 2, slug: 'div_rajshahi', name_en: 'Rajshahi', name_bn: 'রাজশাহী' },
  { id: 3, slug: 'div_khulna', name_en: 'Khulna', name_bn: 'খুলনা' },
  { id: 4, slug: 'div_barishal', name_en: 'Barishal', name_bn: 'বরিশাল' },
  { id: 5, slug: 'div_sylhet', name_en: 'Sylhet', name_bn: 'সিলেট' },
  { id: 6, slug: 'div_dhaka', name_en: 'Dhaka', name_bn: 'ঢাকা' },
  { id: 7, slug: 'div_rangpur', name_en: 'Rangpur', name_bn: 'রংপুর' },
  { id: 8, slug: 'div_mymensingh', name_en: 'Mymensingh', name_bn: 'ময়মনসিংহ' },
];

const jsonDivBySlug = new Map(rawJson.divisions.map((d) => [d.id, d]));

const BD_DIVISIONS = DIVISION_BASE.map((div) => {
  const jd = jsonDivBySlug.get(div.slug);
  return {
    id: div.id,
    slug: div.slug,
    name_en: jd?.name_en ?? div.name_en,
    name_bn: jd?.name_bn ?? div.name_bn,
    districtCount: BD_DISTRICTS.filter((d) => d.division_id === div.id).length,
  };
});

// Map JSON districts -> canonical BD_DISTRICTS ids (1..64)
const DIST_OVERRIDES = {
  "Cox's Bazar": "Cox's Bazar",
  Jhalokati: 'Jhalakathi',
  Netrakona: 'Netrokona',
  Comilla: 'Cumilla',
  Bogra: 'Bogura',
  Barisal: 'Barishal',
  Jessore: 'Jashore',
  Chittagong: 'Chattogram',
};

const distSlugToId = new Map();
const distEnLowerToId = new Map();
const DISTRICT_ADDRESS_META = [];

for (const jd of rawJson.districts) {
  const overrideName = DIST_OVERRIDES[jd.name_en] || jd.name_en;
  const norm = normalizeGeoName(overrideName);
  const canonical = BD_DISTRICTS.find(
    (d) => normalizeGeoName(d.name_en) === norm || d.name_bn === jd.name_bn
  );
  if (!canonical) {
    throw new Error(`Unmatched district in JSON: ${jd.name_en} (${jd.id})`);
  }
  distSlugToId.set(jd.id, canonical.id);
  distEnLowerToId.set(jd.name_en.toLowerCase(), canonical.id);
  distEnLowerToId.set(canonical.name_en.toLowerCase(), canonical.id);
  DISTRICT_ADDRESS_META.push({
    districtId: canonical.id,
    divisionId: canonical.division_id,
    nameEn: canonical.name_en,
    nameBn: canonical.name_bn,
    hqPostCode: String(jd.hq_post_code || '').trim(),
    aliases: Array.isArray(jd.aliases)
      ? jd.aliases.map((a) => String(a).trim()).filter(Boolean)
      : [],
    hasMetroPolice: Boolean(jd.has_metro_police),
    isHillTract: Boolean(jd.is_hill_tract),
  });
}

DISTRICT_ADDRESS_META.sort((a, b) => a.districtId - b.districtId);

if (DISTRICT_ADDRESS_META.length !== 64) {
  throw new Error(`Expected 64 district metadata rows, got ${DISTRICT_ADDRESS_META.length}`);
}

const UPAZILA_MANUAL_MAP = {
  'cumilla adarsha sadar': 'comilla sadar',
  'cumilla sadar dakshin': 'sadarsouth',
  'comilla sadar': 'comilla sadar',
  'cumilla sadar': 'comilla sadar',
  hatiya: 'hatia',
  ullahpara: 'ullapara',
  'bogura sadar': 'bogra sadar',
  sariakandi: 'shariakandi',
  dhupchanchia: 'dupchanchia',
  nandigram: 'nondigram',
  burhanuddin: 'borhan sddin',
  nesarabad: 'nesarabad (swarupkati)',
  baniyachong: 'baniachong',
  'osmani nagar': 'osmaninagar',
  fulchhari: 'phulchari',
  saidpur: 'syedpur',
  dewanganj: 'dewangonj',
  shivalaya: 'shibaloy',
  gazaria: 'gajaria',
  ukhia: 'ukhiya',
  panchhari: 'panchari',
  lakshmichhari: 'laxmichhari',
  mahalchhari: 'mohalchari',
  manikchhari: 'manikchari',
  eidgaon: 'eidgaon',
  'paba (metro)': 'paba',
  'south surma (metro)': 'dakshinsurma',
  'gazipur sadar metro': 'gazipur sadar',
  'chittagong sadar': 'chattogram sadar',
  'chawkbazar (chattogram)': 'chawkbazar',
  'chawkbazar (dhaka)': 'chawkbazar',
  matihar: 'motihar',
  'kaunia (barishal)': 'kawnia',
  'karnaphuli (metro)': 'karnafuli',
  shahporan: 'shah paran',
  'kotwali model (barishal)': 'barisal sadar',
};

const compactGeo = (s) => normalizeGeoName(s).replace(/\s+/g, '');

function resolveCanonicalUpazila(districtId, jsonLoc) {
  const candidates = BD_UPAZILAS.filter((u) => u.district_id === districtId);
  const rawLower = String(jsonLoc.name_en || '').toLowerCase().trim();
  const mappedName = UPAZILA_MANUAL_MAP[rawLower];
  const normLoc = normalizeGeoName(mappedName || jsonLoc.name_en);
  const compactLoc = compactGeo(mappedName || jsonLoc.name_en);

  // Prefer metro match when JSON location is a metro_thana
  const orderedCandidates =
    jsonLoc.type === 'metro_thana'
      ? [
          ...candidates.filter((u) => u.is_metropolitan_thana),
          ...candidates.filter((u) => !u.is_metropolitan_thana),
        ]
      : [
          ...candidates.filter((u) => !u.is_metropolitan_thana),
          ...candidates.filter((u) => u.is_metropolitan_thana),
        ];

  let found = orderedCandidates.find(
    (u) =>
      compactGeo(u.name_en) === compactLoc ||
      normalizeGeoName(u.name_en) === normLoc ||
      u.name_bn === jsonLoc.name_bn
  );
  if (!found && mappedName) {
    const mappedCompact = compactGeo(mappedName);
    found = orderedCandidates.find((u) => compactGeo(u.name_en).includes(mappedCompact));
  }
  if (!found) {
    found = orderedCandidates.find((u) => {
      const cu = compactGeo(u.name_en);
      return (
        cu === compactLoc ||
        (cu.length >= 4 && (cu.includes(compactLoc) || compactLoc.includes(cu)))
      );
    });
  }
  if (!found) {
    throw new Error(
      `Unmatched location ${jsonLoc.id} (${jsonLoc.name_en} / ${jsonLoc.name_bn}) in districtId=${districtId}`
    );
  }
  return found;
}

const postCodeRawEntries = Object.entries(rawJson.post_code_index || {});
const postOfficesByCode = new Map();
for (const [code, entry] of postCodeRawEntries) {
  postOfficesByCode.set(
    String(code).trim(),
    Array.isArray(entry.post_offices)
      ? entry.post_offices.map((p) => String(p).trim()).filter(Boolean)
      : []
  );
}

const LOCATION_DIRECTORY = [];
const matchedUpazilaIds = new Set();

for (const loc of rawJson.locations) {
  const districtId = distSlugToId.get(loc.district_id);
  if (!districtId) {
    throw new Error(`Unknown district slug in location: ${loc.district_id}`);
  }
  const canonicalUpazila = resolveCanonicalUpazila(districtId, loc);
  const districtRow = BD_DISTRICTS.find((d) => d.id === districtId);
  matchedUpazilaIds.add(canonicalUpazila.id);

  const postCodes = Array.from(
    new Set(
      [loc.primary_post_code, ...(Array.isArray(loc.post_codes) ? loc.post_codes : [])]
        .map((c) => String(c || '').trim())
        .filter((c) => /^\d{4}$/.test(c))
    )
  );
  const primaryPostCode = postCodes[0] || DISTRICT_ADDRESS_META.find((d) => d.districtId === districtId)?.hqPostCode || '1000';

  const areas = Array.from(
    new Set((Array.isArray(loc.areas) ? loc.areas : []).map((a) => String(a).trim()).filter(Boolean))
  );

  // Aggregate post offices matching this location's post codes
  const poSet = new Set();
  for (const pc of postCodes) {
    for (const po of postOfficesByCode.get(pc) || []) {
      poSet.add(po);
    }
  }

  // Also include post offices from post_code_index entries whose primary_location matches this location name
  const normLocName = normalizeGeoName(loc.name_en);
  for (const [, pcEntry] of postCodeRawEntries) {
    const pcDistId = distEnLowerToId.get(String(pcEntry.district_en || '').toLowerCase());
    if (pcDistId === districtId && normalizeGeoName(pcEntry.primary_location) === normLocName) {
      for (const po of pcEntry.post_offices || []) {
        poSet.add(String(po).trim());
      }
    }
  }

  const baseTokens = new Set([
    String(loc.name_en || '').toLowerCase().trim(),
    String(loc.name_bn || '').trim(),
    String(districtRow.name_en || '').toLowerCase().trim(),
    String(districtRow.name_bn || '').trim(),
    String(loc.district_en || '').toLowerCase().trim(),
    ...postCodes,
    ...areas.map((a) => a.toLowerCase()),
  ]);

  const extraKeywords = Array.from(
    new Set(
      (Array.isArray(loc.search_keywords) ? loc.search_keywords : [])
        .map((k) => String(k).trim())
        .filter((k) => k && !baseTokens.has(k.toLowerCase()))
    )
  );

  LOCATION_DIRECTORY.push({
    locationKey: String(loc.id),
    upazilaId: canonicalUpazila.id,
    districtId,
    divisionId: districtRow.division_id,
    nameEn: String(loc.name_en).trim(),
    nameBn: String(loc.name_bn).trim(),
    type:
      loc.type === 'metro_thana'
        ? 'metro_thana'
        : loc.type === 'upazila'
          ? 'upazila'
          : 'sub_location',
    primaryPostCode,
    postCodes,
    areas,
    postOffices: Array.from(poSet).filter(Boolean),
    extraKeywords,
    isRemoteArea: Boolean(loc.is_remote_area),
  });
}

// Ensure every canonical BD_UPAZILAS row (including 2026 NICAR additions 495..499
// and any remaining metro thana like Fatullah/Siddhirganj) is represented in LOCATION_DIRECTORY
for (const upz of BD_UPAZILAS) {
  if (matchedUpazilaIds.has(upz.id)) continue;
  const distMeta = DISTRICT_ADDRESS_META.find((d) => d.districtId === upz.district_id);
  const districtRow = BD_DISTRICTS.find((d) => d.id === upz.district_id);
  const upzCompact = compactGeo(upz.name_en);

  const matchingPcEntries = postCodeRawEntries.filter(([, entry]) => {
    const pcDistId = distEnLowerToId.get(String(entry.district_en || '').toLowerCase());
    return pcDistId === upz.district_id && compactGeo(entry.primary_location) === upzCompact;
  });

  const pcList = matchingPcEntries.map(([code]) => String(code).trim());
  const hqCode = distMeta?.hqPostCode || '1000';
  const postCodes = pcList.length > 0 ? Array.from(new Set(pcList)) : [hqCode];
  const primaryPostCode = postCodes[0];

  const poList = Array.from(
    new Set(
      matchingPcEntries.flatMap(([, entry]) =>
        (entry.post_offices || []).map((p) => String(p).trim()).filter(Boolean)
      )
    )
  );
  const areaList = Array.from(
    new Set(
      matchingPcEntries.flatMap(([, entry]) =>
        (entry.areas || []).map((a) => String(a).trim()).filter(Boolean)
      )
    )
  );

  LOCATION_DIRECTORY.push({
    locationKey: `upazila_${upz.id}`,
    upazilaId: upz.id,
    districtId: upz.district_id,
    divisionId: districtRow.division_id,
    nameEn: upz.name_en,
    nameBn: upz.name_bn,
    type: upz.is_metropolitan_thana ? 'metro_thana' : 'upazila',
    primaryPostCode,
    postCodes,
    areas: areaList.length > 0 ? areaList : [upz.name_en],
    postOffices: poList.length > 0 ? poList : [`${upz.name_en} Post Office`],
    extraKeywords: [],
    isRemoteArea: false,
  });
}

// Build POST_CODE_INDEX (557 entries from JSON)
const POST_CODE_INDEX = [];
for (const [codeRaw, entry] of postCodeRawEntries) {
  const postCode = String(codeRaw).trim();
  const districtId = distEnLowerToId.get(String(entry.district_en || '').toLowerCase());
  if (!districtId) {
    throw new Error(`Unknown district in post_code_index for ${postCode}: ${entry.district_en}`);
  }
  const districtRow = BD_DISTRICTS.find((d) => d.id === districtId);

  // Match all LOCATION_DIRECTORY entries in this district containing this postCode or matching primary_location
  const normPrimary = normalizeGeoName(entry.primary_location || '');
  const matchingLocs = LOCATION_DIRECTORY.filter(
    (l) => l.districtId === districtId && l.postCodes.includes(postCode)
  );
  let primaryLoc =
    matchingLocs.find((l) => normalizeGeoName(l.nameEn) === normPrimary) ||
    matchingLocs[0] ||
    LOCATION_DIRECTORY.find(
      (l) => l.districtId === districtId && normalizeGeoName(l.nameEn) === normPrimary
    ) ||
    LOCATION_DIRECTORY.find((l) => l.districtId === districtId);

  const upazilaIds = Array.from(
    new Set([primaryLoc.upazilaId, ...matchingLocs.map((l) => l.upazilaId)])
  );

  POST_CODE_INDEX.push({
    postCode,
    divisionId: districtRow.division_id,
    districtId,
    primaryUpazilaId: primaryLoc.upazilaId,
    upazilaIds,
    primaryLocationKey: primaryLoc.locationKey,
    primaryLocationNameEn: String(entry.primary_location || primaryLoc.nameEn).trim(),
    primaryLocationNameBn: primaryLoc.nameBn,
    postOffices: Array.from(
      new Set((entry.post_offices || []).map((p) => String(p).trim()).filter(Boolean))
    ),
    areas: Array.from(
      new Set((entry.areas || []).map((a) => String(a).trim()).filter(Boolean))
    ),
  });
}

POST_CODE_INDEX.sort((a, b) => a.postCode.localeCompare(b.postCode));

const NORMALIZATION_ALIASES = {};
for (const [k, v] of Object.entries(rawJson.normalization_aliases || {})) {
  NORMALIZATION_ALIASES[String(k).toLowerCase().trim()] = String(v).trim();
}

const moduleContent = `// src/lib/geo/bd-address-directory.ts
// Auto-generated by scripts/src/generate-bd-address-directory.mjs — do not edit by hand.
// Source: public/assets/aistudio/Bangladesh_All_Locations_PostCodes_Courier_AI_Studio_b5b87f3e.json
// Contains Bangladesh Divisions (8), Districts (64), Locations (${LOCATION_DIRECTORY.length}),
// Post Codes (${POST_CODE_INDEX.length}), Post Offices, Areas, and Search Aliases.
// Courier charges & provider mappings are intentionally excluded.

import {
  BD_DISTRICTS,
  BD_UPAZILAS,
  type BdDistrict,
  type BdUpazila,
} from './bd-geocode';

export interface BdDivision {
  id: number;
  slug: string;
  name_en: string;
  name_bn: string;
  districtCount: number;
}

export interface DistrictAddressMeta {
  districtId: number;
  divisionId: number;
  nameEn: string;
  nameBn: string;
  hqPostCode: string;
  aliases: string[];
  hasMetroPolice: boolean;
  isHillTract: boolean;
}

export interface AddressLocationEntry {
  locationKey: string;
  upazilaId: number;
  districtId: number;
  divisionId: number;
  nameEn: string;
  nameBn: string;
  type: 'upazila' | 'metro_thana' | 'sub_location';
  primaryPostCode: string;
  postCodes: string[];
  areas: string[];
  postOffices: string[];
  extraKeywords: string[];
  isRemoteArea: boolean;
}

export interface PostCodeIndexEntry {
  postCode: string;
  divisionId: number;
  districtId: number;
  primaryUpazilaId: number;
  upazilaIds: number[];
  primaryLocationKey: string;
  primaryLocationNameEn: string;
  primaryLocationNameBn: string;
  postOffices: string[];
  areas: string[];
}

export interface AddressSearchResult {
  id: string;
  matchType: 'postcode' | 'area' | 'post_office' | 'location' | 'district';
  divisionId: number;
  divisionNameEn: string;
  divisionNameBn: string;
  districtId: number;
  districtNameEn: string;
  districtNameBn: string;
  upazilaId: number;
  upazilaNameEn: string;
  upazilaNameBn: string;
  postCode: string;
  postOffice: string;
  area: string;
  labelEn: string;
  labelBn: string;
  contextEn: string;
  contextBn: string;
  score: number;
}

export const BD_ADDRESS_DIRECTORY_COUNTS = {
  divisions: ${BD_DIVISIONS.length},
  districts: ${DISTRICT_ADDRESS_META.length},
  jsonLocations: ${rawJson.locations.length},
  totalDirectoryLocations: ${LOCATION_DIRECTORY.length},
  postCodes: ${POST_CODE_INDEX.length},
  aliases: ${Object.keys(NORMALIZATION_ALIASES).length},
} as const;

export const BD_DIVISIONS: readonly BdDivision[] = ${JSON.stringify(BD_DIVISIONS, null, 2)} as const;

export const NORMALIZATION_ALIASES: Readonly<Record<string, string>> = ${JSON.stringify(NORMALIZATION_ALIASES, null, 2)} as const;

export const DISTRICT_ADDRESS_META: readonly DistrictAddressMeta[] = ${JSON.stringify(DISTRICT_ADDRESS_META, null, 2)} as const;

export const LOCATION_DIRECTORY: readonly AddressLocationEntry[] = ${JSON.stringify(LOCATION_DIRECTORY)} as const;

export const POST_CODE_INDEX: readonly PostCodeIndexEntry[] = ${JSON.stringify(POST_CODE_INDEX)} as const;

const BENGALI_TO_ASCII_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeDigitsForAddress(raw: string): string {
  return String(raw || '').replace(/[০-৯]/g, (ch) => BENGALI_TO_ASCII_DIGITS[ch] ?? ch);
}

export function normalizeAddressSearchQuery(raw: string): string {
  const clean = normalizeDigitsForAddress(raw)
    .toLowerCase()
    .replace(/['’\`.]/g, '')
    .replace(/\\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (NORMALIZATION_ALIASES[clean]) {
    return NORMALIZATION_ALIASES[clean].toLowerCase();
  }
  const parts = clean.split(' ').map((part) => NORMALIZATION_ALIASES[part]?.toLowerCase() ?? part);
  return parts.join(' ');
}

const DIVISION_MAP = new Map<number, BdDivision>(BD_DIVISIONS.map((d) => [d.id, d]));
const DISTRICT_META_MAP = new Map<number, DistrictAddressMeta>(
  DISTRICT_ADDRESS_META.map((d) => [d.districtId, d])
);
const POST_CODE_MAP = new Map<string, PostCodeIndexEntry>(
  POST_CODE_INDEX.map((p) => [p.postCode, p])
);

export function getDivisionById(divisionId: number): BdDivision | undefined {
  return DIVISION_MAP.get(divisionId);
}

export function getDivisionForDistrict(districtId: number): BdDivision | undefined {
  const dist = BD_DISTRICTS.find((d) => d.id === districtId);
  return dist ? DIVISION_MAP.get(dist.division_id) : undefined;
}

export function getDistrictAddressMeta(districtId: number): DistrictAddressMeta | undefined {
  return DISTRICT_META_MAP.get(districtId);
}

export function getDistrictsByDivision(divisionId?: number | null): readonly BdDistrict[] {
  if (!divisionId) return BD_DISTRICTS;
  return BD_DISTRICTS.filter((d) => d.division_id === divisionId);
}

export function getLocationEntriesByDistrict(districtId: number): AddressLocationEntry[] {
  return LOCATION_DIRECTORY.filter((loc) => loc.districtId === districtId);
}

export function getLocationEntriesByUpazila(upazilaId: number): AddressLocationEntry[] {
  return LOCATION_DIRECTORY.filter((loc) => loc.upazilaId === upazilaId);
}

export function getUpazilaMetaForGeo(upazilaId: number): BdUpazila | undefined {
  return BD_UPAZILAS.find((u) => u.id === upazilaId);
}

export function lookupPostCode(rawPostCode: string): PostCodeIndexEntry | null {
  const normalized = normalizeDigitsForAddress(rawPostCode).replace(/\\D/g, '');
  if (normalized.length !== 4) return null;
  return POST_CODE_MAP.get(normalized) ?? null;
}

export function getPostCodesForGeo(params: {
  districtId: number;
  upazilaId: number;
}): string[] {
  const locs = LOCATION_DIRECTORY.filter(
    (l) => l.districtId === params.districtId && l.upazilaId === params.upazilaId
  );
  const codes = new Set<string>();
  for (const loc of locs) {
    for (const c of loc.postCodes) codes.add(c);
  }
  if (codes.size === 0) {
    const meta = DISTRICT_META_MAP.get(params.districtId);
    if (meta?.hqPostCode) codes.add(meta.hqPostCode);
  }
  return Array.from(codes);
}

export function getPostOfficesForGeo(params: {
  districtId: number;
  upazilaId: number;
  postCode?: string;
}): string[] {
  const cleanCode = normalizeDigitsForAddress(params.postCode ?? '').replace(/\\D/g, '');
  const poSet = new Set<string>();

  if (cleanCode.length === 4) {
    const pcEntry = POST_CODE_MAP.get(cleanCode);
    if (pcEntry && pcEntry.districtId === params.districtId) {
      for (const po of pcEntry.postOffices) poSet.add(po);
    }
  }

  const locs = LOCATION_DIRECTORY.filter(
    (l) => l.districtId === params.districtId && l.upazilaId === params.upazilaId
  );
  for (const loc of locs) {
    for (const po of loc.postOffices) poSet.add(po);
  }

  if (poSet.size === 0) {
    const upz = getUpazilaMetaForGeo(params.upazilaId);
    const fallbackName = locs[0]?.nameEn || upz?.name_en;
    if (fallbackName) {
      poSet.add(\`\${fallbackName} Post Office\`);
    }
  }

  return Array.from(poSet);
}

export function getAreasForGeo(params: {
  districtId: number;
  upazilaId: number;
  postCode?: string;
}): string[] {
  const areaSet = new Set<string>();
  const cleanCode = normalizeDigitsForAddress(params.postCode ?? '').replace(/\\D/g, '');

  const locs = LOCATION_DIRECTORY.filter(
    (l) => l.districtId === params.districtId && l.upazilaId === params.upazilaId
  );
  for (const loc of locs) {
    // When multiple JSON sub-locations share a parent upazilaId (e.g. Dasar, Eidgaon),
    // expose both the sub-location name and its listed areas.
    if (loc.areas.length === 0 || locs.length > 1) {
      areaSet.add(loc.nameEn);
    }
    for (const area of loc.areas) {
      areaSet.add(area);
    }
  }

  if (cleanCode.length === 4) {
    const pcEntry = POST_CODE_MAP.get(cleanCode);
    if (pcEntry && pcEntry.districtId === params.districtId) {
      for (const area of pcEntry.areas) {
        areaSet.add(area);
      }
    }
  }

  if (areaSet.size === 0) {
    const upz = getUpazilaMetaForGeo(params.upazilaId);
    if (upz?.name_en) areaSet.add(upz.name_en);
  }

  return Array.from(areaSet);
}

/**
 * Resolves defaults for an address selection using the full Bangladesh address directory
 * without exposing any courier provider or charge terminology.
 */
export function resolveDirectoryDefaultsForGeo(params: {
  districtId: number;
  upazilaId: number;
  existingPostCode?: string;
  existingArea?: string;
  existingPostOffice?: string;
}): {
  divisionId: number;
  districtId: number;
  upazilaId: number;
  postCode: string;
  postOffice: string;
  area: string;
} {
  const div = getDivisionForDistrict(params.districtId);
  const locs = getLocationEntriesByUpazila(params.upazilaId).filter(
    (l) => l.districtId === params.districtId
  );
  const primaryLoc = locs[0];

  const cleanCode = normalizeDigitsForAddress(params.existingPostCode ?? '').replace(/\\D/g, '');
  const validExistingCode =
    cleanCode.length === 4 && POST_CODE_MAP.has(cleanCode) ? cleanCode : '';
  const postCodes = getPostCodesForGeo({
    districtId: params.districtId,
    upazilaId: params.upazilaId,
  });
  const postCode = validExistingCode || primaryLoc?.primaryPostCode || postCodes[0] || '1000';

  const postOffices = getPostOfficesForGeo({
    districtId: params.districtId,
    upazilaId: params.upazilaId,
    postCode,
  });
  const existingPo = (params.existingPostOffice ?? '').trim();
  const postOffice = existingPo || postOffices[0] || '';

  const areas = getAreasForGeo({
    districtId: params.districtId,
    upazilaId: params.upazilaId,
    postCode,
  });
  const existingArea = (params.existingArea ?? '').trim();
  const area = existingArea || areas[0] || primaryLoc?.nameEn || '';

  return {
    divisionId: div?.id ?? 6,
    districtId: params.districtId,
    upazilaId: params.upazilaId,
    postCode,
    postOffice,
    area,
  };
}

/**
 * Ranked bilingual global address search across 8 divisions, 64 districts,
 * ${LOCATION_DIRECTORY.length} locations/upazilas/thanas, 2,346+ areas, ${POST_CODE_INDEX.length} post codes,
 * post offices, and 48 common spelling aliases.
 */
export function searchBangladeshAddresses(
  rawQuery: string,
  opts?: { limit?: number; districtId?: number; divisionId?: number }
): AddressSearchResult[] {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return [];

  const limit = Math.max(1, Math.min(opts?.limit ?? 14, 40));
  const normalizedDigits = normalizeDigitsForAddress(trimmed);
  const expanded = normalizeAddressSearchQuery(trimmed);
  const rawLower = normalizedDigits.toLowerCase();
  const tokens = Array.from(
    new Set(
      expanded
        .split(/[\\s,]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 || /^\\d+$/.test(t))
    )
  );
  if (tokens.length === 0) tokens.push(rawLower);

  const results: AddressSearchResult[] = [];
  const seenKeys = new Set<string>();

  const pushResult = (item: AddressSearchResult) => {
    const dedupeKey = \`\${item.districtId}|\${item.upazilaId}|\${item.postCode}|\${item.area.toLowerCase()}|\${item.postOffice.toLowerCase()}\`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    results.push(item);
  };

  // 1. Direct numeric Post Code lookup / prefix match
  const digitsOnly = normalizedDigits.replace(/\\D/g, '');
  if (digitsOnly.length >= 2 && digitsOnly.length <= 4) {
    for (const pc of POST_CODE_INDEX) {
      if (opts?.divisionId && pc.divisionId !== opts.divisionId) continue;
      if (opts?.districtId && pc.districtId !== opts.districtId) continue;
      if (!pc.postCode.startsWith(digitsOnly)) continue;

      const div = DIVISION_MAP.get(pc.divisionId);
      const dist = DISTRICT_META_MAP.get(pc.districtId);
      const upz = getUpazilaMetaForGeo(pc.primaryUpazilaId);
      const isExact = pc.postCode === digitsOnly;

      pushResult({
        id: \`pc-\${pc.postCode}\`,
        matchType: 'postcode',
        divisionId: pc.divisionId,
        divisionNameEn: div?.name_en ?? '',
        divisionNameBn: div?.name_bn ?? '',
        districtId: pc.districtId,
        districtNameEn: dist?.nameEn ?? '',
        districtNameBn: dist?.nameBn ?? '',
        upazilaId: pc.primaryUpazilaId,
        upazilaNameEn: upz?.name_en ?? pc.primaryLocationNameEn,
        upazilaNameBn: upz?.name_bn ?? pc.primaryLocationNameBn,
        postCode: pc.postCode,
        postOffice: pc.postOffices[0] ?? '',
        area: pc.areas[0] ?? pc.primaryLocationNameEn,
        labelEn: \`\${pc.postCode} — \${pc.primaryLocationNameEn}, \${dist?.nameEn ?? ''}\`,
        labelBn: \`\${pc.postCode} — \${pc.primaryLocationNameBn || pc.primaryLocationNameEn}, \${dist?.nameBn ?? ''}\`,
        contextEn: pc.postOffices.slice(0, 2).join(', ') || \`\${div?.name_en ?? ''} Division\`,
        contextBn: pc.postOffices.slice(0, 2).join(', ') || \`\${div?.name_bn ?? ''} বিভাগ\`,
        score: isExact ? 1000 : 780,
      });
    }
  }

  // 2. Location, Area, Post Office & Alias Search
  for (const loc of LOCATION_DIRECTORY) {
    if (opts?.divisionId && loc.divisionId !== opts.divisionId) continue;
    if (opts?.districtId && loc.districtId !== opts.districtId) continue;

    const div = DIVISION_MAP.get(loc.divisionId);
    const dist = DISTRICT_META_MAP.get(loc.districtId);
    const upz = getUpazilaMetaForGeo(loc.upazilaId);
    const distEnLower = (dist?.nameEn ?? '').toLowerCase();
    const locEnLower = loc.nameEn.toLowerCase();

    let bestScore = 0;
    let matchType: AddressSearchResult['matchType'] = 'location';
    let matchedArea = loc.areas[0] ?? loc.nameEn;
    let matchedPostOffice = loc.postOffices[0] ?? '';

    if (locEnLower === expanded || locEnLower === rawLower || loc.nameBn === trimmed) {
      bestScore = 920;
      matchType = 'location';
    } else if (locEnLower.startsWith(expanded) || loc.nameBn.startsWith(trimmed)) {
      bestScore = 840;
      matchType = 'location';
    } else if (locEnLower.includes(expanded) || loc.nameBn.includes(trimmed)) {
      bestScore = 710;
      matchType = 'location';
    }

    // Check individual areas for sharper matches (e.g. "Dhaka University", "Banani", "Mirpur 10")
    for (const area of loc.areas) {
      const aLower = area.toLowerCase();
      let areaScore = 0;
      if (aLower === expanded || aLower === rawLower) areaScore = 950;
      else if (aLower.startsWith(expanded) || aLower.startsWith(rawLower)) areaScore = 860;
      else if (aLower.includes(expanded) || aLower.includes(rawLower)) areaScore = 750;
      else if (tokens.length > 1 && tokens.every((t) => aLower.includes(t) || distEnLower.includes(t) || locEnLower.includes(t))) {
        areaScore = 730;
      }
      if (areaScore > bestScore) {
        bestScore = areaScore;
        matchType = 'area';
        matchedArea = area;
      }
    }

    // Check post offices
    for (const po of loc.postOffices) {
      const poLower = po.toLowerCase();
      let poScore = 0;
      if (poLower === expanded || poLower === rawLower) poScore = 900;
      else if (poLower.startsWith(expanded)) poScore = 810;
      else if (poLower.includes(expanded) || poLower.includes(rawLower)) poScore = 700;
      if (poScore > bestScore) {
        bestScore = poScore;
        matchType = 'post_office';
        matchedPostOffice = po;
      }
    }

    // Check extra search keywords & district name/aliases
    if (bestScore === 0) {
      const haystack = \`\${locEnLower} \${loc.nameBn} \${distEnLower} \${dist?.nameBn ?? ''} \${(dist?.aliases ?? []).join(' ')} \${loc.extraKeywords.join(' ').toLowerCase()} \${loc.areas.join(' ').toLowerCase()} \${loc.postOffices.join(' ').toLowerCase()} \${loc.postCodes.join(' ')}\`;
      if (tokens.every((t) => haystack.includes(t))) {
        bestScore = distEnLower === expanded ? 620 : 660;
        if (distEnLower === expanded || dist?.nameBn === trimmed) {
          matchType = 'district';
        }
      }
    }

    if (bestScore > 0) {
      // Slightly prefer locations matching the expanded/non-parenthetical primary upazila
      const matchedPcEntry = POST_CODE_MAP.get(loc.primaryPostCode);
      const areaPostCode =
        matchedPcEntry && matchedPcEntry.areas.includes(matchedArea)
          ? matchedPcEntry.postCode
          : loc.primaryPostCode;

      const labelEnBase =
        matchType === 'area' && matchedArea.toLowerCase() !== locEnLower
          ? \`\${matchedArea} (\${loc.nameEn})\`
          : loc.nameEn;
      const labelBnBase =
        matchType === 'area' && matchedArea.toLowerCase() !== locEnLower
          ? \`\${matchedArea} (\${loc.nameBn})\`
          : loc.nameBn;

      pushResult({
        id: \`loc-\${loc.locationKey}-\${matchType}-\${matchedArea}\`,
        matchType,
        divisionId: loc.divisionId,
        divisionNameEn: div?.name_en ?? '',
        divisionNameBn: div?.name_bn ?? '',
        districtId: loc.districtId,
        districtNameEn: dist?.nameEn ?? '',
        districtNameBn: dist?.nameBn ?? '',
        upazilaId: loc.upazilaId,
        upazilaNameEn: upz?.name_en ?? loc.nameEn,
        upazilaNameBn: upz?.name_bn ?? loc.nameBn,
        postCode: areaPostCode,
        postOffice: matchedPostOffice,
        area: matchedArea,
        labelEn: \`\${labelEnBase} · \${dist?.nameEn ?? ''} · \${areaPostCode}\`,
        labelBn: \`\${labelBnBase} · \${dist?.nameBn ?? ''} · \${areaPostCode}\`,
        contextEn: matchedPostOffice
          ? \`Post Office: \${matchedPostOffice} · \${div?.name_en ?? ''} Division\`
          : \`\${div?.name_en ?? ''} Division\`,
        contextBn: matchedPostOffice
          ? \`ডাকঘর: \${matchedPostOffice} · \${div?.name_bn ?? ''} বিভাগ\`
          : \`\${div?.name_bn ?? ''} বিভাগ\`,
        score: bestScore,
      });
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.labelEn.localeCompare(b.labelEn, 'en'))
    .slice(0, limit);
}
`;

fs.writeFileSync(outApiPath, moduleContent, 'utf8');
fs.writeFileSync(outWebPath, moduleContent, 'utf8');

console.log(
  `Generated bd-address-directory.ts:\n` +
    `  Divisions: ${BD_DIVISIONS.length}\n` +
    `  Districts: ${DISTRICT_ADDRESS_META.length}\n` +
    `  JSON Locations matched: ${rawJson.locations.length}\n` +
    `  Total Directory Locations: ${LOCATION_DIRECTORY.length}\n` +
    `  Post Codes indexed: ${POST_CODE_INDEX.length}\n` +
    `  Aliases: ${Object.keys(NORMALIZATION_ALIASES).length}`
);
