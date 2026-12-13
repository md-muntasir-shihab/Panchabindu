import type { ExecutiveAlert, ExecutiveAlertCode, ExecutiveAuditEvent, ExecutiveFindingStatus, ExecutiveLeader, ExecutiveResponse, ExecutiveWindow } from '../../../../../../lib/executive-contract';
import { dayKeyDhaka } from '../analytics/analytics-maintenance';
import { ANALYTICS_MAX_EVENTS, ANALYTICS_RAW_RETENTION_DAYS } from '../analytics/analytics-repository';
import { readErpState } from '../db/repository';
import { getRecentNotificationEmailLogs } from '../notifications/admin-email';
import type { ActorSecurityContext } from '../../types/permissions';
import { readAdminStore } from './admin-store';
import { computeManualCourierAccountsSummary, readPhase4BStore } from './phase4b-service';
import { computeFinancialMoneyMapAndPnl, readPhase4CStore } from './phase4c-service';
import { readPhase6Store } from './phase6-service';
import { readPhase7Store } from './phase7-service';
import { DAY, inWindow, keyOf, shiftDay, sumPoisha, summarizePeriod } from './executive-period';
import { findingStatuses, indexBy, inspectExecutiveReconciliation } from './executive-reconciliation';

export function readExecutiveReviews(store = readAdminStore()) {
  const history: ExecutiveAuditEvent[] = [];
  const current = new Map<string, ExecutiveAuditEvent>();
  let lastCapture: ExecutiveAuditEvent | undefined;
  for (const row of store.auditLogs) {
    if (!row.actionCode.startsWith('EXECUTIVE_BI_')) continue;
    const action = row.actionCode.slice(13).toLowerCase();
    if (action !== 'capture' && action !== 'acknowledge' && action !== 'assign' && action !== 'resolve') continue;
    const { note, assignee, evidenceRef, counts } = row.metadata;
    const event = { id: row.id, target: row.targetId, action, actor: row.actorUsername, at: row.createdAt,
      note: typeof note === 'string' ? note : undefined, assignee: typeof assignee === 'string' ? assignee : undefined,
      evidenceRef: typeof evidenceRef === 'string' ? evidenceRef : undefined,
      counts: action === 'capture' ? counts as ExecutiveAuditEvent['counts'] : undefined } satisfies ExecutiveAuditEvent;
    if (action === 'capture') lastCapture ??= event;
    else if (!current.has(event.target)) current.set(event.target, event);
    if (history.length < 40) history.push(event);
  }
  return { history, current, lastCapture };
}

function threshold(key: string, defaultValue: number, max = 1_000_000) {
  const value = Number(process.env[`PANCHABINDU_BI_${key}`]);
  return Number.isSafeInteger(value) && value > 0 && value <= max ? value : defaultValue;
}

