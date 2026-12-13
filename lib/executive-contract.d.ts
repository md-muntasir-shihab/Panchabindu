export type ExecutiveRange = 'today' | 'yesterday' | '7' | '30' | '90' | 'custom';
export type ExecutiveModule = 'orders' | 'finance' | 'vendor' | 'payouts' | 'courier' | 'analytics' | 'stock' | 'customers' | 'payments' | 'notifications' | 'reconciliation' | 'security';
export type ExecutiveAlertCode = 'sales_drop' | 'expense_spike' | 'negative_margin' | 'status_rate' | 'stock_low' | 'stock_out' | 'payout_backlog' | 'cod_overdue' | 'payment_pending' | 'reconciliation_gap' | 'api_failures' | 'notification_failures' | 'security_lockouts';
export type ExecutiveFindingStatus = 'matched' | 'unmatched' | 'missing_ledger' | 'duplicate' | 'amount_mismatch' | 'unsettled' | 'unverified' | 'unbalanced';
export interface ExecutiveWindow { start: string; end: string }
export interface ExecutivePeriod {
  dates: ExecutiveWindow;
  orders: number;
  delivered: number;
  pendingConfirmation: number;
  returned: number;
  cancelled: number;
  grossSalesPoisha: number | null;
  commissionPoisha: number | null;
  marginPoisha: number | null;
  expensesPoisha: number | null;
  profitEstimatePoisha: number | null;
  identifiedCustomers: number;
  returningCustomers: number;
  visitors: number | null;
}
export interface ExecutiveFinding {
  id: string;
  layer: 'operational' | 'accounting' | 'external';
  status: ExecutiveFindingStatus;
  check: 'cod' | 'payout' | 'refund' | 'payment' | 'delivery_journal' | 'journal_balance' | 'order_line' | 'payment_journal' | 'expense_journal' | 'payout_journal' | 'remittance_journal' | 'refund_journal';
  record: string;
  orderNo?: string;
  expectedPoisha: number | null;
  observedPoisha: number | null;
}
export interface ExecutiveAlert {
  code: ExecutiveAlertCode;
  severity: 'critical' | 'high' | 'medium' | 'low';
  module: ExecutiveModule;
  actual: number;
  baseline: number | null;
  unit: 'count' | 'poisha' | 'bp';
}
export interface ExecutiveAuditEvent {
  id: string;
  action: 'capture' | 'acknowledge' | 'assign' | 'resolve';
  target: string;
  at: string;
  actor: string;
  note?: string;
  evidenceRef?: string;
  assignee?: string;
  counts?: Record<ExecutiveFindingStatus, number>;
}
export interface ExecutiveResponse {
  generatedAt: string;
  today: ExecutivePeriod;
  yesterday: ExecutivePeriod;
  period: ExecutivePeriod;
  previous: ExecutivePeriod;
  activeSessions: number | null;
  series: { day: string; orders: number; visitors: number | null; grossSalesPoisha: number | null; expensesPoisha: number | null; profitEstimatePoisha: number | null }[];
  orderStatuses: { status: string; count: number }[];
  inventory: { inStock: number; lowStock: number; outOfStock: number };
  recentOrders: { orderNo: string; status: string; subtotalPoisha: number; createdAt: string }[];
  funnel: { step: 'product_view' | 'add_to_cart' | 'checkout_step'; count: number | null }[];
  leaders: { products: ExecutiveLeader[]; vendors: ExecutiveLeader[] };
  balances: { pendingPoisha: number; lockedPoisha: number; availablePoisha: number; holdPoisha: number; estimatedCashPoisha: number; codReceivablePoisha: number; pendingPayouts: number; recordedPayoutPoisha: number | null; vendors: number; stockLow: number; stockOut: number };
  alerts: ExecutiveAlert[];
  alertCoverageGaps: ExecutiveAlertCode[];
  alertOwners: { id: string; name: string }[];
  openReviews: ExecutiveAuditEvent[];
  history: ExecutiveAuditEvent[];
  reconciliation: {
    findings: ExecutiveFinding[];
    counts: Record<ExecutiveFindingStatus, number>;
    total: number;
    page: number;
    trialBalance: { posted: number; debitPoisha: number | null; creditPoisha: number | null };
    accounts: { code: string; nameBn: string; nameEn: string; debitPoisha: number | null; creditPoisha: number | null; balancePoisha: number | null }[];
  };
}
export interface ExecutiveLeader { id: string; nameBn: string; nameEn: string; grossSalesPoisha: number }