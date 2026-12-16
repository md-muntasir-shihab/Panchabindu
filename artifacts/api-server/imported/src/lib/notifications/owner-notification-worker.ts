import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { ownerEvents } from '../../../../../../lib/owner-notification-contract.mjs';
import { readPhase4CStore, readIntegrationSecret, writePhase4CStore } from '../admin/phase4c-service';
import { readPhase4BStore } from '../admin/phase4b-service';
import { dayKeyDhaka } from '../analytics/analytics-maintenance';
import { computeGeneralLedgerTrialBalance } from '../finance/phase4-general-ledger-engine';
import { calculateAutoNetProfit } from '../money';
import { readErpState } from '../db/repository';
import { readRuntimeDocument, withRuntimePersistence } from '../db/runtime-persistence';
import { getActorSecurityContext } from '../admin/phase4a-service';
import { canAccessAdminWorkspace } from '../../types/permissions';
import { decryptSecretAtRest } from '../security/crypto-session';
import { appendImmutableAuditLog, readAdminStore, writeAdminStore } from '../admin/admin-store';
import { enqueueOwnerSignal, pruneOwnerHistory, type OwnerDelivery, type OwnerNotificationStore } from './owner-notification-state';
import { deliverOwnerPush, ownerVapid, type OwnerPushSubscription } from './owner-web-push';
import { emailProviderLabel, sendRoutedEmail, type EmailAttemptTrace, type EmailProviderId } from './email-router';

const day = 86_400_000;
const maxAttempts = 4;
const lease = 120_000;
const dhakaClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const keyOf = (timestamp: string) => Number.isFinite(Date.parse(timestamp)) ? dayKeyDhaka(Date.parse(timestamp)) : '';
const shiftDay = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * day).toISOString().slice(0, 10);
function sum(values: Array<number | undefined>): number | null {
  let total = 0;
  for (const value of values) {
    if (value === undefined || !Number.isSafeInteger(value) || !Number.isSafeInteger(total + value)) return null;
    total += value;
  }
  return total;
}

export function dueOwnerReports(store: OwnerNotificationStore, now: number) {
  if (!store.settings.enabled || dhakaClock.format(now) < store.settings.reportTime) return [];
  const today = keyOf(new Date(now).toISOString()), last = shiftDay(today, -1);
  const weekDay = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = shiftDay(today, -weekDay);
  return ([{ event: 'daily_report', key: today, start: last, end: last },
    { event: 'weekly_report', key: monday, start: shiftDay(monday, -7), end: shiftDay(monday, -1) }] as const)
    .filter(r => store.settings.events[r.event] && store.reportKeys?.[r.event] !== r.key);
}

function addReportsAndFindings(store: OwnerNotificationStore, now: number) {
  if (!store.settings.enabled) return;
  const reports = dueOwnerReports(store, now);
  const needsFinance = store.settings.events.financial_mismatch && now - (store.financialCheckedAt ?? 0) >= 15 * 60_000;
  if (!reports.length && !needsFinance) return;
  const erp = readErpState(), finance = readPhase4CStore(), vendor = readPhase4BStore();
  const money = (p: number | null) => p == null ? 'unavailable' : `BDT ${(p / 100).toFixed(2)}`;
  for (const { event, key, start, end } of reports) {
    const inPeriod = (date: string) => date >= start && date <= end;
    const orders = erp.orders.filter(o => inPeriod(keyOf(o.createdAt))), delivered = orders.filter(o => o.status === 'delivered');
    const gross = sum(delivered.map(o => o.subtotalPoisha)), payable = sum(delivered.map(o => o.snapTotalSupplierPayablePoisha));
    const discounts = sum(delivered.map(o => o.discountPoisha)), expenses = sum(finance.expenses.filter(e => inPeriod(e.expenseDate)).map(e => e.amountPoisha));
    const damage = sum(vendor.returnResolutions.filter(r => inPeriod(keyOf(r.createdAt))).map(r => r.platformLossPoisha));
    const profit = gross !== null && payable !== null && discounts !== null && expenses !== null && damage !== null && sum([gross, -payable, -discounts, -expenses, -damage]) !== null
      ? calculateAutoNetProfit({ grossDeliveredSalesPoisha: gross, supplierPayablePoisha: payable, promoDiscountPoisha: discounts, otherExpensePoisha: expenses, damageLossPoisha: damage,
        adSpendPoisha: 0, packagingCostPoisha: 0, unrecoveredCourierChargePoisha: 0, returnLossPoisha: 0 }).netProfitPoisha : null;
    const detail = [`Asia/Dhaka: ${start} to ${end}`, `Orders placed: ${orders.length}; currently delivered: ${delivered.length}; cancelled: ${orders.filter(o => o.status === 'cancelled').length}; returned: ${orders.filter(o => o.status === 'returned').length}`,
      `Gross delivered item sales: ${money(gross)}`, `Recorded expenses: ${money(expenses)}`, `Estimated pre-VAT operating profit: ${money(profit)}`,
      'Order placement-date cohort and current status; not a GL P&L, settlement confirmation, or refund-adjusted revenue.'].join('\n');
    if (enqueueOwnerSignal(store, { event, key, detail }, now)) (store.reportKeys ??= {})[event] = key;
  }
  if (needsFinance) {
    const trial = computeGeneralLedgerTrialBalance();
    const lines = erp.orderLines.filter(l => l.snapSupplierCostPoisha + l.snapSupplierProfitPoisha !== l.snapSupplierPayablePoisha ||
      l.snapSupplierPayablePoisha + l.snapPlatformMarginPoisha !== l.snapUnitSalePricePoisha || l.snapUnitSalePricePoisha * l.quantity !== l.lineSubtotalPoisha).length;
    const unbalanced = trial.totalDebitPoisha !== trial.totalCreditPoisha;
    const found = lines > 0 || unbalanced;
    if (found && !store.incidents?.financial_mismatch) enqueueOwnerSignal(store, { event: 'financial_mismatch', detail: `${lines} order-line arithmetic issues; posted trial balance ${unbalanced ? 'unequal' : 'equal'}. This does not confirm external settlement.` }, now);
    store.incidents = { ...store.incidents, financial_mismatch: found };
    store.financialCheckedAt = now;
  }
}

