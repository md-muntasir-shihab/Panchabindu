'use client';

// src/components/ui/primitives.tsx
// Token-locked Core Component System (Button, Card, Badge, Input, Select, Skeleton, EmptyState)
// House rules:
//   - ONLY tokens from tokens.css (bg-bg, bg-surface, border-border, text-ink, text-muted, semantic status tokens)
//   - Soft elevation only (--shadow-*) — no heavy drop shadows, no blur filters
//   - Minimum 44px touch target height on interactive controls
//   - Monochrome lucide-react icons only (zero emojis)
//   - Rounded corners come from the radius scale so the whole ERP reads as one modern surface

import * as React from 'react';
import { createPortal } from 'react-dom';
import {
  Loader2,
  Inbox,
  Info,
  X,
  Zap,
  MapPin,
  ToggleLeft,
  Calculator,
  CheckCircle2,
  Target,
  ListOrdered,
  Database,
  ShieldCheck,
  AlertTriangle,
  ArrowUpRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

/** Indeterminate activity indicator: response confirmation, not a guessed percentage. */
export function SaveProgress({ active }: { active: boolean }) {
  if (!active) return null;
  return <span className="admin-save-progress" role="progressbar" aria-label="Processing" />;
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      disabled,
      children,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const variantStyles: Record<ButtonVariant, string> = {
      primary:
        'bg-[var(--color-primary,var(--color-ink))] text-bg border border-[var(--color-primary,var(--color-ink))] shadow-[var(--shadow-xs)] hover:shadow-[var(--shadow-sm)] hover:opacity-95 active:scale-[0.985]',
      secondary:
        'bg-surface text-ink border border-border shadow-[var(--shadow-xs)] hover:bg-bg hover:border-ink/20 active:scale-[0.985]',
      outline:
        'bg-bg text-ink border border-border hover:bg-surface hover:border-ink/25 active:scale-[0.985]',
      ghost:
        'bg-transparent text-ink border border-transparent hover:bg-surface active:scale-[0.985]',
      danger:
        'bg-danger text-bg border border-danger shadow-[var(--shadow-xs)] hover:opacity-95 active:scale-[0.985]',
    };

    const sizeStyles: Record<ButtonSize, string> = {
      sm: 'min-h-[44px] px-3 py-1.5 text-xs font-semibold rounded-[var(--radius-md)]',
      md: 'min-h-[44px] px-4 py-2.5 text-sm font-semibold rounded-[var(--radius-md)]',
      lg: 'min-h-[48px] px-6 py-3 text-base font-semibold rounded-[var(--radius-lg)]',
      icon: 'min-h-[44px] min-w-[44px] p-2.5 rounded-[var(--radius-md)]',
    };

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        className={cn(
          'relative overflow-hidden inline-flex items-center justify-center gap-2 transition-[transform,background-color,border-color,box-shadow,opacity] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50 disabled:pointer-events-none disabled:shadow-none cursor-pointer select-none',
          variantStyles[variant],
          sizeStyles[size],
          className
        )}
        {...props}
      >
        <SaveProgress active={isLoading} />
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          leftIcon
        )}
        {children}
        {!isLoading && rightIcon}
      </button>
    );
  }
);
Button.displayName = 'Button';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: 'bg' | 'surface';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, surface = 'bg', padding = 'md', children, ...props }, ref) => {
    const paddingMap = {
      none: 'p-0',
      sm: 'p-3',
      md: 'p-4 sm:p-6',
      lg: 'p-6 sm:p-8',
    };

    return (
      <div
        ref={ref}
        className={cn(
          'border border-border rounded-[var(--radius-lg)] shadow-[var(--shadow-xs)]',
          surface === 'surface' ? 'bg-surface' : 'bg-bg',
          paddingMap[padding],
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);
Card.displayName = 'Card';

export type BadgeStatus =
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status?: BadgeStatus;
}

export function Badge({
  className,
  status = 'neutral',
  children,
  ...props
}: BadgeProps) {
  const statusStyles: Record<BadgeStatus, string> = {
    neutral: 'bg-surface text-ink border-border',
    success: 'bg-success/10 text-success-ink border-success/35',
    warning: 'bg-warning/10 text-warning-ink border-warning/35',
    danger: 'bg-danger/10 text-danger border-danger/35',
    info: 'bg-info/10 text-info border-info/35',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold border rounded-full whitespace-nowrap',
        statusStyles[status],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, helperText, id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const messageId = `${inputId}-message`;

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-sm font-medium text-ink"
          >
            {label}
          </label>
        )}
        <input
          id={inputId}
          ref={ref}
          className={cn(
            'w-full min-h-[44px] px-3.5 py-2 text-sm bg-bg text-ink border rounded-[var(--radius-md)] placeholder:text-muted focus:outline-2 focus:outline-offset-0 focus:outline-ink disabled:bg-surface disabled:opacity-60',
            error ? 'border-danger' : 'border-border',
            className
          )}
          {...props}
          aria-invalid={Boolean(error)}
          aria-describedby={[props['aria-describedby'], error || helperText ? messageId : null].filter(Boolean).join(' ') || undefined}
        />
        {error ? (
          <p id={messageId} className="text-xs font-medium text-danger" role="alert">
            {error}
          </p>
        ) : helperText ? (
          <p id={messageId} className="text-xs text-muted">{helperText}</p>
        ) : null}
      </div>
    );
  }
);
Input.displayName = 'Input';

