// Credential and messaging HTTP contracts run against a disposable strict-auth server.
import assert from 'node:assert/strict';
import test from 'node:test';
import { adminRequest, createStaffSession, loginAdmin, readWorkspace, useServer } from './admin-test-helpers.mjs';

const server = useServer({ label: 'admin-security-messaging', vendorPassword: 'VendorMessagingAudit#2026!Pass99' });
const post = (session, operation) => adminRequest(server.baseUrl, session, 'POST', '/api/admin/workspace', operation);

test('team management remains Super Admin only; staff reads only their own account and no audit events', async () => {
  const admin = await loginAdmin(server.baseUrl);
  for (const roleSlug of ['marketing_manager', 'packaging_manager']) {
    const staff = await createStaffSession(server.baseUrl, admin, { roleSlug });
    const snapshot = await readWorkspace(server.baseUrl, staff);
    assert.deepEqual(snapshot.users.map(({ username }) => username), [staff.username]);
    assert.deepEqual(snapshot.auditLogs, []);
    assert.equal(Object.hasOwn(snapshot.currentUser, 'passwordHash'), false);
    assert.equal(Object.hasOwn(snapshot.currentUser, 'totpSecretEncrypted'), false);
    const targetUserId = snapshot.currentUser.userId;
    for (const operation of [
      { operation: 'create_user', username: 'rbac_denied', email: 'rbac_denied@example.test', displayNameBn: 'Fixture staff', roleSlug },
      { operation: 'update_user_profile', targetUserId, displayNameBn: 'Fixture changed' },
      { operation: 'reset_user_security', targetUserId, action: 'reset_password' },
      { operation: 'upsert_role_matrix', roleSlug, nameBn: 'Fixture', nameEn: 'Fixture', maxDiscountBp: 0, maskCustomerPiiForVendor: false },
    ]) {
      const result = await post(staff, operation);
      assert.equal(result.status, 403, operation.operation);
      assert.equal(Object.hasOwn(result.json, 'oneTimeTempPassword'), false);
    }
  }
});

test('staff and vendor credentials: create, set, reset and enforce target ownership', async () => {
  const admin = await loginAdmin(server.baseUrl);
  const stamp = Date.now().toString(36);
  const username = `audit_u_${stamp}`;
  const password = 'SafeStaff#2026!Unique99';
  const created = await post(admin, { operation: 'create_user', username, email: `${username}@example.com`, displayNameBn: 'Audit Staff', roleSlug: 'marketing_manager', initialPassword: password });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.json.passwordSet, true);
  const userId = created.json.user.userId;
  const changed = await post(admin, { operation: 'reset_user_security', targetUserId: userId, action: 'set_password', newPassword: 'SafeStaff#2026!New99', mustChangePassword: true });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.json.passwordSet, true);
  const reset = await post(admin, { operation: 'reset_user_security', targetUserId: userId, action: 'reset_password' });
  assert.equal(reset.status, 200, reset.text);
  assert.ok(reset.json.oneTimeTempPassword?.length >= 30);
  assert.equal(reset.json.user.mustChangePassword, true);

  const role = await post(admin, { operation: 'upsert_role_matrix', roleSlug: 'marketing_manager', nameBn: 'মার্কেটিং ম্যানেজার', nameEn: 'Marketing Manager', maxDiscountBp: 1500, maskCustomerPiiForVendor: false, require2fa: false });
  assert.equal(role.status, 200, role.text);
  assert.equal(role.json.role.roleSlug, 'marketing_manager');

  const vendor = (await adminRequest(server.baseUrl, admin, 'GET', '/api/admin/vendors')).json.vendors[0];
  assert.ok(vendor?.vendorId);
  const vendorUsername = `audit_v_${stamp}`;
  const vendorCreated = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/vendors', {
    operation: 'create_vendor_login', vendorId: vendor.vendorId, username: vendorUsername,
    email: `${vendorUsername}@example.com`, displayNameBn: 'Audit Vendor', initialPassword: 'SafeVendor#2026!Pass99',
  });
  assert.equal(vendorCreated.status, 201, vendorCreated.text);
  const vendorUserId = vendorCreated.json.user.userId;
  const vendorSet = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/vendors', {
    operation: 'reset_vendor_security', vendorId: vendor.vendorId, targetUserId: vendorUserId,
    action: 'set_password', newPassword: 'SafeVendor#2026!New99',
  });
  assert.equal(vendorSet.status, 200, vendorSet.text);
  const vendorReset = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/vendors', {
    operation: 'reset_vendor_security', vendorId: vendor.vendorId, targetUserId: vendorUserId, action: 'reset_password',
  });
  assert.equal(vendorReset.status, 200, vendorReset.text);
  assert.ok(vendorReset.json.oneTimeTempPassword?.length >= 30);
  const wrongScope = await post(admin, { operation: 'reset_user_security', targetUserId: vendorUserId, action: 'reset_password' });
  assert.equal(wrongScope.status, 403);
  const wrongVendor = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/vendors', {
    operation: 'reset_vendor_security', vendorId: vendor.vendorId, targetUserId: userId, action: 'reset_password',
  });
  assert.equal(wrongVendor.status, 400);
  const snapshot = await readWorkspace(server.baseUrl, admin);
  assert.equal(snapshot.users.find((u) => u.userId === userId)?.mustChangePassword, true);
});

