import crypto from 'node:crypto';
import type { CourierProvider, OrderStatus } from '../../types/database.types';
import type {
  CanonicalCourierStatus,
  CourierEnvironment,
  CourierHubAdapterType,
  CourierHubMode,
  CourierProviderPublicDTO,
  CourierProviderSettingsDTO,
  CourierWebhookLogDTO,
  Poisha,
} from '../../types/domain';
import {
  hasModulePermission,
  isFirstLoginGateCleared,
  type ActorSecurityContext,
} from '../../types/permissions';
import {
  findDuplicateCourierIdentifier,
  readErpState,
  writeErpState,
} from '../db/repository';
import {
  readPhase4BStore,
  syncLinkedOrderVendorEscrow,
  writePhase4BStore,
} from '../admin/phase4b-service';
import {
  appendImmutableAuditLog,
  readAdminStore,
  writeAdminStore,
} from '../admin/admin-store';
import { queueOrderStatusSmsIfEnabled } from '../notifications/android-sms-order-status';
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from '../supabase/admin';
import { readPhase5Store, writePhase5Store } from './phase5-courier-notification-engine';
import {
  buildMaskedCredentialsPreview,
  decryptCourierJson,
  decryptCourierSecret,
  encryptCourierJson,
  encryptCourierSecret,
  generateCourierWebhookSecret,
  hasValidCourierEncryptionKey,
  maskSecretPreview,
  sanitizeProviderError,
  sanitizeWebhookHeaders,
} from './courier-crypto';
import {
  getMultiCourierAdapter,
  type AdapterCallContext,
  type FetchLike,
  type ParsedCourierWebhookResult,
} from './courier-adapters';
import {
  mapCanonicalCourierStatusToOrderStatus,
  shouldApplyCourierOrderStatusTransition,
} from './courier-status-normalizer';

if ('window' in globalThis) {
  throw new Error('SECURITY_VIOLATION: courier-registry-service.ts is server-only.');
}

export interface CourierProviderInternalRecord {
  id: string;
  slug: string;
  name: string;
  nameBn: string;
  mode: CourierHubMode;
  adapterType: CourierHubAdapterType;
  environment: CourierEnvironment;
  isActive: boolean;
  isDefault: boolean;
  isSystem: boolean;
  encryptedCredentials: string | null;
  credentialsMaskedPreview: Record<string, string>;
  encryptedTokens: string | null;
  webhookSecretEncrypted: string | null;
  webhookSecretMasked: string | null;
  defaultCodFeePercent: number;
  defaultDeliveryChargePoisha: Poisha;
  trackingUrlTemplate: string | null;
  csvExportFormat: string;
  settings: CourierProviderSettingsDTO;
  createdAt: string;
  updatedAt: string;
}

const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,48}$/;
const VALID_ADAPTER_TYPES = new Set<CourierHubAdapterType>([
  'pathao',
  'steadfast',
  'redx',
  'carrybee',
  'paperfly',
  'ecourier',
  'manual',
]);
const KNOWN_ENUM_PROVIDERS = new Set<CourierProvider>([
  'manual',
  'steadfast',
  'pathao',
  'redx',
  'carrybee',
  'paperfly',
  'ecourier',
  'bd_post',
]);
const MAX_WEBHOOK_LOGS = 250;
const inFlightBookings = new Set<string>();

function createDefaultProvidersSeed(): CourierProviderInternalRecord[] {
  const now = '2026-01-01T00:00:00.000Z';
  const base = (
    slug: string,
    name: string,
    nameBn: string,
    mode: CourierHubMode,
    adapterType: CourierHubAdapterType,
    environment: CourierEnvironment,
    isActive: boolean,
    isDefault: boolean,
    defaultCodFeePercent: number,
    defaultDeliveryChargePoisha: Poisha,
    trackingUrlTemplate: string | null,
    csvExportFormat: string,
    settings: CourierProviderSettingsDTO
  ): CourierProviderInternalRecord => ({
    id: `prov_${slug}`,
    slug,
    name,
    nameBn,
    mode,
    adapterType,
    environment,
    isActive,
    isDefault,
    isSystem: true,
    encryptedCredentials: null,
    credentialsMaskedPreview: {},
    encryptedTokens: null,
    webhookSecretEncrypted: null,
    webhookSecretMasked: null,
    defaultCodFeePercent,
    defaultDeliveryChargePoisha,
    trackingUrlTemplate,
    csvExportFormat,
    settings,
    createdAt: now,
    updatedAt: now,
  });

  return [
    base(
      'steadfast',
      'Steadfast Courier',
      'স্টেডফাস্ট কুরিয়ার',
      'api',
      'steadfast',
      'sandbox',
      true,
      true,
      1.0,
      7000,
      'https://steadfast.com.bd/t/{tracking_code}',
      'steadfast',
      { autoBookOnOutForDelivery: true }
    ),
    base(
      'pathao',
      'Pathao Courier',
      'পাঠাও কুরিয়ার',
      'api',
      'pathao',
      'sandbox',
      true,
      false,
      1.0,
      7000,
      'https://pathao.com/courier/tracking/?consignment_id={tracking_code}',
      'pathao',
      { autoBookOnOutForDelivery: true, defaultItemType: 2, defaultDeliveryType: 48 }
    ),
    base(
      'redx',
      'RedX Courier',
      'রেডএক্স কুরিয়ার',
      'api',
      'redx',
      'sandbox',
      false,
      false,
      1.0,
      7000,
      'https://redx.com.bd/track?trackingId={tracking_code}',
      'redx',
      { autoBookOnOutForDelivery: true }
    ),
    base(
      'carrybee',
      'CarryBee Courier',
      'ক্যারিবি কুরিয়ার',
      'api',
      'carrybee',
      'sandbox',
      false,
      false,
      1.0,
      7000,
      'https://carrybee.com/track/{tracking_code}',
      'generic',
      { autoBookOnOutForDelivery: true }
    ),
    base(
      'paperfly',
      'Paperfly',
      'পেপারফ্লাই কুরিয়ার',
      'api',
      'paperfly',
      'sandbox',
      false,
      false,
      1.0,
      7000,
      'https://go.paperfly.com.bd/track/order/{tracking_code}',
      'generic',
      { autoBookOnOutForDelivery: true }
    ),
    base(
      'ecourier',
      'eCourier',
      'ই-কুরিয়ার',
      'api',
      'ecourier',
      'sandbox',
      false,
      false,
      1.0,
      7000,
      'https://ecourier.com.bd/tracking/?tracking_no={tracking_code}',
      'generic',
      { autoBookOnOutForDelivery: true, defaultPackageCode: '#2416' }
    ),
    base(
      'bd_post',
      'Bangladesh Post Office',
      'বাংলাদেশ ডাক বিভাগ',
      'manual',
      'manual',
      'production',
      true,
      false,
      0,
      5000,
      'https://bdpost.gov.bd/tracking/{tracking_code}',
      'bd_post',
      { autoBookOnOutForDelivery: false }
    ),
    base(
      'sundarban',
      'Sundarban Courier Service',
      'সুন্দরবন কুরিয়ার সার্ভিস',
      'manual',
      'manual',
      'production',
      true,
      false,
      0,
      10000,
      'https://tracking.sundarbancourierltd.com/?cn={tracking_code}',
      'generic',
      { autoBookOnOutForDelivery: false }
    ),
    base(
      'sa_paribahan',
      'SA Paribahan',
      'এস এ পরিবহন',
      'manual',
      'manual',
      'production',
      true,
      false,
      0,
      12000,
      null,
      'generic',
      { autoBookOnOutForDelivery: false }
    ),
  ];
}

function readProvidersInternal(): CourierProviderInternalRecord[] {
  const store = readPhase4BStore();
  const existing = (store as { courierHubProviders?: CourierProviderInternalRecord[] }).courierHubProviders;
  const seed = createDefaultProvidersSeed();
  if (!Array.isArray(existing) || existing.length === 0) {
    (store as { courierHubProviders?: CourierProviderInternalRecord[] }).courierHubProviders = seed;
    writePhase4BStore(store);
    return seed;
  }
  // Ensure any newly introduced system providers are present without overwriting admin changes
  const bySlug = new Set(existing.map((p) => p.slug));
  let added = false;
  for (const item of seed) {
    if (!bySlug.has(item.slug)) {
      existing.push({ ...item, isDefault: false });
      added = true;
    }
  }
  if (added) {
    (store as { courierHubProviders?: CourierProviderInternalRecord[] }).courierHubProviders = existing;
    writePhase4BStore(store);
  }
  return existing;
}

function writeProvidersInternal(providers: CourierProviderInternalRecord[]): void {
  const store = readPhase4BStore();
  (store as { courierHubProviders?: CourierProviderInternalRecord[] }).courierHubProviders = providers;
  writePhase4BStore(store);
}

