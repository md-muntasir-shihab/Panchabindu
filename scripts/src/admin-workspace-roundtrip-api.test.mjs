// HTTP round-trip suite for /api/admin/workspace settings operations: every write is
// re-read through GET /api/admin/workspace, asserted against what was sent, and then
// restored to its original value.
//
// Regression context (AD-07): `update_notification_email_settings` treated an omitted
// `events` object as "reset every toggle to its default", so saving only the sender
// silently re-enabled events the admin had muted. The HTTP contract is pinned here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { adminRequest, createStaffSession, loginAdmin, readWorkspace, useServer } from './admin-test-helpers.mjs';

const server = useServer({ label: 'admin-roundtrip-api' });
const WORKSPACE = '/api/admin/workspace';

const post = (session, body) => adminRequest(server.baseUrl, session, 'POST', WORKSPACE, body);

/**
 * Runs a settings round-trip: patch -> re-read -> verify -> restore the patched keys
 * -> re-read. `buildBody` maps a partial settings object onto the operation's body.
 */
async function roundTrip(session, { operation, pick, patch, verify, buildBody = (value) => ({ patch: value }) }) {
  const before = pick(await readWorkspace(server.baseUrl, session));
  const original = Object.fromEntries(Object.keys(patch).map((key) => [key, before[key]]));

  const changed = await post(session, { operation, ...buildBody(patch) });
  assert.equal(changed.status, 200, `${operation} (change) -> ${changed.status} ${changed.text.slice(0, 200)}`);
  assert.equal(changed.json.success, true, changed.text.slice(0, 200));
  verify(pick(await readWorkspace(server.baseUrl, session)), patch);

  const restored = await post(session, { operation, ...buildBody(original) });
  assert.equal(restored.status, 200, `${operation} (restore) -> ${restored.status} ${restored.text.slice(0, 200)}`);
  verify(pick(await readWorkspace(server.baseUrl, session)), original);
}

const EMAIL_EVENTS = [
  'ORDER_CONFIRMED',
  'ORDER_PACKED',
  'ORDER_SHIPPED',
  'OUT_FOR_DELIVERY',
  'ORDER_DELIVERED',
  'RETURN_INITIATED',
  'ORDER_CANCELLED',
];

