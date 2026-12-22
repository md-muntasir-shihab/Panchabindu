import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { captureOwnerChanges, notificationDocument } from '../notifications/owner-notification-state';

export const RUNTIME_DOCUMENTS = [
  'erp-store.json', 'erp-admin-store.json', 'erp-security-sessions.json',
  'erp-phase3-store.json', 'erp-phase4b-store.json', 'erp-phase4c-store.json',
  'erp-phase4-gl-store.json', 'erp-phase5-courier-notif-store.json',
  'erp-phase6-store.json', 'erp-phase7-store.json',
] as const;

type DocumentName = typeof RUNTIME_DOCUMENTS[number];
type Documents = Partial<Record<DocumentName, object>>;
type RateLimitState = Record<string, { timestamps: number[] }>;

interface RuntimeTransaction {
  documents: Documents;
  dirty: Set<DocumentName>;
  durable: boolean;
  rollback: Array<() => Promise<unknown>>;
  initialSecurityDoc: Record<string, unknown> | null;
  rateLimitPatch: RateLimitState | null;
  printArchiveRequired: boolean;
}

const transactions = new AsyncLocalStorage<RuntimeTransaction>();
let localQueue: Promise<unknown> = Promise.resolve();

/** Run a callback outside any caller-owned transaction context. Used after commit for post-response side effects. */
export function runOutsideRuntimePersistence<T>(callback: () => T): T {
  return transactions.exit(callback);
}

export function usesPostgresPersistence(): boolean {
  const configured = process.env.PANCHABINDU_PERSISTENCE?.trim().toLowerCase();
  // Production never falls back to ephemeral JSON. If no mode was specified,
  // use the durable database that the deployment initialization requires.
  return configured === 'postgres' || (!configured && process.env.NODE_ENV === 'production');
}

export function hasDurableRuntimeContext(): boolean {
  return transactions.getStore()?.durable === true;
}

/** Require the database migration and archive write in the same runtime commit. */
export function requirePrintArchive(): void {
  const transaction = transactions.getStore();
  if (transaction?.durable) transaction.printArchiveRequired = true;
  else if (!transaction && usesPostgresPersistence()) throw new Error('DATABASE_TRANSACTION_REQUIRED');
}

export function hasActiveRuntimeContext(): boolean {
  return transactions.getStore() !== undefined;
}

export function recordRuntimeRateLimits(rateLimits: RateLimitState): void {
  const transaction = transactions.getStore();
  if (!transaction) return;
  transaction.rateLimitPatch = structuredClone(rateLimits);
}

export function onRuntimeRollback(operation: () => Promise<unknown>): void {
  const transaction = transactions.getStore();
  if (!transaction) throw new Error('DATABASE_TRANSACTION_REQUIRED');
  transaction.rollback.push(operation);
}

async function rollbackExternalEffects(transaction: RuntimeTransaction): Promise<void> {
  for (const operation of transaction.rollback.reverse()) {
    await operation().catch(() => {
      console.error('[runtime-persistence] EXTERNAL_ROLLBACK_FAILED');
    });
  }
}

function documentName(file: string): DocumentName {
  const name = path.basename(file);
  if (!RUNTIME_DOCUMENTS.includes(name as DocumentName)) throw new Error('UNKNOWN_RUNTIME_DOCUMENT');
  return name as DocumentName;
}

export function readRuntimeDocument(file: string): { active: boolean; value: object | null } {
  const transaction = transactions.getStore();
  if (!transaction) {
    if (usesPostgresPersistence()) throw new Error('DATABASE_TRANSACTION_REQUIRED');
    return { active: false, value: null };
  }
  const name = documentName(file);
  const value = transaction.documents[name];
  if (!value && transaction.durable) throw new Error('DATABASE_INITIALIZATION_REQUIRED');
  return { active: true, value: value ? structuredClone(value) : null };
}

export function writeRuntimeDocument(file: string, value: object): boolean {
  const transaction = transactions.getStore();
  if (!transaction) {
    if (usesPostgresPersistence()) throw new Error('DATABASE_TRANSACTION_REQUIRED');
    return false;
  }
  const name = documentName(file);
  transaction.documents[name] = structuredClone(value);
  transaction.dirty.add(name);
  return true;
}

