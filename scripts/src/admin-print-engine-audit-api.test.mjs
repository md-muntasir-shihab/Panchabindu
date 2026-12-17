import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import net from 'node:net';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const ADMIN_PASS = 'AdminAudit#2026!Secret99';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3300;
      s.close(() => resolve(String(port)));
    });
    s.on('error', reject);
  });
}

async function startDisposableServer() {
  const freePort = await getFreePort();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-print-api-'));
  fs.mkdirSync(path.join(fixture, '.data'), { mode: 0o700 });
  const secret = () => randomBytes(32).toString('hex');
  const child = fork(path.join(root, 'scripts/src/sandbox-fixture-app.mjs'), [], {
    cwd: fixture,
    execArgv: ['--import', pathToFileURL(require.resolve('tsx/esm')).href],
    env: {
      PATH: process.env.PATH || '',
      HOME: fixture,
      TMPDIR: fixture,
      NODE_ENV: 'development',
      LOG_LEVEL: 'silent',
      PORT: freePort,
      BASE_PATH: '/',
      TSX_TSCONFIG_PATH: path.join(root, 'artifacts/api-server/tsconfig.json'),
      PANCHABINDU_SANDBOX_FIXTURE: fixture,
      PANCHABINDU_ISOLATED_PREVIEW: '1',
      PANCHABINDU_PREVIEW_PORT: freePort,
      PANCHABINDU_PERSISTENCE: 'json',
      PANCHABINDU_ENABLE_SANDBOX_AUTH: '1',
      PANCHABINDU_SANDBOX_DISABLE_2FA: '1',
      PANCHABINDU_BYPASS_AUTH: '0',
      PANCHABINDU_SANDBOX_ADMIN_USERNAME: 'preview_admin',
      PANCHABINDU_SANDBOX_ADMIN_PASSWORD: ADMIN_PASS,
      PANCHABINDU_SANDBOX_VENDOR_PASSWORD: secret(),
      CREDENTIALS_ENCRYPTION_KEY: secret(),
      SESSION_SECRET: secret(),
    },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });

  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Preview server startup timeout')), 30_000);
    child.on('message', (msg) => {
      if (msg?.type === 'ready') {
        clearTimeout(timer);
        resolve(msg.port);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Preview server exited prematurely (${code})`));
    });
  });

  const stop = async () => {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(fixture, { recursive: true, force: true });
  };
  return { baseUrl: `http://127.0.0.1:${port}`, stop };
}

let serverHandle = null;
let BASE = process.env.TEST_BASE_URL || '';

test.before(async () => {
  if (!BASE) {
    serverHandle = await startDisposableServer();
    BASE = serverHandle.baseUrl;
  }
});

test.after(async () => {
  if (serverHandle) await serverHandle.stop();
});

async function getAdminContext() {
  if (!serverHandle) {
    const res = await fetch(`${BASE}/api/admin/workspace`, {
      headers: { Origin: BASE },
    });
    assert.equal(res.status, 200, `Expected 200 from GET /api/admin/workspace, got ${res.status}`);
    const data = await res.json();
    const setCookie = res.headers.get('set-cookie') || '';
    return {
      csrfToken: data.csrfToken || '',
      cookie: setCookie.split(';')[0] || '',
      orderNo: data.orders[0].orderNo,
      printConfig: data.printConfig,
    };
  }

  const loginRes = await fetch(`${BASE}/api/admin/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE },
    body: JSON.stringify({ action: 'login', username: 'preview_admin', password: ADMIN_PASS }),
  });
  assert.equal(loginRes.status, 200, `Expected 200 on admin login, got ${loginRes.status}`);
  const loginData = await loginRes.json();
  const rawCookies = loginRes.headers.getSetCookie?.() || [loginRes.headers.get('set-cookie') || ''];
  let cookie = rawCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  let csrfToken = loginData.csrfToken || '';

  if (loginData.requiresFirstLoginGate) {
    const res2 = await fetch(`${BASE}/api/admin/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: cookie, 'x-csrf-token': csrfToken },
      body: JSON.stringify({
        action: 'complete_first_login',
        userId: loginData.user?.userId || 'usr-super-admin',
        currentPassword: ADMIN_PASS,
        newPassword: 'AdminAuditRotated#2026!99',
        totpCode: '000000',
      }),
    });
    assert.equal(res2.status, 200);
    const d2 = await res2.json();
    const rc2 = res2.headers.getSetCookie?.() || [res2.headers.get('set-cookie') || ''];
    cookie = rc2.map((c) => c.split(';')[0]).filter(Boolean).join('; ') || cookie;
    csrfToken = d2.csrfToken || csrfToken;
  }

  const wsRes = await fetch(`${BASE}/api/admin/workspace`, {
    headers: { Origin: BASE, Cookie: cookie },
  });
  assert.equal(wsRes.status, 200);
  const wsData = await wsRes.json();
  assert.equal(wsData.authorized, true);
  assert.ok(Array.isArray(wsData.orders) && wsData.orders.length > 0);
  assert.ok(wsData.printConfig);
  return {
    csrfToken: wsData.csrfToken || csrfToken,
    cookie,
    orderNo: wsData.orders[0].orderNo,
    printConfig: wsData.printConfig,
  };
}