test('notification email settings: omitting `events` keeps the stored toggles (AD-07)', async () => {
  const session = await loginAdmin(server.baseUrl);
  const sender = {
    enabled: true,
    adminEmail: 'owner@example.com',
    fromEmail: 'orders@example.com',
  };
  const settingsOf = (workspace) => workspace.notificationEmailSettings;

  // Start from a known state: two events muted, the rest on.
  const muted = await post(session, {
    operation: 'update_notification_email_settings',
    ...sender,
    events: { ORDER_SHIPPED: false, ORDER_CANCELLED: false },
  });
  assert.equal(muted.status, 200, muted.text);
  let settings = settingsOf(await readWorkspace(server.baseUrl, session));
  assert.equal(settings.enabled, true);
  assert.equal(settings.adminEmail, 'owner@example.com');
  assert.equal(settings.events.ORDER_SHIPPED, false);
  assert.equal(settings.events.ORDER_CANCELLED, false);
  assert.equal(settings.events.ORDER_CONFIRMED, true);

  // A save that only changes the recipient must not re-enable muted events.
  const kept = await post(session, {
    operation: 'update_notification_email_settings',
    ...sender,
    adminEmail: 'new-owner@example.com',
  });
  assert.equal(kept.status, 200, kept.text);
  settings = settingsOf(await readWorkspace(server.baseUrl, session));
  assert.equal(settings.adminEmail, 'new-owner@example.com');
  assert.equal(settings.events.ORDER_SHIPPED, false, 'omitted events keep their stored value');
  assert.equal(settings.events.ORDER_CANCELLED, false);
  assert.equal(kept.json.settings.events.ORDER_SHIPPED, false, 'the response mirrors the persisted toggles');
  for (const event of EMAIL_EVENTS) {
    assert.equal(typeof settings.events[event], 'boolean', `toggle ${event} must always resolve to a boolean`);
  }

  // A partial patch only touches the keys it names.
  const patched = await post(session, {
    operation: 'update_notification_email_settings',
    ...sender,
    adminEmail: 'new-owner@example.com',
    events: { ORDER_DELIVERED: false },
  });
  assert.equal(patched.status, 200, patched.text);
  settings = settingsOf(await readWorkspace(server.baseUrl, session));
  assert.equal(settings.events.ORDER_DELIVERED, false);
  assert.equal(settings.events.ORDER_SHIPPED, false, 'unnamed toggles keep their stored value');
  assert.equal(settings.events.ORDER_CONFIRMED, true);

  // Invalid addresses are refused and change nothing.
  const invalid = await post(session, {
    operation: 'update_notification_email_settings',
    enabled: true,
    adminEmail: 'not-an-email',
    fromEmail: 'orders@example.com',
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.success, false);
  settings = settingsOf(await readWorkspace(server.baseUrl, session));
  assert.equal(settings.adminEmail, 'new-owner@example.com');
});

test('branding and threshold settings round-trip and restore', async () => {
  const session = await loginAdmin(server.baseUrl);
  await roundTrip(session, {
    operation: 'update_branding_thresholds',
    pick: (workspace) => workspace.siteSettings,
    patch: { brandNameEn: 'Audit Brand EN', freeDeliveryThresholdPoisha: 123450, globalEscrowHoldDays: 12 },
    verify: (settings, expected) => {
      assert.equal(settings.brandNameEn, expected.brandNameEn);
      assert.equal(settings.freeDeliveryThresholdPoisha, expected.freeDeliveryThresholdPoisha);
      assert.equal(settings.globalEscrowHoldDays, expected.globalEscrowHoldDays);
    },
  });
});

test('print template configuration round-trips, restores, and rejects out-of-range values', async () => {
  const session = await loginAdmin(server.baseUrl);
  await roundTrip(session, {
    operation: 'update_print_config',
    pick: (workspace) => workspace.printConfig,
    patch: { part1TitleEn: 'Customer Invoice (audit)', footerNoteBn: 'Audit footer note' },
    verify: (config, expected) => {
      assert.equal(config.part1TitleEn, expected.part1TitleEn);
      assert.equal(config.footerNoteBn, expected.footerNoteBn);
    },
  });
  const invalid = await post(session, { operation: 'update_print_config', patch: { part1HeightMm: 10 } });
  assert.equal(invalid.status, 400, invalid.text);
  assert.equal(invalid.json.success, false);
});

test('about/contact page content round-trips and restores', async () => {
  const session = await loginAdmin(server.baseUrl);
  await roundTrip(session, {
    operation: 'update_about_contact_settings',
    pick: (workspace) => workspace.aboutContactPage,
    patch: { titleEn: 'Audit about title', warehouseAddressEn: 'Audit warehouse address' },
    verify: (page, expected) => {
      assert.equal(page.titleEn, expected.titleEn);
      assert.equal(page.warehouseAddressEn, expected.warehouseAddressEn);
    },
  });
});

test('message template edits round-trip, restore, and reject unknown events', async () => {
  const session = await loginAdmin(server.baseUrl);
  const templateOf = (workspace) =>
    workspace.messageTemplates.find((template) => template.eventKey === 'ORDER_CONFIRMED');
  const original = templateOf(await readWorkspace(server.baseUrl, session));
  assert.ok(original, 'the fixture must ship the ORDER_CONFIRMED template');

  const patch = { templateBn: 'Audit template {orderNo}', templateEn: 'Audit template {orderNo}', delayMinutes: 7 };
  const changed = await post(session, { operation: 'update_message_template', eventKey: 'ORDER_CONFIRMED', ...patch });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.json.success, true);
  const after = templateOf(await readWorkspace(server.baseUrl, session));
  assert.equal(after.templateEn, patch.templateEn);
  assert.equal(after.templateBn, patch.templateBn);
  assert.equal(after.delayMinutes, 7);

  const flags = [
    'waMeFreeEnabled',
    'smsLinkFreeEnabled',
    'whatsappCloudPaidEnabled',
    'httpSmsGatewayEnabled',
    'emailResendEnabled',
  ];
  const restored = await post(session, {
    operation: 'update_message_template',
    eventKey: 'ORDER_CONFIRMED',
    templateBn: original.templateBn,
    templateEn: original.templateEn,
    delayMinutes: original.delayMinutes,
    ...Object.fromEntries(flags.map((flag) => [flag, original[flag]])),
  });
  assert.equal(restored.status, 200, restored.text);
  const final = templateOf(await readWorkspace(server.baseUrl, session));
  assert.equal(final.templateEn, original.templateEn);
  assert.equal(final.delayMinutes, original.delayMinutes);
  for (const flag of flags) assert.equal(final[flag], original[flag], `${flag} must be restored`);

  const unknown = await post(session, { operation: 'update_message_template', eventKey: 'NOT_AN_EVENT' });
  assert.equal(unknown.status, 400);
  assert.equal(unknown.json.success, false);
});

