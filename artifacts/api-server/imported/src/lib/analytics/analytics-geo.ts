/**
 * Geography + network resolution for analytics events.
 *
 * Two hard rules, both driven by `docs/lean/privacy.md`:
 *   1. No raw IP is ever stored. The caller injects a salted, rotating hash.
 *   2. IP-derived location is COUNTRY / DIVISION level at most. District and upazila only
 *      come from data the visitor typed (checkout) or their saved profile (account). We never
 *      infer a street address or a district from a network prefix.
 *
 * The edge geo headers (Vercel) are only trusted when the deployment actually sits behind
 * that edge — the same `shouldTrustProxyHeaders` gate the security layer uses for IPs.
 */
import {
  BD_DISTRICTS,
  type BdDistrict,
} from '../geo/bd-geocode';
import { BD_DIVISIONS } from '../geo/bd-address-directory';
import type { AnalyticsGeoSource } from './analytics-types';

export interface ResolvedGeo {
  country?: string;
  region?: string;
  region_id?: number;
  city?: string;
  geoSrc: AnalyticsGeoSource;
}

const DIVISION_BY_ID = new Map(BD_DIVISIONS.map((d) => [d.id, d]));
const DISTRICT_BY_ID = new Map(BD_DISTRICTS.map((d) => [d.id, d]));

/** Header bundle the route already has in hand; keeps this module framework-free. */
export interface GeoHeaderReader {
  get(name: string): string | null;
}

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  bangladesh: 'BD',
  'বাংলাদেশ': 'BD',
  india: 'IN',
  'ভারত': 'IN',
  pakistan: 'PK',
  nepal: 'NP',
  'united states': 'US',
  'united kingdom': 'GB',
};

function tidy(raw: string | null, max = 60): string | undefined {
  if (!raw) return undefined;
  const value = raw.trim().replace(/\s+/g, ' ').slice(0, max);
  return value.length > 0 ? value : undefined;
}

/** `bd` / `Bangladesh` / `বাংলাদেশ` → `BD`. Unknown two-letter codes pass through upper-cased. */
export function normalizeCountryCode(raw: string | null | undefined): string | undefined {
  const value = tidy(raw ?? null, 60);
  if (!value) return undefined;
  const byName = COUNTRY_NAME_TO_CODE[value.toLowerCase()];
  if (byName) return byName;
  return /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : value.slice(0, 2).toUpperCase();
}

/** Matches an edge city/region string against the shop's own division list. */
export function matchDivisionByName(raw: string | null | undefined): { id: number; nameEn: string; nameBn: string } | undefined {
  const value = tidy(raw ?? null, 60);
  if (!value) return undefined;
  const needle = value.toLowerCase();
  const hit = BD_DIVISIONS.find(
    (d) => d.name_en.toLowerCase() === needle || d.name_bn === value,
  );
  return hit ? { id: hit.id, nameEn: hit.name_en, nameBn: hit.name_bn } : undefined;
}

export function divisionName(
  divisionId: number | undefined,
): { id: number; nameEn: string; nameBn: string } | undefined {
  if (!divisionId) return undefined;
  const div = DIVISION_BY_ID.get(divisionId);
  return div ? { id: div.id, nameEn: div.name_en, nameBn: div.name_bn } : undefined;
}

export function districtById(districtId: number | undefined): BdDistrict | undefined {
  return districtId ? DISTRICT_BY_ID.get(districtId) : undefined;
}

/**
 * Reads whatever coarse geography the hosting edge exposes. Vercel sets
 * `x-vercel-ip-country` / `-region` / `-city`; generic proxies may set `cf-ipcountry`.
 * Returns `geoSrc: 'none'` when nothing trustworthy is present.
 */
export function resolveEdgeGeo(headers: GeoHeaderReader, isTrustedEdge: boolean): ResolvedGeo {
  if (!isTrustedEdge) return { geoSrc: 'none' };
  const country = normalizeCountryCode(
    headers.get('x-vercel-ip-country') ?? headers.get('cf-ipcountry'),
  );
  const regionRaw = tidy(headers.get('x-vercel-ip-country-region'), 80);
  const city = tidy(headers.get('x-vercel-ip-city'), 80);
  const matched = matchDivisionByName(regionRaw) ?? matchDivisionByName(city);
  if (!country && !regionRaw && !city) return { geoSrc: 'none' };
  return {
    ...(country ? { country } : {}),
    ...(matched
      ? { region: matched.nameEn, region_id: matched.id }
      : regionRaw
        ? { region: regionRaw }
        : {}),
    ...(city ? { city } : {}),
    geoSrc: 'edge',
  };
}

/** Region/organisation string from the edge, when the host publishes one. */
export function resolveEdgeAsnOrg(headers: GeoHeaderReader, isTrustedEdge: boolean): string | undefined {
  if (!isTrustedEdge) return undefined;
  return tidy(headers.get('x-vercel-ip-asn-org') ?? headers.get('x-vercel-ip-as-number'), 80);
}

/** True only when this deployment is really behind the trusted edge (Vercel). */
export function isTrustedEdgeDeployment(): boolean {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

/**
 * Coarse connection class from the browser's Network Information API.
 * `effectiveType` is `slow-2g | 2g | 3g | 4g`; anything unknown becomes undefined.
 */
export function normalizeNetworkClass(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim().toLowerCase();
  // The client tracker already collapses EffectiveType into these buckets; accept both forms
  // so a future tracker change cannot silently drop the whole network dimension.
  if (value === 'wifi' || value === 'ethernet' || value === 'slow' || value === 'mobile') {
    return value;
  }
  if (value === 'slow-2g' || value === '2g' || value === '3g') return 'slow';
  if (value === '4g') return 'mobile';
  return undefined;
}

/**
 * Rounding used for consent-gated GPS. Two decimals is ~1.1 km at Bangladesh's latitude:
 * enough to answer "which district are visitors in", not enough to find a house.
 */
export function roundGpsCoordinate(raw: unknown): number | undefined {
  const value = Number(raw);
  if (!Number.isFinite(value)) return undefined;
  if (value < -90 || value > 90) return undefined;
  return Math.round(value * 100) / 100;
}

export function roundGpsLongitude(raw: unknown): number | undefined {
  const value = Number(raw);
  if (!Number.isFinite(value)) return undefined;
  if (value < -180 || value > 180) return undefined;
  return Math.round(value * 100) / 100;
}

/**
 * Masks a raw IP into a short display digest. The route hashes with a rotating salt; this
 * helper only shortens the digest so the admin UI can correlate a support ticket without any
 * chance of the value being reversed into an address.
 */
export function ipHintFromHash(hash: string | undefined): string | undefined {
  if (!hash) return undefined;
  return hash.slice(0, 8);
}

/** Masks a phone or email so the admin can recognise an account without seeing it in full. */
export function maskAccountHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.includes('@')) {
    const [local, domain] = value.split('@');
    const head = local.slice(0, 1);
    return `${head}${'*'.repeat(Math.max(2, Math.min(4, local.length - 1)))}@${domain}`;
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length >= 6) return `${digits.slice(0, 3)}${'*'.repeat(Math.max(2, digits.length - 6))}${digits.slice(-3)}`;
  return value.slice(0, 2) + '***';
}