let cachedCtx = null;
async function ensureAdminCtx() {
  if (!cachedCtx) cachedCtx = await getAdminContext();
  return cachedCtx;
}

async function postWorkspace(ctx, body) {
  const headers = {
    'Content-Type': 'application/json',
    Origin: BASE,
  };
  if (ctx.csrfToken) headers['x-csrf-token'] = ctx.csrfToken;
  if (ctx.cookie) headers['Cookie'] = ctx.cookie;
  const res = await fetch(`${BASE}/api/admin/workspace`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, headers: res.headers, data };
}

test('Print Engine API: unauthenticated callers rejected with 401 & headers non-reflective', async () => {
  const unauthPrint = await fetch(`${BASE}/api/print/ORD-261106-0001`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil-print-attacker.example' },
    body: JSON.stringify({ copy: 'customer' }),
  });
  assert.equal(unauthPrint.status, 401);
  assert.notEqual(unauthPrint.headers.get('access-control-allow-origin'), '*');
  assert.notEqual(unauthPrint.headers.get('access-control-allow-origin'), 'https://evil-print-attacker.example');
  assert.equal(unauthPrint.headers.get('x-content-type-options'), 'nosniff');
  assert.match(unauthPrint.headers.get('cache-control') || '', /no-store/i);
});

test('Print Engine API: generate_print_slips preview does not increment printCount and leaks zero cost data in customerAndCourierPart', async () => {
  const ctx = await ensureAdminCtx();
  const r1 = await postWorkspace(ctx, {
    operation: 'generate_print_slips',
    orderNos: [ctx.orderNo],
  });
  assert.equal(r1.status, 200);
  assert.equal(r1.data.success, true);
  assert.equal(r1.data.slips.length, 1);
  const slip1 = r1.data.slips[0];
  assert.equal(typeof slip1.printCount, 'number');
  assert.ok(Array.isArray(slip1.printEvents));

  const customerJson = JSON.stringify(slip1.customerAndCourierPart);
  for (const forbidden of [
    'supplierCostPoisha',
    'snapSupplierCostPoisha',
    'platformMarginPoisha',
    'internalVendorSku',
    'internalStaffNote',
    'vendorSplitBreakdown',
    'payoutAccountNo',
  ]) {
    assert.equal(customerJson.includes(forbidden), false, `Customer/Courier part leaked ${forbidden}`);
  }

  const r2 = await postWorkspace(ctx, {
    operation: 'generate_print_slips',
    orderNos: [ctx.orderNo],
  });
  assert.equal(r2.status, 200);
  assert.equal(r2.data.slips[0].printCount, slip1.printCount);
});

test('Print Engine API: generate_print_slips enforces strict schema, batch size, and orderNo length', async () => {
  const ctx = await ensureAdminCtx();

  const emptyRes = await postWorkspace(ctx, { operation: 'generate_print_slips', orderNos: [] });
  assert.equal(emptyRes.status, 400);

  const tooMany = Array.from({ length: 101 }, (_, idx) => `ORD-OVERFLOW-${idx}`);
  const batchRes = await postWorkspace(ctx, { operation: 'generate_print_slips', orderNos: tooMany });
  assert.equal(batchRes.status, 400);

  const overlongRes = await postWorkspace(ctx, { operation: 'generate_print_slips', orderNos: ['O'.repeat(65)] });
  assert.equal(overlongRes.status, 400);

  const extraKeyRes = await postWorkspace(ctx, {
    operation: 'generate_print_slips',
    orderNos: [ctx.orderNo],
    unexpectedParam: true,
  });
  assert.equal(extraKeyRes.status, 400);
});

