import { ApiRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import {
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
} from '@/src/lib/security/crypto-session';
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from '@/src/lib/supabase/admin';
import { usesPostgresPersistence } from '@/src/lib/db/runtime-persistence';
import { readPhase4CStore } from '@/src/lib/admin/phase4c-service';
import { listCourierProvidersPublic } from '@/src/lib/courier/courier-registry-service';

export type HealthCheckStatus = 'healthy' | 'unverified' | 'warning' | 'degraded' | 'not_configured';

export interface SystemHealthCheckItem {
  key: string;
  labelBn: string;
  labelEn: string;
  category: 'infrastructure' | 'integrations' | 'automation';
  status: HealthCheckStatus;
  detailBn: string;
  detailEn: string;
  latencyMs?: number | null;
  actionHintBn?: string;
  actionHintEn?: string;
}

export interface SystemHealthResponse {
  success: boolean;
  checkedAt: string;
  runtime: {
    nodeEnv: string;
    isVercel: boolean;
    vercelEnv: string | null;
    vercelRegion: string | null;
    persistenceMode: 'postgres_supabase' | 'local_json_dev';
  };
  summary: {
    healthy: number;
    unverified: number;
    warning: number;
    degraded: number;
    notConfigured: number;
  };
  checks: SystemHealthCheckItem[];
}

function authorizedSuperAdmin(req: ApiRequest) {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(req));
  const actor =
    session && session.purpose !== 'enrollment'
      ? getActorSecurityContext(session.userId)
      : null;
  return session &&
    actor &&
    actor.roleSlug === 'super_admin' &&
    session.roleSlug === actor.roleSlug &&
    canAccessAdminWorkspace(actor)
    ? { actor, session }
    : null;
}

function isNonPlaceholderEnv(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !/your-|placeholder|example\.com/i.test(trimmed);
}

