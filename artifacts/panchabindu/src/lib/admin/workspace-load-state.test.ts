import assert from 'node:assert/strict';
import test from 'node:test';
import { isWorkspaceLoadFailure, resolveWorkspaceLoadOutcome } from './workspace-load-state';

/**
 * Regression test for the admin login gate.
 *
 * The initial workspace probe answers `401` for a signed-out visitor. That is the normal state on
 * the login screen, so it must not raise the "admin service is unavailable" banner. Anything else
 * that is not a successful snapshot (5xx, 403 from a wrong role, a network error surfaced as a
 * non-2xx) must still be reported as a load failure.
 */

test('a signed-out 401 is not reported as a service failure', () => {
  assert.equal(isWorkspaceLoadFailure(false, 401), false);
});

test('server errors and forbidden responses are reported as failures', () => {
  assert.equal(isWorkspaceLoadFailure(false, 500), true);
  assert.equal(isWorkspaceLoadFailure(false, 503), true);
  assert.equal(isWorkspaceLoadFailure(false, 403), true);
  assert.equal(isWorkspaceLoadFailure(false, 0), true);
});

test('a successful response is never a failure, even when unauthorized', () => {
  assert.equal(isWorkspaceLoadFailure(true, 200), false);
});

test('an authorized snapshot renders the panel', () => {
  assert.equal(resolveWorkspaceLoadOutcome(true, 200, { authorized: true }), 'snapshot');
});

test('a signed-out probe renders the login form instead of the failure banner', () => {
  assert.equal(resolveWorkspaceLoadOutcome(false, 401, null), 'signed_out');
  assert.equal(resolveWorkspaceLoadOutcome(true, 200, { authorized: false }), 'signed_out');
});

test('a first-login user renders the password gate', () => {
  // `/api/admin/workspace` answers the gate as `401` with the flag and the user in the body.
  assert.equal(
    resolveWorkspaceLoadOutcome(false, 401, {
      requiresFirstLoginGate: true,
      currentUser: { userId: 'u1' },
    }),
    'first_login_gate'
  );
  assert.equal(
    resolveWorkspaceLoadOutcome(false, 200, {
      requiresFirstLoginGate: true,
      currentUser: { userId: 'u1' },
    }),
    'first_login_gate'
  );
});

test('a first-login flag without a user falls back to the response state', () => {
  assert.equal(resolveWorkspaceLoadOutcome(true, 200, { requiresFirstLoginGate: true }), 'signed_out');
  assert.equal(resolveWorkspaceLoadOutcome(false, 500, { requiresFirstLoginGate: true }), 'failed');
});

test('server errors and unreachable responses render the failure banner', () => {
  assert.equal(resolveWorkspaceLoadOutcome(false, 500, null), 'failed');
  assert.equal(resolveWorkspaceLoadOutcome(false, 403, null), 'failed');
  assert.equal(resolveWorkspaceLoadOutcome(false, 0, null), 'failed');
});