async function mirrorProviderToSupabaseIfConfigured(
  provider: CourierProviderInternalRecord
): Promise<void> {
  if (!isSupabaseAdminConfigured()) return;
  try {
    const supabase = createSupabaseAdminClient();
    await (supabase as unknown as {
      from: (table: string) => {
        upsert: (row: Record<string, unknown>, opts?: { onConflict?: string }) => Promise<unknown>;
      };
    })
      .from('courier_providers')
      .upsert(
        {
          slug: provider.slug,
          name: provider.name,
          name_bn: provider.nameBn,
          mode: provider.mode,
          adapter_type: provider.adapterType,
          environment: provider.environment,
          is_active: provider.isActive,
          is_default: provider.isDefault,
          is_system: provider.isSystem,
          encrypted_credentials: provider.encryptedCredentials,
          credentials_masked_preview: provider.credentialsMaskedPreview,
          encrypted_tokens: provider.encryptedTokens,
          webhook_secret_encrypted: provider.webhookSecretEncrypted,
          webhook_secret_masked: provider.webhookSecretMasked,
          default_cod_fee_percent: provider.defaultCodFeePercent,
          default_delivery_charge_poisha: provider.defaultDeliveryChargePoisha,
          tracking_url_template: provider.trackingUrlTemplate,
          csv_export_format: provider.csvExportFormat,
          settings: provider.settings,
          updated_at: provider.updatedAt,
        },
        { onConflict: 'slug' }
      );
  } catch {
    // Non-fatal in dev or prior to running SQL migration 0017 on remote Supabase
  }
}

async function mirrorWebhookLogToSupabaseIfConfigured(log: CourierWebhookLogDTO): Promise<void> {
  if (!isSupabaseAdminConfigured()) return;
  try {
    const supabase = createSupabaseAdminClient();
    await (supabase as unknown as {
      from: (table: string) => {
        insert: (row: Record<string, unknown>) => Promise<unknown>;
      };
    })
      .from('courier_webhook_logs')
      .insert({
        provider_slug: log.providerSlug,
        event_id: log.eventId,
        request_headers: log.requestHeaders,
        raw_payload: log.rawPayload,
        verification_status: log.verificationStatus,
        verification_error: log.verificationError,
        matched_order_no: log.matchedOrderNo,
        consignment_id: log.consignmentId,
        raw_status: log.rawStatus,
        normalized_status: log.normalizedStatus,
        processing_status: log.processingStatus,
        error_message: log.errorMessage,
        received_at: log.receivedAt,
        processed_at: log.processedAt,
      });
  } catch {
    // Non-fatal mirror
  }
}

/**
 * Env fallback ONLY when the admin has not yet stored DB credentials for a built-in provider.
 * Strictly server-side.
 */
function resolveEnvFallbackCredentials(slug: string): Record<string, string> {
  const nonPlaceholder = (v?: string): string => {
    const clean = (v ?? '').trim();
    if (!clean || /your-|placeholder|example\.com/i.test(clean)) return '';
    return clean;
  };
  if (slug === 'steadfast') {
    const api_key = nonPlaceholder(process.env.STEADFAST_API_KEY);
    const secret_key = nonPlaceholder(process.env.STEADFAST_SECRET_KEY);
    return { ...(api_key ? { api_key } : {}), ...(secret_key ? { secret_key } : {}) };
  }
  if (slug === 'pathao') {
    const client_id = nonPlaceholder(process.env.PATHAO_CLIENT_ID);
    const client_secret = nonPlaceholder(process.env.PATHAO_CLIENT_SECRET);
    const username = nonPlaceholder(process.env.PATHAO_USERNAME);
    const password = nonPlaceholder(process.env.PATHAO_PASSWORD);
    return {
      ...(client_id ? { client_id } : {}),
      ...(client_secret ? { client_secret } : {}),
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
    };
  }
  if (slug === 'redx') {
    const access_token = nonPlaceholder(process.env.REDX_ACCESS_TOKEN);
    return access_token ? { access_token } : {};
  }
  return {};
}

function resolveEnvFallbackWebhookSecret(slug: string): string | null {
  const map: Record<string, string | undefined> = {
    steadfast: process.env.STEADFAST_WEBHOOK_SECRET,
    pathao: process.env.PATHAO_WEBHOOK_SECRET,
    redx: process.env.REDX_WEBHOOK_SECRET,
  };
  const val = (map[slug] ?? '').trim();
  if (!val || /your-|placeholder/i.test(val)) return null;
  return val;
}

function decryptProviderCredentials(provider: CourierProviderInternalRecord): Record<string, string> {
  const envFallback = resolveEnvFallbackCredentials(provider.slug);
  if (!provider.encryptedCredentials) return envFallback;
  try {
    const decoded = decryptCourierJson<Record<string, unknown>>(provider.encryptedCredentials) ?? {};
    const out: Record<string, string> = { ...envFallback };
    for (const [k, v] of Object.entries(decoded)) {
      if (v !== null && v !== undefined && String(v).trim()) {
        out[k] = String(v).trim();
      }
    }
    return out;
  } catch {
    return envFallback;
  }
}

function decryptProviderTokens(provider: CourierProviderInternalRecord): Record<string, string> {
  if (!provider.encryptedTokens) return {};
  try {
    const decoded = decryptCourierJson<Record<string, unknown>>(provider.encryptedTokens) ?? {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(decoded)) {
      if (v !== null && v !== undefined) out[k] = String(v);
    }
    return out;
  } catch {
    return {};
  }
}

function decryptProviderWebhookSecret(provider: CourierProviderInternalRecord): string | null {
  if (provider.webhookSecretEncrypted) {
    try {
      const decrypted = decryptCourierSecret(provider.webhookSecretEncrypted).trim();
      if (decrypted) return decrypted;
    } catch {
      return null;
    }
  }
  return resolveEnvFallbackWebhookSecret(provider.slug);
}

/**
 * Public serializer: guarantees ZERO decrypted credentials, tokens, or webhook secrets ever reach the client.
 */
export function toCourierProviderPublicDTO(
  provider: CourierProviderInternalRecord
): CourierProviderPublicDTO {
  const envCreds = resolveEnvFallbackCredentials(provider.slug);
  const envCredsPreview = buildMaskedCredentialsPreview(envCreds);
  const mergedMaskedPreview = {
    ...envCredsPreview,
    ...provider.credentialsMaskedPreview,
  };
  const hasCredentials =
    provider.mode === 'manual'
      ? true
      : Boolean(provider.encryptedCredentials) || Object.keys(envCreds).length > 0;
  const envWebhook = resolveEnvFallbackWebhookSecret(provider.slug);
  const hasWebhookSecret = Boolean(provider.webhookSecretEncrypted) || Boolean(envWebhook);
  const webhookSecretMasked =
    provider.webhookSecretMasked || (envWebhook ? maskSecretPreview(envWebhook) : null);

  return {
    id: provider.id,
    slug: provider.slug,
    name: provider.name,
    nameBn: provider.nameBn,
    mode: provider.mode,
    adapterType: provider.adapterType,
    environment: provider.environment,
    isActive: provider.isActive,
    isDefault: provider.isDefault,
    isSystem: provider.isSystem,
    hasCredentials,
    credentialsMaskedPreview: mergedMaskedPreview,
    hasWebhookSecret,
    webhookSecretMasked,
    webhookPath: `/api/webhooks/courier/${provider.slug}`,
    defaultCodFeePercent: provider.defaultCodFeePercent,
    defaultDeliveryChargePoisha: provider.defaultDeliveryChargePoisha,
    trackingUrlTemplate: provider.trackingUrlTemplate,
    csvExportFormat: provider.csvExportFormat,
    settings: { ...provider.settings },
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  };
}

export function listCourierProvidersPublic(): CourierProviderPublicDTO[] {
  return readProvidersInternal().map(toCourierProviderPublicDTO);
}

export function getCourierProviderBySlugInternal(slug: string): CourierProviderInternalRecord | null {
  const normalized = slug.trim().toLowerCase();
  return readProvidersInternal().find((p) => p.slug === normalized) ?? null;
}

export function getDefaultCourierProviderInternal(): CourierProviderInternalRecord {
  const providers = readProvidersInternal();
  return (
    providers.find((p) => p.isDefault && p.isActive) ??
    providers.find((p) => p.isDefault) ??
    providers[0]!
  );
}

export function resolveTrackingUrlFromTemplate(
  template: string | null | undefined,
  trackingCode?: string | null,
  consignmentId?: string | null
): string | null {
  if (!template) return null;
  const code = (trackingCode || consignmentId || '').trim();
  const cid = (consignmentId || trackingCode || '').trim();
  if (!code && !cid) return null;
  const candidate = template
    .replace(/\{tracking_code\}/g, encodeURIComponent(code))
    .replace(/\{tracking\}/g, encodeURIComponent(code))
    .replace(/\{consignment_id\}/g, encodeURIComponent(cid));
  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function validateTrackingUrlTemplate(template: string | null | undefined): string | null {
  if (template === undefined || template === null) return null;
  const trimmed = template.trim();
  if (!trimmed) return null;
  if (trimmed.length > 300) {
    throw new Error('ট্র্যাকিং URL টেমপ্লেট সর্বোচ্চ ৩০০ অক্ষরের হতে হবে।');
  }
  const probe = trimmed
    .replace(/\{tracking_code\}/g, 'SAMPLE123')
    .replace(/\{tracking\}/g, 'SAMPLE123')
    .replace(/\{consignment_id\}/g, 'SAMPLE123');
  try {
    const parsed = new URL(probe);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) {
      throw new Error('INVALID_URL');
    }
  } catch {
    throw new Error('ট্র্যাকিং URL টেমপ্লেট অবশ্যই বৈধ https:// বা http:// URL হতে হবে।');
  }
  return trimmed;
}