export function buildExecutiveIntelligence(ctx: ActorSecurityContext, current: ExecutiveWindow, previous: ExecutiveWindow, page: number, findingStatus?: ExecutiveFindingStatus, now = Date.now()): ExecutiveResponse {
  if (ctx.roleSlug !== 'super_admin') throw new Error('EXECUTIVE_FORBIDDEN');
  const erp = readErpState();
  const vendor = readPhase4BStore();
  const accounting = readPhase4CStore();
  const { expenses } = accounting;
  const analytics = readPhase6Store().analyticsEvents ?? [];
  const refunds = readPhase7Store().customerRefunds ?? [];
  const admin = readAdminStore();
  const reviews = readExecutiveReviews(admin);
  const money = computeFinancialMoneyMapAndPnl(ctx)!;
  const today = dayKeyDhaka(now);
  const yesterday = shiftDay(today, -1);
  const ordersByDate = indexBy(erp.orders, o => keyOf(o.createdAt));
  const expensesByDate = indexBy(expenses, e => e.expenseDate);
  const returnsByDate = indexBy(vendor.returnResolutions, r => keyOf(r.createdAt));
  const returning = new Map<string, string>();
  for (const o of erp.orders) {
    const key = keyOf(o.createdAt);
    if (key && o.customerId && key < (returning.get(o.customerId) ?? '9999-12-31')) returning.set(o.customerId, key);
  }
  const enabled = process.env.ANALYTICS_ENABLED_SERVER !== 'false';
  let firstEvent = Number.POSITIVE_INFINITY;
  const active = new Set<string>();
  const visitorsByDay = new Map<string, Set<string>>();
  let apiFailures = 0;
  if (enabled) for (const event of analytics) {
    if (!Number.isFinite(event.ts) || event.ts > now) continue;
    firstEvent = Math.min(event.ts, firstEvent);
    if (event.type === 'heartbeat' && event.sid && event.ts >= now - 300_000) active.add(event.sid);
    const day = dayKeyDhaka(event.ts);
    if (event.type === 'api_failure' && day === today) apiFailures++;
    if (event.vid) {
      const visitors = visitorsByDay.get(day) ?? new Set<string>();
      visitors.add(event.vid);
      visitorsByDay.set(day, visitors);
    }
  }
  const analyticsFull = (window: ExecutiveWindow) => enabled && firstEvent <= Date.parse(`${window.start}T00:00:00+06:00`) &&
    window.start > dayKeyDhaka(now - ANALYTICS_RAW_RETENTION_DAYS * DAY) && !(analytics.length >= ANALYTICS_MAX_EVENTS && window.start <= dayKeyDhaka(firstEvent));
  const days = (window: ExecutiveWindow) => {
    const result: string[] = [];
    for (let d = window.start; d <= window.end; d = shiftDay(d, 1)) result.push(d);
    return result;
  };
  const period = (window: ExecutiveWindow) => {
    const keys = days(window);
    const visitorIds = analyticsFull(window) ? new Set(keys.flatMap(d => [...(visitorsByDay.get(d) ?? [])])) : null;
    return summarizePeriod(window, keys.flatMap(d => ordersByDate.get(d) ?? []), keys.flatMap(d => expensesByDate.get(d) ?? []), keys.flatMap(d => returnsByDate.get(d) ?? []), returning, visitorIds?.size ?? null);
  };
  const selected = period(current);
  const comparison = period(previous);
  const daily = period({ start: today, end: today });
  const prior = period({ start: yesterday, end: yesterday });
  const deliveredIds = new Set(erp.orders.filter(o => o.status === 'delivered' && inWindow(keyOf(o.createdAt), current)).map(o => o.id));
  const productLeaders = new Map<string, ExecutiveLeader>();
  const vendorLeaders = new Map<string, ExecutiveLeader>();
  const invalidProducts = new Set<string>();
  const invalidVendors = new Set<string>();
  const vendorMap = new Map(vendor.vendors.map(v => [v.vendorId, v]));
  const rank = (rows: Map<string, ExecutiveLeader>, invalid: Set<string>, id: string, nameBn: string, nameEn: string, value: number) => {
    const grossSalesPoisha = sumPoisha([rows.get(id)?.grossSalesPoisha ?? 0, value]);
    if (grossSalesPoisha === null) invalid.add(id);
    else rows.set(id, { id, nameBn, nameEn, grossSalesPoisha });
  };
  for (const l of erp.orderLines) {
    if (!deliveredIds.has(l.orderId)) continue;
    rank(productLeaders, invalidProducts, l.productId, l.productNameBn, l.productNameEn || l.productNameBn, l.lineSubtotalPoisha);
    const v = vendorMap.get(l.vendorId);
    rank(vendorLeaders, invalidVendors, l.vendorId, v?.businessNameBn ?? l.vendorId, v?.businessNameEn || v?.businessNameBn || l.vendorId, l.lineSubtotalPoisha);
  }
  const top = (rows: Map<string, ExecutiveLeader>, invalid: Set<string>) => [...rows.values()].filter(r => !invalid.has(r.id)).sort((a, b) => b.grossSalesPoisha - a.grossSalesPoisha || a.id.localeCompare(b.id)).slice(0, 5);
  let stockLow = 0;
  let stockOut = 0;
  let stockIn = 0;
  for (const product of erp.products) if (product.status !== 'archived') for (const variant of product.variants) {
    if (variant.stockAvailable <= 0) stockOut++;
    else if (variant.stockAvailable <= (product.lowStockThreshold ?? 5)) stockLow++;
    else stockIn++;
  }
  const pendingPayouts = vendor.payoutRequests.filter(p => p.status === 'requested' || p.status === 'approved').length;
  const pendingPayments = (erp.manualBkashSubmissions ?? []).filter(p => p.status === 'pending_verification' || p.status === 'under_review').length;
  const codReceivablePoisha = computeManualCourierAccountsSummary().totals.netReceivablePoisha;
  const balances = { pendingPoisha: money.vendorPendingPoisha, lockedPoisha: money.vendorLockedPoisha, availablePoisha: money.vendorAvailablePoisha,
    holdPoisha: money.vendorPayoutHoldPoisha, estimatedCashPoisha: money.estimatedOwnLiquidCashPoisha, codReceivablePoisha, pendingPayouts,
    recordedPayoutPoisha: sumPoisha(vendor.payoutRequests.filter(p => p.status === 'paid' && p.resolvedAt && inWindow(keyOf(p.resolvedAt), current)).map(p => p.requestedAmountPoisha)),
    vendors: vendor.vendors.length, stockLow, stockOut };
  const reconciliation = inspectExecutiveReconciliation(erp, vendor, refunds, expenses);
  const alerts: ExecutiveAlert[] = [];
  const alertCoverageGaps: ExecutiveAlertCode[] = [];
  const alert = (code: ExecutiveAlertCode, severity: ExecutiveAlert['severity'], module: ExecutiveAlert['module'], actual: number | null, baseline: number | null, unit: ExecutiveAlert['unit'], triggered: boolean) => {
    if (actual === null) alertCoverageGaps.push(code);
    else if (triggered) alerts.push({ code, severity, module, actual, baseline, unit });
  };
  // Detection always uses two completed Dhaka weeks, unaffected by the report selector.
  const recent = period({ start: shiftDay(today, -7), end: yesterday });
  const base = period({ start: shiftDay(today, -14), end: shiftDay(today, -8) });
  const salesBp = threshold('SALES_DROP_BP', 3000, 9999);
  const expenseBp = threshold('EXPENSE_SPIKE_BP', 5000);
  const enough = threshold('MIN_BASELINE_ORDERS', 10);
  alert('sales_drop', 'high', 'orders', base.orders >= enough && base.grossSalesPoisha ? recent.grossSalesPoisha : null, base.grossSalesPoisha, 'poisha', (recent.grossSalesPoisha ?? Infinity) < (base.grossSalesPoisha ?? 0) * (1 - salesBp / 10_000));
  alert('expense_spike', 'medium', 'finance', base.expensesPoisha ? recent.expensesPoisha : null, base.expensesPoisha, 'poisha', (recent.expensesPoisha ?? 0) > (base.expensesPoisha ?? Infinity) * (1 + expenseBp / 10_000));
  alert('negative_margin', 'high', 'finance', recent.marginPoisha, 0, 'poisha', recent.marginPoisha !== null && recent.marginPoisha < 0);
  const rate = (p: ExecutiveResponse['period']) => p.orders >= enough ? Math.round(10_000 * (p.returned + p.cancelled) / p.orders) : null;
  const recentRate = rate(recent), baseRate = rate(base);
  alert('status_rate', 'high', 'orders', baseRate === null ? null : recentRate, baseRate, 'bp', recentRate !== null && baseRate !== null && recentRate - baseRate >= threshold('STATUS_RATE_RISE_BP', 1000, 10_000));
  alert('stock_low', 'low', 'stock', stockLow, 0, 'count', stockLow > 0);
  alert('stock_out', 'high', 'stock', stockOut, 0, 'count', stockOut > 0);
  const payoutThreshold = threshold('PAYOUT_BACKLOG', 5);
  alert('payout_backlog', 'high', 'payouts', pendingPayouts, payoutThreshold, 'count', pendingPayouts >= payoutThreshold);
  const expectedDelivery = new Map<string, number>();
  for (const p of vendor.manualCourierParcels ?? []) if (!p.isStandalone && p.orderNo && p.deliveredAt) {
    const date = Date.parse(p.deliveredAt);
    if (Number.isFinite(date) && date <= now) expectedDelivery.set(p.orderNo, Math.max(date, expectedDelivery.get(p.orderNo) ?? date));
  }
  const overdueDays = threshold('COD_AGE_DAYS', 7, 365);
  const unsettled = reconciliation.findings.filter(f => f.check === 'cod' && f.status === 'unsettled' && f.orderNo);
  const overdue = unsettled.filter(f => f.orderNo && (expectedDelivery.get(f.orderNo) ?? Infinity) <= now - overdueDays * DAY).length;
  alert('cod_overdue', 'high', 'courier', overdue || !unsettled.some(f => !expectedDelivery.has(f.orderNo!)) ? overdue : null, 0, 'count', overdue > 0);
  alert('payment_pending', 'medium', 'payments', pendingPayments, 0, 'count', pendingPayments > 0);
  const unresolved = findingStatuses.filter(s => !['matched', 'unverified', 'unsettled'].includes(s)).reduce((sum, s) => sum + reconciliation.counts[s], 0);
  alert('reconciliation_gap', reconciliation.counts.unbalanced ? 'critical' : 'high', 'reconciliation', unresolved, 0, 'count', unresolved > 0);
  const apiLimit = threshold('API_FAILURES', 5);
  alert('api_failures', 'medium', 'analytics', Number.isFinite(firstEvent) ? apiFailures : null, apiLimit, 'count', apiFailures >= apiLimit);
  const failures = (accounting.ownerNotifications?.deliveries ?? []).filter(l => ['failed', 'bounced', 'complained', 'unknown'].includes(l.status) && keyOf(l.at) === today).length +
    getRecentNotificationEmailLogs(100).filter(l => l.status === 'failed' && keyOf(l.createdAt) === today).length +
    (accounting.smsGatewayOutbox ?? []).filter(l => l.status === 'failed' && keyOf(l.updatedAt) === today).length;
  alert('notification_failures', 'medium', 'notifications', failures, 0, 'count', failures > 0);
  const lockouts = admin.auditLogs.filter(e => e.actionCode === 'AUTH_ACCOUNT_LOCKED_5_ATTEMPTS' && keyOf(e.createdAt) === today).length;
  const lockoutLimit = threshold('SECURITY_LOCKOUTS', 1);
  alert('security_lockouts', 'high', 'security', lockouts, lockoutLimit, 'count', lockouts >= lockoutLimit);
  const filtered = findingStatus ? reconciliation.findings.filter(f => f.status === findingStatus) : reconciliation.findings;
  const selectedOrders = erp.orders.filter(o => inWindow(keyOf(o.createdAt), current));
  const statuses = new Map<string, number>();
  for (const order of selectedOrders) statuses.set(order.status, (statuses.get(order.status) ?? 0) + 1);
  const funnel = (['product_view', 'add_to_cart', 'checkout_step'] as const).map(step => ({ step,
    count: analyticsFull(current) ? analytics.filter(e => e.type === step && e.ts <= now && inWindow(dayKeyDhaka(e.ts), current)).length : null }));
  return { generatedAt: new Date(now).toISOString(), today: daily, yesterday: prior, period: selected, previous: comparison, balances,
    activeSessions: Number.isFinite(firstEvent) ? active.size : null,
    series: days(current).map(day => { const p = period({ start: day, end: day }); return { day, orders: p.orders, visitors: p.visitors, grossSalesPoisha: p.grossSalesPoisha, expensesPoisha: p.expensesPoisha, profitEstimatePoisha: p.profitEstimatePoisha }; }),
    orderStatuses: [...statuses].map(([status, count]) => ({ status, count })),
    inventory: { inStock: stockIn, lowStock: stockLow, outOfStock: stockOut }, funnel,
    recentOrders: [...selectedOrders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5).map(o => ({ orderNo: o.orderNo, status: o.status, subtotalPoisha: o.subtotalPoisha, createdAt: o.createdAt })),
    leaders: { products: top(productLeaders, invalidProducts), vendors: top(vendorLeaders, invalidVendors) }, alerts, alertCoverageGaps,
    alertOwners: admin.users.filter(u => u.isActive && u.roleSlug === 'super_admin').map(u => ({ id: u.userId, name: u.username })),
    openReviews: [...reviews.current.values()].filter(r => r.action !== 'resolve'), history: reviews.history,
    reconciliation: { counts: reconciliation.counts, trialBalance: reconciliation.trialBalance, accounts: reconciliation.accounts, findings: filtered.slice((page - 1) * 25, page * 25), page, total: filtered.length },
  };
}