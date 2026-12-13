import assert from 'node:assert/strict';
import test from 'node:test';
import { APPROVED_SYSTEM_ROLES } from '../../types/permissions';
import { roleDisplayName } from './role-display';

test('all approved system roles have human-facing names in both languages', () => {
  assert.deepEqual(APPROVED_SYSTEM_ROLES.map((slug) => roleDisplayName(slug, 'en')),
    ['Super Admin', 'Vendor / Supplier', 'Marketing Manager', 'Supply & Packaging Manager']);
  assert.equal(new Set(APPROVED_SYSTEM_ROLES.map((slug) => roleDisplayName(slug, 'bn'))).size, 4);
});

test('legacy bilingual suffixes are removed but custom names and source records are preserved', () => {
  const role = { nameBn: 'সাপ্লাই ও প্যাকেজিং ম্যানেজার (Packaging)', nameEn: 'Warehouse Lead' };
  assert.equal(roleDisplayName('packaging_manager', 'bn', role), 'সাপ্লাই ও প্যাকেজিং ম্যানেজার');
  assert.equal(roleDisplayName('packaging_manager', 'en', role), 'Warehouse Lead');
  assert.equal(roleDisplayName('super_admin', 'bn', { nameBn: 'প্রধান প্রশাসক (এডমিন)' }), 'প্রধান প্রশাসক (এডমিন)');
  assert.equal(role.nameBn, 'সাপ্লাই ও প্যাকেজিং ম্যানেজার (Packaging)');
  assert.equal(roleDisplayName('__proto__', 'en'), 'Unknown role');
});