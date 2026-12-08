import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPrintAddress } from './print-address';

test('complete address includes each stored component without inventing absent values', () => {
  assert.equal(formatPrintAddress({
    streetAddress: 'House 2, Road 1', recipientArea: 'Locality', upazilaNameBn: 'Thana',
    districtNameBn: 'District', divisionNameBn: 'Division', postOffice: 'Post office', postCode: '1234',
  }), 'House 2, Road 1, Locality, Thana, District, Division, Post office, 1234');
  assert.equal(formatPrintAddress({ streetAddress: 'A', postCode: '' }), 'A');
  assert.equal(formatPrintAddress({}), '');
});