export interface UpsertCourierProviderInput {
  slug: string;
  name?: string;
  nameBn?: string;
  mode?: CourierHubMode;
  adapterType?: CourierHubAdapterType;
  environment?: CourierEnvironment;
  isActive?: boolean;
  isDefault?: boolean;
  credentials?: Record<string, string | undefined>;
  clearCredentials?: boolean;
  webhookSecret?: string;
  defaultCodFeePercent?: number;
  defaultDeliveryChargePoisha?: number;
  trackingUrlTemplate?: string | null;
  csvExportFormat?: string;
  settings?: Partial<CourierProviderSettingsDTO>;
}

export async function upsertCourierProvider(
  ctx: ActorSecurityContext,
  input: UpsertCourierProviderInput
): Promise<{
  success: boolean;
  errorBn?: string;
  errorEn?: string;
  provider?: CourierProviderPublicDTO;
  providers: CourierProviderPublicDTO[];
}> {
  if (ctx.roleSlug !== 'super_admin' || !isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন কুরিয়ার হাব কনফিগারেশন পরিবর্তন করতে পারবেন।',
      errorEn: 'Only Super Admin can configure courier providers.',
      providers: listCourierProvidersPublic(),
    };
  }

  const slug = input.slug.trim().toLowerCase().replace(/\s+/g, '_');
  if (!SLUG_REGEX.test(slug)) {
    return {
      success: false,
      errorBn: 'কুরিয়ার slug ইংরেজি ছোট অক্ষর, সংখ্যা, - বা _ দিয়ে ২–৪৯ অক্ষরের হতে হবে।',
      errorEn: 'Courier slug must be 2–49 lowercase alphanumeric characters (- or _ allowed).',
      providers: listCourierProvidersPublic(),
    };
  }

  let validatedTemplate: string | null | undefined = undefined;
  if (input.trackingUrlTemplate !== undefined) {
    try {
      validatedTemplate = validateTrackingUrlTemplate(input.trackingUrlTemplate);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid tracking URL template';
      return { success: false, errorBn: msg, errorEn: msg, providers: listCourierProvidersPublic() };
    }
  }

  const providers = readProvidersInternal();
  const existingIdx = providers.findIndex((p) => p.slug === slug);
  const existing = existingIdx >= 0 ? providers[existingIdx]! : null;
  const now = new Date().toISOString();

  const adapterType: CourierHubAdapterType = input.adapterType ?? existing?.adapterType ?? 'manual';
  if (!VALID_ADAPTER_TYPES.has(adapterType)) {
    return {
      success: false,
      errorBn: 'অবৈধ কুরিয়ার অ্যাডাপ্টার টাইপ।',
      errorEn: 'Invalid courier adapter type.',
      providers: listCourierProvidersPublic(),
    };
  }
  const mode: CourierHubMode = input.mode ?? existing?.mode ?? (adapterType === 'manual' ? 'manual' : 'api');
  const environment: CourierEnvironment = input.environment ?? existing?.environment ?? (mode === 'manual' ? 'production' : 'sandbox');

  const name = (input.name ?? existing?.name ?? '').trim();
  const nameBn = (input.nameBn ?? existing?.nameBn ?? name).trim();
  if (!name || name.length > 80) {
    return {
      success: false,
      errorBn: 'কুরিয়ারের নাম ১–৮০ অক্ষরের মধ্যে হতে হবে।',
      errorEn: 'Courier name must be between 1 and 80 characters.',
      providers: listCourierProvidersPublic(),
    };
  }

  const codFee = input.defaultCodFeePercent ?? existing?.defaultCodFeePercent ?? (mode === 'manual' ? 0 : 1);
  if (!Number.isFinite(codFee) || codFee < 0 || codFee > 100) {
    return {
      success: false,
      errorBn: 'COD ফি ০% থেকে ১০০%-এর মধ্যে হতে হবে।',
      errorEn: 'COD fee percent must be between 0 and 100.',
      providers: listCourierProvidersPublic(),
    };
  }

  const deliveryPoisha =
    input.defaultDeliveryChargePoisha ?? existing?.defaultDeliveryChargePoisha ?? 7000;
  if (!Number.isSafeInteger(deliveryPoisha) || deliveryPoisha < 0) {
    return {
      success: false,
      errorBn: 'ডেলিভারি চার্জ বৈধ অঋণাত্মক সংখ্যা (পয়সা) হতে হবে।',
      errorEn: 'Default delivery charge must be a non-negative integer in poisha.',
      providers: listCourierProvidersPublic(),
    };
  }

  // Handle AES-256-GCM credentials merge/update
  let encryptedCredentials = existing?.encryptedCredentials ?? null;
  let credentialsMaskedPreview = { ...(existing?.credentialsMaskedPreview ?? {}) };
  let encryptedTokens = existing?.encryptedTokens ?? null;

  if (input.clearCredentials) {
    encryptedCredentials = null;
    credentialsMaskedPreview = {};
    encryptedTokens = null;
  } else if (input.credentials && Object.keys(input.credentials).length > 0) {
    const incomingNonEmpty: Record<string, string> = {};
    for (const [k, v] of Object.entries(input.credentials)) {
      if (typeof v === 'string' && v.trim()) {
        incomingNonEmpty[k.trim()] = v.trim();
      }
    }
    if (Object.keys(incomingNonEmpty).length > 0) {
      if (!hasValidCourierEncryptionKey()) {
        return {
          success: false,
          errorBn:
            'সার্ভারে COURIER_ENCRYPTION_KEY (অথবা CREDENTIALS_ENCRYPTION_KEY, ন্যূনতম ৩২ অক্ষর) সেট করা নেই। এনভায়রনমেন্ট ভ্যারিয়েবল সেট করে আবার চেষ্টা করুন।',
          errorEn:
            'Server COURIER_ENCRYPTION_KEY (or CREDENTIALS_ENCRYPTION_KEY, min 32 chars) is not configured.',
          providers: listCourierProvidersPublic(),
        };
      }
      let priorPlain: Record<string, string> = {};
      if (existing?.encryptedCredentials) {
        try {
          priorPlain = decryptCourierJson<Record<string, string>>(existing.encryptedCredentials) ?? {};
        } catch {
          priorPlain = {};
        }
      }
      const merged = { ...priorPlain, ...incomingNonEmpty };
      encryptedCredentials = encryptCourierJson(merged);
      credentialsMaskedPreview = buildMaskedCredentialsPreview(merged);
      // If Pathao API/refresh token changed, reset stale cached OAuth tokens so fresh ones are used
      if (adapterType === 'pathao' && (incomingNonEmpty.api_token || incomingNonEmpty.refresh_token || incomingNonEmpty.client_secret)) {
        encryptedTokens = null;
      }
    }
  }

  // Handle webhook secret update
  let webhookSecretEncrypted = existing?.webhookSecretEncrypted ?? null;
  let webhookSecretMasked = existing?.webhookSecretMasked ?? null;
  if (typeof input.webhookSecret === 'string' && input.webhookSecret.trim().length > 0) {
    const cleanSecret = input.webhookSecret.trim();
    if (cleanSecret.length < 8) {
      return {
        success: false,
        errorBn: 'ওয়েবহুক সিক্রেট কমপক্ষে ৮ অক্ষরের হতে হবে।',
        errorEn: 'Webhook secret must be at least 8 characters.',
        providers: listCourierProvidersPublic(),
      };
    }
    if (!hasValidCourierEncryptionKey()) {
      return {
        success: false,
        errorBn: 'সার্ভারে COURIER_ENCRYPTION_KEY (অথবা CREDENTIALS_ENCRYPTION_KEY, ন্যূনতম ৩২ অক্ষর) সেট করা নেই।',
        errorEn: 'Server COURIER_ENCRYPTION_KEY (or CREDENTIALS_ENCRYPTION_KEY, min 32 chars) is not configured.',
        providers: listCourierProvidersPublic(),
      };
    }
    webhookSecretEncrypted = encryptCourierSecret(cleanSecret);
    webhookSecretMasked = maskSecretPreview(cleanSecret);
  }

  const nextSettings: CourierProviderSettingsDTO = {
    autoBookOnOutForDelivery:
      input.settings?.autoBookOnOutForDelivery ??
      existing?.settings.autoBookOnOutForDelivery ??
      (mode === 'api'),
    ...(existing?.settings ?? {}),
    ...(input.settings ?? {}),
  };
  if (mode === 'manual') {
    nextSettings.autoBookOnOutForDelivery = false;
  }

  const isDefault = input.isDefault ?? existing?.isDefault ?? false;
  if (isDefault) {
    for (const p of providers) {
      p.isDefault = false;
    }
  }

  const record: CourierProviderInternalRecord = {
    id: existing?.id ?? `prov_${slug}_${crypto.randomBytes(3).toString('hex')}`,
    slug,
    name,
    nameBn,
    mode,
    adapterType,
    environment,
    isActive: input.isActive ?? existing?.isActive ?? true,
    isDefault,
    isSystem: existing?.isSystem ?? false,
    encryptedCredentials,
    credentialsMaskedPreview,
    encryptedTokens,
    webhookSecretEncrypted,
    webhookSecretMasked,
    defaultCodFeePercent: Number(codFee.toFixed(2)),
    defaultDeliveryChargePoisha: deliveryPoisha,
    trackingUrlTemplate:
      validatedTemplate !== undefined ? validatedTemplate : existing?.trackingUrlTemplate ?? null,
    csvExportFormat: (input.csvExportFormat ?? existing?.csvExportFormat ?? 'generic').trim() || 'generic',
    settings: nextSettings,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    providers[existingIdx] = record;
  } else {
    providers.push(record);
  }

  // Ensure at least one default provider remains if none is marked
  if (!providers.some((p) => p.isDefault) && providers.length > 0) {
    providers[0]!.isDefault = true;
  }

  writeProvidersInternal(providers);
  await mirrorProviderToSupabaseIfConfigured(record);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: existing ? 'COURIER_PROVIDER_UPDATED' : 'COURIER_PROVIDER_CREATED',
    targetType: 'settings',
    targetId: record.slug,
    summaryBn: existing
      ? `কুরিয়ার প্রোভাইডার ${record.name} (${record.slug}) আপডেট করা হয়েছে (${record.mode}/${record.environment}, সক্রিয়: ${record.isActive ? 'হ্যাঁ' : 'না'})।`
      : `নতুন ${record.mode === 'manual' ? 'ম্যানুয়াল/ব্রাঞ্চ' : 'API'} কুরিয়ার ${record.name} (${record.slug}) যুক্ত করা হয়েছে।`,
    metadata: {
      slug: record.slug,
      mode: record.mode,
      adapterType: record.adapterType,
      environment: record.environment,
      isActive: record.isActive,
      isDefault: record.isDefault,
      hasCredentials: Boolean(record.encryptedCredentials),
    },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    provider: toCourierProviderPublicDTO(record),
    providers: providers.map(toCourierProviderPublicDTO),
  };
}