export interface SelectOption {
  value: string | number;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  options: readonly SelectOption[];
  placeholder?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, label, error, options, placeholder, id, ...props }, ref) => {
    const generatedId = React.useId();
    const selectId = id ?? generatedId;
    const messageId = `${selectId}-message`;

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={selectId}
            className="block text-sm font-medium text-ink"
          >
            {label}
          </label>
        )}
        <select
          id={selectId}
          ref={ref}
          className={cn(
            'w-full min-h-[44px] px-3.5 py-2 text-sm bg-bg text-ink border rounded-[var(--radius-md)] focus:outline-2 focus:outline-offset-0 focus:outline-ink disabled:bg-surface disabled:opacity-60',
            error ? 'border-danger' : 'border-border',
            className
          )}
          {...props}
          aria-invalid={Boolean(error)}
          aria-describedby={[props['aria-describedby'], error ? messageId : null].filter(Boolean).join(' ') || undefined}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((opt) => (
            <option key={String(opt.value)} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {error && (
          <p id={messageId} className="text-xs font-medium text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);
Select.displayName = 'Select';

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'animate-pulse bg-surface border border-border/50 rounded-[var(--radius-md)]',
        className
      )}
      aria-hidden="true"
      {...props}
    />
  );
}

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center p-8 sm:p-12 border border-border rounded-[var(--radius-lg)] bg-surface/40',
        className
      )}
    >
      <div className="w-12 h-12 flex items-center justify-center rounded-[var(--radius-md)] border border-border bg-bg text-ink mb-4">
        {icon ?? <Inbox className="w-6 h-6" aria-hidden="true" />}
      </div>
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {description && (
        <p className="mt-1.5 text-sm text-muted max-w-md">{description}</p>
      )}
      {actionLabel && onAction && (
        <div className="mt-5">
          <Button variant="primary" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

export type FinancialGlossaryKey =
  | 'supplier_payable'
  | 'platform_margin'
  | 'cod_receivable'
  | 'escrow_holding'
  | 'reconciliation'
  | 'stock_reservation'
  | 'available_stock'
  | 'refund_liability'
  | 'settlement_pending'
  | 'fraud_risk'
  | 'pathao_store_name'
  | 'item_weight'
  | 'amount_to_collect'
  | 'bd_post_vpp'
  | 'post_code'
  | 'pathao_city_zone';

export interface FinancialTermDefinition {
  termKey: FinancialGlossaryKey;
  titleBn: string;
  termEn: string;
  explanationBn: string;
  explanationEn: string;
  whereItWorksBn?: string;
  whereItWorksEn?: string;
  onOffBehaviorBn?: string;
  onOffBehaviorEn?: string;
  formula?: string;
  impactBn: string;
  impactEn: string;
}

export const FINANCIAL_TERM_GLOSSARY: Record<
  FinancialGlossaryKey,
  FinancialTermDefinition
> = {
  supplier_payable: {
    termKey: 'supplier_payable',
    titleBn: 'সাপ্লায়ার প্রদেয় (Supplier Payable)',
    termEn: 'Supplier Payable',
    explanationBn:
      'পণ্য বিক্রি ও কালেকশন সম্পন্ন হওয়ার পর ভেন্ডর বা সাপ্লায়ারকে যে পরিমাণ অর্থ পরিশোধ করতে হবে। এটি সাপ্লায়ারের মূল কেনা দাম ও সাপ্লায়ারের নির্ধারিত লাভের যোগফল।',
    explanationEn:
      'Amount payable to the vendor or supplier after order delivery and payment collection are completed.',
    whereItWorksBn:
      'প্রোডাক্ট স্টুডিওতে পণ্যের দাম নির্ধারণ, ভেন্ডর এসক্রো লেজার, ভেন্ডর পেআউট রেজিস্টার এবং ড্যাশবোর্ডের লাভ-ক্ষতির (P&L) হিসেবে এই মান ব্যবহৃত হয়।',
    whereItWorksEn:
      'Used across Product Studio 3-tier pricing, Vendor Escrow Ledger, Vendor Payout Register, and Dashboard P&L calculations.',
    onOffBehaviorBn:
      'অর্ডার কনফার্ম হলে এটি Pending বাকেটে যায়, ডেলিভারড হলে ৭ দিনের রিটার্ন হোল্ডে (Locked) থাকে এবং ৭ দিন পর উত্তোলনযোগ্য (Available) ব্যালেন্সে যুক্ত হয়।',
    onOffBehaviorEn:
      'Moves to Pending upon order confirmation, Locked for 7 days upon delivery, and Available for withdrawal after maturity.',
    formula: 'Supplier Cost + Supplier Profit = Supplier Payable',
    impactBn:
      'প্রোমো ডিসকাউন্ট প্ল্যাটফর্ম মার্জিন থেকে কাটা হয়; অনুমোদন ছাড়া সাপ্লায়ার প্রদেয় কখনোই কমে না।',
    impactEn:
      'Promo discounts are absorbed by platform margin; supplier payable is never reduced without explicit approval.',
  },
  platform_margin: {
    termKey: 'platform_margin',
    titleBn: 'প্ল্যাটফর্ম মার্জিন (Platform Margin)',
    termEn: 'Platform Margin',
    explanationBn:
      'চূড়ান্ত খুচরা বিক্রয়মূল্য থেকে সাপ্লায়ার প্রদেয় বাদ দেওয়ার পর পঞ্চবিন্দু প্ল্যাটফর্মের যে গ্রস কমিশন থাকে।',
    explanationEn:
      'Gross platform commission remaining after deducting Supplier Payable from the retail sale price.',
    whereItWorksBn:
      'প্রোডাক্ট স্টুডিও, স্মার্ট অর্ডার এন্ট্রির প্রফিট প্রিভিউ এবং ফাইন্যান্স ও মানি-ম্যাপ মডিউলে শুধু অ্যাডমিনদের জন্য প্রদর্শিত হয়।',
    whereItWorksEn:
      'Displayed internally in Product Studio, Smart Order Entry profit preview, and the Finance & Money Map module.',
    onOffBehaviorBn:
      'প্রোমো কোড বা ফ্ল্যাশ ক্যাম্পেইন চালু (On) করলে ছাড়ের টাকা কেবল এই প্ল্যাটফর্ম মার্জিন থেকেই সমন্বয় হয়; মার্জিনের চেয়ে বেশি ছাড় সিস্টেম স্বয়ংক্রিয়ভাবে ব্লক করে।',
    onOffBehaviorEn:
      'When a promo or flash campaign is active, discounts deduct strictly from Platform Margin and cannot exceed it.',
    formula: 'Final Sale Price - Supplier Payable = Platform Margin',
    impactBn:
      'এটি অভ্যন্তরীণ গোপনীয় তথ্য; গ্রাহক স্টোরফ্রন্ট বা ভেন্ডর পোর্টালে কখনোই প্রদর্শিত হয় না।',
    impactEn:
      'Strictly internal confidential figure; never exposed to storefront customers or vendor portals.',
  },
  cod_receivable: {
    termKey: 'cod_receivable',
    titleBn: 'কুরিয়ার সিওডি প্রাপ্য (COD Receivable)',
    termEn: 'Courier COD Receivable',
    explanationBn:
      'ডেলিভারিকৃত অর্ডারের বিপরীতে কুরিয়ার কোম্পানি গ্রাহকের কাছ থেকে নগদ টাকা সংগ্রহ করেছে, কিন্তু এখনো প্ল্যাটফর্মের ব্যাংক বা বিকাশে জমা (Remit) দেয়নি।',
    explanationEn:
      'Cash collected by the courier from customers on delivered orders that has not yet been remitted to the platform bank account.',
    whereItWorksBn:
      'ড্যাশবোর্ড, কুরিয়ার ৩৬০ ও পাওনা সমন্বয় প্যানেল এবং ফাইন্যান্স মানি-ম্যাপে কুরিয়ারভিত্তিক বকেয়া ট্র্যাক করতে কাজ করে।',
    whereItWorksEn:
      'Tracked across Dashboard queues, Courier 360 Receivable Reconciliation, and Finance Money Map.',
    onOffBehaviorBn:
      'কুরিয়ার ৩৬০-এ ব্যাংক রেমিট্যান্স পেমেন্ট ও TrxID এন্ট্রি করলেই এই বকেয়া কমে যায় এবং অর্ডারের পেমেন্ট স্ট্যাটাস Remitted হয়।',
    onOffBehaviorEn:
      'Logging a courier bank remittance with TrxID proof reduces this receivable and marks order payments Remitted.',
    formula: 'Delivered COD Total - Remitted Bank Receipt = COD Receivable',
    impactBn:
      'কুরিয়ার কালেকশন এবং ব্যাংক রেমিট্যান্স রিকনসাইল না হওয়া পর্যন্ত কোম্পানির তরল ক্যাশ ও ভেন্ডর সেটেলমেন্ট সুরক্ষিত রাখে।',
    impactEn:
      'Vendor settlement is monitored against courier collection and bank remittance reconciliation.',
  },
  escrow_holding: {
    termKey: 'escrow_holding',
    titleBn: 'এসক্রো-ধাঁচের হোল্ডিং লেজার (Escrow Holding)',
    termEn: 'Escrow-style Holding Liability',
    explanationBn:
      'অভ্যন্তরীণ অ্যাকাউন্টিং লায়াবিলিটি ট্র্যাকিং যেখানে ভেন্ডরের প্রাপ্য অর্থ ৭ দিনের রিটার্ন হোল্ড পিরিয়ড উত্তীর্ণ না হওয়া পর্যন্ত সংরক্ষিত থাকে।',
    explanationEn:
      'Internal accounting liability tracking where supplier earnings remain held until the 7-day return hold window matures.',
    whereItWorksBn:
      'ভেন্ডর পেআউট ও এসক্রো লেজার, ভেন্ডর হাব এবং ফাইন্যান্স একাউন্টিং প্যানেলে ভেন্ডরের টাকা কোন ধাপে আছে তা দেখায়।',
    whereItWorksEn:
      'Operates in Vendor Payouts & Escrow Ledger, Vendors Hub, and Executive Accounting.',
    onOffBehaviorBn:
      'ডেলিভারির ৭ দিন পূর্ণ হলে “ম্যাচুরিটি প্রমোশন” চালালে টাকা Locked থেকে Withdrawable বাকেটে চলে যায়; এর মধ্যে রিটার্ন হলে স্বয়ংক্রিয়ভাবে সমন্বয় হয়।',
    onOffBehaviorEn:
      'Running 7-day maturity promotion moves funds from Locked to Withdrawable; returns within 7 days claw back cleanly.',
    formula: 'Pending (In-Flight) → Locked (7d Hold Window) → Available (Matured)',
    impactBn:
      'পণ্য ডেলিভারির পরপরই গ্রাহক রিটার্ন করলে যেন অতিরিক্ত ভেন্ডর পেআউট না হয়ে যায় তা নিশ্চিত করে।',
    impactEn:
      'Prevents premature vendor payouts before the customer return window closes.',
  },
  reconciliation: {
    termKey: 'reconciliation',
    titleBn: 'আর্থিক সমন্বয় (Reconciliation)',
    termEn: 'Financial Reconciliation',
    explanationBn:
      'প্রত্যাশিত সিওডি কালেকশন, ম্যানুয়াল বিকাশ অগ্রিম এবং কুরিয়ারের ব্যাংক রেমিট্যান্সের মধ্যকার মিল ও গরমিল যাচাই করার প্রক্রিয়া।',
    explanationEn:
      'Verification and matching between expected COD collections, manual bKash claims, and actual courier bank remittances.',
    whereItWorksBn:
      'কুরিয়ার ৩৬০ রেমিট্যান্স লগ, অর্ডার ডিটেইলস পেমেন্ট হাব এবং ফাইন্যান্স মানি-ম্যাপে কাজ করে।',
    whereItWorksEn:
      'Works across Courier 360 remittance logging, Order Details Payment Hub, and Finance Money Map.',
    onOffBehaviorBn:
      'কুরিয়ার কম টাকা পাঠালে (Short Payment) সিস্টেম স্বয়ংক্রিয়ভাবে ডিসক্রিপেন্সি/ক্লেইম ফ্ল্যাগ চালু করে যাতে টাকা হারিয়ে না যায়।',
    onOffBehaviorEn:
      'Short payments automatically open an auditable courier discrepancy claim instead of silently writing off balances.',
    formula: 'Expected Collectable - Verified Remittance = Discrepancy',
    impactBn:
      'প্রতিটি টাকার হিসাব অডিট-যোগ্য রাখে এবং কুরিয়ার বা বিকাশ গরমিল দ্রুত ধরে ফেলে।',
    impactEn:
      'Keeps every Poisha auditable and catches courier or MFS discrepancies immediately.',
  },
  stock_reservation: {
    termKey: 'stock_reservation',
    titleBn: 'সংরক্ষিত স্টক (Stock Reservation)',
    termEn: 'Stock Reservation',
    explanationBn:
      'গ্রাহক অর্ডার প্লেস করার সাথে সাথে ওভারসেলিং (স্টকের বেশি বিক্রি) রোধে যে পরিমাণ স্টক স্বয়ংক্রিয়ভাবে লক বা রিজার্ভ করা হয়।',
    explanationEn:
      'Inventory units atomically reserved when an order is placed to prevent overselling across concurrent checkouts.',
    whereItWorksBn:
      'স্টোরফ্রন্ট চেকআউট, স্মার্ট অর্ডার এন্ট্রি এবং প্রোডাক্ট স্টুডিওর ইনভেন্টরি স্টক কলামে কাজ করে।',
    whereItWorksEn:
      'Operates during Storefront Checkout, Smart Order Entry, and inside Product Studio inventory tables.',
    onOffBehaviorBn:
      'অর্ডার তৈরি হলে স্টক রিজার্ভ চালু হয়; অর্ডার বাতিল (Cancelled) বা রিটার্ন হলে রিজার্ভেশন স্বয়ংক্রিয়ভাবে খুলে আবার বিক্রয়যোগ্য স্টকে যোগ হয়।',
    onOffBehaviorEn:
      'Reserves units on order creation; cancelling or returning an order automatically releases units back to Available Stock.',
    formula: 'Reserved Stock = Active Unshipped Order Quantities',
    impactBn:
      'একই সময়ে একাধিক গ্রাহক অর্ডার করলেও স্টকের চেয়ে বেশি অর্ডার নেওয়া প্রতিহত করে।',
    impactEn:
      'Prevents overselling when multiple customers check out simultaneously.',
  },
  available_stock: {
    termKey: 'available_stock',
    titleBn: 'বিক্রয়যোগ্য স্টক (Available Stock)',
    termEn: 'Available Stock',
    explanationBn:
      'ওয়্যারহাউসে থাকা মোট ভালো স্টক (On-Hand) থেকে চলমান অর্ডারের রিজার্ভড স্টক বাদ দিয়ে যা নতুন গ্রাহক অর্ডারের জন্য উন্মুক্ত আছে।',
    explanationEn:
      'Good warehouse stock on hand minus active order reservations, open for new customer orders.',
    whereItWorksBn:
      'ড্যাশবোর্ডের লো-স্টক সতর্কতা, প্রোডাক্ট স্টুডিও এবং স্টোরফ্রন্টের “ইন স্টক / স্টক শেষ” বাটনে সরাসরি কাজ করে।',
    whereItWorksEn:
      'Drives Dashboard Low-Stock alerts, Product Studio stock badges, and Storefront Add-to-Cart availability.',
    onOffBehaviorBn:
      'বিক্রয়যোগ্য স্টক ০ হলে স্টোরফ্রন্টে স্বয়ংক্রিয়ভাবে “স্টক শেষ (Out of Stock)” দেখায় এবং অর্ডার নেওয়া বন্ধ হয়ে যায়; নতুন স্টক চালান অনুমোদন করলেই আবার চালু হয়।',
    onOffBehaviorEn:
      'When Available Stock hits 0, storefront checkout disables automatically for that variant until new stock is approved.',
    formula: 'Available Stock = On Hand Stock - Reserved Stock',
    impactBn:
      'লো-স্টক সীমার নিচে নামলেই ড্যাশবোর্ডে লাল সতর্কতা দেখায় যাতে সময়মতো রিস্টক করা যায়।',
    impactEn:
      'Triggers low-stock alerts on the dashboard so high-demand variants can be restocked on time.',
  },
  refund_liability: {
    termKey: 'refund_liability',
    titleBn: 'গ্রাহক রিফান্ড দায় (Refund Liability)',
    termEn: 'Customer Refund Payable',
    explanationBn:
      'প্রিপেইড বা রিটার্নকৃত অর্ডারের বিপরীতে গ্রাহককে ফেরত দেওয়ার জন্য অনুমোদিত কিন্তু এখনো অপরিশোধিত অর্থ।',
    explanationEn:
      'Approved customer refund amount for prepaid or returned orders that has not yet been disbursed.',
    whereItWorksBn:
      'ফাইন্যান্স মডিউলের “একাউন্টিং, এসক্রো দায় ও ৫% ভ্যাট” ট্যাবের গ্রাহক রিফান্ড এক্সিকিউশন ও রেজিস্টারে কাজ করে।',
    whereItWorksEn:
      'Managed in the Customer Refund Execution & Register inside Finance -> Accounting & VAT.',
    onOffBehaviorBn:
      'রিফান্ড ভাউচার তৈরি করলে এটি Pending থাকে; সুপার অ্যাডমিন অনুমোদন ও TrxID দেওয়ার পরই কেবল অর্ডার স্ট্যাটাস Refunded হয়।',
    onOffBehaviorEn:
      'Remains Pending on creation; transitions order payment status to Refunded only after approval and TrxID proof.',
    formula: 'Refund Amount <= Original Verified Payment (Vendor Clawback + Platform Subsidy)',
    impactBn:
      'আসল যাচাইকৃত পেমেন্টের চেয়ে বেশি রিফান্ড বা প্রমাণ ছাড়া রিফান্ড হওয়া সম্পূর্ণ প্রতিরোধ করে।',
    impactEn:
      'Prevents refunding more than the verified payment or marking refunds without disbursement proof.',
  },
  settlement_pending: {
    termKey: 'settlement_pending',
    titleBn: 'অপেক্ষমাণ ভেন্ডর সেটেলমেন্ট (Settlement Pending)',
    termEn: 'Supplier Settlement Pending',
    explanationBn:
      'ভেন্ডরের উত্তোলনযোগ্য (Available) ব্যালেন্স থেকে পেআউট রিকোয়েস্ট করার পর অনুমোদন ও ট্রান্সফারের অপেক্ষায় লককৃত অর্থ।',
    explanationEn:
      'Funds locked from a vendor’s Available balance upon payout request while awaiting maker-checker approval and disbursement.',
    whereItWorksBn:
      'ভেন্ডর পেআউট রেজিস্টার, ভেন্ডর পোর্টালের পেআউট ট্যাব এবং ড্যাশবোর্ডের পেআউট কিউতে কাজ করে।',
    whereItWorksEn:
      'Operates in Vendor Payout Register, Vendor Portal Payouts tab, and the Dashboard Payout Queue.',
    onOffBehaviorBn:
      'রিকোয়েস্ট করার সাথে সাথে টাকা হোল্ড হয়; TrxID সহ Paid করলে পরিশোধ সম্পন্ন হয়, আর Reject করলে টাকা আবার ভেন্ডরের Available ব্যালেন্সে ফিরে যায়।',
    onOffBehaviorEn:
      'Holds funds immediately upon request; marking Paid with TrxID settles it, while Reject restores the held balance.',
    formula: 'Payout Hold Deducted Immediately from Available Bucket',
    impactBn:
      'একই ব্যালেন্স দিয়ে দুইবার পেআউট রিকোয়েস্ট (Double-Spend) করা প্রতিরোধ করে।',
    impactEn:
      'Prevents duplicate withdrawal requests and enforces maker-checker approval before funds are released.',
  },
  fraud_risk: {
    termKey: 'fraud_risk',
    titleBn: 'ফ্রড ও ডেলিভারি ঝুঁকি (Fraud Risk)',
    termEn: 'Order Fraud & Refusal Risk',
    explanationBn:
      'পূর্বে বারবার পার্সেল রিটার্ন/রিফিউজাল, ব্ল্যাকলিস্ট রেকর্ড, অসম্পূর্ণ ঠিকানা বা ২৪ ঘণ্টায় ডুপ্লিকেট অর্ডারের ওপর ভিত্তি করে নির্ণীত ঝুঁকি স্কোর।',
    explanationEn:
      'Risk indicator derived from past delivery refusals, blacklist records, incomplete address quality, or duplicate orders within 24 hours.',
    whereItWorksBn:
      'অর্ডার মাস্টার গ্রিড, স্মার্ট অর্ডার এন্ট্রি, অর্ডার ডিটেইলস শিট এবং সিআরএম কাস্টমার ৩৬০ প্রোফাইলে কাজ করে।',
    whereItWorksEn:
      'Active across Orders Master Grid, Smart Order Entry, Order Details Sheet, and CRM Customer 360 Profiles.',
    onOffBehaviorBn:
      'স্কোর ৬০+ (High/Critical) হলে অর্ডারে লাল সতর্কতা দেখায় এবং পার্সেল পাঠানোর আগে ফোন কল কনফার্মেশন ও অগ্রিম ডেলিভারি চার্জ নেওয়ার নির্দেশ দেয়।',
    onOffBehaviorEn:
      'Scores 60+ flag High/Critical risk and prompt operators to confirm by phone and collect an advance delivery deposit.',
    formula: 'Risk Classification: Low (<30) | Medium (30–59) | High (60–79) | Critical (80+)',
    impactBn:
      'ভুয়া অর্ডার ও কুরিয়ার রিটার্ন চার্জ বাবদ আর্থিক ক্ষতি উল্লেখযোগ্যভাবে কমিয়ে আনে।',
    impactEn:
      'Reduces fake dispatches and courier return shipping losses.',
  },
  pathao_store_name: {
    termKey: 'pathao_store_name',
    titleBn: 'পাঠাও স্টোর নেম (StoreName)',
    termEn: 'Pathao Merchant StoreName',
    explanationBn:
      'আপনার পাঠাও মার্চেন্ট প্যানেলে নিবন্ধিত স্টোরের হুবহু নাম, যা বাল্ক সিএসভি ইমপোর্টের সময় পিকআপ স্টোর শনাক্ত করতে ব্যবহৃত হয়।',
    explanationEn:
      'Exact store name registered in your Pathao Merchant panel, required during bulk CSV import to match the pickup store.',
    whereItWorksBn:
      'কুরিয়ার বাল্ক CSV এক্সপোর্ট স্টুডিও এবং অর্ডার ডিটেইলস শিটের কুরিয়ার জিও সেকশনে কাজ করে।',
    whereItWorksEn:
      'Used in the Courier Bulk CSV Export Studio and Order Details Courier Geo section.',
    onOffBehaviorBn:
      'ডিফল্ট স্টোর নাম বদলালে নির্বাচিত সব অর্ডারের Pathao CSV সারিতে সেই নাম বসে যায়।',
    onOffBehaviorEn:
      'Changing the default store name populates the StoreName column across exported Pathao CSV rows.',
    formula: 'CSV Column: StoreName (Must match Pathao Merchant Panel)',
    impactBn:
      'পাঠাও পোর্টালে বাল্ক CSV আপলোডের সময় “Store Not Found” এরর হওয়া প্রতিরোধ করে।',
    impactEn:
      'Prevents Store Not Found errors when uploading bulk CSV files to Pathao Merchant.',
  },
  item_weight: {
    termKey: 'item_weight',
    titleBn: 'পার্সেল ওজন (ItemWeight)',
    termEn: 'Parcel Weight (kg / grams)',
    explanationBn:
      'অর্ডারের সকল পণ্যের ভ্যারিয়েন্ট ওজন এবং পরিমাণের গুণফল থেকে স্বয়ংক্রিয়ভাবে হিসাবকৃত মোট পার্সেল ওজন।',
    explanationEn:
      'Total parcel weight automatically computed from ordered variant weights multiplied by quantities.',
    whereItWorksBn:
      'প্রোডাক্ট স্টুডিও (ভ্যারিয়েন্ট ওজন), অর্ডার ডিটেইলস শিট এবং কুরিয়ার বাল্ক CSV ও পিকআপ ম্যানিফেস্টে কাজ করে।',
    whereItWorksEn:
      'Calculated from Product Studio variant weights and used in Order Details, Bulk CSV, and Pickup Manifests.',
    onOffBehaviorBn:
      'অর্ডার ডিটেইলস বা বাল্ক CSV টেবিলে ওজন পরিবর্তন করলে তাৎক্ষণিকভাবে কেজি (kg) ও গ্রাম আপডেট হয়।',
    onOffBehaviorEn:
      'Editing weight in Order Details or Bulk CSV immediately updates the exported kg/gram values.',
    formula: 'ItemWeight (kg) = max(0.1, sum(variant.weightGrams × qty) / 1000)',
    impactBn:
      'পাঠাও, স্টিডফাস্ট ও বাংলাদেশ ডাক বিভাগের ডেলিভারি চার্জ এবং ম্যানিফেস্টে সঠিক ওজন নিশ্চিত করে।',
    impactEn:
      'Ensures accurate courier weight tiers and manifest compliance for Pathao, Steadfast, and BD Post.',
  },
  amount_to_collect: {
    termKey: 'amount_to_collect',
    titleBn: 'ডেলিভারিতে আদায়যোগ্য টাকা (AmountToCollect)',
    termEn: 'COD AmountToCollect (BDT)',
    explanationBn:
      'গ্রাহকের মোট বিল থেকে যাচাইকৃত (Verified) বিকাশ অগ্রিম বাদ দেওয়ার পর ডেলিভারিম্যান যে পূর্ণসংখ্যা টাকা সংগ্রহ করবেন।',
    explanationEn:
      'Exact integer BDT the courier collects upon delivery after subtracting verified advance payments.',
    whereItWorksBn:
      'অর্ডার গ্রিড, অর্ডার ডিটেইলস, প্রিন্ট ইঞ্জিনের কুরিয়ার স্টিকার এবং কুরিয়ার বাল্ক CSV এক্সপোর্টে কাজ করে।',
    whereItWorksEn:
      'Syncs across Orders Grid, Order Details, Print Engine labels, and Courier Bulk CSV exports.',
    onOffBehaviorBn:
      'বিকাশ অগ্রিম Verify করলে এই আদায়যোগ্য টাকার পরিমাণ স্বয়ংক্রিয়ভাবে কমে যায়; সম্পূর্ণ পেইড হলে 0 হয়ে যায়।',
    onOffBehaviorEn:
      'Verifying a bKash advance automatically lowers AmountToCollect; fully prepaid orders automatically become 0.',
    formula: 'AmountToCollect = round((TotalPayablePoisha - VerifiedAdvancePoisha) / 100)',
    impactBn:
      'অগ্রিম দেওয়া গ্রাহকের কাছ থেকে ডেলিভারিম্যান যেন ভুলবশত আবার পুরো টাকা না চান তা ১০০% নিশ্চিত করে।',
    impactEn:
      'Prevents couriers from double-collecting money already paid via bKash advance.',
  },
  bd_post_vpp: {
    termKey: 'bd_post_vpp',
    titleBn: 'ডাক বিভাগ সার্ভিস ও ভিপিপি (BD Post GEP / VPP)',
    termEn: 'BD Post Service & VPP Parcel',
    explanationBn:
      'বাংলাদেশ ডাক বিভাগের ক্যাশ-অন-ডেলিভারি পার্সেলের জন্য VPP_PARCEL এবং প্রিপেইড পার্সেলের জন্য GEP, EMS_DAK বা REGISTERED_PARCEL ব্যবহৃত হয়।',
    explanationEn:
      'Bangladesh Post uses VPP_PARCEL for cash-on-delivery collections and GEP, EMS_DAK, or REGISTERED_PARCEL for prepaid dispatches.',
    whereItWorksBn:
      'অর্ডার ডিটেইলস শিটের কুরিয়ার জিও সেকশন এবং বিডি পোস্ট বাল্ক CSV এক্সপোর্টে কাজ করে।',
    whereItWorksEn:
      'Used in Order Details Courier Geo settings and BD Post Bulk CSV export.',
    onOffBehaviorBn:
      'বাকি COD থাকলে স্বয়ংক্রিয়ভাবে VPP_PARCEL সিলেক্ট হয় এবং পেইড অর্ডারে GEP/Registered Parcel নেওয়া যায়।',
    onOffBehaviorEn:
      'Defaults to VPP_PARCEL when COD > 0 and switches to GEP/Registered Parcel for prepaid orders.',
    formula: 'COD > 0 ? VPP_PARCEL : REGISTERED_PARCEL / GEP',
    impactBn:
      'ডাকঘর কাউন্টার বুকিং ম্যানিফেস্টে সঠিক সার্ভিস টাইপ ও ভিপিপি অ্যামাউন্ট প্রিন্ট নিশ্চিত করে।',
    impactEn:
      'Ensures accurate service classification on postal counter booking manifests.',
  },
  post_code: {
    termKey: 'post_code',
    titleBn: '৪-সংখ্যার পোস্ট কোড (Post Code)',
    termEn: '4-Digit Bangladesh Post Code',
    explanationBn:
      'বাংলাদেশের ৬৪ জেলা ও ৬০৭ উপজেলা/থানা থেকে স্বয়ংক্রিয়ভাবে নির্ণীত ৪ সংখ্যার সরকারি ডাকঘর কোড।',
    explanationEn:
      'Official 4-digit postal code automatically resolved from 64 districts and 607 upazilas/thanas.',
    whereItWorksBn:
      'স্মার্ট অর্ডার এন্ট্রি, স্টোরফ্রন্ট চেকআউট, অর্ডার ডিটেইলস শিট, প্রিন্ট স্লিপ এবং কুরিয়ার বাল্ক CSV-তে কাজ করে।',
    whereItWorksEn:
      'Works across Smart Order Entry, Storefront Checkout, Order Details, Print Slips, and Courier Bulk CSV.',
    onOffBehaviorBn:
      'জেলা ও উপজেলা বাছাই করলে বা “অটো-সিঙ্ক” চাপলে ৪ সংখ্যার পোস্ট কোড নিজে থেকেই বসে যায়; প্রয়োজনে ম্যানুয়ালিও এডিট করা যায়।',
    onOffBehaviorEn:
      'Selecting District & Upazila or clicking Auto-Sync populates the 4-digit postcode automatically.',
    formula: 'Format: 4 Digits (e.g. 1209, 1216, 4000, 5000)',
    impactBn:
      'বাংলাদেশ ডাক বিভাগ (BD Post) এবং বক্স লেবেল প্রিন্টিংয়ের জন্য অপরিহার্য।',
    impactEn:
      'Required for Bangladesh Post manifests and printed box labels.',
  },
  pathao_city_zone: {
    termKey: 'pathao_city_zone',
    titleBn: 'পাঠাও সিটি, জোন ও এরিয়া (RecipientCity / Zone / Area)',
    termEn: 'Pathao RecipientCity, Zone & Area',
    explanationBn:
      'পাঠাও বাল্ক সিএসভি ইমপোর্টের বাধ্যতামূলক RecipientCity(*) ও RecipientZone(*) কলাম যা জেলা, থানা ও রাস্তার ঠিকানা থেকে অটো-সিঙ্ক হয়।',
    explanationEn:
      'Mandatory RecipientCity(*) and RecipientZone(*) columns for Pathao Bulk CSV import, auto-synced from district, thana, and street address.',
    whereItWorksBn:
      'অর্ডার ডিটেইলস শিট এবং কুরিয়ার বাল্ক CSV এক্সপোর্ট ও অটো-সিঙ্ক স্টুডিওতে কাজ করে।',
    whereItWorksEn:
      'Operates in Order Details Sheet and Courier Bulk CSV Export & Auto-Sync Studio.',
    onOffBehaviorBn:
      'কোনো অর্ডারে সিটি বা জোন খালি থাকলে লাল সতর্কতা দেখায়; “অটো-সিঙ্ক” বাটনে ক্লিক করলে এক ক্লিকে সব অর্ডারের সিটি ও জোন পূরণ হয়ে যায়।',
    onOffBehaviorEn:
      'Missing fields highlight in red; clicking Auto-Sync populates RecipientCity and RecipientZone across all flagged orders.',
    formula: 'District + Upazila/Thana → RecipientCity(*) → RecipientZone(*) → RecipientArea',
    impactBn:
      'পাঠাও পোর্টালে শত শত অর্ডার এক ক্লিকে এরর ছাড়া বাল্ক আপলোড করা সহজ করে।',
    impactEn:
      'Enables error-free bulk CSV uploads into the Pathao Merchant portal.',
  },
};

export interface InfoTooltipProps {
  termKey?: FinancialGlossaryKey;
  categoryBn?: string;
  categoryEn?: string;
  titleBn?: string;
  titleEn?: string;
  termEn?: string;
  explanationBn?: string;
  explanationEn?: string;
  descriptionBn?: string;
  descriptionEn?: string;
  purposeBn?: string;
  purposeEn?: string;
  workflowBn?: ReadonlyArray<string> | string;
  workflowEn?: ReadonlyArray<string> | string;
  whereItWorksBn?: string;
  whereItWorksEn?: string;
  dataSourceBn?: string;
  dataSourceEn?: string;
  usageBn?: string;
  usageEn?: string;
  onOffBehaviorBn?: string;
  onOffBehaviorEn?: string;
  destinationBn?: string;
  destinationEn?: string;
  permissionsBn?: string;
  permissionsEn?: string;
  formula?: string;
  formulaBn?: string;
  formulaEn?: string;
  impactBn?: string;
  impactEn?: string;
  warningsBn?: string;
  warningsEn?: string;
  locale?: 'bn' | 'en';
  variant?: 'info' | 'exclaim';
  tone?: 'default' | 'inverted';
  className?: string;
}

/**
 * Splits numbered steps like "১) ... ২) ..." or "1) ... 2) ..." into clean list items if present.
 */
function parseStepItems(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const parts = trimmed
    .split(/(?=(?:[১২৩৪৫৬৭৮৯0-9]+[).]\s+))/u)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return parts.map((p) => p.replace(/^[১২৩৪৫৬৭৮৯0-9]+[).]\s*/u, '').trim());
  }
  return [];
}