function databaseTimeoutMs(): number {
  const configured = Number(process.env.SUPABASE_REQUEST_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 20_000;
}

/**
 * A stalled connection must surface as an error, never as a request that never returns.
 * Serverless platforms otherwise keep the browser waiting until the whole invocation is killed.
 */
function timeoutFetch(input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> {
  const timeout = AbortSignal.timeout(databaseTimeoutMs());
  const combined = init?.signal
    ? (typeof AbortSignal.any === 'function' ? AbortSignal.any([init.signal, timeout]) : timeout)
    : timeout;
  return fetch(input, { ...init, signal: combined });
}

function databaseClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key || url.includes('your-project-ref') || key.includes('your-supabase')) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }
  // A quoted or whitespace-padded key produces a 401 from PostgREST; strip the wrapping quotes.
  const normalizedKey = key.replace(/^(['"])(.*)\1$/, '$2').trim();
  return createClient(url.trim(), normalizedKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: timeoutFetch },
  });
}

/** Archive access is server-only; caller must enforce authorization. */
export async function readPrintSnapshotArchive(orderNo: string, before: string | null, beforeId: string | null, limit: number): Promise<unknown[]> {
  if (!hasDurableRuntimeContext()) throw new Error('DATABASE_TRANSACTION_REQUIRED');
  const { data, error } = await databaseClient().rpc('erp_list_print_snapshot_archive', {
    p_order_no: orderNo, p_before: before, p_before_id: beforeId, p_limit: limit,
  });
  if (error || !Array.isArray(data)) throw new Error('PRINT_ARCHIVE_READ_FAILED');
  return data;
}

export interface RuntimePersistenceProbe {
  mode: 'postgres' | 'json';
  configured: boolean;
  supabaseHost: string | null;
  keyPresent: boolean;
  readMs: number | null;
  revision: string | null;
  documents: number | null;
  stateBytes: number | null;
  error: string | null;
}

let cachedProbe: { at: number; value: RuntimePersistenceProbe } | null = null;

/** Read-only health probe for the diagnostics endpoint (never writes a revision). */
export async function probeRuntimePersistence(): Promise<RuntimePersistenceProbe> {
  if (cachedProbe && Date.now() - cachedProbe.at < 5_000) return cachedProbe.value;
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const mode = usesPostgresPersistence() ? 'postgres' : 'json';
  let supabaseHost: string | null;
  try { supabaseHost = url ? new URL(url).host : null; } catch { supabaseHost = null; }
  const probe: RuntimePersistenceProbe = {
    mode,
    configured: false,
    supabaseHost,
    keyPresent: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    readMs: null,
    revision: null,
    documents: null,
    stateBytes: null,
    error: null,
  };
  if (mode !== 'postgres') {
    probe.error = 'NOT_POSTGRES_MODE';
  } else {
    try {
      const client = databaseClient();
      probe.configured = true;
      const started = performance.now();
      const { data, error } = await client.rpc('erp_read_runtime_state');
      probe.readMs = Math.round(performance.now() - started);
      if (error) probe.error = String(error.message || 'READ_FAILED').slice(0, 200);
      else if (data?.documents) {
        probe.revision = data.revision ? String(data.revision) : null;
        probe.documents = Object.keys(data.documents).length;
        probe.stateBytes = JSON.stringify(data.documents).length;
      } else {
        probe.error = 'DATABASE_INITIALIZATION_REQUIRED';
      }
    } catch (error) {
      probe.error = (error instanceof Error ? error.message : 'PROBE_FAILED').slice(0, 200);
    }
  }
  cachedProbe = { at: Date.now(), value: probe };
  return probe;
}

function restoreLocalJournal(directory: string): void {
  const journal = path.join(directory, 'transaction-recovery.json');
  if (!fs.existsSync(journal)) return;
  const previous = JSON.parse(fs.readFileSync(journal, 'utf8')) as Record<string, string | null>;
  if (!previous || typeof previous !== 'object' || Array.isArray(previous)) throw new Error('INVALID_RECOVERY_JOURNAL');
  for (const [name, raw] of Object.entries(previous)) {
    documentName(name);
    const target = path.join(directory, name);
    if (raw === null) fs.rmSync(target, { force: true });
    else if (typeof raw === 'string') fs.writeFileSync(target, raw, { mode: 0o600 });
    else throw new Error('INVALID_RECOVERY_JOURNAL');
  }
  fs.unlinkSync(journal);
}

