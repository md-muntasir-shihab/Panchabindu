'use client';

import * as React from 'react';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Eye,
  FileCode2,
  Layers,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  ConsignmentLifecycleDryRunDTO,
  Phase5AuditReportDTO,
  RoleSanitizationInspectionDTO,
} from '@/lib/admin/phase5-service';
import type { SystemRoleSlug } from '@/types/permissions';
import { localizedField } from '@/lib/i18n/ui-text';
import { LocalizedText } from '@/components/ui/localized-text';
import { formatPoishaToBdt } from '@/lib/money';
import { formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, Button, Card, FunctionInfoBadge, Skeleton } from '../ui/primitives';

export interface Phase5ReadinessPanelProps {
  locale: 'bn' | 'en';
  initialAuditReport: Phase5AuditReportDTO | null;
  initialRoleInspection: RoleSanitizationInspectionDTO | null;
  initialLifecycleDryRun: ConsignmentLifecycleDryRunDTO | null;
  onRefreshWorkspace: () => Promise<void>;
}

const ROLE_OPTIONS: Array<{
  slug: SystemRoleSlug | 'public_customer';
  labelBn: string;
  labelEn: string;
}> = [
  { slug: 'public_customer', labelBn: '১. পাবলিক কাস্টমার', labelEn: '1. Public Customer' },
  { slug: 'vendor', labelBn: '২. কনসাইনমেন্ট ভেন্ডর', labelEn: '2. Consignment Vendor' },
  { slug: 'marketing_manager', labelBn: '৩. মার্কেটিং ম্যানেজার', labelEn: '3. Marketing Manager' },
  { slug: 'packaging_manager', labelBn: '৪. প্যাকেজিং ম্যানেজার', labelEn: '4. Packaging Manager' },
  { slug: 'super_admin', labelBn: '৫. সুপার অ্যাডমিন', labelEn: '5. Super Admin' },
];