export function channelAllowed(store: OwnerNotificationStore, row: OwnerDelivery): boolean {
  if (row.event === 'test') return row.channel === 'email' ? row.target === store.settings.ownerEmail && row.from === store.settings.fromEmail : store.devices.some(d => d.id === row.target);
  return store.settings.enabled && store.settings.channels[row.channel] && store.settings.events[row.event] &&
    (row.channel === 'email' ? [store.settings.ownerEmail, ...store.settings.recipients].includes(row.target) && row.from === store.settings.fromEmail : store.devices.some(d => d.id === row.target));
}

export function claimOwnerDelivery(store: OwnerNotificationStore, now: number, onlyId?: string): OwnerDelivery | undefined {
  for (const row of store.deliveries) {
    if (row.status === 'sending' && row.nextAt <= now) {
      if (row.channel === 'email' && row.attempts < maxAttempts && now - (row.firstAttemptAt ?? 0) < 23 * 60 * 60_000) row.status = 'queued';
      else { row.status = 'unknown'; row.code = 'claim_expired'; row.retryable = false; }
    }
  }
  const next = store.deliveries.filter(row => row.status === 'queued' && row.nextAt <= now && (!onlyId || onlyId === row.id))
    .sort((a, b) => a.nextAt - b.nextAt).find(row => {
      if (channelAllowed(store, row)) return true;
      row.status = 'cancelled'; row.code = 'disabled_or_removed'; return false;
    });
  if (!next) return;
  next.status = 'sending'; next.claim = randomUUID(); next.attempts++; next.firstAttemptAt ??= now; next.nextAt = now + lease;
  return structuredClone(next);
}

