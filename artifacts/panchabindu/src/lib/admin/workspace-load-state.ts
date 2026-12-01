/**
 * Single source of truth for the admin auth gate's load state.
 *
 * `401` is the correct answer for a signed-out visitor: the login screen is the right screen to
 * show, not an error banner. Every other unsuccessful response (5xx, 403, network failure) means the
 * admin service really is unreachable, so the gate must say so instead of pretending the session is
 * merely missing.
 */
export function isWorkspaceLoadFailure(ok: boolean, status: number): boolean {
  return !ok && status !== 401;
}

/**
 * What the auth gate should show after reading `/api/admin/workspace`.
 *
 * `snapshot` renders the panel, `first_login_gate` renders the mandatory password/TOTP step,
 * `signed_out` renders the login form, and `failed` renders the service-unavailable banner.
 */
export type WorkspaceLoadOutcome = 'snapshot' | 'first_login_gate' | 'signed_out' | 'failed';

/** The subset of the workspace response the gate decision needs. */
export interface WorkspaceLoadPayload {
  authorized?: boolean;
  requiresFirstLoginGate?: boolean;
  currentUser?: unknown;
}

/**
 * The single decision point for every workspace read in the admin client. The initial session probe
 * and all later refreshes must go through this function so they cannot disagree about what a `401`,
 * a first-login user or a server error means.
 *
 * Branch order matters: the route answers a first-login user with `401` plus the gate flag and the
 * user in the body, so `first_login_gate` has to be decided before the short-circuit that would
 * otherwise report every `401` as `signed_out`. The `currentUser` half of that test is load-bearing:
 * a gate with no user to authenticate would render a form nobody can submit.
 */
export function resolveWorkspaceLoadOutcome(
  ok: boolean,
  httpStatus: number,
  data: WorkspaceLoadPayload | null
): WorkspaceLoadOutcome {
  if (ok && data?.authorized) return 'snapshot';
  if (data?.requiresFirstLoginGate && data.currentUser) return 'first_login_gate';
  return isWorkspaceLoadFailure(ok, httpStatus) ? 'failed' : 'signed_out';
}
