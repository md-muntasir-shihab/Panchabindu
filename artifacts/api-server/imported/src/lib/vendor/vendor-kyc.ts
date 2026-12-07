import crypto from 'node:crypto';
import { readPhase4BStore, writePhase4BStore, type VendorKycDocument } from '../admin/phase4b-service';
import { appendImmutableAuditLog, readAdminStore, writeAdminStore } from '../admin/phase4a-service';
import type { ActorSecurityContext } from '../../types/permissions';
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from '../supabase/admin';

export const KYC_BUCKET = 'private-ops-evidence';
export function publicKycRecord(doc: VendorKycDocument, admin = false) {
  const { documentId, category, status, createdAt, reviewedAt, reviewNote } = doc;
  // Admin-recorded entries have no file: surface the reference text itself so the UI can show
  // what was verified instead of a dead download link.
  const reference = doc.storagePath.startsWith('reference:') ? doc.storagePath.slice('reference:'.length) : undefined;
  return { documentId, category, status, createdAt, reviewedAt, reviewNote, ...(reference ? { reference } : {}), ...(admin ? { vendorId: doc.vendorId, reviewedBy: doc.reviewedBy } : {}) };
}
/**
 * ONE access rule for KYC records, shared by the admin route and the vendor route.
 *
 * Before this, each route re-implemented "super admin sees everything, a vendor sees only its
 * own documents". Two copies of an authorisation predicate is how a leak eventually ships, so
 * the predicate now lives here and nowhere else.
 */
export function canAccessKycRecord(actor: ActorSecurityContext, doc: VendorKycDocument): boolean {
  if (actor.roleSlug === 'super_admin') return true;
  return actor.roleSlug === 'vendor' && Boolean(actor.vendorId) && actor.vendorId === doc.vendorId;
}

export const KYC_DOCUMENT_CATEGORIES = ['identity', 'business', 'other'] as const;
export type KycDocumentCategory = (typeof KYC_DOCUMENT_CATEGORIES)[number];

export function isKycDocumentCategory(value: unknown): value is KycDocumentCategory {
  return typeof value === 'string' && (KYC_DOCUMENT_CATEGORIES as readonly string[]).includes(value);
}

export const KYC_MAX_DOCUMENTS_PER_VENDOR = 20;

export function listKycRecords(actor: ActorSecurityContext) {
  const records = readPhase4BStore().kycDocuments ?? [];
  return records.filter(doc => canAccessKycRecord(actor, doc)).map(doc => publicKycRecord(doc, actor.roleSlug === 'super_admin'));
}
export function findOwnKycRecord(actor: ActorSecurityContext, documentId: string) {
  return (readPhase4BStore().kycDocuments ?? []).find(doc => doc.documentId === documentId && canAccessKycRecord(actor, doc)) ?? null;
}
export function auditKyc(actor: ActorSecurityContext, actionCode: string, documentId: string) {
  const admin = readAdminStore();
  appendImmutableAuditLog(admin, { actorUserId: actor.userId, actorUsername: actor.username, actorRole: actor.roleSlug, actionCode, targetType: 'system', targetId: documentId, summaryBn: 'ভেন্ডর নথিতে নিরাপত্তা কার্যক্রম সম্পন্ন হয়েছে।', metadata: {} });
  writeAdminStore(admin);
}
export function addKycRecord(actor: ActorSecurityContext, record: VendorKycDocument) {
  if (actor.roleSlug !== 'vendor' || !actor.vendorId || record.vendorId !== actor.vendorId) return false;
  if (!isKycDocumentCategory(record.category)) return false;
  const state = readPhase4BStore();
  state.kycDocuments ??= [];
  if (state.kycDocuments.filter(doc => doc.vendorId === actor.vendorId).length >= KYC_MAX_DOCUMENTS_PER_VENDOR) return false;
  state.kycDocuments.push(record);
  writePhase4BStore(state);
  auditKyc(actor, 'VENDOR_KYC_SUBMITTED', record.documentId);
  return true;
}
/**
 * Admin records a KYC document reference for a vendor WITHOUT an upload.
 *
 * The onboarding policy is "nothing to upload": the admin reads the physical papers, types the
 * reference (NID / trade licence / bank slip number) and marks it reviewed in the same step.
 * Storing the reference — not the image — keeps personal data out of the bucket entirely while
 * still leaving an auditable trail of what was checked and by whom.
 */