export async function runOwnerWorker(onlyId?: string, now = Date.now()) {
  const claim = await withRuntimePersistence(() => {
    const doc = readPhase4CStore(), store = doc.ownerNotifications;
    if (!store || doc.emergencyStopActive) return null;
    pruneOwnerHistory(store, now);
    if (!onlyId) {
      try { addReportsAndFindings(store, now); } catch { console.error('[owner-notifications] report computation unavailable'); }
      store.lastRunAt = new Date(now).toISOString();
    }
    const claimed = claimOwnerDelivery(store, now, onlyId);
    writePhase4CStore(doc);
    return claimed ?? null;
  });
  if (!claim) return false;

  const ready = await withRuntimePersistence(() => {
    const doc = readPhase4CStore(), store = doc.ownerNotifications;
    const row = store?.deliveries.find(d => d.id === claim.id && d.claim === claim.claim && d.status === 'sending');
    const signal = store?.signals.find(s => s.id === claim.signalId);
    if (!store || !row || !signal) return null;
    const device = claim.channel === 'push' ? store.devices.find(d => d.id === claim.target) : undefined;
    const owner = device && getActorSecurityContext(device.userId);
    if (doc.emergencyStopActive || !channelAllowed(store, row) || (row.channel === 'push' && (!owner || owner.roleSlug !== 'super_admin' || !canAccessAdminWorkspace(owner)))) {
      row.status = 'cancelled'; row.code = 'disabled_or_removed'; writePhase4CStore(doc); return null;
    }
    const emailCfg = doc.notificationEmailSettings;
    return {
      signal,
      device,
      emailKeys: claim.channel === 'email' ? { resend: readIntegrationSecret('RESEND_API_KEY'), brevo: readIntegrationSecret('BREVO_API_KEY') } : null,
      emailRouting: {
        resendEnabled: typeof emailCfg?.resendEnabled === 'boolean' ? emailCfg.resendEnabled : true,
        brevoEnabled: emailCfg?.brevoEnabled === true,
        primaryProvider: (emailCfg?.primaryProvider === 'brevo' ? 'brevo' : 'resend') as EmailProviderId,
        fallbackEnabled: typeof emailCfg?.fallbackEnabled === 'boolean' ? emailCfg.fallbackEnabled : true,
      },
    };
  });
  if (!ready) return false;

  const outcome: {
    status: OwnerDelivery['status'];
    code?: string;
    providerId?: string;
    retry?: boolean;
    expired?: boolean;
    primaryProvider?: EmailProviderId;
    providerUsed?: EmailProviderId | null;
    fallbackUsed?: boolean;
    primaryFailedReason?: string | null;
    attemptTraces?: EmailAttemptTrace[];
  } = { status: 'failed' };
  if (claim.channel === 'email') {
    const keys = ready.emailKeys ?? { resend: null, brevo: null };
    const forceProvider = claim.testProvider === 'resend' || claim.testProvider === 'brevo' ? claim.testProvider : undefined;
    if (!keys.resend && !keys.brevo) { outcome.code = 'resend_not_configured'; outcome.retry = true; }
    else {
      const signal = ready.signal;
      const title = signal.event === 'test' ? 'Owner notification test' : ownerEvents[signal.event][0];
      const app = (process.env.APP_URL ?? '').trim();
      let link = '';
      try { const url = new URL(app); if (url.protocol === 'https:') link = new URL('/admin', url).href; } catch { /* optional */ }
      const result = await sendRoutedEmail({
        from: claim.from ?? '',
        to: claim.target,
        subject: `[Panchabindu] ${title}`,
        text: [title, signal.ref, signal.detail, link].filter(Boolean).join('\n\n'),
        idempotencyKey: `owner-notification/${claim.id}`,
        routing: ready.emailRouting,
        keys,
        forceProvider,
      });
      outcome.primaryProvider = result.primaryProvider;
      outcome.providerUsed = result.usedProvider;
      outcome.fallbackUsed = result.fallbackUsed;
      outcome.primaryFailedReason = result.primaryFailedReason;
      outcome.attemptTraces = result.attempts;
      if (result.ok) {
        outcome.status = 'accepted';
        outcome.providerId = result.messageId;
        if (result.fallbackUsed && result.usedProvider) {
          outcome.code = `fallback_${result.usedProvider}`;
        }
      } else {
        const status = result.httpStatus;
        const failedProvider = result.usedProvider ?? result.primaryProvider;
        outcome.retry = !status || status === 429 || status >= 500 || status === 409;
        outcome.code = status ? `${failedProvider}_${status}` : `${failedProvider}_result_unknown`;
      }
    }
  } else {
    const vapid = ownerVapid();
    if (!vapid || !ready.device || ready.device.keyId !== vapid.publicKey) outcome.code = 'push_requires_resubscribe';
    else {
      try {
        const subscription = JSON.parse(decryptSecretAtRest(ready.device.secret)) as OwnerPushSubscription;
        const result = await deliverOwnerPush(subscription, vapid, claim.id);
        if (result.status && result.status >= 200 && result.status < 300) outcome.status = 'accepted';
        else if (result.code === 'push_result_unknown') { outcome.status = 'unknown'; outcome.code = result.code; }
        else { outcome.code = result.code ?? `push_${result.status}`; outcome.retry = result.status === 429 || result.status === 503; outcome.expired = result.expired; }
      } catch { outcome.code = 'push_requires_resubscribe'; }
    }
  }
  await withRuntimePersistence(() => {
    const doc = readPhase4CStore(), store = doc.ownerNotifications;
    const row = store?.deliveries.find(d => d.id === claim.id && d.claim === claim.claim && d.status === 'sending');
    if (!store || !row) return;
    row.code = outcome.code; row.providerId = outcome.providerId; row.retryable = !!outcome.retry && row.attempts < maxAttempts;
    row.primaryProvider = outcome.primaryProvider;
    row.providerUsed = outcome.providerUsed;
    row.fallbackUsed = outcome.fallbackUsed;
    row.primaryFailedReason = outcome.primaryFailedReason;
    if (outcome.attemptTraces?.length) row.attemptTraces = outcome.attemptTraces;
    row.status = row.retryable ? 'queued' : outcome.status;
    if (row.status === 'failed' && (row.code === 'resend_result_unknown' || row.code === 'brevo_result_unknown')) row.status = 'unknown';
    row.nextAt = now + 60_000 * 2 ** row.attempts;
    if (outcome.expired) store.devices = store.devices.filter(d => d.id !== row.target);
    writePhase4CStore(doc);
    if (outcome.fallbackUsed && outcome.primaryProvider) {
      try {
        const adminStore = readAdminStore();
        appendImmutableAuditLog(adminStore, {
          actorUserId: 'system:owner-notifications',
          actorUsername: 'system',
          actorRole: 'super_admin',
          actionCode: 'EMAIL_FALLBACK_TRIGGERED',
          targetType: 'system',
          targetId: row.id,
          summaryBn: `ওনার অ্যালার্ট ইমেইল ফলব্যাক (${emailProviderLabel(outcome.primaryProvider)} -> ${outcome.providerUsed ? emailProviderLabel(outcome.providerUsed) : 'none'}): ${outcome.status === 'accepted' ? 'সফল' : 'ব্যর্থ'}। কারণ: ${outcome.primaryFailedReason ?? 'unknown'}`,
          metadata: {
            event: row.event,
            primaryProvider: outcome.primaryProvider,
            providerUsed: outcome.providerUsed,
            primaryFailedReason: outcome.primaryFailedReason,
            fallbackSucceeded: outcome.status === 'accepted',
          },
        });
        writeAdminStore(adminStore);
      } catch { /* non-blocking */ }
    }
  });
  return true;
}