function commitLocal(directory: string, transaction: RuntimeTransaction): void {
  if (transaction.dirty.size === 0) return;
  const previous: Record<string, string | null> = {};
  for (const name of transaction.dirty) {
    const target = path.join(directory, name);
    previous[name] = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
  }
  const journal = path.join(directory, 'transaction-recovery.json');
  const descriptor = fs.openSync(journal, 'wx', 0o600);
  try {
    fs.writeFileSync(descriptor, JSON.stringify(previous));
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  try {
    for (const name of transaction.dirty) {
      const target = path.join(directory, name);
      const temporary = `${target}.pending`;
      fs.writeFileSync(temporary, JSON.stringify(transaction.documents[name]), { mode: 0o600 });
      fs.renameSync(temporary, target);
    }
    fs.unlinkSync(journal);
  } catch (error) {
    restoreLocalJournal(directory);
    throw error;
  }
}

async function shouldCommit(value: unknown): Promise<boolean> {
  if (!(value instanceof Response)) return true;
  if (value.status >= 400) return false;
  if (value.headers.get('content-type')?.includes('application/json')) {
    const body = await value.clone().json();
    return !(body && typeof body === 'object' && 'success' in body && body.success === false);
  }
  return true;
}

function buildRateLimitOnlySecurityDoc(
  initial: Record<string, unknown> | null,
  rateLimits: RateLimitState
): Record<string, unknown> {
  const base = initial
    ? structuredClone(initial)
    : {
        customerPrincipals: [],
        adminSessions: [],
        customerSessions: [],
        customerOtpChallenges: {},
      };
  base.rateLimits = structuredClone(rateLimits);
  return base;
}

function captureNotifications(before: Documents, transaction: RuntimeTransaction): void {
  if (!transaction.dirty.size) return;
  try {
    const next = captureOwnerChanges(before, transaction.documents, transaction.dirty);
    if (next) {
      transaction.documents[notificationDocument] = next;
      transaction.dirty.add(notificationDocument);
    }
  } catch {
    // A broken notification projection must not block checkout or change accounting.
    console.error('[owner-notifications] capture failed');
  }
}

export async function withRuntimePersistence<T>(operation: () => T | Promise<T>, options?: { commitAuthFailure?: boolean }): Promise<T> {
  if (transactions.getStore()) return operation();
  if (usesPostgresPersistence()) {
    const client = databaseClient();
    const maxConflictRetries = 2;
    for (let attempt = 0; ; attempt++) {
      const { data, error } = await client.rpc('erp_read_runtime_state');
      if (error) throw new Error('DATABASE_READ_FAILED');
      if (!data?.documents || !data?.revision) throw new Error('DATABASE_INITIALIZATION_REQUIRED');
      const initialSecurityDoc = data.documents['erp-security-sessions.json']
        ? structuredClone(data.documents['erp-security-sessions.json'] as Record<string, unknown>)
        : null;
      const transaction: RuntimeTransaction = {
        documents: { ...data.documents },
        dirty: new Set(),
        durable: true,
        rollback: [],
        initialSecurityDoc,
        rateLimitPatch: null,
        printArchiveRequired: false,
      };
      try {
        return await transactions.run(transaction, async () => {
          try {
            const value = await operation();
            const commitAll = options?.commitAuthFailure || await shouldCommit(value);
            if (transaction.dirty.size && commitAll) {
              captureNotifications(data.documents, transaction);
              const changes = Object.fromEntries([...transaction.dirty].map(name => [name, transaction.documents[name]]));
              const result = await client.rpc(transaction.printArchiveRequired ? 'erp_commit_print_runtime_state' : 'erp_commit_runtime_state', { expected_revision: String(data.revision), changes });
              if (result.error) {
                const isConflict = String(result.error.message ?? '').includes('CONFLICT');
                if (!isConflict) {
                  const errCode = result.error.code ?? 'UNKNOWN';
                  const errMsg = String(result.error.message ?? '').replace(/\s+/g, ' ').slice(0, 160);
                  console.error(`[runtime-persistence] DATABASE_COMMIT_FAILED (${errCode}): ${errMsg}`);
                }
                throw new Error(isConflict ? 'DATABASE_WRITE_CONFLICT' : 'DATABASE_COMMIT_FAILED');
              }
            } else if (!commitAll) {
              await rollbackExternalEffects(transaction);
              const isServerFailure = value instanceof Response && value.status >= 500;
              if (!isServerFailure && transaction.rateLimitPatch) {
                const securityDoc = buildRateLimitOnlySecurityDoc(transaction.initialSecurityDoc, transaction.rateLimitPatch);
                // Best-effort rate-limit flush on 4xx rejection: never mask a 4xx validation/auth error with a write conflict.
                await client
                  .rpc('erp_commit_runtime_state', {
                    expected_revision: String(data.revision),
                    changes: { 'erp-security-sessions.json': securityDoc },
                  })
                  .then(() => undefined, () => undefined);
              }
            }
            return value;
          } catch (error) {
            await rollbackExternalEffects(transaction);
            throw error;
          }
        });
      } catch (error) {
        const isConflict = error instanceof Error && error.message === 'DATABASE_WRITE_CONFLICT';
        if (isConflict && attempt < maxConflictRetries && transaction.rollback.length === 0) {
          await new Promise(resolve => setTimeout(resolve, 20 + crypto.randomInt(0, 40)));
          continue;
        }
        throw error;
      }
    }
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('PRODUCTION_DATABASE_REQUIRED');
  }
  const run = async () => {
    const directory = path.join(process.cwd(), '.data');
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const lock = path.join(directory, 'transaction.lock');
    let descriptor: number | undefined;
    for (let attempt = 0; attempt < 100 && descriptor === undefined; attempt++) {
      try { descriptor = fs.openSync(lock, 'wx', 0o600); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    }
    if (descriptor === undefined) throw new Error('DATABASE_WRITE_CONFLICT');
    try {
      restoreLocalJournal(directory);
      const documents: Documents = {};
      for (const name of RUNTIME_DOCUMENTS) {
        const target = path.join(directory, name);
        if (fs.existsSync(target)) documents[name] = JSON.parse(fs.readFileSync(target, 'utf8'));
      }
      const initialSecurityDoc = documents['erp-security-sessions.json']
        ? structuredClone(documents['erp-security-sessions.json'] as Record<string, unknown>)
        : null;
      const transaction: RuntimeTransaction = {
        documents: { ...documents },
        dirty: new Set(),
        durable: false,
        rollback: [],
        initialSecurityDoc,
        rateLimitPatch: null,
        printArchiveRequired: false,
      };
      return await transactions.run(transaction, async () => {
        try {
          const value = await operation();
          const commitAll = options?.commitAuthFailure || await shouldCommit(value);
          if (commitAll) {
            captureNotifications(documents, transaction);
            commitLocal(directory, transaction);
          }
          else {
            await rollbackExternalEffects(transaction);
            const isServerFailure = value instanceof Response && value.status >= 500;
            if (!isServerFailure && transaction.rateLimitPatch) {
              const securityDoc = buildRateLimitOnlySecurityDoc(transaction.initialSecurityDoc, transaction.rateLimitPatch);
              commitLocal(directory, {
                documents: { 'erp-security-sessions.json': securityDoc },
                dirty: new Set<DocumentName>(['erp-security-sessions.json']),
                durable: false,
                rollback: [],
                initialSecurityDoc: null,
                rateLimitPatch: null,
                printArchiveRequired: false,
              });
            }
          }
          return value;
        } catch (error) {
          await rollbackExternalEffects(transaction);
          throw error;
        }
      });
    } finally {
      fs.closeSync(descriptor);
      fs.unlinkSync(lock);
    }
  };
  const next = localQueue.then(run, run);
  localQueue = next.catch(() => undefined);
  return next;
}