test('message API requires configured gateway and explicit consent; courier sync never invents an update', async () => {
  const admin = await loginAdmin(server.baseUrl);
  const gateway = await adminRequest(server.baseUrl, admin, 'GET', '/api/admin/sms-gateway');
  assert.equal(gateway.status, 200, gateway.text);
  assert.equal(gateway.json.configured, false);
  const enable = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/sms-gateway', { action: 'set_status_auto', enabled: true });
  assert.equal(enable.status, 409);
  const withoutConsent = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/sms-gateway', {
    action: 'queue', idempotencyKey: 'test-consent-20261211', phone: '+8801712345678', text: 'Synthetic only',
    consentConfirmed: true, consentEvidence: '',
  });
  assert.equal(withoutConsent.status, 400);
  const courier = await post(admin, { operation: 'sync_courier_tracking' });
  assert.equal(courier.status, 403);
  assert.equal(courier.json.success, false);
});

test('vendor support message is visible to admin, admin reply is visible to the same vendor', async () => {
  const admin = await loginAdmin(server.baseUrl);
  const vendor = await loginAdmin(server.baseUrl, { username: 'rupganj_vendor', password: 'VendorMessagingAudit#2026!Pass99', rotatedPassword: 'VendorMessagingRotated#2026!Pass99' });
  const ticket = await adminRequest(server.baseUrl, vendor, 'POST', '/api/vendor/support', {
    action: 'create', subject: 'Synthetic help request', text: 'Synthetic request from vendor',
  });
  assert.equal(ticket.status, 201, ticket.text);
  const ticketId = ticket.json.ticket.ticketId;
  const inbox = await adminRequest(server.baseUrl, admin, 'GET', '/api/admin/vendor-support');
  assert.equal(inbox.status, 200, inbox.text);
  assert.ok(inbox.json.tickets.some((t) => t.ticketId === ticketId));
  const response = await adminRequest(server.baseUrl, admin, 'POST', '/api/admin/vendor-support', {
    action: 'reply', ticketId, text: 'Synthetic admin reply',
  });
  assert.equal(response.status, 200, response.text);
  const own = await adminRequest(server.baseUrl, vendor, 'GET', '/api/vendor/support');
  assert.equal(own.status, 200, own.text);
  assert.ok(own.json.tickets.find((t) => t.ticketId === ticketId)?.messages.some((m) => m.sender === 'admin' && m.text === 'Synthetic admin reply'));
  const forbidden = await adminRequest(server.baseUrl, vendor, 'GET', '/api/admin/vendor-support');
  assert.equal(forbidden.status, 403);
});