export async function rotateCourierWebhookSecret(
  ctx: ActorSecurityContext,
  slug: string
): Promise<{
  success: boolean;
  errorBn?: string;
  errorEn?: string;
  rotatedSecretOnce?: string;
  provider?: CourierProviderPublicDTO;
  providers: CourierProviderPublicDTO[];
}> {
  if (ctx.roleSlug !== 'super_admin' || !isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      errorBn: 'শুধুমাত্র সুপার অ্যাডমিন ওয়েবহুক সিক্রেট রোটেট করতে পারবেন।',
      errorEn: 'Only Super Admin can rotate webhook secrets.',
      providers: listCourierProvidersPublic(),
    };
  }
  if (!hasValidCourierEncryptionKey()) {
    return {
      success: false,
      errorBn: 'সার্ভারে COURIER_ENCRYPTION_KEY (অথবা CREDENTIALS_ENCRYPTION_KEY, ন্যূনতম ৩২ অক্ষর) সেট করা নেই।',
      errorEn: 'Server COURIER_ENCRYPTION_KEY (or CREDENTIALS_ENCRYPTION_KEY, min 32 chars) is not configured.',
      providers: listCourierProvidersPublic(),
    };
  }
  const providers = readProvidersInternal();
  const target = providers.find((p) => p.slug === slug.trim().toLowerCase());
  if (!target) {
    return {
      success: false,
      errorBn: 'কুরিয়ার প্রোভাইডার পাওয়া যায়নি।',
      errorEn: 'Courier provider not found.',
      providers: providers.map(toCourierProviderPublicDTO),
    };
  }

  const newSecret = generateCourierWebhookSecret();
  target.webhookSecretEncrypted = encryptCourierSecret(newSecret);
  target.webhookSecretMasked = maskSecretPreview(newSecret);
  target.updatedAt = new Date().toISOString();

  writeProvidersInternal(providers);
  await mirrorProviderToSupabaseIfConfigured(target);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'COURIER_WEBHOOK_SECRET_ROTATED',
    targetType: 'settings',
    targetId: target.slug,
    summaryBn: `${target.name} (${target.slug}) কুরিয়ারের ওয়েবহুক সিক্রেট নতুন করে জেনারেট/রোটেট করা হয়েছে।`,
    metadata: { slug: target.slug, masked: target.webhookSecretMasked },
  });
  writeAdminStore(adminStore);

  return {
    success: true,
    rotatedSecretOnce: newSecret,
    provider: toCourierProviderPublicDTO(target),
    providers: providers.map(toCourierProviderPublicDTO),
  };
}

function buildAdapterCallContext(
  provider: CourierProviderInternalRecord,
  fetchFn?: FetchLike
): AdapterCallContext {
  return {
    slug: provider.slug,
    name: provider.name,
    adapterType: provider.adapterType,
    environment: provider.environment,
    credentials: decryptProviderCredentials(provider),
    tokens: decryptProviderTokens(provider),
    settings: { ...provider.settings },
    trackingUrlTemplate: provider.trackingUrlTemplate,
    fetchFn,
    onTokensUpdated: (nextTokens) => {
      if (!hasValidCourierEncryptionKey()) return;
      const providers = readProvidersInternal();
      const target = providers.find((p) => p.slug === provider.slug);
      if (!target) return;
      target.encryptedTokens = encryptCourierJson(nextTokens);
      target.updatedAt = new Date().toISOString();
      writeProvidersInternal(providers);
      void mirrorProviderToSupabaseIfConfigured(target);
    },
  };
}

export async function testCourierProviderConnection(
  ctx: ActorSecurityContext,
  slug: string,
  fetchFn?: FetchLike
): Promise<{
  success: boolean;
  messageBn: string;
  messageEn: string;
  stores?: Array<{ id: string; name: string; address?: string }>;
  locationsCount?: number;
  balanceTaka?: number;
  provider?: CourierProviderPublicDTO;
  providers: CourierProviderPublicDTO[];
}> {
  if (ctx.roleSlug !== 'super_admin' || !isFirstLoginGateCleared(ctx)) {
    return {
      success: false,
      messageBn: 'শুধুমাত্র সুপার অ্যাডমিন কুরিয়ার কানেকশন টেস্ট করতে পারবেন।',
      messageEn: 'Only Super Admin can test courier connections.',
      providers: listCourierProvidersPublic(),
    };
  }
  const providers = readProvidersInternal();
  const target = providers.find((p) => p.slug === slug.trim().toLowerCase());
  if (!target) {
    return {
      success: false,
      messageBn: 'কুরিয়ার প্রোভাইডার পাওয়া যায়নি।',
      messageEn: 'Courier provider not found.',
      providers: providers.map(toCourierProviderPublicDTO),
    };
  }

  const adapter = getMultiCourierAdapter(target.adapterType);
  const callCtx = buildAdapterCallContext(target, fetchFn);
  const result = await adapter.testConnection(callCtx);

  const now = new Date().toISOString();
  target.settings = {
    ...target.settings,
    ...(result.stores ? { cachedStores: result.stores } : {}),
    ...(result.stores && result.stores.length > 0 && !target.settings.defaultStoreId
      ? { defaultStoreId: result.stores[0]!.id }
      : {}),
    ...(typeof result.locationsCount === 'number' ? { cachedLocationsCount: result.locationsCount } : {}),
    lastConnectionTestAt: now,
    lastConnectionStatus: result.success ? 'ok' : 'error',
    lastConnectionMessage: result.messageEn,
  };
  target.updatedAt = now;
  writeProvidersInternal(providers);
  await mirrorProviderToSupabaseIfConfigured(target);

  const adminStore = readAdminStore();
  appendImmutableAuditLog(adminStore, {
    actorUserId: ctx.userId,
    actorUsername: ctx.username,
    actorRole: ctx.roleSlug,
    actionCode: 'COURIER_CONNECTION_TESTED',
    targetType: 'settings',
    targetId: target.slug,
    summaryBn: `${target.name} কানেকশন টেস্ট ${result.success ? 'সফল' : 'ব্যর্থ'}: ${result.messageBn}`,
    metadata: {
      slug: target.slug,
      success: result.success,
      storesCount: result.stores?.length ?? 0,
      locationsCount: result.locationsCount ?? 0,
    },
  });
  writeAdminStore(adminStore);

  return {
    success: result.success,
    messageBn: result.messageBn,
    messageEn: result.messageEn,
    stores: result.stores,
    locationsCount: result.locationsCount,
    balanceTaka: result.balanceTaka,
    provider: toCourierProviderPublicDTO(target),
    providers: providers.map(toCourierProviderPublicDTO),
  };
}

// ============================================================================
// AUTO-BOOKING ENGINE (WITH STRICT DUPLICATE GUARD & ATOMIC ERROR SAFETY)
// ============================================================================

