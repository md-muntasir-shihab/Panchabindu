// src/lib/admin/phase4c.test.ts
// Automated Unit Tests for Phase 4C:
//   - Case 1: Product 360 Role Sanitization & Consignment Stock QC Receipt (Proof URL Required)
//   - Case 2: Financial Money Map, Ad Spend ROAS & Role-Restricted Auto Net Profit
//   - Case 3: Bilingual Message Template Variable Interpolation & Customer Blacklist Registry
//   - Case 4: Automation Rules Engine (Dry-Run Simulation & Global Kill-Switch)
//   - Case 5: Masked Credentials Vault (Never Leak Secret), Google Sheets One-Way Sync & Dynamic Branding

import test from 'node:test';
import assert from 'node:assert/strict';
import { getActorSecurityContext } from './phase4a-service';
import {
  addExpenseOrAdSpendEntry,
  computeFinancialMoneyMapAndPnl,
  computeProduct360List,
  executeGoogleSheetsOneWaySync,
  executeAutomationRuleSimulation,
  getMaskedCredentialsList,
  receiveConsignmentStockWithQc,
  renderOrderMessagePreview,
  readPhase4CStore,
  runScheduledJobNow,
  saveOrRevokeEncryptedCredential,
  toggleAutomationRuleOrKillSwitch,
  triggerGoogleSheetsOneWaySync,
  updateSiteBrandingAndThresholds,
  upsertCustomerBlacklist,
} from './phase4c-service';

test('Run Now does not claim a scheduled job ran when no executor is wired', () => {
  const actor = getActorSecurityContext('usr-super-admin')!;
  const keys = readPhase4CStore().scheduledJobs.map((job) => job.jobKey);
  for (const key of keys) {
    const before = readPhase4CStore().scheduledJobs.find((job) => job.jobKey === key);
    const result = runScheduledJobNow(actor, key);
    const after = readPhase4CStore().scheduledJobs.find((job) => job.jobKey === key);
    assert.equal(result.success, false, key);
    assert.deepEqual(after, before, key);
  }
});

test('Phase 4C Case 1: Product 360 Role Sanitization & Consignment Stock QC Receipt', () => {
  const superCtx = getActorSecurityContext('usr-super-admin')!;
  const marketCtx = getActorSecurityContext('usr-marketing-01')!;
  const packCtx = getActorSecurityContext('usr-packaging-01')!;

  const superP360 = computeProduct360List(superCtx);
  assert.equal(superP360.length >= 2, true);
  assert.equal(typeof superP360[0]?.supplierCostPoisha, 'number');
  assert.equal(typeof superP360[0]?.platformMarginPoisha, 'number');

  const marketP360 = computeProduct360List(marketCtx);
  assert.equal('supplierCostPoisha' in (marketP360[0] ?? {}), false);
  assert.equal('platformMarginPoisha' in (marketP360[0] ?? {}), false);

  // QC Stock Receipt requires proof URL
  const missingProof = receiveConsignmentStockWithQc(packCtx, {
    variantId: '00000000-0000-4000-8000-000000000201',
    addedUnits: 5,
    qcProofUrl: '',
    noteBn: 'নতুন লট',
  });
  assert.equal(missingProof.success, false);

  const validQc = receiveConsignmentStockWithQc(packCtx, {
    variantId: '00000000-0000-4000-8000-000000000201',
    addedUnits: 5,
    qcProofUrl: 'https://picsum.photos/seed/qcvideo/400/300',
    noteBn: '৫ পিস জামদানি ১০০% কিউসি পাস',
  });
  assert.equal(validQc.success, true);
  assert.equal((validQc.newStockAvailable ?? 0) >= 5, true);
});

