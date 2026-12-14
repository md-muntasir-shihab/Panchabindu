import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPrintAddress, formatPrintAddressRouteHint } from './print-address';

test('complete address includes each stored component without inventing absent values', () => {
  assert.equal(formatPrintAddress({
    streetAddress: 'House 2, Road 1', recipientArea: 'Locality', upazilaNameBn: 'Thana',
    districtNameBn: 'District', divisionNameBn: 'Division', postOffice: 'Post office', postCode: '1234',
  }), 'House 2, Road 1, Locality, Thana, District, Division, Post office, 1234');
  assert.equal(formatPrintAddress({ streetAddress: 'A', postCode: '' }), 'A');
  assert.equal(formatPrintAddress({}), '');
});

test('address formatter omits locality, post office and postcode already embedded in street text', () => {
  assert.equal(formatPrintAddress({
    streetAddress: 'দক্ষিণ বাজার, Dhakkamara, Panchagarh Sadar UPO, 5000',
    recipientArea: 'Dhakkamara', upazilaNameBn: 'Panchagarh Sadar',
    districtNameBn: 'Panchagarh', postOffice: 'Panchagarh Sadar UPO', postCode: '5000',
  }), 'দক্ষিণ বাজার, Dhakkamara, Panchagarh Sadar UPO, 5000');
});

test('address formatter suppresses Bangla and ASCII variants of the same postcode', () => {
  assert.equal(
    formatPrintAddress({ streetAddress: 'Block C, Khulna ৯১০০', postCode: '9100' }),
    'Block C, Khulna ৯১০০',
  );
});

test('routing hint omits City/Zone phrases already present as complete address words', () => {
  const address = 'দক্ষিণ বাজার, Dhakkamara, Panchagarh Sadar UPO, 5000';
  assert.equal(formatPrintAddressRouteHint(address, ['Panchagarh', 'Panchagarh Sadar']), '');
  assert.equal(formatPrintAddressRouteHint('House 2, Road 1', ['Dhaka', 'Dhanmondi']), 'Dhaka → Dhanmondi');
  assert.equal(formatPrintAddressRouteHint('Dhakkamara, House 2', ['Dhaka']), 'Dhaka', 'substring matches must not hide distinct locality names');
});

test('repeated comma-separated street fragments are removed without deleting distinct house and road details', () => {
  assert.equal(formatPrintAddress({ streetAddress: 'House 12, Road 5, ঢাকা, ১২০৫, ঢাকা, 1205', districtNameBn: 'ঢাকা', postCode: '1205' }), 'House 12, Road 5, ঢাকা, ১২০৫');
  assert.equal(formatPrintAddress({ streetAddress: 'Road 5, Road 50, Dhaka, Dhakkamara' }), 'Road 5, Road 50, Dhaka, Dhakkamara');
});

test('removes repeated partial address across compound fields', () => {
  assert.equal(formatPrintAddress({
    streetAddress: 'সিএন্ডবি মোড়, পুরাতন পঞ্চগড়, Dhakkamara',
    recipientArea: 'সিএন্ডবি মোড়,পুরাতন পঞ্চগড়, পঞ্চগড় সদর, রংপুর',
    postOffice: 'Panchagarh Sadar UPO', postCode: '5000',
  }), 'সিএন্ডবি মোড়, পুরাতন পঞ্চগড়, Dhakkamara, পঞ্চগড় সদর, রংপুর, Panchagarh Sadar UPO, 5000');
});