export interface AutoBookOrderResult {
  success: boolean;
  alreadyBooked?: boolean;
  manualMode?: boolean;
  orderNo: string;
  courierSlug: string;
  consignmentId?: string | null;
  trackingCode?: string | null;
  trackingUrl?: string | null;
  messageBn: string;
  messageEn: string;
  errorBn?: string;
  errorEn?: string;
}

export async function autoBookOrderWithCourier(
  ctx: ActorSecurityContext,
  orderNo: string,
  options?: {
    courierSlug?: string;
    advanceToOutForDelivery?: boolean;
    fetchFn?: FetchLike;
  }
): Promise<AutoBookOrderResult> {
  if (ctx.roleSlug === 'vendor' || !hasModulePermission(ctx, 'orders', 'update')) {
    return {
      success: false,
      orderNo,
      courierSlug: options?.courierSlug || '',
      messageBn: 'কুরিয়ার বুকিং করার অনুমতি নেই।',
      messageEn: 'Not permitted to book courier shipments.',
      errorBn: 'কুরিয়ার বুকিং করার অনুমতি নেই।',
      errorEn: 'Not permitted to book courier shipments.',
    };
  }

  const normalizedOrderNo = orderNo.trim().toUpperCase();
  if (inFlightBookings.has(normalizedOrderNo)) {
    return {
      success: false,
      orderNo: normalizedOrderNo,
      courierSlug: options?.courierSlug || '',
      messageBn: 'এই অর্ডারের বুকিং ইতোমধ্যে চলছে, কয়েক সেকেন্ড পর চেষ্টা করুন।',
      messageEn: 'A courier booking is already in progress for this order.',
      errorBn: 'এই অর্ডারের বুকিং ইতোমধ্যে চলছে।',
      errorEn: 'Booking already in progress.',
    };
  }

  inFlightBookings.add(normalizedOrderNo);
  try {
    const erpState = readErpState();
    const ord = erpState.orders.find((o) => o.orderNo.toUpperCase() === normalizedOrderNo);
    if (!ord) {
      return {
        success: false,
        orderNo: normalizedOrderNo,
        courierSlug: options?.courierSlug || '',
        messageBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।',
        messageEn: 'Order not found.',
        errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।',
        errorEn: 'Order not found.',
      };
    }

    const requestedSlug = (
      options?.courierSlug ||
      ord.courierSlug ||
      (ord.courierProvider && ord.courierProvider !== 'manual' ? ord.courierProvider : '') ||
      getDefaultCourierProviderInternal().slug
    )
      .trim()
      .toLowerCase();

    const provider =
      getCourierProviderBySlugInternal(requestedSlug) ?? getDefaultCourierProviderInternal();

    // STRICT IDEMPOTENCY GUARD: Block duplicate booking if consignment_id OR tracking_code already exists
    if (ord.consignmentId?.trim() || ord.trackingCode?.trim()) {
      return {
        success: true,
        alreadyBooked: true,
        orderNo: ord.orderNo,
        courierSlug: ord.courierSlug || provider.slug,
        consignmentId: ord.consignmentId,
        trackingCode: ord.trackingCode,
        trackingUrl:
          ord.customTrackingUrl ||
          resolveTrackingUrlFromTemplate(provider.trackingUrlTemplate, ord.trackingCode, ord.consignmentId),
        messageBn: `ডুপ্লিকেট বুকিং প্রতিরোধ করা হয়েছে: অর্ডার ${ord.orderNo}-এ ইতোমধ্যে কনসাইনমেন্ট/ট্র্যাকিং (${ord.consignmentId || ord.trackingCode}) সংযুক্ত আছে।`,
        messageEn: `Duplicate booking prevented: order ${ord.orderNo} already has consignment/tracking (${ord.consignmentId || ord.trackingCode}).`,
      };
    }

    // MANUAL / BRANCH COURIERS: Never force an outbound API call
    if (provider.mode === 'manual' || provider.adapterType === 'manual') {
      ord.courierSlug = provider.slug;
      ord.courierProvider = provider.slug === 'bd_post' ? 'bd_post' : 'manual';
      if (provider.slug !== 'bd_post') {
        ord.customCourierName = provider.name;
      }
      ord.courierBookingStatus = 'manual';
      ord.courierBookingError = null;
      writeErpState(erpState);
      return {
        success: true,
        manualMode: true,
        orderNo: ord.orderNo,
        courierSlug: provider.slug,
        messageBn: `${provider.nameBn} ম্যানুয়াল/ব্রাঞ্চ কুরিয়ার — কোনো API কল করা হয়নি; ম্যানুয়াল CN/ট্র্যাকিং কোড লিখুন।`,
        messageEn: `${provider.name} is a Manual/Branch courier — no API call made; enter manual CN/Tracking Code.`,
      };
    }

    if (!provider.isActive) {
      const errEn = `${provider.name} is currently disabled in Courier Hub.`;
      const errBn = `${provider.nameBn} বর্তমানে Courier Hub-এ নিষ্ক্রিয় (Inactive) রয়েছে।`;
      return {
        success: false,
        orderNo: ord.orderNo,
        courierSlug: provider.slug,
        messageBn: errBn,
        messageEn: errEn,
        errorBn: errBn,
        errorEn: errEn,
      };
    }

    const orderLines = erpState.orderLines.filter((l) => l.orderId === ord.id);
    const totalQty = orderLines.reduce((sum, l) => sum + Math.max(1, l.quantity), 0) || 1;
    const totalWeightGrams =
      ord.totalWeightGrams ||
      orderLines.reduce((sum, l) => sum + Math.max(100, l.weightGrams || 500) * Math.max(1, l.quantity), 0) ||
      500;
    const itemDesc =
      ord.itemDescSummary ||
      orderLines.map((l) => `${l.productNameBn} x${l.quantity}`).join(', ') ||
      `Order ${ord.orderNo}`;

    const adapter = getMultiCourierAdapter(provider.adapterType);
    const callCtx = buildAdapterCallContext(provider, options?.fetchFn);

    const bookResult = await adapter.bookParcel(callCtx, {
      orderNo: ord.orderNo,
      recipientName: ord.customerName,
      recipientPhone: ord.recipientPhone || ord.customerPhone,
      recipientAddress: [ord.streetAddress, ord.landmark, ord.upazilaNameBn, ord.districtNameBn]
        .filter(Boolean)
        .join(', '),
      recipientCity: ord.recipientCity || ord.districtNameEn || ord.districtNameBn,
      recipientZone: ord.recipientZone || ord.upazilaNameEn || ord.upazilaNameBn,
      recipientArea: ord.recipientArea || ord.upazilaNameEn || ord.upazilaNameBn,
      districtName: ord.districtNameEn || ord.districtNameBn,
      upazilaName: ord.upazilaNameEn || ord.upazilaNameBn,
      codAmountTaka: Math.max(0, Math.round(ord.codCollectablePoisha / 100)),
      weightGrams: totalWeightGrams,
      itemQuantity: totalQty,
      itemDescription: itemDesc,
      specialInstruction: ord.specialInstruction || ord.customerNote || '',
      isPaidPrepaid: ord.codCollectablePoisha <= 0,
      storeId: provider.settings.defaultStoreId || undefined,
    });

    const nowIso = new Date().toISOString();
    const adminStore = readAdminStore();

    if (!bookResult.success || !bookResult.consignmentId) {
      // ATOMIC ERROR SAFETY: NEVER change order status on API booking failure!
      const errEn = sanitizeProviderError(
        bookResult.error || `${provider.name} booking failed`,
        Object.values(callCtx.credentials)
      );
      const errBn = bookResult.errorBn || `${provider.nameBn} বুকিং ব্যর্থ: ${errEn}`;

      ord.courierSlug = provider.slug;
      ord.courierBookingStatus = 'failed';
      ord.courierBookingError = errEn;
      ord.courierRawResponseSummary = bookResult.rawResponse
        ? JSON.stringify(bookResult.rawResponse).slice(0, 600)
        : null;
      ord.updatedAt = nowIso;
      writeErpState(erpState);

      appendImmutableAuditLog(adminStore, {
        actorUserId: ctx.userId,
        actorUsername: ctx.username,
        actorRole: ctx.roleSlug,
        actionCode: 'COURIER_AUTO_BOOKING_FAILED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডারে ${provider.nameBn} অটো-বুকিং ব্যর্থ হয়েছে (স্ট্যাটাস অপরিবর্তিত): ${errEn}`,
        metadata: {
          courierSlug: provider.slug,
          environment: provider.environment,
          httpStatus: bookResult.httpStatus ?? null,
          error: errEn,
        },
      });
      writeAdminStore(adminStore);

      return {
        success: false,
        orderNo: ord.orderNo,
        courierSlug: provider.slug,
        messageBn: errBn,
        messageEn: errEn,
        errorBn: errBn,
        errorEn: errEn,
      };
    }

    // Check cross-order duplicate consignment/tracking safety
    const nextTracking = (bookResult.trackingCode || bookResult.consignmentId).trim();
    const nextConsignment = bookResult.consignmentId.trim();
    const dupConflict = findDuplicateCourierIdentifier(erpState, {
      trackingCode: nextTracking,
      consignmentId: nextConsignment,
      excludeOrderNo: ord.orderNo,
    });
    if (dupConflict) {
      const errEn = `Provider returned duplicate ${dupConflict.field} (${dupConflict.value}) already attached to ${dupConflict.conflictRef}.`;
      ord.courierBookingStatus = 'failed';
      ord.courierBookingError = errEn;
      writeErpState(erpState);
      return {
        success: false,
        orderNo: ord.orderNo,
        courierSlug: provider.slug,
        messageBn: `ডুপ্লিকেট কনসাইনমেন্ট আইডি (${dupConflict.value}) ধরা পড়েছে — অর্ডার স্ট্যাটাস পরিবর্তন করা হয়নি।`,
        messageEn: errEn,
        errorBn: errEn,
        errorEn: errEn,
      };
    }

    // Persist booking metadata cleanly
    ord.courierSlug = provider.slug;
    ord.courierProvider = KNOWN_ENUM_PROVIDERS.has(provider.slug as CourierProvider)
      ? (provider.slug as CourierProvider)
      : 'manual';
    ord.customCourierName = ord.courierProvider === 'manual' ? provider.name : null;
    ord.consignmentId = nextConsignment;
    ord.trackingCode = nextTracking;
    ord.customTrackingUrl =
      bookResult.trackingUrl ||
      resolveTrackingUrlFromTemplate(provider.trackingUrlTemplate, nextTracking, nextConsignment) ||
      null;
    ord.courierBookingStatus = 'booked';
    ord.courierStatus = bookResult.canonicalStatus ?? 'booked';
    ord.courierBookedAt = nowIso;
    ord.courierLastSyncedAt = nowIso;
    ord.courierBookingError = null;
    ord.courierRawResponseSummary = bookResult.rawResponse
      ? JSON.stringify(bookResult.rawResponse).slice(0, 600)
      : null;

    if (options?.advanceToOutForDelivery) {
      const prevStatus = ord.status;
      if (['confirmed', 'packed', 'shipped'].includes(ord.status)) {
        ord.status = 'out_for_delivery';
        ord.courierStatus = 'out_for_delivery';
        const p4b = readPhase4BStore();
        const prevLen = p4b.vendorLedger.length;
        syncLinkedOrderVendorEscrow({
          ctx,
          erpState,
          p4bStore: p4b,
          orderNo: ord.orderNo,
          targetStage: 'dispatched',
          eventIso: nowIso,
          courierProvider: ord.courierProvider,
          trackingCode: nextTracking,
          noteBn: `${provider.nameBn} অটো-বুকিং (${prevStatus} → out_for_delivery)`,
        });
        if (p4b.vendorLedger.length !== prevLen) {
          writePhase4BStore(p4b);
        }
      }
    }

    ord.updatedAt = nowIso;
    writeErpState(erpState);

    appendImmutableAuditLog(adminStore, {
      actorUserId: ctx.userId,
      actorUsername: ctx.username,
      actorRole: ctx.roleSlug,
      actionCode: 'COURIER_AUTO_BOOKED',
      targetType: 'order',
      targetId: ord.orderNo,
      summaryBn: `${ord.orderNo} অর্ডারটি ${provider.nameBn}-এ স্বয়ংক্রিয়ভাবে বুক হয়েছে (CN: ${nextConsignment}, Tracking: ${nextTracking})।`,
      metadata: {
        courierSlug: provider.slug,
        environment: provider.environment,
        consignmentId: nextConsignment,
        trackingCode: nextTracking,
        status: ord.status,
      },
    });
    writeAdminStore(adminStore);

    return {
      success: true,
      orderNo: ord.orderNo,
      courierSlug: provider.slug,
      consignmentId: nextConsignment,
      trackingCode: nextTracking,
      trackingUrl: ord.customTrackingUrl,
      messageBn: `${provider.nameBn}-এ সফলভাবে বুকিং সম্পন্ন (CN: ${nextConsignment})।`,
      messageEn: `Booked successfully with ${provider.name} (CN: ${nextConsignment}).`,
    };
  } finally {
    inFlightBookings.delete(normalizedOrderNo);
  }
}