test('Print Engine API: update_print_config enforces strict bounds, .strict(), and round-trip save', async () => {
  const ctx = await ensureAdminCtx();

  const invalidPatches = [
    { defaultMode: 'thermal_4x6' },
    { part1HeightMm: 59 },
    { part2HeightMm: 121 },
    { part3HeightMm: 95.5 },
    { part1TitleBn: 'X' },
    { part1TitleEn: 'A'.repeat(101) },
    { footerNoteBn: 'F'.repeat(301) },
    { checklistItemsBn: Array.from({ length: 21 }, (_, i) => `Item ${i}`) },
    { extraField: 'rogue' },
  ];

  for (const patch of invalidPatches) {
    const res = await postWorkspace(ctx, { operation: 'update_print_config', patch });
    assert.equal(res.status, 400, `Expected 400 for invalid patch ${JSON.stringify(patch)}, got ${res.status}`);
  }

  const original = ctx.printConfig;
  const testFooter = `${original.footerNoteBn || 'Verified'}`.slice(0, 280);
  const saveRes = await postWorkspace(ctx, {
    operation: 'update_print_config',
    patch: {
      defaultMode: original.defaultMode,
      part1HeightMm: original.part1HeightMm,
      part2HeightMm: original.part2HeightMm,
      part3HeightMm: original.part3HeightMm,
      footerNoteBn: testFooter,
    },
  });
  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.data.success, true);
  assert.equal(saveRes.data.printConfig.footerNoteBn, testFooter.trim());

  const restoreRes = await postWorkspace(ctx, {
    operation: 'update_print_config',
    patch: { footerNoteBn: original.footerNoteBn },
  });
  assert.equal(restoreRes.status, 200);
});

test('Print Engine API: /api/print/:orderNo enforces strict validation, cache-control, reprint reason, and 413 cap', async () => {
  const ctx = await ensureAdminCtx();
  const baseHeaders = {
    'Content-Type': 'application/json',
    Origin: BASE,
    ...(ctx.csrfToken ? { 'x-csrf-token': ctx.csrfToken } : {}),
    ...(ctx.cookie ? { Cookie: ctx.cookie } : {}),
  };

  const malformed = await fetch(`${BASE}/api/print/${encodeURIComponent(ctx.orderNo)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: '{bad-json',
  });
  assert.equal(malformed.status, 400);

  const extraKey = await fetch(`${BASE}/api/print/${encodeURIComponent(ctx.orderNo)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'customer', extraKey: 'forbidden' }),
  });
  assert.equal(extraKey.status, 400);

  const ctrlCharReason = await fetch(`${BASE}/api/print/${encodeURIComponent(ctx.orderNo)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'customer', reprintReason: 'bad\u0007reason' }),
  });
  assert.equal(ctrlCharReason.status, 400);

  const invalidCopy = await fetch(`${BASE}/api/print/${encodeURIComponent(ctx.orderNo)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'secret_dump' }),
  });
  assert.equal(invalidCopy.status, 400);

  const oversized = await fetch(`${BASE}/api/print/${encodeURIComponent(ctx.orderNo)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'customer', reprintReason: 'A'.repeat(5000) }),
  });
  assert.equal(oversized.status, 413);

  const overlongOrderNo = await fetch(`${BASE}/api/print/${'X'.repeat(70)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'customer' }),
  });
  assert.equal(overlongOrderNo.status, 400);

  const firstPrint = await fetch(`${BASE}/api/print/${encodeURIComponent(ctx.orderNo)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'customer' }),
  });
  assert.equal(firstPrint.status, 200);
  assert.equal(firstPrint.headers.get('cache-control'), 'private, no-store');

  const reprintMissingReason = await fetch(`${BASE}/api/print/${encodeURIComponent(ctx.orderNo)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'customer' }),
  });
  assert.equal(reprintMissingReason.status, 422);

  const reprintWithReason = await fetch(`${BASE}/api/print/${encodeURIComponent(ctx.orderNo)}`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'customer', reprintReason: 'Damaged label' }),
  });
  assert.equal(reprintWithReason.status, 200);
});