/** Bounded fast path after a successful HTTP commit; the scheduler handles overflow/reports. */
export async function dispatchDueOwnerAlerts(limit = 2): Promise<void> {
  const ids = await withRuntimePersistence(() => {
    const doc = readRuntimeDocument('erp-phase4c-store.json').value as { emergencyStopActive?: boolean; ownerNotifications?: OwnerNotificationStore } | null;
    if (!doc?.ownerNotifications || doc.emergencyStopActive) return [];
    return doc.ownerNotifications.deliveries.filter(d => d.status === 'queued' && d.nextAt <= Date.now())
      .sort((a, b) => a.nextAt - b.nextAt).slice(0, Math.min(limit, 2)).map(d => d.id);
  });
  for (const id of ids) await runOwnerWorker(id);
}

export function verifyOwnerWebhook(raw: Buffer, headers: Headers, configuredSecret: string, now = Date.now()): boolean {
  const id = headers.get('svix-id') ?? '', time = headers.get('svix-timestamp') ?? '', signatures = headers.get('svix-signature') ?? '';
  if (!/^msg_[\w-]{1,160}$/.test(id) || !/^\d{10}$/.test(time) || Math.abs(now - Number(time) * 1000) > 300_000 || signatures.length > 4096) return false;
  if (!/^whsec_[A-Za-z0-9+/=_-]{24,200}$/.test(configuredSecret)) return false;
  const secret = Buffer.from(configuredSecret.slice(6), 'base64');
  const expected = createHmac('sha256', secret).update(`${id}.${time}.`).update(raw).digest();
  return signatures.split(' ').some(signature => {
    if (!signature.startsWith('v1,')) return false;
    const supplied = Buffer.from(signature.slice(3), 'base64');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
}

const emailStates = { 'email.sent': 'sent', 'email.delivered': 'delivered', 'email.delivery_delayed': 'delayed', 'email.bounced': 'bounced', 'email.complained': 'complained', 'email.failed': 'failed', 'email.suppressed': 'failed' } as const;
export function recordOwnerWebhook(store: OwnerNotificationStore, providerId: string, type: string, at: number, eventId: string): 'applied' | 'unknown' | 'ignored' {
  const status = emailStates[type as keyof typeof emailStates];
  if (!Object.hasOwn(emailStates, type) || !Number.isFinite(at)) return 'ignored';
  const delivery = store.deliveries.find(row => row.channel === 'email' && row.providerId === providerId);
  if (!delivery) return 'unknown';
  const rank = { accepted: 0, sent: 1, delayed: 2, failed: 3, delivered: 4, bounced: 5, complained: 6 };
  const providerRank = (s: OwnerDelivery['status']) => rank[s as keyof typeof rank] ?? -1;
  if (delivery.providerEventIds?.includes(eventId) || (delivery.providerAt !== undefined && at < delivery.providerAt) || providerRank(status) < providerRank(delivery.status)) return 'ignored';
  delivery.status = status; delivery.providerAt = at; delivery.providerEventIds = [...(delivery.providerEventIds ?? []).slice(-11), eventId]; delivery.retryable = false;
  return 'applied';
}