// ============================================================================
// WEBHOOK LOGS & DYNAMIC WEBHOOK PROCESSOR (/api/webhooks/courier/[slug])
// ============================================================================

function appendWebhookLog(log: CourierWebhookLogDTO): void {
  const store = readPhase5Store();
  const logs = (store as { courierHubWebhookLogs?: CourierWebhookLogDTO[] }).courierHubWebhookLogs ?? [];
  logs.unshift(log);
  if (logs.length > MAX_WEBHOOK_LOGS) {
    logs.length = MAX_WEBHOOK_LOGS;
  }
  (store as { courierHubWebhookLogs?: CourierWebhookLogDTO[] }).courierHubWebhookLogs = logs;
  writePhase5Store(store);
  void mirrorWebhookLogToSupabaseIfConfigured(log);
}

export function listCourierWebhookLogs(
  options?: { providerSlug?: string; limit?: number }
): CourierWebhookLogDTO[] {
  const store = readPhase5Store();
  const logs = (store as { courierHubWebhookLogs?: CourierWebhookLogDTO[] }).courierHubWebhookLogs ?? [];
  const filtered = options?.providerSlug
    ? logs.filter((l) => l.providerSlug === options.providerSlug!.trim().toLowerCase())
    : logs;
  return filtered.slice(0, Math.min(options?.limit ?? 50, MAX_WEBHOOK_LOGS));
}

export interface ProcessDynamicWebhookInput {
  providerSlug: string;
  rawBody: string;
  headers: Record<string, string>;
  queryParams?: Record<string, string>;
}

export interface ProcessDynamicWebhookOutput {
  success: boolean;
  httpStatus: number;
  responseHeaders?: Record<string, string>;
  body: Record<string, unknown>;
}