test('Print Engine API: ORD-261106-0002 has seeded order lines, generates 2-item slip, and enforces finance copy reprintReason', async () => {
  const ctx = await ensureAdminCtx();
  const baseHeaders = {
    'Content-Type': 'application/json',
    Origin: BASE,
    ...(ctx.csrfToken ? { 'x-csrf-token': ctx.csrfToken } : {}),
    ...(ctx.cookie ? { Cookie: ctx.cookie } : {}),
  };

  const slipRes = await postWorkspace(ctx, {
    operation: 'generate_print_slips',
    orderNos: ['ORD-261106-0002'],
  });
  assert.equal(slipRes.status, 200);
  assert.equal(slipRes.data.slips.length, 1);
  const slip2 = slipRes.data.slips[0];
  assert.equal(slip2.customerAndCourierPart.items.length, 2, 'ORD-261106-0002 must have 2 seeded order lines');
  assert.equal(slip2.customerAndCourierPart.subtotalPoisha, 143000);
  assert.equal(slip2.customerAndCourierPart.totalPayablePoisha, 146000);
  assert.equal(slip2.customerAndCourierPart.codCollectablePoisha, 133000);

  // First finance print on ORD-261106-0002 succeeds without reprintReason
  const financeFirst = await fetch(`${BASE}/api/print/ORD-261106-0002`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'finance' }),
  });
  assert.equal(financeFirst.status, 200);
  const financeFirstData = await financeFirst.json();
  assert.equal(financeFirstData.success, true);
  assert.equal(financeFirstData.copy, 'finance');
  assert.ok(financeFirstData.data);

  // Second finance print on ORD-261106-0002 (even though printCount is still 0) must require reprintReason via PRINT_FINANCE audit trail
  const financeRepeatNoReason = await fetch(`${BASE}/api/print/ORD-261106-0002`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'finance' }),
  });
  assert.equal(financeRepeatNoReason.status, 422);
  const financeRepeatErr = await financeRepeatNoReason.json();
  assert.equal(financeRepeatErr.code, 'REPRINT_REASON_REQUIRED');

  const financeRepeatWithReason = await fetch(`${BASE}/api/print/ORD-261106-0002`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ copy: 'finance', reprintReason: 'Finance reconciliation copy' }),
  });
  assert.equal(financeRepeatWithReason.status, 200);
});