test('Sheets sync requires a secret and explicit webhook acknowledgement', async (t) => {
  const superCtx = getActorSecurityContext('usr-super-admin')!;
  const previousUrl = process.env.GOOGLE_SHEETS_APPS_SCRIPT_URL;
  const previousSecret = process.env.GOOGLE_SHEETS_SHARED_SECRET;
  const originalFetch = globalThis.fetch;
  t.after(() => {
    if (previousUrl === undefined) delete process.env.GOOGLE_SHEETS_APPS_SCRIPT_URL;
    else process.env.GOOGLE_SHEETS_APPS_SCRIPT_URL = previousUrl;
    if (previousSecret === undefined) delete process.env.GOOGLE_SHEETS_SHARED_SECRET;
    else process.env.GOOGLE_SHEETS_SHARED_SECRET = previousSecret;
    globalThis.fetch = originalFetch;
  });
  process.env.GOOGLE_SHEETS_APPS_SCRIPT_URL = 'http://127.0.0.1/mock';
  delete process.env.GOOGLE_SHEETS_SHARED_SECRET;
  let calls = 0;
  let reply = '';
  globalThis.fetch = async (_input, init) => {
    calls++;
    assert.equal(JSON.parse(String(init?.body)).sharedSecret, 'test-secret');
    return new Response(reply, { status: 200 });
  };
  const before = readPhase4CStore().sheetsSyncHistory.length;
  const missing = await executeGoogleSheetsOneWaySync(superCtx, 'full_resync');
  assert.equal(missing.code, 'SHEETS_SECRET_NOT_CONFIGURED');
  assert.equal(calls, 0);
  process.env.GOOGLE_SHEETS_SHARED_SECRET = 'test-secret';
  for (const body of ['{"ok":false}', '{}', '<html>login</html>']) {
    reply = body;
    const result = await executeGoogleSheetsOneWaySync(superCtx, 'incremental');
    assert.equal(result.success, false);
    assert.equal(result.code, 'SHEETS_WEBHOOK_NOT_ACKNOWLEDGED');
    assert.equal(readPhase4CStore().sheetsSyncHistory.length, before);
  }
  reply = '{"ok":true}';
  const success = await executeGoogleSheetsOneWaySync(superCtx, 'full_resync');
  assert.equal(success.success, true);
  assert.equal(success.job?.status, 'pushed_to_webhook');
  assert.equal(readPhase4CStore().sheetsSyncHistory.length, before + 1);
});

test('Phase 4C Case 2: Financial Money Map, Ad Spend ROAS & Role-Restricted Auto Net Profit', () => {
  const superCtx = getActorSecurityContext('usr-super-admin')!;
  const marketCtx = getActorSecurityContext('usr-marketing-01')!;

  // Marketing Manager can add Ad Spend, but not office_ops
  const blockedNonAd = addExpenseOrAdSpendEntry(marketCtx, {
    category: 'office_ops',
    sourceChannel: 'general',
    campaignName: 'Office Rent',
    amountPoisha: 50000,
    expenseDate: '2026-11-06',
    isRecurring: true,
    noteBn: 'ভাড়া',
  });
  assert.equal(blockedNonAd.success, false);

  const allowedAd = addExpenseOrAdSpendEntry(marketCtx, {
    category: 'ad_spend',
    sourceChannel: 'facebook',
    campaignName: 'Winter Shawl Retargeting',
    amountPoisha: 30000,
    expenseDate: '2026-11-06',
    isRecurring: false,
    noteBn: 'ফেসবুক কনভার্সন অ্যাড',
  });
  assert.equal(allowedAd.success, true);

  // Marketing Manager sees ROAS but NEVER sees autoNetProfitPoisha or totalSupplierPayablePoisha
  const marketPnl = computeFinancialMoneyMapAndPnl(marketCtx)!;
  assert.equal(marketPnl.channelRoas.length, 4);
  assert.equal('autoNetProfitPoisha' in marketPnl, false);
  assert.equal('totalSupplierPayablePoisha' in marketPnl, false);

  // Super Admin sees full Auto Net Profit & Money Map
  const superPnl = computeFinancialMoneyMapAndPnl(superCtx)!;
  assert.equal(typeof superPnl.autoNetProfitPoisha, 'number');
  assert.equal(typeof superPnl.totalSupplierPayablePoisha, 'number');
});