export function recordKycReferenceByAdmin(
  actor: ActorSecurityContext,
  input: { vendorId: string; category: KycDocumentCategory; reference: string; noteBn?: string }
): { success: boolean; errorBn?: string; documentId?: string } {
  if (actor.roleSlug !== 'super_admin') {
    return { success: false, errorBn: 'শুধুমাত্র সুপার অ্যাডমিন KYC তথ্য রেকর্ড করতে পারবেন।' };
  }
  const reference = input.reference.trim();
  if (reference.length < 4 || reference.length > 120) {
    return { success: false, errorBn: 'নথির রেফারেন্স নম্বর ৪–১২০ অক্ষরের হতে হবে।' };
  }
  const state = readPhase4BStore();
  const vendor = state.vendors.find(item => item.vendorId === input.vendorId);
  if (!vendor) return { success: false, errorBn: 'ভেন্ডর পাওয়া যায়নি।' };
  state.kycDocuments ??= [];
  if (state.kycDocuments.filter(doc => doc.vendorId === input.vendorId).length >= KYC_MAX_DOCUMENTS_PER_VENDOR) {
    return { success: false, errorBn: 'এই ভেন্ডরের জন্য নথির সীমা পূর্ণ হয়েছে।' };
  }
  const documentId = crypto.randomUUID();
  state.kycDocuments.push({
    documentId,
    vendorId: input.vendorId,
    category: input.category,
    // `reference:` marks an admin-recorded entry: there is no object in storage for it, so the
    // download route must never try to sign one.
    storagePath: `reference:${reference}`,
    status: 'approved',
    uploadedBy: actor.userId,
    createdAt: new Date().toISOString(),
    reviewedBy: actor.username,
    reviewedAt: new Date().toISOString(),
    reviewNote: (input.noteBn ?? '').trim() || `রেফারেন্স: ${reference}`,
  });
  writePhase4BStore(state);
  auditKyc(actor, 'ADMIN_KYC_REFERENCE_RECORDED', documentId);
  return { success: true, documentId };
}

/** True when a record is an admin reference note rather than an uploaded file. */
export function isKycReferenceRecord(doc: VendorKycDocument): boolean {
  return doc.storagePath.startsWith('reference:');
}

export function reviewKycRecord(actor: ActorSecurityContext, documentId: string, decision: 'approved' | 'rejected', note: string) {
  if (actor.roleSlug !== 'super_admin') return false;
  const state = readPhase4BStore();
  const doc = state.kycDocuments?.find(item => item.documentId === documentId);
  if (!doc || doc.status !== 'pending_review') return false;
  doc.status = decision; doc.reviewNote = note.trim() || null; doc.reviewedBy = actor.username; doc.reviewedAt = new Date().toISOString();
  writePhase4BStore(state);
  auditKyc(actor, decision === 'approved' ? 'VENDOR_KYC_APPROVED' : 'VENDOR_KYC_REJECTED', documentId);
  return true;
}
export async function privateKycStorage() {
  if (!isSupabaseAdminConfigured()) throw new Error('STORAGE_NOT_CONFIGURED');
  const client = createSupabaseAdminClient();
  const bucket = await client.storage.getBucket(KYC_BUCKET);
  if (bucket.error || !bucket.data || bucket.data.public !== false) throw new Error('PRIVATE_STORAGE_UNAVAILABLE');
  return client.storage.from(KYC_BUCKET);
}
