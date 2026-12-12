import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ActorSecurityContext } from '../../types/permissions';

// This process reads and writes a disposable local fixture only; it never calls the gateway.
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-sms-outbox-'));
const originalCwd = process.cwd();
process.chdir(fixture);
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'isolated-synthetic-key-only-for-test-2026';
const { withRuntimePersistence } = await import('../db/runtime-persistence');
const { readPhase4CStore, writePhase4CStore } = await import('../admin/phase4c-service');
const { queueManualSms, claimQueuedSms, recordSmsAttempt, markInterruptedSmsUnknown, reconcileUnknownSms, cancelQueuedSms, refreshSmsStatus, listSmsOutbox } = await import('./android-sms-outbox');
const actor = { userId: 'test-admin', roleSlug: 'super_admin' } as ActorSecurityContext;
const staff = { userId: 'test-staff', roleSlug: 'marketing_manager' } as ActorSecurityContext;
const input = { idempotencyKey: 'synthetic-request-0001', phone: '+8801712345678', text: 'SYNTHETIC-SECRET tracking trk_synthetic', consentConfirmed: true, consentEvidence: 'synthetic recorded consent' };
const tx = <T>(fn: () => T) => withRuntimePersistence(fn);

test('consent, transaction and super admin are required; queue encrypts data and deduplicates', async () => {
  assert.throws(() => queueManualSms(actor, input), /SMS_TRANSACTION_REQUIRED/);
  await assert.rejects(tx(() => queueManualSms(staff, input)), /SMS_FORBIDDEN/);
  await assert.rejects(tx(() => queueManualSms(actor, { ...input, consentConfirmed: false })), /SMS_INVALID_REQUEST/);
  const first = await tx(() => queueManualSms(actor, input));
  const repeat = await tx(() => queueManualSms(actor, input));
  assert.equal(first.id, repeat.id);
  await assert.rejects(tx(() => queueManualSms(actor, { ...input, text: 'different' })), /SMS_IDEMPOTENCY_CONFLICT/);
  const raw = fs.readFileSync(path.join(fixture, '.data/erp-phase4c-store.json'), 'utf8');
  assert.doesNotMatch(raw, /SYNTHETIC-SECRET|8801712345678|trk_synthetic|synthetic recorded consent/);
  assert.doesNotMatch(JSON.stringify(first), /encryptedPayload|synthetic-request-0001/);
  assert.equal((await tx(() => listSmsOutbox(actor))).length, 1);
});

test('concurrent claims yield one owner; ambiguous result is never automatically requeued', async () => {
  const entry = await tx(() => queueManualSms(actor, { ...input, idempotencyKey: 'synthetic-request-0002' }));
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => tx(() => claimQueuedSms(actor, entry.id))));
  const successes = results.filter((result) => result.status === 'fulfilled');
  assert.equal(successes.length, 1);
  assert.equal((successes[0] as PromiseFulfilledResult<{ id: string }>).value.id, entry.id);
  const result = await tx(() => recordSmsAttempt(actor, entry.id, { kind: 'unknown', reason: 'network' }));
  assert.equal(result.status, 'unknown');
  await assert.rejects(tx(() => claimQueuedSms(actor, entry.id)), /SMS_NOT_QUEUED/);
  await assert.rejects(tx(() => recordSmsAttempt(actor, entry.id, { kind: 'accepted', id: entry.id, state: 'Delivered' })), /SMS_NOT_DISPATCHING/);
  await assert.rejects(tx(() => reconcileUnknownSms(actor, entry.id, { kind: 'accepted', id: 'wrong', state: 'Delivered' })), /SMS_RECONCILIATION_INCONCLUSIVE/);
  assert.equal((await tx(() => reconcileUnknownSms(actor, entry.id, { kind: 'accepted', id: entry.id, state: 'Sent' }))).status, 'sent');
});

test('acceptance is distinct from delivery, interrupted claim cannot resend, and kill switches fail closed', async () => {
  const a = await tx(() => queueManualSms(actor, { ...input, idempotencyKey: 'synthetic-request-0003' }));
  await tx(() => claimQueuedSms(actor, a.id));
  const accepted = await tx(() => recordSmsAttempt(actor, a.id, { kind: 'accepted', id: a.id, state: 'Pending' }));
  assert.equal(accepted.status, 'accepted');
  assert.equal((await tx(() => refreshSmsStatus(actor, a.id, { kind: 'accepted', id: a.id, state: 'Sent' }))).status, 'sent');
  assert.equal((await tx(() => refreshSmsStatus(actor, a.id, { kind: 'accepted', id: a.id, state: 'Pending' }))).status, 'sent');
  assert.equal((await tx(() => refreshSmsStatus(actor, a.id, { kind: 'accepted', id: a.id, state: 'Delivered' }))).status, 'delivered');
  await assert.rejects(tx(() => refreshSmsStatus(actor, a.id, { kind: 'accepted', id: a.id, state: 'Pending' })), /SMS_NOT_REFRESHABLE/);
  const b = await tx(() => queueManualSms(actor, { ...input, idempotencyKey: 'synthetic-request-0004' }));
  await tx(() => claimQueuedSms(actor, b.id));
  await assert.rejects(tx(() => markInterruptedSmsUnknown(actor, b.id)), /SMS_CLAIM_STILL_ACTIVE/);
  await tx(() => { const state = readPhase4CStore(); state.smsGatewayOutbox!.find((item) => item.id === b.id)!.updatedAt = '2020-01-01T00:00:00Z'; writePhase4CStore(state); });
  assert.equal((await tx(() => markInterruptedSmsUnknown(actor, b.id))).status, 'unknown');
  await assert.rejects(tx(() => claimQueuedSms(actor, b.id)), /SMS_NOT_QUEUED/);
  const c = await tx(() => queueManualSms(actor, { ...input, idempotencyKey: 'synthetic-request-0005' }));
  await tx(() => { const state = readPhase4CStore(); state.automationKillSwitchActive = true; writePhase4CStore(state); });
  await assert.rejects(tx(() => claimQueuedSms(actor, c.id)), /SMS_STOPPED/);
  await assert.rejects(tx(() => queueManualSms(actor, { ...input, idempotencyKey: 'synthetic-request-0006' })), /SMS_STOPPED/);
});



test('a duplicate provider ID conflict is never automatically resolved as this payload', async () => {
  const state = await tx(() => { const s = readPhase4CStore(); s.automationKillSwitchActive = false; writePhase4CStore(s); return s; });
  assert.equal(state.automationKillSwitchActive, false);
  const entry = await tx(() => queueManualSms(actor, { ...input, idempotencyKey: 'synthetic-request-0007' }));
  await tx(() => claimQueuedSms(actor, entry.id));
  await tx(() => recordSmsAttempt(actor, entry.id, { kind: 'unknown', reason: 'conflict' }));
  await assert.rejects(tx(() => reconcileUnknownSms(actor, entry.id, { kind: 'accepted', id: entry.id, state: 'Delivered' })), /SMS_CONFLICT_REQUIRES_MANUAL_REVIEW/);
});

test('cancelling before claim prevents dispatch', async () => {
  const entry = await tx(() => queueManualSms(actor, { ...input, idempotencyKey: 'synthetic-request-0008' }));
  assert.equal((await tx(() => cancelQueuedSms(actor, entry.id))).status, 'cancelled');
  await assert.rejects(tx(() => claimQueuedSms(actor, entry.id)), /SMS_NOT_QUEUED/);
});

test.after(() => { process.chdir(originalCwd); fs.rmSync(fixture, { recursive: true, force: true }); });
