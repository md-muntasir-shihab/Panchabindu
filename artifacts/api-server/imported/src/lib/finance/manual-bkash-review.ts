// src/lib/finance/manual-bkash-review.ts
// Maker-checker review of a manual bKash payment claim (extracted from db/repository.ts).
import {
  readErpState,
  writeErpState,
  type ManualBkashSubmissionRecord,
} from '../db/repository';
import { postVerifiedManualBkashPaymentJournal } from './phase4-general-ledger-engine';
import { checkMakerCheckerSeparation, type ActorSecurityContext } from '../../types/permissions';

export function reviewManualBkashSubmission(
  checkerCtx: ActorSecurityContext,
  input: {
    orderNo: string;
    trxId?: string;
    decision: 'under_review' | 'approved' | 'rejected' | 'reversed';
    reviewNoteBn?: string;
    /**
     * Maker-checker blocks self-approval. A super admin reviewing a submission
     * they entered themselves may still approve it, but only with an explicit
     * reason that is written to the immutable audit log.
     */
    selfApprovalOverride?: boolean;
    selfApprovalOverrideReasonBn?: string;
  }
): {
  success: boolean;
  errorBn?: string;
  submission?: ManualBkashSubmissionRecord;
} {
  if (checkerCtx.roleSlug === 'vendor' || checkerCtx.roleSlug === 'packaging_manager') {
    return {
      success: false,
      errorBn: 'ভেন্ডর বা প্যাকেজিং ম্যানেজার বিকাশ পেমেন্ট অনুমোদন বা প্রত্যাখ্যান করতে পারবেন না।',
    };
  }

  const state = readErpState();
  state.manualBkashSubmissions = state.manualBkashSubmissions ?? [];
  const orderNoUpper = input.orderNo.trim().toUpperCase();

  const targetOrder = state.orders.find(
    (o) => o.orderNo.toUpperCase() === orderNoUpper
  );
  if (!targetOrder) {
    return { success: false, errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।' };
  }

  if (
    input.decision === 'approved' &&
    (targetOrder.status === 'cancelled' || targetOrder.status === 'returned')
  ) {
    return {
      success: false,
      errorBn: 'বাতিল বা রিটার্ন হওয়া অর্ডারে বিকাশ পেমেন্ট অনুমোদন করা যাবে না।',
    };
  }

  const trimmedTrx = input.trxId?.trim().toUpperCase();
  const sub =
    state.manualBkashSubmissions.find(
      (s) =>
        s.orderNo.toUpperCase() === orderNoUpper &&
        (trimmedTrx
          ? s.trxId.toUpperCase() === trimmedTrx
          : s.status === 'pending_verification' || s.status === 'under_review')
    ) ??
    state.manualBkashSubmissions.find(
      (s) =>
        s.orderNo.toUpperCase() === orderNoUpper &&
        (!trimmedTrx || s.trxId.toUpperCase() === trimmedTrx)
    );

  if (!sub) {
    return {
      success: false,
      errorBn: 'এই অর্ডারের কোনো বিকাশ পেমেন্ট সাবমিশন পাওয়া যায়নি।',
    };
  }

  // Never report a verification as done when the claim cannot actually move the
  // order: an already-approved TrxID used to fall through every guard below and
  // return success with zero state change (the caller then showed a green toast).
  if (input.decision === 'approved' && sub.status === 'approved') {
    return {
      success: false,
      errorBn: `এই TrxID (${sub.trxId}) ইতিমধ্যেই যাচাই ও অনুমোদিত — নতুন করে যাচাই করার কিছু নেই।`,
    };
  }
  if (
    input.decision === 'approved' &&
    !['pending_verification', 'under_review'].includes(sub.status)
  ) {
    return {
      success: false,
      errorBn: `এই TrxID (${sub.trxId}) এর বর্তমান অবস্থা "${sub.status}" — শুধু অপেক্ষমাণ (pending) দাবি যাচাই করা যায়। নতুন পেমেন্ট হলে "+ অগ্রিম জমা দিন" দিয়ে TrxID লিখুন।`,
    };
  }

  // Maker-Checker guard: staff member who created/submitted the bKash entry cannot approve it themselves
  if (
    input.decision === 'approved' &&
    sub.submittedByRole !== 'customer'
  ) {
    const mc = checkMakerCheckerSeparation({
      makerUsername: sub.submittedByUsername,
      checkerCtx,
      allowSuperAdminEmergencyOverride: true,
      emergencyOverride: input.selfApprovalOverride,
      emergencyReasonBn: input.selfApprovalOverrideReasonBn,
    });
    if (!mc.allowed) {
      return {
        success: false,
        errorBn: mc.errorBn,
      };
    }
  }

  const prevStatus = sub.status;
  const nowIso = new Date().toISOString();
  if (prevStatus === 'approved' && input.decision !== 'approved') {
    return { success: false, errorBn: 'অনুমোদিত পেমেন্ট সংশোধনে অনুমোদিত লেজার রিভার্সাল প্রক্রিয়া ব্যবহার করুন।' };
  }

  if (input.decision === 'approved' && prevStatus !== 'approved' &&
      (!['pending_verification', 'under_review'].includes(prevStatus) ||
       !Number.isSafeInteger(sub.submittedAmountPoisha) || sub.submittedAmountPoisha <= 0 ||
       sub.submittedAmountPoisha > targetOrder.totalPayablePoisha - targetOrder.advancePaidPoisha ||
       !input.reviewNoteBn?.trim())) {
    return { success: false, errorBn: 'যাচাইয়ের প্রমাণ, সঠিক পরিমাণ ও বৈধ পেমেন্ট অবস্থা প্রয়োজন।' };
  }
  if (input.decision === 'approved' && prevStatus !== 'approved') {
    const newAdvance = Math.min(
      targetOrder.totalPayablePoisha,
      targetOrder.advancePaidPoisha + sub.submittedAmountPoisha
    );
    targetOrder.advancePaidPoisha = newAdvance;
    targetOrder.codCollectablePoisha = Math.max(
      0,
      targetOrder.totalPayablePoisha - newAdvance
    );
    targetOrder.paymentStatus =
      targetOrder.codCollectablePoisha === 0
        ? 'paid_verified'
        : 'partial_verified';
  } else if (input.decision === 'reversed' && prevStatus === 'approved') {
    const newAdvance = Math.max(
      0,
      targetOrder.advancePaidPoisha - sub.submittedAmountPoisha
    );
    targetOrder.advancePaidPoisha = newAdvance;
    targetOrder.codCollectablePoisha = Math.max(
      0,
      targetOrder.totalPayablePoisha - newAdvance
    );
    targetOrder.paymentStatus = newAdvance > 0 ? 'partial_verified' : 'unpaid';
  } else if (input.decision === 'rejected') {
    if (prevStatus === 'approved') {
      const newAdvance = Math.max(
        0,
        targetOrder.advancePaidPoisha - sub.submittedAmountPoisha
      );
      targetOrder.advancePaidPoisha = newAdvance;
      targetOrder.codCollectablePoisha = Math.max(
        0,
        targetOrder.totalPayablePoisha - newAdvance
      );
    }
    targetOrder.paymentStatus =
      targetOrder.advancePaidPoisha > 0 ? 'partial_verified' : 'unpaid';
  }

  sub.status = input.decision;
  sub.reviewedByUsername = checkerCtx.username;
  sub.reviewNoteBn = input.reviewNoteBn?.trim() || null;
  sub.reviewedAt = nowIso;

  const stillHasPendingClaim = state.manualBkashSubmissions.some(
    (s) =>
      s.orderNo.toUpperCase() === orderNoUpper &&
      (s.status === 'pending_verification' || s.status === 'under_review')
  );
  if (stillHasPendingClaim) {
    targetOrder.nextBestAction = 'VERIFY_BKASH_TRX';
  } else if (targetOrder.nextBestAction === 'VERIFY_BKASH_TRX') {
    targetOrder.nextBestAction =
      targetOrder.status === 'pending_confirmation'
        ? 'CALL_TO_CONFIRM'
        : targetOrder.status === 'confirmed'
        ? 'READY_TO_PACK'
        : targetOrder.status === 'packed'
        ? targetOrder.trackingCode
          ? 'HANDOVER_TO_COURIER'
          : 'READY_TO_BOOK_COURIER'
        : 'COMPLETED';
  }

  if (input.decision === 'approved' && prevStatus !== 'approved') {
    const posting = postVerifiedManualBkashPaymentJournal({ submissionId: sub.submissionId, orderNo: targetOrder.orderNo,
      trxId: sub.trxId, verifiedAmountPoisha: sub.submittedAmountPoisha,
      makerUsername: sub.submittedByUsername, checkerUsername: checkerCtx.username,
      selfApprovalOverride: input.selfApprovalOverride,
      selfApprovalOverrideReasonBn: input.selfApprovalOverrideReasonBn,
    });
    if (!posting.success) return { success: false, errorBn: posting.errorBn ?? 'পেমেন্টের জার্নাল পোস্ট করা যায়নি।' };
  }

  writeErpState(state);
  return {
    success: true,
    submission: sub,
  };
}