test('Bulk print API: rejects unauthenticated callers with 401 and no-store headers', async () => {
  const res = await fetch(`${BASE}/api/admin/print/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil-bulk-print.example' },
    body: JSON.stringify({ orderNos: ['ORD-261106-0001'], copy: 'full' }),
  });
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('cache-control') || '', /no-store/i);
});

test('Bulk print API: super admin receives one PDF with PB_ naming and the internal page', async () => {
  const ctx = await ensureAdminCtx();
  const headers = {
    'Content-Type': 'application/json',
    Origin: BASE,
    Cookie: ctx.cookie,
    'x-csrf-token': ctx.csrfToken,
  };
  const res = await fetch(`${BASE}/api/admin/print/bulk`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderNos: [ctx.orderNo], copy: 'full', reprintReason: 'Bulk export test' }),
  });
  assert.equal(res.status, 200, `Expected 200, got ${res.status}`);
  assert.match(res.headers.get('content-type') || '', /application\/pdf/);
  const disposition = res.headers.get('content-disposition') || '';
  assert.match(disposition, /attachment; filename="PB_ORDERS_\d{8}_BATCH-001\.pdf"/);
  assert.equal(res.headers.get('x-pb-included-page2'), '1');
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.equal(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]), '%PDF');
});

test('Bulk print API: customer copy never includes the internal page', async () => {
  const ctx = await ensureAdminCtx();
  const headers = {
    'Content-Type': 'application/json',
    Origin: BASE,
    Cookie: ctx.cookie,
    'x-csrf-token': ctx.csrfToken,
  };
  const res = await fetch(`${BASE}/api/admin/print/bulk`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderNos: [ctx.orderNo], copy: 'customer', reprintReason: 'Customer copy test' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-pb-included-page2'), '0');
  assert.match(res.headers.get('content-disposition') || '', /PB_ORDERS_\d{8}_BATCH-001\.pdf/);
});

test('Bulk print API: unknown orders and bad payloads are rejected', async () => {
  const ctx = await ensureAdminCtx();
  const headers = {
    'Content-Type': 'application/json',
    Origin: BASE,
    Cookie: ctx.cookie,
    'x-csrf-token': ctx.csrfToken,
  };
  const missing = await fetch(`${BASE}/api/admin/print/bulk`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderNos: ['ORD-DOES-NOT-EXIST'], copy: 'full' }),
  });
  assert.equal(missing.status, 404);

  const bad = await fetch(`${BASE}/api/admin/print/bulk`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderNos: [ctx.orderNo], copy: 'everything' }),
  });
  assert.equal(bad.status, 400);
  for (const path of ['/api/admin/print/bulk', '/api/admin/print/bulk/stream']) {
    const combined = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify({ orderNos: [ctx.orderNo, 'OTHER-ORDER'], copy: 'full' }) });
    assert.equal(combined.status, 400);
    assert.equal((await combined.json()).code, 'COMBINED_PDF_DISABLED');
  }
});

test('Workspace API: packaging checklist saves for an admin and rejects bad input', async () => {
  const ctx = await ensureAdminCtx();
  const checks = {
    productCollected: true,
    quantityVerified: true,
    variantVerified: true,
    qualityChecked: true,
    accessoriesIncluded: false,
    customerNotesChecked: true,
    invoiceIncluded: true,
    packagingCompleted: true,
    finalInspection: false,
  };
  const saved = await postWorkspace(ctx, {
    operation: 'update_order_packaging',
    orderNo: ctx.orderNo,
    patch: { status: 'packed', ...checks },
  });
  assert.equal(saved.status, 200, `Expected 200, got ${saved.status}`);
  assert.equal(saved.data?.success, true);
  assert.equal(saved.data?.packaging?.status, 'packed');
  assert.equal(saved.data?.packaging?.productCollected, true);

  const badStatus = await postWorkspace(ctx, {
    operation: 'update_order_packaging',
    orderNo: ctx.orderNo,
    patch: { status: 'teleported' },
  });
  assert.equal(badStatus.status, 400);

  const badCheck = await postWorkspace(ctx, {
    operation: 'update_order_packaging',
    orderNo: ctx.orderNo,
    patch: { qualityChecked: 'yes' },
  });
  assert.equal(badCheck.status, 400);

  const unknownOrder = await postWorkspace(ctx, {
    operation: 'update_order_packaging',
    orderNo: 'ORD-DOES-NOT-EXIST',
    patch: { status: 'packed' },
  });
  assert.equal(unknownOrder.status, 400);
});

async function registerCustomer(phone, tag) {
  const res = await fetch(`${BASE}/api/account/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE },
    body: JSON.stringify({
      action: 'register',
      fullName: `Print Audit ${tag}`,
      phone,
      email: `print-audit-${tag}-${Date.now().toString(36)}@example.com`,
      password: 'PrintAudit#Pass2026',
    }),
  });
  const raw = await res.text();
  assert.equal(res.status, 200, `customer register failed: ${res.status} ${raw}`);
  const rawCookies = res.headers.getSetCookie?.() || [res.headers.get('set-cookie') || ''];
  const cookie = rawCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  assert.match(cookie, /bg_customer_session=/);
  return cookie;
}

test('Customer invoice API: anonymous, outsider and unverified phone claim are rejected', async () => {
  const ctx = await ensureAdminCtx();
  const ws = await fetch(`${BASE}/api/admin/workspace`, {
    headers: { Origin: BASE, Cookie: ctx.cookie },
  });
  assert.equal(ws.status, 200);
  const wsData = await ws.json();
  const order = (wsData.orders || []).find((row) => row.orderNo === ctx.orderNo);
  assert.ok(order, 'seeded order must exist');
  const ownerPhone = String(order.customerPhone || '');
  assert.match(ownerPhone, /^01\d{9}$/, `unexpected owner phone ${ownerPhone}`);

  const anonymous = await fetch(`${BASE}/api/account/orders/${encodeURIComponent(ctx.orderNo)}/invoice`);
  assert.equal(anonymous.status, 401);

  const outsiderCookie = await registerCustomer('01799990011', 'outsider');
  const outsider = await fetch(`${BASE}/api/account/orders/${encodeURIComponent(ctx.orderNo)}/invoice`, {
    headers: { Cookie: outsiderCookie },
  });
  assert.equal(outsider.status, 404);
  assert.match(outsider.headers.get('cache-control') || '', /no-store/i);

  const ownerCookie = await registerCustomer(ownerPhone, 'owner');
  const unverifiedPhoneClaim = await fetch(`${BASE}/api/account/orders/${encodeURIComponent(ctx.orderNo)}/invoice`, {
    headers: { Cookie: ownerCookie },
  });
  assert.equal(unverifiedPhoneClaim.status, 404, 'phone match alone must not claim another account or guest order');
  assert.match(unverifiedPhoneClaim.headers.get('cache-control') || '', /no-store/i);
});