test('category upsert is visible on read-back and can be retired', async () => {
  const session = await loginAdmin(server.baseUrl);
  const slug = `audit-category-${Date.now().toString(36)}`;
  const category = {
    nameBn: 'Audit Category',
    nameEn: 'Audit Category',
    descriptionBn: 'Created by the admin round-trip suite',
    descriptionEn: 'Created by the admin round-trip suite',
    slug,
    sortOrder: 999,
    isActive: true,
  };
  const created = await post(session, { operation: 'upsert_category', category });
  assert.ok([200, 201].includes(created.status), created.text);
  assert.equal(created.json.success, true, created.text);

  const stored = (await readWorkspace(server.baseUrl, session)).categories.find((item) => item.slug === slug);
  assert.ok(stored, 'the new category must be readable through the workspace');
  assert.equal(stored.nameEn, category.nameEn);
  assert.equal(stored.isActive, true);

  const retired = await post(session, {
    operation: 'upsert_category',
    category: { ...category, id: stored.id, isActive: false },
  });
  assert.ok([200, 201].includes(retired.status), retired.text);
  const final = (await readWorkspace(server.baseUrl, session)).categories.find((item) => item.slug === slug);
  assert.equal(final.isActive, false);

  const invalid = await post(session, { operation: 'upsert_category', category: { ...category, nameEn: '' } });
  assert.equal(invalid.status, 400, invalid.text);
  assert.equal(invalid.json.success, false);
});

test('staff sessions read a sanitized workspace and cannot change super-admin settings', async () => {
  const admin = await loginAdmin(server.baseUrl);
  const staff = await createStaffSession(server.baseUrl, admin);

  const workspace = await readWorkspace(server.baseUrl, staff);
  assert.equal(workspace.currentUser.roleSlug, 'marketing_manager');
  // Super-admin-only aggregates are blanked out rather than merely hidden in the UI.
  assert.equal(workspace.notificationEmailSettings, null);
  assert.deepEqual(workspace.vendors, []);
  assert.deepEqual(workspace.maskedCredentials, []);
  assert.deepEqual(workspace.courierConfigs, []);

  for (const [label, body] of [
    ['notification email settings', {
      operation: 'update_notification_email_settings',
      enabled: false,
      adminEmail: 'owner@example.com',
      fromEmail: 'orders@example.com',
    }],
    ['branding thresholds', { operation: 'update_branding_thresholds', patch: { brandNameEn: 'Hijacked' } }],
    ['print config', { operation: 'update_print_config', patch: { part1TitleEn: 'Hijacked' } }],
  ]) {
    const denied = await post(staff, body);
    assert.ok([400, 403].includes(denied.status), `${label} by staff -> ${denied.status}`);
    assert.equal(denied.json.success, false, label);
  }
  // Nothing changed for the super admin.
  const adminView = await readWorkspace(server.baseUrl, admin);
  assert.notEqual(adminView.siteSettings.brandNameEn, 'Hijacked');
  assert.notEqual(adminView.printConfig.part1TitleEn, 'Hijacked');
  assert.equal(adminView.notificationEmailSettings.enabled, true);
});