function normalizeSteps(input: ReadonlyArray<string> | string | undefined): string[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input.map((item) => String(item).trim()).filter(Boolean);
  }
  const parsed = parseStepItems(String(input));
  if (parsed.length > 0) return parsed;
  const trimmed = String(input).trim();
  return trimmed ? [trimmed] : [];
}

export function InfoTooltip({
  termKey,
  categoryBn,
  categoryEn,
  titleBn,
  titleEn,
  termEn,
  explanationBn,
  explanationEn,
  descriptionBn,
  descriptionEn,
  purposeBn,
  purposeEn,
  workflowBn,
  workflowEn,
  whereItWorksBn,
  whereItWorksEn,
  dataSourceBn,
  dataSourceEn,
  usageBn,
  usageEn,
  onOffBehaviorBn,
  onOffBehaviorEn,
  destinationBn,
  destinationEn,
  permissionsBn,
  permissionsEn,
  formula,
  formulaBn,
  formulaEn,
  impactBn,
  impactEn,
  warningsBn,
  warningsEn,
  locale,
  variant = 'info',
  tone = 'default',
  className,
}: InfoTooltipProps) {
  const initialLang: 'bn' | 'en' = locale === 'en' ? 'en' : 'bn';
  const [open, setOpen] = React.useState(false);
  const [modalLang, setModalLang] = React.useState<'bn' | 'en'>(initialLang);
  const titleId = React.useId();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const closeBtnRef = React.useRef<HTMLButtonElement>(null);
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (!open && (locale === 'bn' || locale === 'en')) {
      setModalLang(locale);
    }
  }, [locale, open]);

  React.useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const frame = window.requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      triggerRef.current?.focus();
    }
    return undefined;
  }, [open]);

  const isEn = modalLang === 'en';

  const def = termKey ? FINANCIAL_TERM_GLOSSARY[termKey] : undefined;
  const resolvedCategory = isEn
    ? categoryEn ?? categoryBn ?? ''
    : categoryBn ?? categoryEn ?? '';
  const resolvedTitleBn = titleBn ?? def?.titleBn ?? 'ফাংশন গাইড ও বিস্তারিত তথ্য';
  const resolvedTermEn = termEn ?? titleEn ?? def?.termEn ?? 'Function Guide';
  const resolvedExplanationBn =
    explanationBn ?? descriptionBn ?? def?.explanationBn ?? '';
  const resolvedExplanationEn =
    explanationEn ?? descriptionEn ?? def?.explanationEn ?? resolvedExplanationBn;
  const resolvedPurpose = isEn
    ? purposeEn ?? purposeBn ?? ''
    : purposeBn ?? purposeEn ?? '';
  const resolvedWorkflowSteps = React.useMemo(
    () => normalizeSteps(isEn ? workflowEn ?? workflowBn : workflowBn ?? workflowEn),
    [isEn, workflowBn, workflowEn]
  );
  const resolvedWhereBn = whereItWorksBn ?? def?.whereItWorksBn ?? '';
  const resolvedWhereEn =
    whereItWorksEn ?? def?.whereItWorksEn ?? resolvedWhereBn;
  const resolvedDataSource = isEn
    ? dataSourceEn ?? dataSourceBn ?? ''
    : dataSourceBn ?? dataSourceEn ?? '';
  const resolvedUsage = isEn
    ? usageEn ?? usageBn ?? ''
    : usageBn ?? usageEn ?? '';
  const resolvedOnOffBn = onOffBehaviorBn ?? def?.onOffBehaviorBn ?? '';
  const resolvedOnOffEn =
    onOffBehaviorEn ?? def?.onOffBehaviorEn ?? resolvedOnOffBn;
  const resolvedDestination = isEn
    ? destinationEn ?? destinationBn ?? ''
    : destinationBn ?? destinationEn ?? '';
  const resolvedPermissions = isEn
    ? permissionsEn ?? permissionsBn ?? ''
    : permissionsBn ?? permissionsEn ?? '';
  const resolvedFormula =
    (isEn ? formulaEn ?? formula ?? formulaBn : formulaBn ?? formula ?? formulaEn) ??
    def?.formula;
  const resolvedImpactBn = impactBn ?? def?.impactBn ?? '';
  const resolvedImpactEn = impactEn ?? def?.impactEn ?? resolvedImpactBn;
  const resolvedWarnings = isEn
    ? warningsEn ?? warningsBn ?? ''
    : warningsBn ?? warningsEn ?? '';

  React.useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeExplanation = isEn ? resolvedExplanationEn : resolvedExplanationBn;
  const parsedSteps = React.useMemo(
    () => parseStepItems(activeExplanation),
    [activeExplanation]
  );
  const activeWhere = isEn ? resolvedWhereEn : resolvedWhereBn;
  const activeOnOff = isEn ? resolvedOnOffEn : resolvedOnOffBn;
  const activeImpact = isEn ? resolvedImpactEn : resolvedImpactBn;
  const triggerIsEn = locale === 'en';

  const modalContent = open ? (
    <div
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-3 sm:p-5 font-sans normal-case tracking-normal text-left select-text"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 w-full max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-ink bg-bg text-ink shadow-xl"
      >
        {/* Pop-up Header */}
        <div className="flex items-start justify-between gap-3 p-4 bg-surface border-b border-border shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              className="mt-0.5 inline-flex items-center justify-center w-7 h-7 rounded-full border border-ink bg-ink text-bg font-mono text-xs font-bold shrink-0"
              aria-hidden="true"
            >
              !
            </span>
            <div className="min-w-0">
              {resolvedCategory && (
                <p className="text-[11px] font-semibold text-muted leading-tight mb-0.5">
                  {resolvedCategory}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id={titleId}
                  className="text-base font-bold text-ink leading-snug normal-case tracking-normal font-sans"
                >
                  {isEn ? resolvedTermEn || resolvedTitleBn : resolvedTitleBn}
                </h2>
                {resolvedTermEn && resolvedTitleBn && resolvedTermEn !== resolvedTitleBn && (
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded-[var(--radius-sm)] bg-bg border border-border text-muted normal-case tracking-normal">
                    {isEn ? resolvedTitleBn : resolvedTermEn}
                  </span>
                )}
              </div>
              {!resolvedCategory && (
                <p className="text-xs text-muted mt-0.5 normal-case tracking-normal font-sans">
                  {isEn
                    ? 'Function Details, Usage & System Impact Guide'
                    : 'ফাংশনের কাজ, নিয়ম ও ব্যবহারিক নির্দেশনা'}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div
              role="group"
              aria-label="Popup guide language"
              className="inline-flex items-center rounded-[var(--radius-sm)] border border-border bg-bg p-0.5 text-xs font-semibold"
            >
              <button
                type="button"
                aria-pressed={modalLang === 'bn'}
                onClick={(e) => {
                  e.stopPropagation();
                  setModalLang('bn');
                }}
                className={cn(
                  'min-h-[32px] px-2 py-1 rounded-[3px] transition-colors cursor-pointer',
                  modalLang === 'bn'
                    ? 'bg-ink text-bg font-bold'
                    : 'text-muted hover:text-ink'
                )}
              >
                বাংলা
              </button>
              <button
                type="button"
                aria-pressed={modalLang === 'en'}
                onClick={(e) => {
                  e.stopPropagation();
                  setModalLang('en');
                }}
                className={cn(
                  'min-h-[32px] px-2 py-1 rounded-[3px] transition-colors cursor-pointer font-mono',
                  modalLang === 'en'
                    ? 'bg-ink text-bg font-bold'
                    : 'text-muted hover:text-ink'
                )}
              >
                EN
              </button>
            </div>

            <button
              ref={closeBtnRef}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
              }}
              aria-label={isEn ? 'Close details popup' : 'পপ-আপ বন্ধ করুন'}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-border bg-bg text-ink hover:bg-surface transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-ink"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Pop-up Body (Scrollable structured cards; omits inapplicable sections) */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-sm leading-relaxed normal-case tracking-normal font-sans">
          {/* What is this function? */}
          {activeExplanation && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-surface/60 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <Zap className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {isEn ? 'What Is This Function?' : 'এই ফাংশনটি কী?'}
                </span>
              </div>
              {parsedSteps.length >= 2 ? (
                <ol className="space-y-1.5 pt-1 text-sm text-ink">
                  {parsedSteps.map((step, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 p-2 rounded-[var(--radius-sm)] bg-bg border border-border/80"
                    >
                      <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-surface border border-border text-ink shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs sm:text-sm text-ink leading-relaxed">
                  {activeExplanation}
                </p>
              )}
            </div>
          )}

          {/* Main Purpose */}
          {resolvedPurpose && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <Target className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Main Purpose' : 'মূল উদ্দেশ্য'}</span>
              </div>
              <p className="text-xs sm:text-sm text-ink/90 leading-relaxed">
                {resolvedPurpose}
              </p>
            </div>
          )}

          {/* How It Works (Workflow steps or legacy Where It Works) */}
          {resolvedWorkflowSteps.length > 0 ? (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <ListOrdered className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>{isEn ? 'How It Works' : 'কীভাবে কাজ করে'}</span>
              </div>
              <ol className="space-y-1.5 text-xs sm:text-sm text-ink/90">
                {resolvedWorkflowSteps.map((step, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 rounded-[var(--radius-sm)] bg-surface/50 px-2.5 py-1.5 border border-border/60"
                  >
                    <span className="font-mono text-[11px] font-bold text-muted shrink-0 tabular-nums">
                      {idx + 1}.
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : activeWhere ? (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <MapPin className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Where & How It Works' : 'কোথায় ও কীভাবে কাজ করে'}</span>
              </div>
              <p className="text-xs sm:text-sm text-ink/90 leading-relaxed">
                {activeWhere}
              </p>
            </div>
          ) : null}

          {/* Data Source */}
          {resolvedDataSource && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <Database className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Data Source' : 'তথ্যের উৎস (Data Source)'}</span>
              </div>
              <p className="text-xs sm:text-sm text-ink/90 leading-relaxed">
                {resolvedDataSource}
              </p>
            </div>
          )}

          {/* Calculation / Business Rules (only when real formula exists) */}
          {resolvedFormula && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-surface space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <Calculator className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {isEn ? 'Calculation & Business Rules' : 'হিসাবের সূত্র ও নিয়ম'}
                </span>
              </div>
              <p className="font-mono text-xs text-ink bg-bg border border-border rounded-[var(--radius-sm)] px-2.5 py-1.5 break-words">
                {resolvedFormula}
              </p>
            </div>
          )}

          {/* How to Use It / Action Behavior */}
          {(resolvedUsage || activeOnOff) && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <ToggleLeft className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {resolvedUsage
                    ? isEn
                      ? 'How to Use It'
                      : 'কীভাবে ব্যবহার করবেন'
                    : isEn
                    ? 'Controls & Action Behavior'
                    : 'অফ / অন বা বাটনে ক্লিক করলে কী হয়'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-ink/90 leading-relaxed">
                {resolvedUsage || activeOnOff}
              </p>
            </div>
          )}

          {/* What Happens After Clicking / Destination */}
          {resolvedDestination && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <ArrowUpRight className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>
                  {isEn ? 'What Happens After Clicking' : 'ক্লিক করলে কোথায় যাবেন'}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-medium text-ink leading-relaxed">
                {resolvedDestination}
              </p>
            </div>
          )}

          {/* Permission & Access */}
          {resolvedPermissions && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <ShieldCheck className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Permission & Access' : 'অনুমতি ও অ্যাক্সেস'}</span>
              </div>
              <p className="text-xs sm:text-sm text-ink/90 leading-relaxed">
                {resolvedPermissions}
              </p>
            </div>
          )}

          {/* Business Impact */}
          {activeImpact && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-border bg-surface/50 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Business Impact' : 'ব্যবসায়িক প্রভাব'}</span>
              </div>
              <p className="text-xs sm:text-sm text-ink/90 leading-relaxed">
                {activeImpact}
              </p>
            </div>
          )}

          {/* Important Warnings / Limitations */}
          {resolvedWarnings && (
            <div className="p-3.5 rounded-[var(--radius-md)] border border-warning/40 bg-warning/10 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-warning-ink">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {isEn ? 'Important Warnings & Limitations' : 'গুরুত্বপূর্ণ সতর্কতা ও সীমাবদ্ধতা'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-ink leading-relaxed">
                {resolvedWarnings}
              </p>
            </div>
          )}
        </div>

        {/* Pop-up Footer */}
        <div className="px-4 py-3 bg-surface border-t border-border flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-muted font-mono">
            {isEn ? 'Press Esc or click outside to close' : 'বন্ধ করতে Esc চাপুন বা বাইরে ক্লিক করুন'}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
            className="min-h-[40px] px-4 py-1.5 rounded-[var(--radius-sm)] bg-ink text-bg font-semibold text-xs hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {isEn ? 'Got it (Close)' : 'বুঝেছি (বন্ধ করুন)'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <span
      className={cn(
        'relative inline-flex items-center align-middle font-sans normal-case tracking-normal',
        className
      )}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={
          triggerIsEn
            ? `Details about ${resolvedTermEn || resolvedTitleBn}`
            : `${resolvedTitleBn || resolvedTermEn} সম্পর্কে বিস্তারিত পপ-আপ গাইড`
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        title={
          triggerIsEn
            ? `Click to read details: ${resolvedTermEn || resolvedTitleBn}`
            : `বিস্তারিত পড়তে ক্লিক করুন: ${resolvedTitleBn}`
        }
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!open && (locale === 'bn' || locale === 'en')) {
            setModalLang(locale);
          }
          setOpen((prev) => !prev);
        }}
        // 44x44 hit area on touch-sized screens (the -m-2.5 keeps the 24px layout
        // footprint identical); 36x36 is kept for desktop pointers.
        className={cn(
          'inline-flex items-center justify-center w-11 h-11 -m-2.5 lg:w-9 lg:h-9 lg:-m-1.5 rounded-full transition-colors cursor-pointer shrink-0',
          tone === 'inverted'
            ? 'text-[#c7e6d4] hover:text-white focus-visible:outline-2 focus-visible:outline-white'
            : 'text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink'
        )}
      >
        <span
          className={cn(
            'inline-flex items-center justify-center w-5 h-5 rounded-full transition-colors',
            tone === 'inverted'
              ? 'border border-[#7caf96] bg-[#19463a] text-[#f4fbf5] font-mono text-[11px] font-bold hover:bg-white hover:text-[#102f27]'
              : variant === 'exclaim'
              ? 'border border-ink/60 bg-surface text-ink font-mono text-[11px] font-bold hover:bg-ink hover:text-bg'
              : 'border border-ink/40 bg-surface/80 text-ink hover:bg-ink hover:text-bg',
          )}
        >
          {variant === 'exclaim' ? (
            <span aria-hidden="true">!</span>
          ) : (
            <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
        </span>
      </button>

      {open &&
        (typeof document !== 'undefined' && document.body
          ? createPortal(modalContent, document.body)
          : modalContent)}
    </span>
  );
}

/**
 * High-contrast `!` function explainer badge wrapping InfoTooltip with `variant="exclaim"`.
 */
export function FunctionInfoBadge(props: Omit<InfoTooltipProps, 'variant'>) {
  return <InfoTooltip {...props} variant="exclaim" />;
}