test('Bulk print stream API: per-order progress then the PDF in the final event', async () => {
  const ctx = await ensureAdminCtx();
  const res = await fetch(`${BASE}/api/admin/print/bulk/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson',
      Origin: BASE,
      Cookie: ctx.cookie,
      'x-csrf-token': ctx.csrfToken,
    },
    body: JSON.stringify({ orderNos: [ctx.orderNo], copy: 'full', reprintReason: 'Stream progress test' }),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /application\/x-ndjson/);
  const text = await res.text();
  const events = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  assert.equal(events[0].type, 'start');
  assert.equal(events[0].total, 1);
  const progress = events.filter((event) => event.type === 'progress');
  assert.equal(progress[0].status, 'queued');
  assert.equal(progress[0].orderNo, ctx.orderNo);
  assert.ok(progress.some((event) => event.status === 'rendering'));
  assert.ok(progress.some((event) => event.status === 'done'));
  const done = events.find((event) => event.type === 'done');
  assert.ok(done, 'stream must end with a done event');
  assert.match(done.pdfFileName, /PB_ORDERS_\d{8}_BATCH-001\.pdf/);
  assert.equal(done.includedPage2, true);
  assert.deepEqual(done.generated, [ctx.orderNo]);
  assert.equal(Buffer.from(done.pdfBase64, 'base64').subarray(0, 4).toString('utf8'), '%PDF');
});

test('Bulk ZIP stream: separate order PDFs with matching names and pages', async () => {
  const ctx = await ensureAdminCtx();
  const ws = await fetch(`${BASE}/api/admin/workspace`, { headers: { Origin: BASE, Cookie: ctx.cookie } });
  const state = await ws.json();
  const orderNos = state.orders.map((order) => order.orderNo).slice(0, 2);
  assert.equal(orderNos.length, 2);
  const res = await fetch(`${BASE}/api/admin/print/bulk/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: ctx.cookie, 'x-csrf-token': ctx.csrfToken },
    body: JSON.stringify({ orderNos: [...orderNos, 'MISSING-ORDER-987654'], copy: 'full', format: 'zip', reprintReason: 'ZIP audit' }),
  });
  assert.equal(res.status, 200);
  const events = (await res.text()).trim().split('\n').map((line) => JSON.parse(line));
  const done = events.find((event) => event.type === 'done');
  assert.ok(done, JSON.stringify(events));
  assert.match(done.zipFileName, /^PB_ORDERS_\d{8}_BATCH-001\.zip$/);
  assert.equal(done.pdfBase64, undefined);
  assert.deepEqual(done.generated, orderNos);
  assert.deepEqual(done.failures, [{ orderNo: 'MISSING-ORDER-987654', error: 'ORDER_NOT_FOUND' }]);
  const unauth = await fetch(`${BASE}/api/admin/print/history?orderNo=${encodeURIComponent(orderNos[0])}`);
  assert.equal(unauth.status, 401);
  const history = await fetch(`${BASE}/api/admin/print/history?orderNo=${encodeURIComponent(orderNos[0])}`, { headers: { Origin: BASE, Cookie: ctx.cookie } });
  assert.equal(history.status, 200);
  assert.match(history.headers.get('cache-control') || '', /no-store/);
  const historyData = await history.json();
  assert.ok(historyData.entries.length > 0, 'ZIP completion must persist history before response');
  assert.ok(historyData.entries.some((entry) => entry.orderNo === orderNos[0] && entry.copyType === 'full'));
  assert.ok(historyData.entries.every((entry) => !('snapshotJson' in entry)), 'history metadata must not expose private snapshot');
  const backendRequire = createRequire(path.join(root, 'artifacts/api-server/package.json'));
  const JSZip = backendRequire('jszip');
  const { PDFDocument } = backendRequire('pdf-lib');
  const zip = await JSZip.loadAsync(Buffer.from(done.zipBase64, 'base64'));
  const files = Object.keys(zip.files);
  assert.equal(files.length, 2);
  for (const orderNo of orderNos) {
    const name = files.find((file) => file.includes(`_ORDER-${orderNo}_`));
    assert.ok(name, `Missing PDF for ${orderNo}`);
    assert.match(name, /^PB_\d{8}_ORDER-[A-Za-z0-9_-]+_(FULL|REPRINT-\d+)\.pdf$/);
    const pdf = await PDFDocument.load(await zip.file(name).async('uint8array'));
    assert.ok(pdf.getPageCount() >= 2);
  }
});

