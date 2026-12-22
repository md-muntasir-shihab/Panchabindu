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
  const [requestError, setRequestError] = React.useState<string | null>(null);
  const autoLoadedRef = React.useRef(false);
  const roleRequestRef = React.useRef(0);

  const handleRunLiveAudit = React.useCallback(async () => {
    setIsRunningAudit(true);
    setFeedback(null);
    setRequestError(null);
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
      if (res.ok && data.success && data.auditReport) {
        setAuditReport(data.auditReport);
        setFeedback(
          bn
            ? `অডিট সম্পন্ন: ${data.auditReport.passedChecks}/${data.auditReport.totalChecks} চেক পাস।`
            : `Audit completed: ${data.auditReport.passedChecks}/${data.auditReport.totalChecks} checks passed.`
        );
        await onRefreshWorkspace();
      } else {
        throw new Error('audit failed');
      }
    } catch {
      setRequestError(bn ? 'অডিট চালানো যায়নি। আবার চেষ্টা করুন; আগের ফলাফল থাকলে সেটি পুরোনো।' : 'Audit failed. Retry; any displayed result is from an earlier run.');
    } finally {
      setIsRunningAudit(false);
    }
  }, [bn, onRefreshWorkspace]);

  const handleInspectRole = React.useCallback(
    async (roleSlug: SystemRoleSlug | 'public_customer') => {
      setSelectedRoleSlug(roleSlug);
      setRoleInspection(null);
      setRequestError(null);
      const requestId = ++roleRequestRef.current;
      try {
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
        if (requestId !== roleRequestRef.current) return;
        if (res.ok && data.success && data.inspection && data.inspection.roleSlug === roleSlug) {
          setRoleInspection(data.inspection);
        } else {
          throw new Error('inspection failed');
        }
      } catch {
        if (requestId === roleRequestRef.current) setRequestError(bn ? 'রোল পরিদর্শন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।' : 'Role inspection failed. Please retry.');
      }
    },
    [bn]
  );

  const handleRunLifecycleSimulator = React.useCallback(async () => {
    setIsRunningSim(true);
    setFeedback(null);
    setRequestError(null);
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
      if (res.ok && data.success && data.simulation) {
        setLifecycleSim(data.simulation);
        setFeedback(
          bn
            ? `ড্রাই-রান সম্পন্ন (${data.simulation.simulationId}); এটি বাস্তব লেনদেন নয়।`
            : `Dry run completed (${data.simulation.simulationId}); no real transaction was tested.`
        );
      } else {
        throw new Error('simulation failed');
      }
    } catch {
      setRequestError(bn ? 'সিমুলেশন ব্যর্থ হয়েছে। আগের ফলাফল থাকলে সেটি পুরোনো।' : 'Simulation failed. Any displayed result is from an earlier run.');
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
    <section className="space-y-6 pb-4">
      {/* 1. Executive Header & Go-Live Status */}
      <div className="relative overflow-hidden rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50 via-surface to-surface p-5 shadow-sm dark:border-emerald-900/60 dark:from-emerald-950/40 sm:p-7">
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-100 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
            <ShieldCheck className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">{t('লঞ্চ রেডিনেস · ফেজ ৫', 'Launch readiness · Phase 5')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold leading-snug tracking-tight text-ink sm:text-2xl">
                {t(
                  'প্রি-লঞ্চ সিকিউরিটি অডিট, রোল স্যানিটাইজেশন ও গো-লাইভ সেন্টার',
                  'Pre-Launch Security Audit, Role Sanitization & Go-Live Center'
                )}
              </h1>
              <FunctionInfoBadge
                locale={locale}
                titleBn="সিকিউরিটি অডিট, রোল পরিদর্শন ও সিমুলেটর"
                titleEn="Security audit, role inspector and simulator"
                descriptionBn="নির্বাচিত স্বয়ংক্রিয় চেক, নমুনা রোল স্যানিটাইজেশন ও লাইফসাইকেল সিমুলেশন দেখায়।"
                descriptionEn="Runs selected automated checks, a sample role-sanitization inspection, and a lifecycle simulation."
                whereItWorksBn="ইন্সপেক্টর নমুনা ডেটা ব্যবহার করে; এটি বাস্তব এন্ডপয়েন্টের অনুমতি বা ডাটাবেজ নীতি পরীক্ষা নয়।"
                whereItWorksEn="The inspector uses sample data; it does not test real endpoint permissions or database policies."
                onOffBehaviorBn="অডিট ও সিমুলেশন পুনরায় চালানো যায়; ফলাফলের সীমাবদ্ধতা বিবেচনা করুন।"
                onOffBehaviorEn="Checks and simulations can be rerun; interpret their results within their limited scope."
                impactBn="এটি প্রোডাকশন নিরাপত্তা বা নির্ভুলতার নিশ্চয়তা নয়; স্বাধীন যাচাই প্রয়োজন।"
                impactEn="This does not guarantee production security or accuracy; independent verification is required."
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
                    ? t('স্বয়ংক্রিয় চেক পাস', 'Automated checks passed')
                    : t('প্রোডাকশন প্রস্তুতি যাচাই হয়নি', 'Production readiness unverified')
                  : isRunningAudit ? t('অডিট চলছে...', 'Loading audit…') : t('রিপোর্ট পাওয়া যায়নি', 'No audit report')}
              </Badge>
            </div>
            <p className="mt-2 max-w-2xl text-xs leading-relaxed text-muted sm:text-sm">
              {t(
                'স্বয়ংক্রিয় চেক, নমুনা রোল ও অর্ডার সিমুলেশন এবং মাইগ্রেশন ফাইলের তালিকা। এগুলো ডাটাবেজ বা প্রোভাইডারের লাইভ পরীক্ষা নয়।',
                'Automated checks, role and order simulations, and a migration manifest. These are not live database or provider tests.'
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
              : t('অডিট আবার চালান', 'Re-run audit')}
          </Button>
        </div>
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
      {requestError && (
        <div role="alert" className="px-4 py-3 border border-danger rounded-[var(--radius-md)] text-xs font-semibold text-danger">
          {requestError}
        </div>
      )}

      {/* 2. Executive KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-sm space-y-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>{t('স্বয়ংক্রিয় চেক পাস', 'Automated checks passed')}</span>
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

        <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>{t('ডিটিও স্যানিটাইজেশন', 'DTO Sanitization')}</span>
            <Badge status="info">
              <LocalizedText source="5 ROLES" area="admin" />
            </Badge>
          </div>
          <p className="text-lg font-bold tracking-tight text-ink">
            {t('নমুনা পরিদর্শন', 'Sample inspection')}
          </p>
          <p className="text-[11px] text-muted leading-snug">
            {t(
              'বাস্তব এন্ডপয়েন্টের অনুমতি আলাদাভাবে যাচাই করুন',
              'Verify real endpoint permissions independently'
            )}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>{t('লাইফসাইকেল সিমুলেটর', 'Lifecycle Simulator')}</span>
            <Badge status="info">
              {t('সিমুলেশন', 'SIMULATION')}
            </Badge>
          </div>
          <p className="text-lg font-bold tracking-tight text-ink">
            {lifecycleSim ? t('ফলাফল পাওয়া গেছে', 'Result available') : '—'}
          </p>
          <p className="text-[11px] text-muted leading-snug">
            <LocalizedText
              source="Order → Pack → Ship → Remit → Hold → Mature → Payout"
              area="admin"
            />
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>{t('পোস্টগ্রেস আরএলএস', 'PostgreSQL RLS')}</span>
            <Badge status="info">{t('তালিকা', 'Manifest')}</Badge>
          </div>
          <p className="text-lg font-bold tracking-tight text-ink tabular-nums">
            {auditReport
              ? formatLocaleNumber(auditReport.sqlMigrations.length, locale)
              : '—'}{' '}
            <LocalizedText source="SQL Files" area="admin" />
          </p>
          <p className="text-[11px] text-muted leading-snug">
            {t(
              'তালিকাভুক্ত ফাইল; ডাটাবেজে প্রয়োগ যাচাই নয়',
              'Listed files; database deployment is not verified'
            )}
          </p>
        </div>
      </div>

      {/* 3. Section navigation */}
      <div>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">{t('রেডিনেস ওয়ার্কস্পেস', 'Readiness workspace')}</p>
          <h2 className="mt-1 text-base font-bold tracking-tight text-ink">{t('পর্যালোচনা ও যাচাই', 'Review & verification')}</h2>
        </div>
      </div>
      <div
        role="tablist"
        aria-label={t('অডিট ও গো-লাইভ ট্যাব', 'Audit and go-live sections')}
        className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-surface p-1.5 shadow-sm"
      >
        {(
          [
            {
              key: 'audit_12' as const,
              icon: ShieldCheck,
              labelBn: `১. সিকিউরিটি ও ফিন্যান্স অডিট (${auditReport ? formatLocaleNumber(auditReport.checks.length, locale) : '…'})`,
              labelEn: `1. Security & Finance Audit (${auditReport ? auditReport.checks.length : '…'})`,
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
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                active
                  ? 'bg-emerald-700 text-white font-semibold shadow-sm dark:bg-emerald-600'
                  : 'text-muted hover:bg-bg hover:text-ink font-medium'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{bn ? tab.labelBn : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      </div>

      {/* SUB-TAB 1: AUTOMATED SAMPLE SECURITY & FINANCIAL CHECKS */}
      {activeSubTab === 'audit_12' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-base font-bold tracking-tight text-ink">{t('নিরাপত্তা ও ফিন্যান্স চেক', 'Security & finance checks')}</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">{t('স্বয়ংক্রিয় চেকের ফলাফল ও পর্যবেক্ষণ পর্যালোচনা করুন।', 'Review the results and observations from automated checks.')}</p>
            </div>
          </div>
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
                  className="group flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface p-5 text-xs shadow-sm transition-shadow hover:shadow-md"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-[10px] px-2 py-0.5 border border-border rounded-[var(--radius-sm)] bg-bg text-ink">
                            {chk.checkId}
                          </span>
                          <Badge status={chk.passed ? 'success' : 'danger'}>
                            {chk.passed ? t('পাস', 'Passed') : t('ব্যর্থ', 'Failed')}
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
                      {chk.passed ? localizedField(chk, 'verifiedDetailBn', locale) : t('শর্ত মেলেনি বা প্রয়োজনীয় নমুনা পাওয়া যায়নি।', 'Condition not met or required sample unavailable.')}
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-bg p-3.5 font-mono text-[11px] leading-relaxed space-y-1.5">
                    <div className="text-muted break-words">
                      <LocalizedText source="Invariant:" area="admin" />{' '}
                      <strong className="text-ink">{chk.invariantRule}</strong>
                    </div>
                    <div className="text-ink break-words">
                      {t('পর্যবেক্ষণ:', 'Observation:')}{' '}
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
                  'নমুনা ডেটায় রোলভিত্তিক ফিল্ড সিমুলেশন দেখুন; বাস্তব এন্ডপয়েন্ট আলাদাভাবে পরীক্ষা করুন।',
                  'Inspect a role-based sample; test actual endpoints separately.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {ROLE_OPTIONS.map((r) => (
                <button
                  key={r.slug}
                  type="button"
                  onClick={() => handleInspectRole(r.slug)}
                  aria-pressed={selectedRoleSlug === r.slug}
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
                          : t('নমুনায় অনুমতি নেই', 'Denied in sample')}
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
                          ? t('নমুনায় পৃথক', 'Isolated in sample')
                          : t('নমুনায় পৃথক নয়', 'Not isolated in sample')}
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
                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label={t('স্যানিটাইজড প্রোডাক্ট DTO প্রিভিউ', 'Sanitized Product DTO preview')}
                    className="text-[11px] font-mono text-ink overflow-auto max-h-96 leading-relaxed"
                  >
                    {JSON.stringify(roleInspection.sanitizedProductPreview, null, 2)}
                  </pre>
                </div>

                <div className="p-3.5 border border-border rounded-[var(--radius-md)] bg-bg space-y-2">
                  <h3 className="font-bold text-ink border-b border-border pb-2 font-mono text-[11px]">
                    <LocalizedText source="Sanitized Order DTO (" area="admin" />
                    {roleInspection.roleSlug})
                  </h3>
                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label={t('স্যানিটাইজড অর্ডার DTO প্রিভিউ', 'Sanitized Order DTO preview')}
                    className="text-[11px] font-mono text-ink overflow-auto max-h-96 leading-relaxed"
                  >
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

              <div
                tabIndex={0}
                role="region"
                aria-label={t('লাইফসাইকেল ড্রাই-রান ধাপ টেবিল', 'Lifecycle dry-run steps table')}
                className="border border-border rounded-[var(--radius-md)] bg-bg overflow-x-auto"
              >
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
                    'পোস্টগ্রেস মাইগ্রেশন তালিকা (প্রয়োগ যাচাই হয়নি)',
                    'PostgreSQL migration manifest (deployment unverified)'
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
                      {m.appendOnlyTriggers && (
                        <Badge status="info">
                          {t('তালিকায় অ্যাপেন্ড-অনলি ট্রিগার', 'Append-only trigger listed')}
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
                    'ডিসপোজেবল স্টেজিং ডাটাবেজে মাইগ্রেশনের সম্পূর্ণ ক্রম ও কার্যকর RLS নীতি যাচাই করুন।',
                  descEn:
                    'Verify the full migration sequence and effective RLS policies on a disposable staging database.',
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
                    'চেক পাস করলেও স্টেজিংয়ে রোল, ডাটাবেজ এবং প্রোভাইডার যাচাই করে আলাদা রিলিজ অনুমোদন নিন।',
                  descEn:
                    'Even if all checks pass, verify roles, database policies and providers in staging before release approval.',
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
