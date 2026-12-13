import type { ExecutivePeriod, ExecutiveRange, ExecutiveWindow } from '../../../../../../lib/executive-contract';
import { dayKeyDhaka } from '../analytics/analytics-maintenance';
import { calculateAutoNetProfit } from '../money';
import type { OrderGridRowDTO } from '../../types/domain';
import type { readPhase4CStore } from './phase4c-service';
import type { ReturnResolutionRecord } from './phase4b-service';

export const DAY = 86_400_000;
export const keyOf = (value: string) => {
  const time = Date.parse(value);
  return Number.isFinite(time) ? dayKeyDhaka(time) : '';
};
export const shiftDay = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export const inWindow = (day: string, window: ExecutiveWindow) => day >= window.start && day <= window.end;
export const validDay = (value: string | null): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && shiftDay(value, 0) === value;

export function resolveExecutiveWindows(range: ExecutiveRange, today: string, start: string | null, end: string | null) {
  const last = range === 'yesterday' ? shiftDay(today, -1) : today;
  const span = range === 'custom' ? 0 : Number(range) || 1;
  const window = range === 'custom' ? { start, end } : { start: shiftDay(last, 1 - span), end: last };
  if (!validDay(window.start) || !validDay(window.end) || window.start > window.end || window.end > today) return null;
  const days = (Date.parse(window.end) - Date.parse(window.start)) / DAY + 1;
  if (days > 90) return null;
  return { current: { start: window.start, end: window.end }, previous: { start: shiftDay(window.start, -days), end: shiftDay(window.start, -1) }, days };
}

export function sumPoisha(values: Iterable<number | null | undefined>): number | null {
  let total = 0;
  for (const value of values) {
    if (value == null || !Number.isSafeInteger(value) || !Number.isSafeInteger(total + value)) return null;
    total += value;
  }
  return total;
}

type Expense = ReturnType<typeof readPhase4CStore>['expenses'][number];

/** Created-date cohorts and current status are intentional: do not substitute createdAt for deliveredAt. */
export function summarizePeriod(dates: ExecutiveWindow, orders: OrderGridRowDTO[], expenses: Expense[], returns: ReturnResolutionRecord[], returning: ReadonlyMap<string, string>, visitors: number | null): ExecutivePeriod {
  const delivered = orders.filter(o => o.status === 'delivered');
  const sales = sumPoisha(delivered.map(o => o.subtotalPoisha));
  const payable = sumPoisha(delivered.map(o => o.snapTotalSupplierPayablePoisha));
  const discount = sumPoisha(delivered.map(o => o.discountPoisha));
  const recordedExpenses = sumPoisha(expenses.map(e => e.amountPoisha));
  const damage = sumPoisha(returns.map(r => r.platformLossPoisha));
  const commission = sales === null || payable === null ? null : sumPoisha([sales, -payable]);
  const margin = commission === null || discount === null ? null : sumPoisha([commission, -discount]);
  const deductions = sumPoisha([recordedExpenses, damage]);
  const netIsSafe = margin !== null && deductions !== null && sumPoisha([margin, -deductions]) !== null;
  // The engine subtracts each recorded expense once, regardless of category. Return resolutions stay separate.
  const profit = netIsSafe && sales !== null && payable !== null && discount !== null && recordedExpenses !== null && damage !== null
    ? calculateAutoNetProfit({ grossDeliveredSalesPoisha: sales, supplierPayablePoisha: payable, promoDiscountPoisha: discount,
      adSpendPoisha: 0, packagingCostPoisha: 0, unrecoveredCourierChargePoisha: 0, returnLossPoisha: 0, damageLossPoisha: damage, otherExpensePoisha: recordedExpenses }).netProfitPoisha
    : null;
  const customers = new Set(orders.flatMap(o => o.customerId ? [o.customerId] : []));
  return {
    dates, orders: orders.length, delivered: delivered.length, pendingConfirmation: orders.filter(o => o.status === 'pending_confirmation').length,
    returned: orders.filter(o => o.status === 'returned').length, cancelled: orders.filter(o => o.status === 'cancelled').length,
    grossSalesPoisha: sales, commissionPoisha: commission, marginPoisha: margin, expensesPoisha: recordedExpenses, profitEstimatePoisha: profit,
    identifiedCustomers: customers.size, returningCustomers: [...customers].filter(id => (returning.get(id) ?? dates.start) < dates.start).length, visitors,
  };
}