test('Workspace API: label, custom field, table and VAT settings persist and reload', async () => {
  const ctx = await ensureAdminCtx();
  const saved = await postWorkspace(ctx, {
    operation: 'update_print_design',
    patch: {
      labels: { page2Accounting: 'কাস্টম লেজার শিরোনাম' },
      customFields: [
        { key: 'gift', label: 'উপহার', value: 'হ্যাঁ', showOnPage1: true, showOnPage2: true },
      ],
      table: { borderWidthPt: 1.1, borderHex: '#334455', rowPaddingPt: 8 },
      sectionGapPt: 12,
      vatOnMarginBps: 750,
    },
  });
  assert.equal(saved.status, 200, `save failed: ${saved.status} ${JSON.stringify(saved.data)}`);
  assert.equal(saved.data?.config?.labels?.page2Accounting, 'কাস্টম লেজার শিরোনাম');
  assert.equal(saved.data?.config?.table?.borderWidthPt, 1.1);
  assert.equal(saved.data?.config?.spacing?.sectionGapPt, 12);
  assert.equal(saved.data?.config?.financial?.vatOnMarginBps, 750);

  const ws = await fetch(`${BASE}/api/admin/workspace`, {
    headers: { Origin: BASE, Cookie: ctx.cookie },
  });
  const data = await ws.json();
  const stored = data.printConfigV2;
  assert.ok(stored, 'workspace must expose printConfigV2 to a super admin');
  assert.equal(stored.labels.page2Accounting, 'কাস্টম লেজার শিরোনাম');
  assert.equal(stored.customFields[0].label, 'উপহার');
  assert.equal(stored.table.borderHex, '#334455');
  assert.equal(stored.spacing.sectionGapPt, 12);
  assert.equal(stored.financial.vatOnMarginBps, 750);

  const badHex = await postWorkspace(ctx, {
    operation: 'update_print_design',
    patch: { table: { borderHex: 'not-a-colour' } },
  });
  assert.equal(badHex.status, 400);

  const tooMany = await postWorkspace(ctx, {
    operation: 'update_print_design',
    patch: {
      customFields: Array.from({ length: 6 }, (_, i) => ({
        key: `x${i}`,
        label: `L${i}`,
        value: `V${i}`,
      })),
    },
  });
  assert.equal(tooMany.status, 400);
});

test('courier metadata saved in admin workspace is reflected in a fresh print preview', async (t) => {
  if (!serverHandle) return t.skip('mutating sync test runs only against the disposable local fixture');
  const ctx = await ensureAdminCtx();
  const updated = await postWorkspace(ctx, {
    operation: 'update_order_courier_meta', orderNo: ctx.orderNo,
    streetAddress: 'House 29, Road 8, Dhanmondi', landmark: 'Near market',
    postCode: '1205', recipientArea: 'Dhanmondi', totalWeightGrams: 1800,
    specialInstruction: 'Call before delivery',
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.data));
  assert.equal(updated.data.success, true, JSON.stringify(updated.data));
  const result = await postWorkspace(ctx, { operation: 'generate_print_slips', orderNos: [ctx.orderNo] });
  assert.equal(result.status, 200);
  const slip = result.data.slips[0].customerAndCourierPart;
  assert.equal(slip.streetAddress, 'House 29, Road 8, Dhanmondi');
  assert.equal(slip.landmark, 'Near market');
  assert.equal(slip.postCode, '1205');
  assert.equal(slip.recipientArea, 'Dhanmondi');
  assert.equal(slip.totalWeightGrams, 1800);
  assert.match(slip.specialInstruction, /Call before delivery/);
});
