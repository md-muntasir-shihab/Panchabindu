import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSocialOrderMessage } from './smart-order-paste-parser';

test('parseSocialOrderMessage extracts Bengali labeled message with Bangla digits and postcode', () => {
  const msg = [
    'নাম: তানভীর আহমেদ',
    'ফোন: ০১৭১২-৩৪৫৬৭৮',
    'ঠিকানা: বাড়ি ২৪, রোড ৭/এ, ধানমন্ডি, ঢাকা ১২০৯',
    'নোট: বিকেল ৫টার পরে কল করবেন',
  ].join('\n');

  const parsed = parseSocialOrderMessage(msg);
  assert.equal(parsed.name, 'তানভীর আহমেদ');
  assert.equal(parsed.phone, '01712345678');
  assert.equal(parsed.postCode, '1209');
  assert.equal(parsed.districtId, 47); // Dhaka
  assert.equal(parsed.streetAddress, 'বাড়ি ২৪, রোড ৭/এ, ধানমন্ডি, ঢাকা ১২০৯');
  assert.equal(parsed.customerNote, 'বিকেল ৫টার পরে কল করবেন');
  assert.equal(parsed.fieldCount, 5);
});

test('parseSocialOrderMessage handles unlabeled English message with +880 phone and Chittagong alias', () => {
  const msg = [
    'Nusrat Jahan',
    '+880 1819-223344',
    'House 15, Road 3, Nasirabad, Chittagong',
  ].join('\n');

  const parsed = parseSocialOrderMessage(msg);
  assert.equal(parsed.name, 'Nusrat Jahan');
  assert.equal(parsed.phone, '01819223344');
  assert.equal(parsed.streetAddress, 'House 15, Road 3, Nasirabad, Chittagong');
  assert.ok(parsed.districtId, 'Expected Chattogram districtId to be matched');
  assert.ok(parsed.upazilaId, 'Expected a default or matched upazilaId');
  assert.match(parsed.matchedLocationLabel ?? '', /Chattogram/i);
  assert.equal(parsed.fieldCount, 4);
});

test('parseSocialOrderMessage matches Savar upazila inside Dhaka from unstructured address', () => {
  const msg = [
    'Phone: 01911 556677',
    'Name: Mahmudul Hasan',
    'Address: Bank Town, Savar, Dhaka',
  ].join('\n');

  const parsed = parseSocialOrderMessage(msg);
  assert.equal(parsed.phone, '01911556677');
  assert.equal(parsed.name, 'Mahmudul Hasan');
  assert.equal(parsed.districtId, 47);
  assert.match(parsed.matchedLocationLabel ?? '', /Savar/i);
});

test('parseSocialOrderMessage returns fieldCount 0 on blank input', () => {
  const parsed = parseSocialOrderMessage('   \n  ');
  assert.equal(parsed.fieldCount, 0);
  assert.equal(parsed.phone, undefined);
  assert.equal(parsed.name, undefined);
});