test('Phase 4C Case 3: Bilingual Message Template Interpolation & Customer Blacklist Registry', () => {
  const superCtx = getActorSecurityContext('usr-super-admin')!;

  const msgRes = renderOrderMessagePreview(superCtx, {
    orderNo: 'ORD-261106-0001',
    eventKey: 'ORDER_CONFIRMED',
    locale: 'bn',
  });
  assert.equal(msgRes.success, true);
  assert.equal(msgRes.renderedText?.includes('ORD-261106-0001'), true);
  assert.equal(msgRes.waMeUrl?.startsWith('https://wa.me/8801'), true);
  assert.equal(msgRes.smsUrl?.startsWith('sms:01'), true);
  assert.doesNotMatch(msgRes.renderedText ?? '', /bongoconsign\.com|order-tracking\/ORD-/);
  const priorAppUrl = process.env.APP_URL;
  try {
    process.env.APP_URL = 'https://shop.example.test';
    const withLink = renderOrderMessagePreview(superCtx, { orderNo: 'ORD-261106-0001', eventKey: 'ORDER_CONFIRMED', locale: 'bn' });
    assert.match(withLink.renderedText ?? '', /https:\/\/shop\.example\.test\/order-tracking\/trk_/);
    assert.doesNotMatch(JSON.stringify(withLink.logRecord), /trk_/);
    assert.equal(withLink.logRecord?.deepLinkUrl, '');
    process.env.APP_URL = 'http://insecure.test';
    const insecure = renderOrderMessagePreview(superCtx, { orderNo: 'ORD-261106-0001', eventKey: 'ORDER_CONFIRMED', locale: 'bn' });
    assert.doesNotMatch(insecure.renderedText ?? '', /http:\/\//);
  } finally {
    if (priorAppUrl === undefined) delete process.env.APP_URL; else process.env.APP_URL = priorAppUrl;
  }

  const blRes = upsertCustomerBlacklist(superCtx, {
    phone: '০১৭৯৯১১২২৩৩',
    reasonBn: 'টানা ৩ বার ফেক অর্ডার',
  });
  assert.equal(blRes.success, true);
  assert.equal(blRes.normalizedPhone, '01799112233');
});

test('Phase 4C Case 4: Automation Rules Engine (Dry-Run Simulation & Global Kill-Switch)', () => {
  const superCtx = getActorSecurityContext('usr-super-admin')!;

  // Execute Dry-Run simulation
  const simRes = executeAutomationRuleSimulation(superCtx, {
    ruleId: 'RULE-01',
    sampleOrderNo: 'ORD-261106-0001',
  });
  assert.equal(simRes.success, true);
  assert.equal(simRes.log?.mode, 'DRY_RUN');
  assert.equal(simRes.log?.outcomeSummaryBn.includes('[DRY-RUN প্রিভিউ]'), true);

  // Activate Global Kill-Switch -> blocks enabling any rule
  const killOn = toggleAutomationRuleOrKillSwitch(superCtx, {
    globalKillSwitchActive: true,
  });
  assert.equal(killOn.killSwitchActive, true);

  const tryEnableWhileKilled = toggleAutomationRuleOrKillSwitch(superCtx, {
    ruleId: 'RULE-01',
    isEnabled: true,
  });
  assert.equal(tryEnableWhileKilled.success, false);

  // Turn off Kill-Switch
  const killOff = toggleAutomationRuleOrKillSwitch(superCtx, {
    globalKillSwitchActive: false,
  });
  assert.equal(killOff.killSwitchActive, false);
});

test('Phase 4C Case 5: Masked Credentials Vault (Never Leak Secret), Google Sheets One-Way Sync & Branding', () => {
  const superCtx = getActorSecurityContext('usr-super-admin')!;

  const rawSecret = 're_live_SUPER_SECRET_KEY_9876';
  const credRes = saveOrRevokeEncryptedCredential(superCtx, {
    keyName: 'RESEND_API_KEY',
    rawSecretValue: rawSecret,
  });
  assert.equal(credRes.success, true);

  const creds = getMaskedCredentialsList();
  const keyNames = creds.map((c) => c.keyName as string);
  assert.equal(keyNames.includes('STEADFAST_API_KEY'), false);
  assert.equal(keyNames.includes('PATHAO_CLIENT_ID'), false);
  assert.equal(keyNames.includes('REDX_ACCESS_TOKEN'), false);
  assert.equal(keyNames.includes('HTTP_SMS_GATEWAY_URL'), false);
  assert.equal(keyNames.includes('HTTP_SMS_API_KEY'), false);

  const allCredsJson = JSON.stringify(creds);
  // Raw secret MUST NEVER appear in serialized response
  assert.equal(allCredsJson.includes(rawSecret), false);
  assert.equal(allCredsJson.includes('••••••••••••9876'), true);

  const syncRes = triggerGoogleSheetsOneWaySync(superCtx, 'full_resync');
  assert.equal(syncRes.success, true);
  assert.equal(syncRes.job?.tabsSynced.length, 8);

  const brandRes = updateSiteBrandingAndThresholds(superCtx, {
    brandNameBn: 'বঙ্গকনসাইন',
  });
  assert.equal(brandRes.success, true);
});