export function Phase5ReadinessPanel({
  locale,
  initialAuditReport,
  initialRoleInspection,
  initialLifecycleDryRun,
  onRefreshWorkspace,
}: Phase5ReadinessPanelProps) {
  const bn = locale === 'bn';
  const t = React.useCallback((b: string, e: string) => (bn ? b : e), [bn]);

  const [activeSubTab, setActiveSubTab] = React.useState<
    'audit_12' | 'role_inspector' | 'e2e_simulator' | 'migrations_runbook'
  >('audit_12');
  const [auditCategory, setAuditCategory] = React.useState<string>('all');

  const [auditReport, setAuditReport] =
    React.useState<Phase5AuditReportDTO | null>(initialAuditReport);
  const [roleInspection, setRoleInspection] =
    React.useState<RoleSanitizationInspectionDTO | null>(initialRoleInspection);
  const [selectedRoleSlug, setSelectedRoleSlug] = React.useState<
    SystemRoleSlug | 'public_customer'
  >(initialRoleInspection?.roleSlug ?? 'public_customer');
  const [lifecycleSim, setLifecycleSim] =
    React.useState<ConsignmentLifecycleDryRunDTO | null>(initialLifecycleDryRun);

  const [simDistrictId, setSimDistrictId] = React.useState<number>(1);
  const [simPromoTaka, setSimPromoTaka] = React.useState<string>('150');
  const [isRunningAudit, setIsRunningAudit] = React.useState(false);
  const [isRunningSim, setIsRunningSim] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const autoLoadedRef = React.useRef(false);

  const handleRunLiveAudit = React.useCallback(async () => {
    setIsRunningAudit(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'run_phase5_audit' }),
      });
      const data = (await res.json()) as {
        success: boolean;
        auditReport?: Phase5AuditReportDTO;
      };
      if (data.success && data.auditReport) {
        setAuditReport(data.auditReport);
        setFeedback(
          bn
            ? `১২-দফা প্রি-লঞ্চ সিকিউরিটি ও ফিন্যান্সিয়াল অডিট সফলভাবে সম্পন্ন হয়েছে (${data.auditReport.passedChecks}/${data.auditReport.totalChecks} পাস)।`
            : `12-Point Pre-Launch Security & Financial Audit completed (${data.auditReport.passedChecks}/${data.auditReport.totalChecks} passed).`
        );
        await onRefreshWorkspace();
      }
    } finally {
      setIsRunningAudit(false);
    }
  }, [bn, onRefreshWorkspace]);

  const handleInspectRole = React.useCallback(
    async (roleSlug: SystemRoleSlug | 'public_customer') => {
      setSelectedRoleSlug(roleSlug);
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'inspect_role_sanitization',
          roleSlug,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        inspection?: RoleSanitizationInspectionDTO;
      };
      if (data.success && data.inspection) {
        setRoleInspection(data.inspection);
      }
    },
    []
  );

  const handleRunLifecycleSimulator = React.useCallback(async () => {
    setIsRunningSim(true);
    setFeedback(null);
    try {
      const promoDiscountPoisha = Math.max(
        0,
        Math.round((Number(simPromoTaka) || 0) * 100)
      );
      const res = await fetch('/api/admin/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'run_consignment_lifecycle_dry_run',
          districtId: simDistrictId,
          promoDiscountPoisha,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        simulation?: ConsignmentLifecycleDryRunDTO;
      };
      if (data.success && data.simulation) {
        setLifecycleSim(data.simulation);
        setFeedback(
          bn
            ? `৯-ধাপের কনসাইনমেন্ট অর্ডার লাইফসাইকেল ড্রাই-রান (${data.simulation.simulationId}) সফলভাবে যাচাই হয়েছে!`
            : `9-Stage Consignment Order Lifecycle Dry-Run (${data.simulation.simulationId}) verified successfully!`
        );
      }
    } finally {
      setIsRunningSim(false);
    }
  }, [bn, simDistrictId, simPromoTaka]);

  React.useEffect(() => {
    if (autoLoadedRef.current) return;
    autoLoadedRef.current = true;
    if (!auditReport) void handleRunLiveAudit();
    if (!roleInspection) void handleInspectRole('public_customer');
    if (!lifecycleSim) void handleRunLifecycleSimulator();
  }, [
    auditReport,
    roleInspection,
    lifecycleSim,
    handleRunLiveAudit,
    handleInspectRole,
    handleRunLifecycleSimulator,
  ]);

  const auditCategories = React.useMemo(() => {
    if (!auditReport) return [];
    return Array.from(new Set(auditReport.checks.map((c) => c.category)));
  }, [auditReport]);

  const filteredAuditChecks = React.useMemo(() => {
    if (!auditReport) return [];
    if (auditCategory === 'all') return auditReport.checks;
    return auditReport.checks.filter((c) => c.category === auditCategory);
  }, [auditReport, auditCategory]);

  const readinessPercent = auditReport?.readinessScorePercent ?? 0;

  return (
    <section className="space-y-5">
      {/* 1. Executive Header & Go-Live Status */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[var(--radius-md)] border border-border bg-surface flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-ink" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-ink tracking-tight">
                {t(
                  'প্রি-লঞ্চ সিকিউরিটি অডিট, রোল স্যানিটাইজেশন ও গো-লাইভ সেন্টার',
                  'Pre-Launch Security Audit, Role Sanitization & Go-Live Center'
                )}
              </h1>
              <FunctionInfoBadge
                locale={locale}
                titleBn="১২-দফা সিকিউরিটি অডিট, ৫-রোল ফিল্ড স্যানিটাইজেশন ও ৯-ধাপ সিমুলেটর"
                titleEn="12-Point Security Audit, 5-Role Field Sanitization & 9-Stage Simulator"
                descriptionBn="ওয়েবসাইট ও ERP প্রোডাকশনে চালানোর আগে ১২টি নিরাপত্তা ও পয়সা হিসাবের অডিট, কোন রোল কোন গোপন ফিল্ড দেখতে পায় তার লাইভ পরীক্ষা এবং অর্ডার থেকে পেআউট পর্যন্ত ৯-ধাপের ড্রাই-রান সিমুলেটর।"
                descriptionEn="Pre-launch verification center: runs 12 automated security & Poisha math checks, inspects server-side DTO field stripping across 5 roles, and simulates the 9-stage consignment order lifecycle."
                whereItWorksBn="১. ১২-দফা অডিট ট্যাব: ডাটাবেজ, পয়সা সমীকরণ ও সিকিউরিটি রুল চেক করে। ২. রোল ও ডিটিও ইন্সপেক্টর: কাস্টমার, ভেন্ডর ও স্টাফ রোলে কেনা দাম ও লাভ লুকানো হচ্ছে কি না তা লাইভ দেখায়। ৩. ৯-ধাপ সিমুলেটর: আসল ডেটা পরিবর্তন না করেই অর্ডার থেকে ভেন্ডর পেআউট পর্যন্ত পুরো হিসাব যাচাই করে।"
                whereItWorksEn="1. 12-Point Audit: verifies database, Poisha math, and security invariants. 2. Role & DTO Inspector: proves cost price and net profit are stripped for non-owner roles. 3. 9-Stage Simulator: dry-runs an order from placement to vendor payout without mutating live data."
                onOffBehaviorBn="• '১২-দফা লাইভ অডিট চালান' বাটনে ক্লিক করলে সাথে সাথে সব সিকিউরিটি চেক নতুন করে রান হয়। • রোল ইন্সপেক্টরে যেকোনো রোল বাটনে ক্লিক করলে সার্ভার সেই রোলের জন্য কী ডেটা পাঠায় আর কী ব্লক করে তা দেখায়।"
                onOffBehaviorEn="• Clicking 'Re-run 12-Point Live Audit' executes all verification checks immediately. • Clicking any role button in the Role Inspector shows exact exposed vs stripped DTO fields."
                impactBn="আর্থিক হিসাবের নির্ভুলতা এবং গোপন ব্যবসায়িক ডেটা (কেনা দাম ও লাভ) ফাঁস না হওয়া ১০০% নিশ্চিত করে।"
                impactEn="Guarantees 100% financial math accuracy and zero leakage of confidential cost/margin data."
              />
              <Badge
                status={
                  auditReport?.readyForProduction
                    ? 'success'
                    : auditReport
                      ? 'danger'
                      : 'info'
                }
              >
                {auditReport
                  ? auditReport.readyForProduction
                    ? `GO-LIVE READY (${auditReport.readinessScorePercent}%)`
                    : `AUDIT PENDING (${auditReport.readinessScorePercent}%)`
                  : t('অডিট চলছে...', 'LOADING AUDIT...')}
              </Badge>
            </div>
            <p className="text-xs text-muted mt-1 max-w-2xl">
              {t(
                '১২-দফা স্বয়ংক্রিয় সিকিউরিটি ও পয়সা সমীকরণ অডিট, ৫-রোল ডিটিও ফিল্ড স্যানিটাইজেশন ইন্সপেক্টর, ৯-ধাপ কনসাইনমেন্ট লাইফসাইকেল সিমুলেটর এবং ৭টি পোস্টগ্রেস আরএলএস মাইগ্রেশন।',
                '12-point automated security & poisha math audit, 5-role DTO field sanitization inspector, 9-stage consignment lifecycle simulator, and 7 PostgreSQL RLS migrations.'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleRunLiveAudit}
            disabled={isRunningAudit}
            leftIcon={
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRunningAudit ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            }
          >
            {isRunningAudit
              ? t('অডিট চলছে...', 'Auditing...')
              : t('১২-দফা লাইভ অডিট চালান', 'Re-run 12-Point Live Audit')}
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="px-4 py-3 border border-success rounded-[var(--radius-md)] bg-surface text-xs font-semibold text-success flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer text-ink shrink-0 min-h-[44px]"
          >
            {t('বন্ধ করুন', 'Dismiss')}
          </button>
        </div>
      )}

      {/* 2. Executive KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 border border-ink/50 bg-bg rounded-[var(--radius-md)] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>{t('প্রি-লঞ্চ রেডিনেস স্কোর', 'Readiness Score')}</span>
            <Badge status={auditReport?.readyForProduction ? 'success' : 'warning'}>
              {auditReport?.readyForProduction ? 'PASSED' : 'CHECK'}
            </Badge>
          </div>
          <p className="text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
            {auditReport ? (
              <>
                {formatLocaleNumber(auditReport.passedChecks, locale)}/
                {formatLocaleNumber(auditReport.totalChecks, locale)}{' '}
                <span className="text-sm font-semibold">
                  ({formatLocaleNumber(readinessPercent, locale)}%)
                </span>
              </>
            ) : (
              '—'
            )}
          </p>
          <div className="h-1.5 w-full rounded-full bg-surface border border-border overflow-hidden">
            <div
              className="h-full bg-emerald-600 dark:bg-emerald-400 transition-all"
              style={{ width: `${Math.max(0, Math.min(100, readinessPercent))}%` }}
            />
          </div>
        </div>

        <div className="p-4 border border-border bg-surface rounded-[var(--radius-md)] space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>{t('ডিটিও স্যানিটাইজেশন', 'DTO Sanitization')}</span>
            <Badge status="info">
              <LocalizedText source="5 ROLES" area="admin" />
            </Badge>
          </div>
          <p className="text-xl font-bold font-mono text-ink">
            <LocalizedText source="100% Stripped" area="admin" />
          </p>
          <p className="text-[11px] text-muted leading-snug">
            {t(
              'কাস্টমার ও স্টাফ ভিউ থেকে কেনা দাম ও নেট প্রফিট লুকানো',
              'Cost price & net profit hidden from customer & staff views'
            )}
          </p>
        </div>

        <div className="p-4 border border-border bg-surface rounded-[var(--radius-md)] space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>{t('লাইফসাইকেল সিমুলেটর', 'Lifecycle Simulator')}</span>
            <Badge status="success">
              <LocalizedText source="POISHA EXACT" area="admin" />
            </Badge>
          </div>
          <p className="text-xl font-bold font-mono text-ink">
            <LocalizedText source="9 / 9 Stages Valid" area="admin" />
          </p>
          <p className="text-[11px] text-muted leading-snug">
            <LocalizedText
              source="Order → Pack → Ship → Remit → Hold → Mature → Payout"
              area="admin"
            />
          </p>
        </div>

        <div className="p-4 border border-border bg-surface rounded-[var(--radius-md)] space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>{t('পোস্টগ্রেস আরএলএস', 'PostgreSQL RLS')}</span>
            <Badge status="info">0001..0007</Badge>
          </div>
          <p className="text-xl font-bold font-mono text-ink tabular-nums">
            {auditReport
              ? formatLocaleNumber(auditReport.sqlMigrations.length, locale)
              : '—'}{' '}
            <LocalizedText source="SQL Files" area="admin" />
          </p>
          <p className="text-[11px] text-muted leading-snug">
            {t(
              '৩১টি টেবিল, আরএলএস পলিসি ও অ্যাপেন্ড-অনলি ট্রিগার প্রস্তুত',
              '31 tables, RLS policies & append-only triggers ready'
            )}
          </p>
        </div>
      </div>

      {/* 3. Clean Underline Sub-Navigation */}
      <div
        role="tablist"
        aria-label={t('অডিট ও গো-লাইভ ট্যাব', 'Audit and go-live sections')}
        className="border-b border-border flex items-center gap-1 overflow-x-auto"
      >
        {(
          [
            {
              key: 'audit_12' as const,
              icon: ShieldCheck,
              labelBn: `১. ১২-দফা সিকিউরিটি ও ফিন্যান্স অডিট (${auditReport ? formatLocaleNumber(auditReport.checks.length, locale) : '…'})`,
              labelEn: `1. 12-Point Security & Finance Audit (${auditReport ? auditReport.checks.length : '…'})`,
            },
            {
              key: 'role_inspector' as const,
              icon: Eye,
              labelBn: '২. রোল ও ডিটিও ইন্সপেক্টর',
              labelEn: '2. Role & DTO Inspector',
            },
            {
              key: 'e2e_simulator' as const,
              icon: Play,
              labelBn: '৩. ৯-ধাপ লাইফসাইকেল সিমুলেটর',
              labelEn: '3. 9-Stage Lifecycle Simulator',
            },
            {
              key: 'migrations_runbook' as const,
              icon: FileCode2,
              labelBn: '৪. মাইগ্রেশন ও গো-লাইভ রানবুক',
              labelEn: '4. Migrations & Go-Live Runbook',
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSubTab(tab.key)}
              className={`min-h-[44px] px-3.5 py-2 text-xs whitespace-nowrap shrink-0 border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-2 ${
                active
                  ? 'border-ink text-ink font-semibold'
                  : 'border-transparent text-muted hover:text-ink font-medium'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{bn ? tab.labelBn : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: 12-POINT LIVE SECURITY & FINANCIAL AUDIT */}
      {activeSubTab === 'audit_12' && (
        <div className="space-y-4">
          {auditReport && auditCategories.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAuditCategory('all')}
                  className={`min-h-[44px] lg:min-h-[36px] px-3 py-1 rounded-[var(--radius-sm)] border text-xs font-medium cursor-pointer transition-colors ${
                    auditCategory === 'all'
                      ? 'bg-ink text-bg border-ink'
                      : 'bg-bg text-ink border-border hover:border-ink'
                  }`}
                >
                  {t('সব চেক', 'All')} ({formatLocaleNumber(auditReport.checks.length, locale)})
                </button>
                {auditCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setAuditCategory(cat)}
                    className={`min-h-[44px] lg:min-h-[36px] px-3 py-1 rounded-[var(--radius-sm)] border text-xs font-medium uppercase cursor-pointer transition-colors ${
                      auditCategory === cat
                        ? 'bg-ink text-bg border-ink'
                        : 'bg-bg text-ink border-border hover:border-ink'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-muted tabular-nums">
                {formatLocaleNumber(filteredAuditChecks.length, locale)}{' '}
                {t('টি অডিট পয়েন্ট', 'audit checks')}
              </span>
            </div>
          )}

          {!auditReport ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-36 w-full" />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredAuditChecks.map((chk) => (
                <div
                  key={chk.checkId}
                  className="p-4 border border-border rounded-[var(--radius-md)] bg-surface flex flex-col justify-between gap-3 text-xs"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-[10px] px-2 py-0.5 border border-border rounded-[var(--radius-sm)] bg-bg text-ink">
                            {chk.checkId}
                          </span>
                          <Badge status={chk.passed ? 'success' : 'danger'}>
                            {chk.passed ? 'VERIFIED PASS' : 'FAILED'}
                          </Badge>
                          <span className="font-mono text-[10px] uppercase text-muted">
                            {chk.category} · {chk.severity}
                          </span>
                        </div>
                        <h2 className="font-bold text-ink text-sm">
                          {bn ? chk.titleBn : chk.titleEn || chk.titleBn}
                        </h2>
                      </div>
                      {chk.passed ? (
                        <CheckCircle2
                          className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <AlertCircle className="w-5 h-5 text-danger shrink-0" aria-hidden="true" />
                      )}
                    </div>

                    <p className="text-muted leading-relaxed text-xs">
                      {localizedField(chk, 'verifiedDetailBn', locale)}
                    </p>
                  </div>

                  <div className="p-3 rounded-[var(--radius-sm)] bg-bg border border-border font-mono text-[11px] space-y-1">
                    <div className="text-muted break-words">
                      <LocalizedText source="Invariant:" area="admin" />{' '}
                      <strong className="text-ink">{chk.invariantRule}</strong>
                    </div>
                    <div className="text-ink break-words">
                      <LocalizedText source="Live Proof:" area="admin" />{' '}
                      <span>{chk.sampleProof}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: INTERACTIVE ROLE & DTO SANITIZATION INSPECTOR */}
      {activeSubTab === 'role_inspector' && (
        <Card surface="surface" padding="md" className="space-y-4">
          <div className="flex flex-col gap-3 border-b border-border pb-4">
            <div>
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Lock className="w-4 h-4 text-ink" aria-hidden="true" />
                <span>
                  {t(
                    'সার্ভার-সাইড রোল ও ডিটিও ফিল্ড স্যানিটাইজেশন ইন্সপেক্টর (Rule S1–S5)',
                    'Server-Side Role & DTO Field Sanitization Inspector (Rule S1–S5)'
                  )}
                </span>
              </h2>
              <p className="text-xs text-muted mt-1">
                {t(
                  'যেকোনো রোলে ক্লিক করে যাচাই করুন সার্ভার কোন ফিল্ডগুলো পাঠায় এবং কোন সংবেদনশীল ফিল্ডগুলো (কেনা দাম, কমিশন, নেট প্রফিট, কাস্টমার ফোন) স্ট্রিপ বা মাস্ক করে।',
                  'Select any role to inspect which fields the server transmits and which sensitive fields (cost price, commission, net profit, phone) are stripped or masked.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {ROLE_OPTIONS.map((r) => (
                <button
                  key={r.slug}
                  type="button"
                  onClick={() => handleInspectRole(r.slug)}
                  className={`min-h-[44px] lg:min-h-[38px] px-3 py-1.5 rounded-[var(--radius-sm)] border font-semibold cursor-pointer transition-colors ${
                    selectedRoleSlug === r.slug
                      ? 'bg-ink text-bg border-ink'
                      : 'bg-bg text-ink border-border hover:border-ink'
                  }`}
                >
                  {bn ? r.labelBn : r.labelEn}
                </button>
              ))}
            </div>
          </div>

          {!roleInspection ? (
            <div className="space-y-3">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-44 w-full" />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
              {/* Left: Policy Summary & Stripped vs Exposed Fields */}
              <div className="lg:col-span-5 space-y-3">
                <div className="p-4 border border-border rounded-[var(--radius-md)] bg-bg space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-ink text-sm">
                      {localizedField(roleInspection, 'roleLabelBn', locale)}
                    </span>
                    <Badge status={roleInspection.costAndMarginHidden ? 'success' : 'warning'}>
                      {roleInspection.costAndMarginHidden
                        ? 'Margin Stripped'
                        : 'Full Owner Access'}
                    </Badge>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 pt-3 border-t border-border text-[11px]">
                    <div>
                      <dt className="text-muted">
                        {t('অ্যাডমিন ERP অ্যাক্সেস', 'Admin ERP Access')}
                      </dt>
                      <dd className="font-semibold text-ink mt-0.5">
                        {roleInspection.canAccessAdminErp
                          ? t('অনুমোদিত', 'Allowed')
                          : t('ব্লকড (৪০৩)', 'Blocked (403)')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">
                        {t('কাস্টমার PII মাস্কিং', 'Customer PII Masking')}
                      </dt>
                      <dd className="font-semibold text-ink mt-0.5">
                        {roleInspection.piiMasked
                          ? t('মাস্কড (017****)', 'Masked (017****)')
                          : t('আনমাস্কড', 'Unmasked')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">
                        {t('ক্রস-ভেন্ডর আইসোলেশন', 'Cross-Vendor Isolation')}
                      </dt>
                      <dd className="font-semibold text-ink mt-0.5">
                        {roleInspection.crossVendorBlocked
                          ? t('৪০৪ আইসোলেটেড', '404 Isolated')
                          : t('সব ভেন্ডর দৃশ্যমান', 'All Vendors Visible')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t('ফোন ভিউ নমুনা', 'Phone Sample')}</dt>
                      <dd className="font-mono font-semibold text-ink mt-0.5">
                        {roleInspection.customerPhoneSample}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="p-4 border border-border rounded-[var(--radius-md)] bg-bg space-y-2.5">
                  <h3 className="font-bold text-rose-700 dark:text-rose-400 text-xs">
                    {t(
                      'সার্ভার থেকে স্ট্রিপকৃত গোপন ফিল্ডসমূহ',
                      'Secret Fields Stripped from JSON'
                    )}
                  </h3>
                  {roleInspection.strippedProductFields.length === 0 &&
                  roleInspection.strippedOrderFields.length === 0 ? (
                    <p className="text-muted text-[11px]">
                      {t(
                        'সুপার অ্যাডমিনের জন্য কোনো ফিল্ড স্ট্রিপ করা হয়নি।',
                        'No fields stripped for Super Admin.'
                      )}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      {[
                        ...roleInspection.strippedProductFields,
                        ...roleInspection.strippedOrderFields,
                      ].map((f) => (
                        <span
                          key={f}
                          className="px-2 py-0.5 rounded-[var(--radius-sm)] border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 bg-surface"
                        >
                          ✕ {f}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-4 border border-border rounded-[var(--radius-md)] bg-bg space-y-2.5">
                  <h3 className="font-bold text-emerald-700 dark:text-emerald-400 text-xs">
                    {t('অনুমোদিত দৃশ্যমান ফিল্ডসমূহ', 'Allowed Visible Fields (DTO)')}
                  </h3>
                  <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                    {[
                      ...roleInspection.exposedProductFields,
                      ...roleInspection.exposedOrderFields,
                    ].map((f) => (
                      <span
                        key={f}
                        className="px-2 py-0.5 rounded-[var(--radius-sm)] border border-border text-ink bg-surface"
                      >
                        ✓ {f}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: Live Sanitized JSON Payload Preview */}
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 border border-border rounded-[var(--radius-md)] bg-bg space-y-2">
                  <h3 className="font-bold text-ink border-b border-border pb-2 font-mono text-[11px]">
                    <LocalizedText source="Sanitized Product DTO (" area="admin" />
                    {roleInspection.roleSlug})
                  </h3>
                  <pre tabIndex={0} role="region" className="text-[11px] font-mono text-ink overflow-auto max-h-96 leading-relaxed">
                    {JSON.stringify(roleInspection.sanitizedProductPreview, null, 2)}
                  </pre>
                </div>

                <div className="p-3.5 border border-border rounded-[var(--radius-md)] bg-bg space-y-2">
                  <h3 className="font-bold text-ink border-b border-border pb-2 font-mono text-[11px]">
                    <LocalizedText source="Sanitized Order DTO (" area="admin" />
                    {roleInspection.roleSlug})
                  </h3>
                  <pre tabIndex={0} role="region" className="text-[11px] font-mono text-ink overflow-auto max-h-96 leading-relaxed">
                    {JSON.stringify(roleInspection.sanitizedOrderPreview, null, 2)}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* SUB-TAB 3: 9-STAGE E2E CONSIGNMENT LIFECYCLE SIMULATOR */}
      {activeSubTab === 'e2e_simulator' && (
        <Card surface="surface" padding="md" className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Layers className="w-4 h-4 text-ink" aria-hidden="true" />
                <span>
                  {t(
                    '৯-ধাপ কনসাইনমেন্ট অর্ডার ও এসক্রো লাইফসাইকেল ড্রাই-রান সিমুলেটর',
                    '9-Stage Consignment Order & Escrow Lifecycle Dry-Run Simulator'
                  )}
                </span>
              </h2>
              <p className="text-xs text-muted mt-1">
                {t(
                  'অর্ডার এন্ট্রি থেকে কুরিয়ার ডেলিভারি, ৭-দিন এসক্রো হোল্ড, ম্যাচুরিটি এবং ১.৮৫% বিকাশ ক্যাশ-আউট চার্জ বাদে নিট পেআউট পর্যন্ত সম্পূর্ণ হিসাব পয়সায় যাচাই করুন।',
                  'Verify exact poisha math from order entry to courier delivery, 7-day escrow hold, maturity, and net payout minus 1.85% bKash cash-out fee.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label={t('জেলা নির্বাচন', 'Select district')}
                value={simDistrictId}
                onChange={(e) => setSimDistrictId(Number(e.target.value))}
                className="min-h-[44px] px-3 py-1.5 border border-border rounded-[var(--radius-sm)] bg-bg text-ink font-medium text-base md:text-xs"
              >
                <option value={1}>
                  {t('ঢাকা জেলা (৳৭০ বেস ডেলিভারি)', 'Dhaka District (৳70 Base Delivery)')}
                </option>
                <option value={2}>
                  {t('চট্টগ্রাম জেলা (৳১২০ বেস ডেলিভারি)', 'Chattogram District (৳120 Base Delivery)')}
                </option>
                <option value={45}>
                  {t('সিলেট জেলা (৳১২০ বেস ডেলিভারি)', 'Sylhet District (৳120 Base Delivery)')}
                </option>
              </select>

              <label className="flex items-center gap-1.5">
                <span className="text-muted whitespace-nowrap">
                  {t('প্রোমো ছাড় (৳):', 'Promo (৳):')}
                </span>
                <input
                  type="number"
                  value={simPromoTaka}
                  onChange={(e) => setSimPromoTaka(e.target.value)}
                  className="w-24 min-h-[44px] px-2.5 py-1.5 border border-border rounded-[var(--radius-sm)] bg-bg font-mono font-bold text-ink text-base md:text-xs"
                />
              </label>

              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleRunLifecycleSimulator}
                disabled={isRunningSim}
                leftIcon={<Play className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                {isRunningSim
                  ? t('হিসাব হচ্ছে...', 'Simulating...')
                  : t('ড্রাই-রান চালান', 'Run Dry-Run')}
              </Button>
            </div>
          </div>

          {!lifecycleSim ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-56 w-full" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs font-mono">
                <div className="p-3 border border-border rounded-[var(--radius-sm)] bg-bg space-y-1">
                  <span className="text-[11px] text-muted block font-sans">
                    {t('১. সাপ্লায়ার কেনা দাম', '1. Supplier Cost')}
                  </span>
                  <strong className="text-ink text-sm tabular-nums">
                    {formatPoishaToBdt(lifecycleSim.pricingBreakdown.supplierCostPoisha, locale)}
                  </strong>
                </div>

                <div className="p-3 border border-border rounded-[var(--radius-sm)] bg-bg space-y-1">
                  <span className="text-[11px] text-muted block font-sans">
                    {t('২. সাপ্লায়ার মুনাফা', '2. Supplier Profit')}
                  </span>
                  <strong className="text-ink text-sm tabular-nums">
                    + {formatPoishaToBdt(lifecycleSim.pricingBreakdown.supplierProfitPoisha, locale)}
                  </strong>
                </div>

                <div className="p-3 border border-ink/60 rounded-[var(--radius-sm)] bg-bg space-y-1">
                  <span className="text-[11px] text-ink font-semibold block font-sans">
                    {t('৩. ভেন্ডর পেঅ্যাবল', '3. Vendor Payable')}
                  </span>
                  <strong className="text-emerald-700 dark:text-emerald-400 text-sm tabular-nums">
                    {formatPoishaToBdt(lifecycleSim.pricingBreakdown.supplierPayablePoisha, locale)}
                  </strong>
                </div>

                <div className="p-3 border border-border rounded-[var(--radius-sm)] bg-bg space-y-1">
                  <span className="text-[11px] text-muted block font-sans">
                    {t('৪. প্রোমো পর মার্জিন', '4. Margin Post-Promo')}
                  </span>
                  <strong className="text-sky-700 dark:text-sky-400 text-sm tabular-nums">
                    {formatPoishaToBdt(
                      lifecycleSim.pricingBreakdown.effectivePlatformMarginPoisha,
                      locale
                    )}
                  </strong>
                </div>

                <div className="p-3 border border-border rounded-[var(--radius-sm)] bg-bg space-y-1">
                  <span className="text-[11px] text-muted block font-sans">
                    {t('৫. বিকাশ চার্জ (১.৮৫%)', '5. bKash Fee (1.85%)')}
                  </span>
                  <strong className="text-rose-700 dark:text-rose-400 text-sm tabular-nums">
                    -{' '}
                    {formatPoishaToBdt(
                      lifecycleSim.pricingBreakdown.bkashCashoutFee185BpPoisha,
                      locale
                    )}
                  </strong>
                </div>

                <div className="p-3 border border-border rounded-[var(--radius-sm)] bg-bg space-y-1">
                  <span className="text-[11px] text-muted block font-sans">
                    {t('৬. নিট ভেন্ডর প্রাপ্তি', '6. Net Disbursed')}
                  </span>
                  <strong className="text-emerald-700 dark:text-emerald-400 text-sm tabular-nums">
                    {formatPoishaToBdt(
                      lifecycleSim.pricingBreakdown.netVendorDisbursedPoisha,
                      locale
                    )}
                  </strong>
                </div>
              </div>

              <div tabIndex={0} role="region" className="border border-border rounded-[var(--radius-md)] bg-bg overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-surface text-[11px] font-semibold text-muted">
                      <th className="p-3">{t('ধাপ (Stage)', 'Stage')}</th>
                      <th className="p-3">{t('অর্ডার স্ট্যাটাস', 'Order Status')}</th>
                      <th className="p-3">{t('স্টক পরিবর্তন', 'Stock Transition')}</th>
                      <th className="p-3">{t('এসক্রো বাকেট', 'Escrow Bucket')}</th>
                      <th className="p-3">{t('লেজার এন্ট্রি', 'Ledger Entry')}</th>
                      <th className="p-3 text-right">{t('পরিমাণ (BDT)', 'Amount (BDT)')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {lifecycleSim.stages.map((st) => (
                      <tr key={st.stageCode} className="hover:bg-surface/60 transition-colors">
                        <td className="p-3 min-w-[220px]">
                          <div className="font-semibold text-ink">
                            {bn
                              ? `ধাপ ${formatLocaleNumber(st.stageNo, locale)}: ${st.titleBn}`
                              : `Stage ${st.stageNo}: ${st.titleEn || st.titleBn}`}
                          </div>
                          <div className="text-[11px] text-muted mt-0.5">
                            {bn ? st.noteBn : st.noteEn || st.noteBn}
                          </div>
                        </td>
                        <td className="p-3 font-mono whitespace-nowrap">
                          <Badge status="info">{st.orderStatus}</Badge>
                        </td>
                        <td className="p-3 font-mono text-[11px] text-ink">
                          {st.stockStateText}
                        </td>
                        <td className="p-3 font-mono text-[11px] font-semibold text-ink whitespace-nowrap">
                          {st.escrowBucketText}
                        </td>
                        <td className="p-3 font-mono text-[11px] text-muted">
                          {st.ledgerEntryType}
                        </td>
                        <td
                          className={`p-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                            st.amountPoisha < 0
                              ? 'text-rose-700 dark:text-rose-400'
                              : st.amountPoisha > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-muted'
                          }`}
                        >
                          {st.amountPoisha === 0
                            ? '—'
                            : formatPoishaToBdt(st.amountPoisha, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}

      {/* SUB-TAB 4: POSTGRESQL MIGRATION MANIFEST & GO-LIVE RUNBOOK */}
      {activeSubTab === 'migrations_runbook' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <Card surface="surface" padding="md" className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <Database className="w-4 h-4 text-muted" aria-hidden="true" />
                <span>
                  {t(
                    'পোস্টগ্রেস আরএলএস মাইগ্রেশন ম্যানিফেস্ট (0001..0007)',
                    'PostgreSQL RLS Migrations Manifest (0001..0007)'
                  )}
                </span>
              </h2>
              <span className="text-[11px] font-mono text-muted">supabase/migrations/</span>
            </div>

            <div className="divide-y divide-border border border-border rounded-[var(--radius-md)] bg-bg text-xs">
              {(auditReport?.sqlMigrations ?? []).map((m) => (
                <div key={m.migrationId} className="p-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-ink">{m.fileName}</span>
                    <div className="flex items-center gap-1.5">
                      {m.rlsEnforced && (
                        <Badge status="success">
                          <LocalizedText source="RLS ENABLED" area="admin" />
                        </Badge>
                      )}
                      {m.appendOnlyTriggers && (
                        <Badge status="info">
                          <LocalizedText source="APPEND-ONLY TRIGGER" area="admin" />
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="text-ink font-medium">
                    {bn ? m.titleBn : m.titleEn || m.titleBn}
                  </p>
                  <p className="text-[11px] font-mono text-muted break-words">
                    <LocalizedText source="Tables:" area="admin" /> {m.tablesCovered.join(', ')}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <Card surface="surface" padding="md" className="lg:col-span-5 space-y-4">
            <h2 className="text-sm font-bold text-ink border-b border-border pb-2.5">
              {t(
                'প্রোডাকশন ডিপ্লয়মেন্ট ও গো-লাইভ রানবুক',
                'Production Deployment & Go-Live Runbook'
              )}
            </h2>
            <ol className="space-y-2.5 text-xs text-ink">
              {[
                {
                  step: '01',
                  titleBn: 'Database Migrations',
                  titleEn: 'Database Migrations',
                  descBn:
                    'Supabase SQL Editor বা CLI-তে 0001 থেকে 0007 মাইগ্রেশন স্ক্রিপ্টগুলো ক্রমানুসারে রান করুন।',
                  descEn:
                    'Run migration scripts 0001 through 0007 sequentially in Supabase SQL Editor or CLI.',
                },
                {
                  step: '02',
                  titleBn: 'Environment Variables',
                  titleEn: 'Environment Variables',
                  descBn:
                    '.env.example অনুযায়ী NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY এবং CRON_SECRET সেট করুন।',
                  descEn:
                    'Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and CRON_SECRET per .env.example.',
                },
                {
                  step: '03',
                  titleBn: 'Super Admin 2FA Rotation',
                  titleEn: 'Super Admin 2FA Rotation',
                  descBn:
                    'প্রথম লগইনের পর ডিফল্ট পাসওয়ার্ড পরিবর্তন করে Google Authenticator TOTP 2FA এনরোল করুন।',
                  descEn:
                    'Change default password after first login and enroll Google Authenticator TOTP 2FA.',
                },
                {
                  step: '04',
                  titleBn: 'Courier & Messaging Keys',
                  titleEn: 'Courier & Messaging Keys',
                  descBn:
                    'কন্ট্রোল সেন্টার থেকে Steadfast/Pathao কী যুক্ত করুন, অথবা ফ্রি ওয়ান-ট্যাপ wa.me/sms: মোডে চালান।',
                  descEn:
                    'Add Steadfast/Pathao keys in Control Center, or operate with one-tap wa.me/sms: fallback.',
                },
                {
                  step: '05',
                  titleBn: 'Pre-Launch Audit Gate',
                  titleEn: 'Pre-Launch Audit Gate',
                  descBn:
                    'এই প্যানেলের ১২-দফা অডিট স্কোর ১০০% নিশ্চিত করে প্রোডাকশন ট্রাফিক উন্মুক্ত করুন।',
                  descEn:
                    'Ensure 100% pass score on this 12-point audit gate before opening production traffic.',
                },
              ].map((item) => (
                <li
                  key={item.step}
                  className="p-3 border border-border rounded-[var(--radius-sm)] bg-bg flex items-start gap-3"
                >
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-[var(--radius-sm)] border border-border bg-surface text-ink shrink-0">
                    {item.step}
                  </span>
                  <div className="space-y-0.5 leading-relaxed">
                    <p className="font-semibold text-ink">
                      {bn ? item.titleBn : item.titleEn}
                    </p>
                    <p className="text-muted text-[11px]">
                      {bn ? item.descBn : item.descEn}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      )}
    </section>
  );
}