export async function processDynamicCourierWebhook(
  input: ProcessDynamicWebhookInput
): Promise<ProcessDynamicWebhookOutput> {
  const slug = input.providerSlug.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const safeHeaders = sanitizeWebhookHeaders(input.headers);
  const logId = `whl_${crypto.randomUUID()}`;

  let parsedBody: Record<string, unknown> = {};
  if (input.rawBody.trim()) {
    try {
      const parsed: unknown = JSON.parse(input.rawBody);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        parsedBody = parsed as Record<string, unknown>;
      } else {
        appendWebhookLog({
          id: logId,
          providerSlug: slug,
          eventId: null,
          requestHeaders: safeHeaders,
          rawPayload: { raw: input.rawBody.slice(0, 400) },
          verificationStatus: 'invalid_payload',
          verificationError: 'Webhook body must be a JSON object.',
          matchedOrderNo: null,
          consignmentId: null,
          rawStatus: null,
          normalizedStatus: null,
          processingStatus: 'rejected',
          errorMessage: 'Webhook body must be a JSON object.',
          receivedAt: nowIso,
          processedAt: nowIso,
        });
        return {
          success: false,
          httpStatus: 400,
          body: { success: false, code: 'INVALID_JSON_PAYLOAD' },
        };
      }
    } catch {
      appendWebhookLog({
        id: logId,
        providerSlug: slug,
        eventId: null,
        requestHeaders: safeHeaders,
        rawPayload: { raw: input.rawBody.slice(0, 400) },
        verificationStatus: 'invalid_payload',
        verificationError: 'Malformed JSON body.',
        matchedOrderNo: null,
        consignmentId: null,
        rawStatus: null,
        normalizedStatus: null,
        processingStatus: 'rejected',
        errorMessage: 'Malformed JSON body.',
        receivedAt: nowIso,
        processedAt: nowIso,
      });
      return {
        success: false,
        httpStatus: 400,
        body: { success: false, code: 'MALFORMED_JSON' },
      };
    }
  }

  const provider = getCourierProviderBySlugInternal(slug);
  if (!provider || !provider.isActive || provider.mode !== 'api') {
    const errMsg = !provider
      ? `Unknown courier provider slug: ${slug}`
      : `Courier provider ${slug} is inactive or manual.`;
    appendWebhookLog({
      id: logId,
      providerSlug: slug,
      eventId: null,
      requestHeaders: safeHeaders,
      rawPayload: parsedBody,
      verificationStatus: 'provider_inactive',
      verificationError: errMsg,
      matchedOrderNo: null,
      consignmentId: null,
      rawStatus: null,
      normalizedStatus: null,
      processingStatus: 'rejected',
      errorMessage: errMsg,
      receivedAt: nowIso,
      processedAt: nowIso,
    });
    return {
      success: false,
      httpStatus: !provider ? 404 : 503,
      body: { success: false, code: !provider ? 'UNKNOWN_PROVIDER' : 'PROVIDER_INACTIVE', error: errMsg },
    };
  }

  const webhookSecret = decryptProviderWebhookSecret(provider);
  const adapter = getMultiCourierAdapter(provider.adapterType);
  const parsed: ParsedCourierWebhookResult = adapter.parseWebhook({
    slug: provider.slug,
    adapterType: provider.adapterType,
    rawBody: input.rawBody,
    parsedBody,
    headers: input.headers,
    queryParams: input.queryParams,
    webhookSecret,
  });

  if (parsed.isHandshake && parsed.verified) {
    appendWebhookLog({
      id: logId,
      providerSlug: provider.slug,
      eventId: parsed.eventId ?? `handshake:${nowIso}`,
      requestHeaders: safeHeaders,
      rawPayload: parsedBody,
      verificationStatus: 'handshake',
      verificationError: null,
      matchedOrderNo: null,
      consignmentId: null,
      rawStatus: 'webhook_integration',
      normalizedStatus: null,
      processingStatus: 'handshake_ack',
      errorMessage: null,
      receivedAt: nowIso,
      processedAt: nowIso,
    });
    return {
      success: true,
      httpStatus: parsed.httpStatus,
      responseHeaders: parsed.responseHeaders,
      body: parsed.responseBody ?? { success: true, verified: true },
    };
  }

  if (!parsed.verified) {
    appendWebhookLog({
      id: logId,
      providerSlug: provider.slug,
      eventId: parsed.eventId ?? null,
      requestHeaders: safeHeaders,
      rawPayload: parsedBody,
      verificationStatus: parsed.verificationStatus,
      verificationError: parsed.verificationError ?? 'Signature verification failed',
      matchedOrderNo: parsed.orderNo ?? null,
      consignmentId: parsed.consignmentId ?? null,
      rawStatus: parsed.rawStatus ?? null,
      normalizedStatus: parsed.canonicalStatus ?? null,
      processingStatus: 'rejected',
      errorMessage: parsed.verificationError ?? 'Signature verification failed',
      receivedAt: nowIso,
      processedAt: nowIso,
    });
    return {
      success: false,
      httpStatus: parsed.httpStatus,
      body: {
        success: false,
        code: parsed.verificationStatus.toUpperCase(),
        error: parsed.verificationError ?? 'Webhook verification failed.',
      },
    };
  }

  // Deduplicate exact already-processed eventId
  if (parsed.eventId) {
    const existingLogs = listCourierWebhookLogs({ providerSlug: provider.slug, limit: MAX_WEBHOOK_LOGS });
    const duplicate = existingLogs.find(
      (l) => l.eventId === parsed.eventId && l.processingStatus === 'processed'
    );
    if (duplicate) {
      appendWebhookLog({
        id: logId,
        providerSlug: provider.slug,
        eventId: parsed.eventId,
        requestHeaders: safeHeaders,
        rawPayload: parsedBody,
        verificationStatus: 'verified',
        verificationError: null,
        matchedOrderNo: duplicate.matchedOrderNo,
        consignmentId: duplicate.consignmentId,
        rawStatus: parsed.rawStatus ?? null,
        normalizedStatus: parsed.canonicalStatus ?? null,
        processingStatus: 'duplicate_replay',
        errorMessage: null,
        receivedAt: nowIso,
        processedAt: nowIso,
      });
      return {
        success: true,
        httpStatus: 200,
        body: { success: true, idempotentReplay: true, orderNo: duplicate.matchedOrderNo },
      };
    }
  }

  // Match order by orderNo OR consignmentId / trackingCode
  const erpState = readErpState();
  const normalizedOrderNo = parsed.orderNo?.trim().toUpperCase() || null;
  const normalizedCid = parsed.consignmentId?.trim().toLowerCase() || null;
  const normalizedTrack = parsed.trackingCode?.trim().toLowerCase() || null;

  let ord = normalizedOrderNo
    ? erpState.orders.find((o) => o.orderNo.toUpperCase() === normalizedOrderNo)
    : undefined;
  if (!ord && normalizedCid) {
    ord = erpState.orders.find(
      (o) =>
        o.consignmentId?.trim().toLowerCase() === normalizedCid ||
        o.trackingCode?.trim().toLowerCase() === normalizedCid
    );
  }
  if (!ord && normalizedTrack) {
    ord = erpState.orders.find(
      (o) =>
        o.trackingCode?.trim().toLowerCase() === normalizedTrack ||
        o.consignmentId?.trim().toLowerCase() === normalizedTrack
    );
  }

  if (!ord) {
    const errMsg = `No matching order found for orderNo=${normalizedOrderNo ?? 'none'} consignmentId=${parsed.consignmentId ?? 'none'}`;
    appendWebhookLog({
      id: logId,
      providerSlug: provider.slug,
      eventId: parsed.eventId ?? null,
      requestHeaders: safeHeaders,
      rawPayload: parsedBody,
      verificationStatus: 'verified',
      verificationError: null,
      matchedOrderNo: normalizedOrderNo,
      consignmentId: parsed.consignmentId ?? null,
      rawStatus: parsed.rawStatus ?? null,
      normalizedStatus: parsed.canonicalStatus ?? null,
      processingStatus: 'order_not_found',
      errorMessage: errMsg,
      receivedAt: nowIso,
      processedAt: nowIso,
    });
    return {
      success: false,
      httpStatus: 404,
      body: { success: false, code: 'ORDER_NOT_FOUND', error: errMsg },
    };
  }

  // Guard consignment mismatch if order already has a different consignmentId
  if (
    parsed.consignmentId &&
    ord.consignmentId &&
    ord.consignmentId.trim().toLowerCase() !== parsed.consignmentId.trim().toLowerCase()
  ) {
    const errMsg = `Consignment mismatch on ${ord.orderNo}: expected ${ord.consignmentId}, received ${parsed.consignmentId}`;
    appendWebhookLog({
      id: logId,
      providerSlug: provider.slug,
      eventId: parsed.eventId ?? null,
      requestHeaders: safeHeaders,
      rawPayload: parsedBody,
      verificationStatus: 'verified',
      verificationError: null,
      matchedOrderNo: ord.orderNo,
      consignmentId: parsed.consignmentId,
      rawStatus: parsed.rawStatus ?? null,
      normalizedStatus: parsed.canonicalStatus ?? null,
      processingStatus: 'consignment_mismatch',
      errorMessage: errMsg,
      receivedAt: nowIso,
      processedAt: nowIso,
    });
    return {
      success: false,
      httpStatus: 409,
      body: { success: false, code: 'CONSIGNMENT_MISMATCH', error: errMsg },
    };
  }

  const applied = applyCourierStatusUpdateToOrder({
    erpState,
    ord,
    provider,
    canonicalStatus: parsed.canonicalStatus ?? null,
    rawStatus: parsed.rawStatus ?? null,
    consignmentId: parsed.consignmentId ?? null,
    trackingCode: parsed.trackingCode ?? null,
    note: `Webhook (${provider.name}): ${parsed.rawStatus || 'update'}`,
    eventId: parsed.eventId || logId,
    nowIso,
  });

  appendWebhookLog({
    id: logId,
    providerSlug: provider.slug,
    eventId: parsed.eventId ?? null,
    requestHeaders: safeHeaders,
    rawPayload: parsedBody,
    verificationStatus: 'verified',
    verificationError: null,
    matchedOrderNo: ord.orderNo,
    consignmentId: ord.consignmentId ?? parsed.consignmentId ?? null,
    rawStatus: parsed.rawStatus ?? null,
    normalizedStatus: parsed.canonicalStatus ?? null,
    processingStatus: applied.terminalIgnored ? 'terminal_ignored' : 'processed',
    errorMessage: null,
    receivedAt: nowIso,
    processedAt: nowIso,
  });

  return {
    success: true,
    httpStatus: 200,
    body: {
      success: true,
      orderNo: ord.orderNo,
      previousStatus: applied.previousStatus,
      newStatus: applied.newStatus,
      courierStatus: ord.courierStatus ?? null,
      terminalIgnored: applied.terminalIgnored,
    },
  };
}