export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authorizedSuperAdmin(req);
  if (!auth) {
    return Response.json(
      {
        success: false,
        code: 'FORBIDDEN',
        errorBn: 'শুধুমাত্র সুপার অ্যাডমিন লাইভ সিস্টেম হেলথ দেখতে পারবেন।',
        errorEn: 'Only super admins can access live system health diagnostics.',
      },
      { status: 403 }
    );
  }

  const checkedAt = new Date().toISOString();
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isVercel = Boolean(process.env.VERCEL);
  const vercelEnv = process.env.VERCEL_ENV || null;
  const vercelRegion = process.env.VERCEL_REGION || null;
  const postgresActive = usesPostgresPersistence();
  const supabaseConfigured = isSupabaseAdminConfigured();
  const p4cStore = readPhase4CStore();

  const checks: SystemHealthCheckItem[] = [];

  // 1. Supabase Postgres & Runtime Persistence Check
  if (supabaseConfigured) {
    const start = Date.now();
    try {
      const client = createSupabaseAdminClient();
      const { data, error } = await client.rpc('erp_read_runtime_state');
      const latencyMs = Date.now() - start;
      if (error) {
        checks.push({
          key: 'supabase_db',
          labelBn: 'Supabase ডাটাবেজ (Postgres RPC)',
          labelEn: 'Supabase Database (Postgres RPC)',
          category: 'infrastructure',
          status: 'degraded',
          latencyMs,
          detailBn: `Supabase কনফিগার করা আছে, কিন্তু erp_read_runtime_state RPC ব্যর্থ হয়েছে (${error.message.slice(0, 80)})।`,
          detailEn: `Supabase is configured, but erp_read_runtime_state RPC failed (${error.message.slice(0, 80)}).`,
          actionHintBn: 'Supabase SQL Editor-এ erp_runtime_state মাইগ্রেশন রান করুন।',
          actionHintEn: 'Run the erp_runtime_state SQL migration in Supabase.',
        });
      } else {
        const rev = (data as { revision?: string } | null)?.revision ?? 'ok';
        checks.push({
          key: 'supabase_db',
          labelBn: 'Supabase ডাটাবেজ (Postgres RPC)',
          labelEn: 'Supabase Database (Postgres RPC)',
          category: 'infrastructure',
          status: 'healthy',
          latencyMs,
          detailBn: postgresActive
            ? `Postgres মোডে erp_read_runtime_state RPC উত্তর দিয়েছে (রিভিশন: ${String(rev).slice(0, 12)})। সব ডাটাবেজ কার্যক্রম যাচাই নয়।`
            : `Supabase RPC উত্তর দিয়েছে (রিভিশন: ${String(rev).slice(0, 12)}), তবে লোকাল JSON মোডে চলছে।`,
          detailEn: postgresActive
            ? `erp_read_runtime_state RPC responded in Postgres mode (revision: ${String(rev).slice(0, 12)}); other database operations were not tested.`
            : `Supabase RPC responded (revision: ${String(rev).slice(0, 12)}), currently in local JSON mode.`,
        });
      }
    } catch (err) {
      const latencyMs = Date.now() - start;
      const msg = err instanceof Error ? err.message : 'Network error';
      checks.push({
        key: 'supabase_db',
        labelBn: 'Supabase ডাটাবেজ (Postgres RPC)',
        labelEn: 'Supabase Database (Postgres RPC)',
        category: 'infrastructure',
        status: 'degraded',
        latencyMs,
        detailBn: `Supabase সংযোগ ব্যর্থ: ${msg.slice(0, 90)}`,
        detailEn: `Supabase connection failed: ${msg.slice(0, 90)}`,
        actionHintBn: 'SUPABASE_URL এবং SUPABASE_SERVICE_ROLE_KEY যাচাই করুন।',
        actionHintEn: 'Verify SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      });
    }
  } else {
    checks.push({
      key: 'supabase_db',
      labelBn: 'Supabase ডাটাবেজ (Postgres RPC)',
      labelEn: 'Supabase Database (Postgres RPC)',
      category: 'infrastructure',
      status: postgresActive ? 'degraded' : 'warning',
      latencyMs: null,
      detailBn: postgresActive
        ? 'Postgres মোড চালু কিন্তু SUPABASE_URL বা SUPABASE_SERVICE_ROLE_KEY সেট নেই।'
        : 'ডেভেলপমেন্ট লোকাল JSON পার্সিস্টেন্স (.data/) চলছে; Supabase এখনো কনফিগার করা হয়নি।',
      detailEn: postgresActive
        ? 'Postgres mode is enabled but SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.'
        : 'Running on local JSON persistence (.data/); Supabase is not configured yet.',
      actionHintBn: 'প্রোডাকশনের জন্য Vercel Env-এ SUPABASE_URL ও SUPABASE_SERVICE_ROLE_KEY যোগ করুন।',
      actionHintEn: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel environment variables.',
    });
  }

  // 2. Vercel Deployment & API Gateway
  checks.push({
    key: 'vercel_runtime',
    labelBn: 'API রানটাইম',
    labelEn: 'API Runtime',
    category: 'infrastructure',
    status: 'healthy',
    detailBn: isVercel
      ? `Vercel (${vercelEnv || '—'}) এই অনুরোধের উত্তর দিয়েছে।`
      : `Express API (${nodeEnv}) এই অনুরোধের উত্তর দিয়েছে।`,
    detailEn: isVercel
      ? `The Vercel runtime (${vercelEnv || 'unknown'}) answered this request.`
      : `The Express API (${nodeEnv}) answered this request.`,
  });

  // 3. Media Storage (Supabase Storage vs Local — bucket names match 0010_managed_media_storage.sql & vendor-kyc.ts)
  const publicBucket = process.env.SUPABASE_MEDIA_BUCKET || 'public-catalog-media';
  const stagingBucket = process.env.SUPABASE_STAGING_BUCKET || 'product-staging';
  const privateBucket = process.env.SUPABASE_PRIVATE_BUCKET || 'private-ops-evidence';
  checks.push({
    key: 'media_storage',
    labelBn: 'মিডিয়া ও KYC প্রাইভেট স্টোরেজ',
    labelEn: 'Media & KYC Private Storage',
    category: 'infrastructure',
    status: supabaseConfigured ? 'unverified' : 'not_configured',
    detailBn: supabaseConfigured
      ? `বাকেটের নাম: ${publicBucket}, ${stagingBucket}, ${privateBucket}। অস্তিত্ব বা অ্যাক্সেস পরীক্ষা করা হয়নি।`
      : 'Supabase স্টোরেজের সার্ভার কনফিগারেশন নেই।',
    detailEn: supabaseConfigured
      ? `Bucket names: ${publicBucket}, ${stagingBucket}, ${privateBucket}. Existence and access were not tested.`
      : 'Supabase server configuration is absent.',
    actionHintBn: supabaseConfigured
      ? undefined
      : 'প্রাইভেট KYC নথির জন্য Supabase Storage বাকেট কনফিগার করুন।',
    actionHintEn: supabaseConfigured
      ? undefined
      : 'Configure Supabase Storage buckets for durable media and private KYC documents.',
  });

  // 4. Google Sheets One-Way Mirror Webhook
  const sheetsUrl =
    process.env.GOOGLE_SHEETS_APPS_SCRIPT_URL ||
    process.env.GOOGLE_SHEETS_WEBHOOK_URL ||
    '';
  const sheetsVaultSaved = Boolean(
    p4cStore.encryptedCredentialsVault['GOOGLE_SHEETS_WEBHOOK_URL']
  );
  const sheetsEnvReady = isNonPlaceholderEnv(sheetsUrl);
  const sheetsSecretReady = isNonPlaceholderEnv(
    process.env.GOOGLE_SHEETS_SHARED_SECRET
  );
  checks.push({
    key: 'google_sheets_sync',
    labelBn: 'Google Sheets ওয়ান-ওয়ে মিরর',
    labelEn: 'Google Sheets One-Way Mirror',
    category: 'integrations',
    status: sheetsEnvReady ? (sheetsSecretReady ? 'unverified' : 'warning') : 'not_configured',
    detailBn: sheetsEnvReady
      ? sheetsSecretReady
        ? 'URL ও সিক্রেট সেট আছে; এই চেকে শিটে কোনো পুশ করা হয়নি।'
        : 'Apps Script Web App URL সেট করা আছে, তবে GOOGLE_SHEETS_SHARED_SECRET ফাঁকা।'
      : sheetsVaultSaved
        ? 'ভল্টে মাস্কড প্রিভিউ আছে, কিন্তু লাইভ পুশের জন্য সার্ভার Env (GOOGLE_SHEETS_APPS_SCRIPT_URL) প্রয়োজন।'
        : 'GOOGLE_SHEETS_APPS_SCRIPT_URL সেট করা নেই। ডাউনলোডযোগ্য ৮-ট্যাব মিরর ফাইল ব্যবহার করতে পারবেন।',
    detailEn: sheetsEnvReady
      ? sheetsSecretReady
        ? 'URL and secret are present; this check did not push to Sheets.'
        : 'Apps Script Web App URL is set, but GOOGLE_SHEETS_SHARED_SECRET is not set.'
      : sheetsVaultSaved
        ? 'Masked preview exists in vault, but live HTTP push requires GOOGLE_SHEETS_APPS_SCRIPT_URL in server env.'
        : 'GOOGLE_SHEETS_APPS_SCRIPT_URL is not configured. Downloadable 8-tab mirror export is available.',
    actionHintBn: sheetsEnvReady
      ? undefined
      : 'Vercel Env-এ GOOGLE_SHEETS_APPS_SCRIPT_URL ও GOOGLE_SHEETS_SHARED_SECRET যোগ করুন।',
    actionHintEn: sheetsEnvReady
      ? undefined
      : 'Add GOOGLE_SHEETS_APPS_SCRIPT_URL and GOOGLE_SHEETS_SHARED_SECRET to server env.',
  });

  // 5. Courier Providers Readiness (single source of truth: Courier Profiles registry + env fallback)
  const apiCourierProviders = listCourierProvidersPublic().filter((p) => p.mode === 'api');
  const configuredApiCouriers = apiCourierProviders.filter((p) => p.hasCredentials);
  const verifiedApiCouriers = configuredApiCouriers.filter(
    (p) => p.settings.lastConnectionStatus === 'ok'
  );
  const activeCourierNames = configuredApiCouriers.map((p) => p.name);

  checks.push({
    key: 'courier_apis',
    labelBn: 'কুরিয়ার API ইন্টিগ্রেশন (Courier Profiles)',
    labelEn: 'Courier API Integrations (Courier Profiles)',
    category: 'integrations',
    status:
      configuredApiCouriers.length === 0
        ? 'not_configured'
        : verifiedApiCouriers.length > 0
          ? 'healthy'
          : 'unverified',
    detailBn:
      configuredApiCouriers.length > 0
        ? verifiedApiCouriers.length > 0
          ? `সংযোগ যাচাইকৃত: ${verifiedApiCouriers.map((p) => p.name).join(', ')} (মোট কনফিগার্ড: ${activeCourierNames.join(', ')})।`
          : `ক্রেডেনশিয়াল পাওয়া গেছে: ${activeCourierNames.join(', ')}। সংযোগ এখনো টেস্ট করা হয়নি।`
        : 'কোনো লাইভ কুরিয়ার API ক্রেডেনশিয়াল সেট নেই — ম্যানুয়াল পার্সেল ও CSV ডিসপ্যাচ মোড সচল।',
    detailEn:
      configuredApiCouriers.length > 0
        ? verifiedApiCouriers.length > 0
          ? `Connection verified: ${verifiedApiCouriers.map((p) => p.name).join(', ')} (configured: ${activeCourierNames.join(', ')}).`
          : `Credentials found: ${activeCourierNames.join(', ')}. Connectivity has not been tested yet.`
        : 'No live courier API credentials configured — Manual parcel & CSV dispatch mode active.',
    actionHintBn:
      configuredApiCouriers.length > 0
        ? undefined
        : 'Courier Command Center → Courier Profiles থেকে API ক্রেডেনশিয়াল যোগ করুন।',
    actionHintEn:
      configuredApiCouriers.length > 0
        ? undefined
        : 'Add courier API credentials in Courier Command Center → Courier Profiles.',
  });

  // 6. Messaging Gateways (Resend / Brevo / Phone SMS Gateway / Third-Party SMS)
  const resendReady =
    isNonPlaceholderEnv(process.env.RESEND_API_KEY) ||
    Boolean(p4cStore.encryptedCredentialsVault['RESEND_API_KEY']);
  const brevoReady =
    isNonPlaceholderEnv(process.env.BREVO_API_KEY) ||
    Boolean(p4cStore.encryptedCredentialsVault['BREVO_API_KEY']);
  const androidSmsReady = Boolean(p4cStore.smsGatewayCredentials?.encrypted?.startsWith('enc:v1:'));
  const routedHttpUrl = p4cStore.smsRoutingSettings?.httpProviderConfig?.endpointUrl?.trim() ?? '';
  const hasValidRoutedHttpSms =
    Boolean(routedHttpUrl) && !/sms-gate\.app|\/mobile\/v1/i.test(routedHttpUrl);
  const httpSmsReady =
    isNonPlaceholderEnv(process.env.HTTP_SMS_GATEWAY_URL) ||
    Boolean(p4cStore.encryptedCredentialsVault['HTTP_SMS_GATEWAY_URL']) ||
    hasValidRoutedHttpSms;
  const activeMsg = [
    resendReady ? 'Resend Email' : null,
    brevoReady ? 'Brevo Email' : null,
    androidSmsReady ? 'Phone SMS Gateway' : null,
    httpSmsReady ? 'Third-Party SMS API' : null,
  ].filter(Boolean) as string[];

  checks.push({
    key: 'messaging_gateways',
    labelBn: 'মেসেজিং গেটওয়ে (Email / Phone SMS / Third-Party SMS)',
    labelEn: 'Messaging Gateways (Email / Phone SMS / Third-Party SMS)',
    category: 'integrations',
    status: activeMsg.length > 0 ? 'unverified' : 'not_configured',
    detailBn:
      activeMsg.length > 0
        ? `কনফিগারেশন পাওয়া গেছে: ${activeMsg.join(', ')}। মেসেজ ডেলিভারি পরীক্ষা করা হয়নি।`
        : 'ফ্রি wa.me ও sms: ডিপ-লিংক সচল। পেইড/অটোমেটেড ইমেইল বা SMS গেটওয়ে এখনো যুক্ত নয়।',
    detailEn:
      activeMsg.length > 0
        ? `Configuration entries found: ${activeMsg.join(', ')}. Delivery not tested.`
        : 'Free wa.me & sms: deep-links active. Automated email/SMS gateways not configured yet.',
  });

  // 7. Vercel Cron & Security Secrets
  const cronSecretReady = isNonPlaceholderEnv(process.env.CRON_SECRET);
  const encKeyReady = isNonPlaceholderEnv(process.env.CREDENTIALS_ENCRYPTION_KEY);
  checks.push({
    key: 'cron_security',
    labelBn: 'Vercel Cron ও সিকিউরিটি সিক্রেটস',
    labelEn: 'Vercel Cron & Security Secrets',
    category: 'automation',
    status: cronSecretReady && encKeyReady ? 'unverified' : 'warning',
    detailBn: `CRON_SECRET: ${cronSecretReady ? 'সেট আছে' : 'সেট নেই'} · CREDENTIALS_ENCRYPTION_KEY: ${encKeyReady ? 'সেট আছে' : 'সেট নেই'}।`,
    detailEn: `CRON_SECRET: ${cronSecretReady ? 'set' : 'missing'} · CREDENTIALS_ENCRYPTION_KEY: ${encKeyReady ? 'set' : 'missing'}.`,
    actionHintBn:
      cronSecretReady && encKeyReady
        ? undefined
        : 'Vercel Cron (/api/courier-status-cron) এবং ক্রেডেনশিয়াল এনক্রিপশনের জন্য Env ভ্যারিয়েবল সেট করুন।',
    actionHintEn:
      cronSecretReady && encKeyReady
        ? undefined
        : 'Configure CRON_SECRET and CREDENTIALS_ENCRYPTION_KEY in Vercel environment variables.',
  });

  const summary = {
    healthy: checks.filter((c) => c.status === 'healthy').length,
    unverified: checks.filter((c) => c.status === 'unverified').length,
    warning: checks.filter((c) => c.status === 'warning').length,
    degraded: checks.filter((c) => c.status === 'degraded').length,
    notConfigured: checks.filter((c) => c.status === 'not_configured').length,
  };

  const payload: SystemHealthResponse = {
    success: true,
    checkedAt,
    runtime: {
      nodeEnv,
      isVercel,
      vercelEnv,
      vercelRegion,
      persistenceMode: postgresActive ? 'postgres_supabase' : 'local_json_dev',
    },
    summary,
    checks,
  };

  return Response.json(payload, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
});
