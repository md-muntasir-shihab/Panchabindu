import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiRequest } from '../http';
import { readPhase4BStore, writePhase4BStore } from '../admin/phase4b-service';
import { getActorSecurityContext, readAdminStore } from '../admin/phase4a-service';
import { createAdminSession } from '../security/crypto-session';
import * as vendorKycRoute from '../../../app/api/vendor/kyc/route';
import { GET as vendorGet } from '../../../app/api/vendor/kyc/route';
import { GET as adminGet, POST as adminPost } from '../../../app/api/admin/vendor-kyc/route';

function req(path: string, session?: { token: string; csrfToken: string }, body?: unknown, csrf = true) {
  const headers: Record<string, string> = { origin: 'http://localhost', host: 'localhost', ...(session ? { cookie: `bg_admin_session=${session.token}` } : {}), ...(session && csrf ? { 'x-csrf-token': session.csrfToken } : {}) };
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new ApiRequest(`http://localhost${path}`, { method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

test('KYC metadata, document access and review enforce roles and vendor ownership', async () => {
  const vendorActor = getActorSecurityContext('usr-vendor-001')!;
  const adminActor = getActorSecurityContext('usr-super-admin')!;
  const vendor = createAdminSession(vendorActor); const admin = createAdminSession(adminActor);
  const store = readPhase4BStore();
  const ownId = '75cfe6b8-73ea-4f94-9235-c103bc1d1c01'; const otherId = '75cfe6b8-73ea-4f94-9235-c103bc1d1c02';
  const record = (documentId: string, vendorId: string) => ({ documentId, vendorId, category: 'identity' as const, storagePath: `reference:${documentId}`, status: 'pending_review' as const, uploadedBy: 'example', createdAt: new Date().toISOString(), reviewedBy: null, reviewedAt: null, reviewNote: null });
  store.kycDocuments = [record(ownId, vendorActor.vendorId!), record(otherId, 'some-other-vendor')]; writePhase4BStore(store);
  assert.equal((await vendorGet(req('/api/vendor/kyc'))).status, 401);
  assert.equal((await adminGet(req('/api/admin/vendor-kyc', vendor))).status, 403);
  const own = await vendorGet(req('/api/vendor/kyc', vendor));
  assert.equal(own.status, 200);
  const body = await own.json() as { documents: Array<Record<string, unknown>> };
  assert.equal(body.documents.length, 1);
  assert.equal(body.documents[0].documentId, ownId);
  assert.equal('storagePath' in body.documents[0], false);
  assert.equal('vendorId' in body.documents[0], false);
  // A reference record exposes its reference text, never a file.
  assert.equal(body.documents[0].reference, ownId);
  assert.equal((await vendorGet(req(`/api/vendor/kyc?documentId=${otherId}`, vendor))).status, 404);
  const adminList = await adminGet(req('/api/admin/vendor-kyc', admin));
  const adminBody = await adminList.json() as { documents: Array<Record<string, unknown>> };
  assert.equal(adminBody.documents.length, 2);
  assert.equal('storagePath' in adminBody.documents[0], false);
  assert.equal((await adminPost(req('/api/admin/vendor-kyc', vendor, { documentId: ownId, decision: 'approved', note: '' }))).status, 403);
  assert.equal((await adminPost(req('/api/admin/vendor-kyc', admin, { documentId: ownId, decision: 'approved', note: '' }, false))).status, 403);
  assert.equal((await adminPost(req('/api/admin/vendor-kyc', admin, { documentId: ownId, decision: 'rejected', note: '' }))).status, 400);
  assert.equal((await adminPost(req('/api/admin/vendor-kyc', admin, { documentId: ownId, decision: 'rejected', note: 'Unreadable' }))).status, 200);
  assert.equal((await adminPost(req('/api/admin/vendor-kyc', admin, { documentId: ownId, decision: 'approved', note: '' }))).status, 404);
  assert.equal(readPhase4BStore().kycDocuments?.find(d => d.documentId === ownId)?.status, 'rejected');
  assert.ok(readAdminStore().auditLogs.some(log => log.actionCode === 'VENDOR_KYC_REJECTED' && log.targetId === ownId));
  // The vendor route is read-only: uploading a document is no longer a thing the portal can do.
  assert.equal('POST' in vendorKycRoute, false);
  // Downloading a reference record must fail loudly instead of hitting storage.
  assert.equal((await vendorGet(req(`/api/vendor/kyc?documentId=${ownId}`, vendor))).status, 400);
});

test('an admin records a KYC reference without any upload and it lands in the audit log', async () => {
  const admin = createAdminSession(getActorSecurityContext('usr-super-admin')!);
  const vendorActor = getActorSecurityContext('usr-vendor-001')!;
  const vendor = createAdminSession(vendorActor);
  const before = readPhase4BStore().kycDocuments?.length ?? 0;

  // Only a super admin may record; a vendor session on the admin route is rejected first.
  assert.equal((await adminPost(req('/api/admin/vendor-kyc', vendor, { vendorId: vendorActor.vendorId!, category: 'identity', reference: '1992269000123' }))).status, 403);
  // Too-short references and unknown categories are refused before anything is stored.
  assert.equal((await adminPost(req('/api/admin/vendor-kyc', admin, { vendorId: vendorActor.vendorId!, category: 'identity', reference: 'abc' }))).status, 400);
  assert.equal((await adminPost(req('/api/admin/vendor-kyc', admin, { vendorId: vendorActor.vendorId!, category: 'passport', reference: '1992269000123' }))).status, 400);
  assert.equal(readPhase4BStore().kycDocuments?.length ?? 0, before);

  const created = await adminPost(req('/api/admin/vendor-kyc', admin, { vendorId: vendorActor.vendorId!, category: 'business', reference: 'TRADE-778812', note: 'মূল কপি দেখা হয়েছে' }));
  assert.equal(created.status, 201, await created.clone().text());
  const { documentId } = await created.json() as { documentId: string };
  const stored = readPhase4BStore().kycDocuments?.find(d => d.documentId === documentId);
  assert.equal(stored?.storagePath, 'reference:TRADE-778812');
  // Already reviewed in the same step: nothing to sign off, nothing in the bucket.
  assert.equal(stored?.status, 'approved');
  assert.ok(readAdminStore().auditLogs.some(log => log.actionCode === 'ADMIN_KYC_REFERENCE_RECORDED' && log.targetId === documentId));

  // The vendor sees the reference as text on their own record list.
  const listed = await vendorGet(req('/api/vendor/kyc', vendor));
  const listedBody = await listed.json() as { documents: Array<{ documentId: string; reference?: string }> };
  assert.equal(listedBody.documents.find(d => d.documentId === documentId)?.reference, 'TRADE-778812');
});