function applyCourierStatusUpdateToOrder(params: {
  erpState: ReturnType<typeof readErpState>;
  ord: ReturnType<typeof readErpState>['orders'][number];
  provider: CourierProviderInternalRecord;
  canonicalStatus: CanonicalCourierStatus | null;
  rawStatus: string | null;
  consignmentId?: string | null;
  trackingCode?: string | null;
  note: string;
  eventId: string;
  nowIso: string;
}): { previousStatus: OrderStatus; newStatus: OrderStatus; updated: boolean; terminalIgnored: boolean } {
  const { erpState, ord, provider, canonicalStatus, nowIso } = params;
  const previousStatus = ord.status;

  if (!ord.consignmentId && params.consignmentId) {
    ord.consignmentId = params.consignmentId.trim();
  }
  if (!ord.trackingCode && (params.trackingCode || params.consignmentId)) {
    ord.trackingCode = (params.trackingCode || params.consignmentId)!.trim();
  }
  ord.courierSlug = ord.courierSlug || provider.slug;
  ord.courierLastSyncedAt = nowIso;

  let updated = false;
  let terminalIgnored = false;

  if (canonicalStatus) {
    const targetOrderStatus = mapCanonicalCourierStatusToOrderStatus(canonicalStatus);
    const guard = shouldApplyCourierOrderStatusTransition(ord.status, targetOrderStatus);
    if (guard.apply) {
      ord.courierStatus = canonicalStatus;
      ord.status = targetOrderStatus;
      if (targetOrderStatus === 'delivered' && !ord.deliveredAt) {
        ord.deliveredAt = nowIso;
      }
      if (targetOrderStatus === 'delivered') {
        for (const line of erpState.orderLines) {
          if (line.orderId === ord.id) {
            line.itemStatus = 'delivered';
            line.deliveredAt = line.deliveredAt ?? ord.deliveredAt ?? nowIso;
          }
        }
      } else if (targetOrderStatus === 'returned' || targetOrderStatus === 'cancelled') {
        for (const line of erpState.orderLines) {
          if (line.orderId === ord.id) {
            line.itemStatus = targetOrderStatus;
          }
        }
      }
      ord.updatedAt = nowIso;
      updated = true;

      // Sync linked manual courier parcels & vendor escrow
      const p4b = readPhase4BStore();
      const systemCtx: ActorSecurityContext = {
        userId: 'system-courier-sync',
        username: `courier_${provider.slug}`,
        roleSlug: 'super_admin',
        vendorId: null,
        mustChangePassword: false,
        require2fa: false,
        totpEnrolled: true,
        maxDiscountBp: 0,
        maskCustomerPiiForVendor: false,
      };
      const targetStage =
        targetOrderStatus === 'delivered'
          ? 'delivered'
          : targetOrderStatus === 'returned' || targetOrderStatus === 'cancelled'
          ? 'returned'
          : 'dispatched';
      let parcelMutated = false;
      for (const parcel of p4b.manualCourierParcels ?? []) {
        if (
          !parcel.isStandalone &&
          parcel.orderNo &&
          parcel.orderNo.trim().toUpperCase() === ord.orderNo.trim().toUpperCase()
        ) {
          if (targetOrderStatus === 'delivered' && parcel.status !== 'settled' && parcel.status !== 'delivered') {
            parcel.status = 'delivered';
            parcel.deliveredAt = parcel.deliveredAt ?? ord.deliveredAt ?? nowIso;
            parcel.updatedAt = nowIso;
            parcelMutated = true;
          } else if (targetOrderStatus === 'returned' && parcel.status !== 'returned') {
            parcel.status = 'returned';
            parcel.returnedAt = parcel.returnedAt ?? nowIso;
            parcel.updatedAt = nowIso;
            parcelMutated = true;
          } else if (targetOrderStatus === 'out_for_delivery' && parcel.status === 'dispatched') {
            parcel.status = 'in_transit';
            parcel.updatedAt = nowIso;
            parcelMutated = true;
          }
        }
      }
      const prevLedgerLen = p4b.vendorLedger.length;
      syncLinkedOrderVendorEscrow({
        ctx: systemCtx,
        erpState,
        p4bStore: p4b,
        orderNo: ord.orderNo,
        targetStage,
        eventIso: nowIso,
        courierProvider: ord.courierProvider,
        trackingCode: ord.trackingCode ?? undefined,
        noteBn: params.note,
      });
      if (p4b.vendorLedger.length !== prevLedgerLen || parcelMutated) {
        writePhase4BStore(p4b);
      }

      writeErpState(erpState);

      const adminStore = readAdminStore();
      appendImmutableAuditLog(adminStore, {
        actorUserId: systemCtx.userId,
        actorUsername: systemCtx.username,
        actorRole: systemCtx.roleSlug,
        actionCode: 'COURIER_STATUS_SYNCED',
        targetType: 'order',
        targetId: ord.orderNo,
        summaryBn: `${ord.orderNo} অর্ডার স্ট্যাটাস ${provider.nameBn} থেকে আপডেট হয়েছে (${previousStatus} → ${ord.status}, কুরিয়ার: ${canonicalStatus})।`,
        metadata: {
          providerSlug: provider.slug,
          previousStatus,
          newStatus: ord.status,
          canonicalStatus,
          rawStatus: params.rawStatus,
        },
      });
      writeAdminStore(adminStore);

      queueOrderStatusSmsIfEnabled({
        orderNo: ord.orderNo,
        previousStatus,
        nextStatus: ord.status,
        eventId: `courier-sync-${provider.slug}-${params.eventId}`,
      });
    } else {
      terminalIgnored = Boolean(guard.reason?.startsWith('TERMINAL_STATE_LOCKED'));
      if (!terminalIgnored) {
        ord.courierStatus = canonicalStatus;
      }
      writeErpState(erpState);
    }
  } else {
    writeErpState(erpState);
  }

  return {
    previousStatus,
    newStatus: ord.status,
    updated,
    terminalIgnored,
  };
}

// ============================================================================
// MANUAL & CRON STATUS POLLING SYNC
// ============================================================================

export async function syncCourierOrdersStatus(
  ctx: ActorSecurityContext,
  options?: {
    orderNos?: string[];
    fetchFn?: FetchLike;
  }
): Promise<{
  success: boolean;
  checkedCount: number;
  updatedCount: number;
  failedCount: number;
  messageBn: string;
  messageEn: string;
  syncedOrders: Array<{
    orderNo: string;
    providerSlug: string;
    previousStatus: OrderStatus;
    newStatus: OrderStatus;
    courierStatus: CanonicalCourierStatus | null;
    rawStatus: string | null;
    updated: boolean;
    error?: string;
  }>;
}> {
  if (ctx.roleSlug === 'vendor' || !hasModulePermission(ctx, 'couriers', 'update')) {
    return {
      success: false,
      checkedCount: 0,
      updatedCount: 0,
      failedCount: 0,
      messageBn: 'কুরিয়ার স্ট্যাটাস সিংক করার অনুমতি নেই।',
      messageEn: 'Not permitted to sync courier statuses.',
      syncedOrders: [],
    };
  }

  const erpState = readErpState();
  const providersBySlug = new Map(readProvidersInternal().map((p) => [p.slug, p]));
  const activeStatuses = new Set<OrderStatus>(['packed', 'shipped', 'out_for_delivery', 'partial_delivered']);
  const requestedSet = options?.orderNos?.length
    ? new Set(options.orderNos.map((n) => n.trim().toUpperCase()))
    : null;

  const candidates = erpState.orders.filter((o) => {
    if (requestedSet && !requestedSet.has(o.orderNo.toUpperCase())) return false;
    if (!requestedSet && !activeStatuses.has(o.status)) return false;
    if (!o.consignmentId && !o.trackingCode) return false;
    const slug = (o.courierSlug || o.courierProvider || '').toLowerCase();
    const prov = providersBySlug.get(slug);
    return Boolean(prov && prov.mode === 'api' && prov.isActive);
  });

  const syncedOrders: Array<{
    orderNo: string;
    providerSlug: string;
    previousStatus: OrderStatus;
    newStatus: OrderStatus;
    courierStatus: CanonicalCourierStatus | null;
    rawStatus: string | null;
    updated: boolean;
    error?: string;
  }> = [];

  let updatedCount = 0;
  let failedCount = 0;
  const nowIso = new Date().toISOString();

  for (const ord of candidates) {
    const slug = (ord.courierSlug || ord.courierProvider || '').toLowerCase();
    const provider = providersBySlug.get(slug);
    if (!provider) continue;

    const adapter = getMultiCourierAdapter(provider.adapterType);
    const callCtx = buildAdapterCallContext(provider, options?.fetchFn);
    const res = await adapter.syncStatus(callCtx, {
      orderNo: ord.orderNo,
      consignmentId: ord.consignmentId,
      trackingCode: ord.trackingCode,
    });

    if (!res.success) {
      failedCount += 1;
      syncedOrders.push({
        orderNo: ord.orderNo,
        providerSlug: provider.slug,
        previousStatus: ord.status,
        newStatus: ord.status,
        courierStatus: ord.courierStatus ?? null,
        rawStatus: null,
        updated: false,
        error: res.error || 'Sync failed',
      });
      continue;
    }

    const applied = applyCourierStatusUpdateToOrder({
      erpState,
      ord,
      provider,
      canonicalStatus: res.canonicalStatus ?? null,
      rawStatus: res.rawStatus ?? null,
      note: `Status Poll (${provider.name}): ${res.rawStatus || 'checked'}`,
      eventId: `poll:${ord.orderNo}:${nowIso}`,
      nowIso,
    });

    if (applied.updated) updatedCount += 1;
    syncedOrders.push({
      orderNo: ord.orderNo,
      providerSlug: provider.slug,
      previousStatus: applied.previousStatus,
      newStatus: applied.newStatus,
      courierStatus: ord.courierStatus ?? null,
      rawStatus: res.rawStatus ?? null,
      updated: applied.updated,
    });
  }

  return {
    success: true,
    checkedCount: candidates.length,
    updatedCount,
    failedCount,
    messageBn:
      candidates.length === 0
        ? 'সিংক করার মতো কোনো সক্রিয় API কনসাইনমেন্ট পাওয়া যায়নি।'
        : `${candidates.length}টি অর্ডার যাচাই সম্পন্ন (${updatedCount}টি আপডেট, ${failedCount}টি ব্যর্থ)।`,
    messageEn:
      candidates.length === 0
        ? 'No active API consignments found to sync.'
        : `Checked ${candidates.length} order(s) (${updatedCount} updated, ${failedCount} failed).`,
    syncedOrders,
  };
}
