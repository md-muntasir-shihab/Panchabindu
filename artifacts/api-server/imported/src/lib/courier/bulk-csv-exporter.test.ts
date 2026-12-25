import assert from 'node:assert/strict';
import test from 'node:test';

import { BD_DISTRICTS, BD_UPAZILAS, getThanasByDistrict } from '../geo/bd-geocode';
import {
  resolveGeoCourierDefaults,
  resolveDefaultPostCode,
  getPathaoCities,
  getPathaoZonesByCity,
  getPathaoAreasByZone,
  isValidBdPostCode,
} from '../geo/bd-courier-geo';
import {
  evaluateOrderCourierReadiness,
  buildCourierBulkExportBundle,
  escapeCsvCell,
  PATHAO_CSV_HEADERS,
  STEADFAST_CSV_HEADERS,
  BD_POST_CSV_HEADERS,
  REDX_CSV_HEADERS,
  CARRYBEE_CSV_HEADERS,
  PAPERFLY_CSV_HEADERS,
  ECOURIER_CSV_HEADERS,
  GENERIC_COURIER_CSV_HEADERS,
  getCourierFormatHeaders,
  getCourierAmountHeader,
  getCourierAddressHeader,
} from './bulk-csv-exporter';
import {
  readErpState,
  writeErpState,
  getCustomerDefaultProfileByPhone,
} from '../db/repository';
import fs from 'node:fs';
import {
  getActorSecurityContext,
  updateOrderCourierMeta,
  autoSyncOrdersCourierGeo,
  getSanitizedOrdersForActor,
} from '../admin/phase4a-service';
import { WORKSPACE_ACTIONS } from '../security/workspace-policy';
import {
  generateBulkCourierBookingCsv,
  generateCourierBulkExport,
} from '../admin/phase6-service';

test('All 64 districts and 607 upazilas resolve valid 4-digit postCode, recipientCity, and recipientZone', () => {
  assert.equal(BD_DISTRICTS.length, 64);
  assert.equal(BD_UPAZILAS.length, 607);

  for (const d of BD_DISTRICTS) {
    const thanas = getThanasByDistrict(d.id);
    assert.ok(thanas.length > 0, `District ${d.name_en} must have thanas`);
    for (const u of thanas) {
      const resolved = resolveGeoCourierDefaults({
        districtId: d.id,
        upazilaId: u.id,
        streetAddress: 'House 12, Road 5, Block B',
      });
      assert.equal(
        isValidBdPostCode(resolved.postCode),
        true,
        `Invalid postCode ${resolved.postCode} for ${d.name_en} / ${u.name_en}`,
      );
      assert.ok(resolved.recipientCity.length >= 2, `Empty recipientCity for ${d.name_en}`);
      assert.ok(resolved.recipientZone.length >= 2, `Empty recipientZone for ${u.name_en}`);
    }
  }

  const cities = getPathaoCities();
  assert.ok(cities.includes('Dhaka'));
  assert.ok(cities.includes('Chattogram') || cities.includes('Chittagong'));
  const dhakaZones = getPathaoZonesByCity('Dhaka');
  assert.ok(dhakaZones.length > 10);
  const uttaraAreas = getPathaoAreasByZone('Dhaka', 'Uttara');
  assert.ok(uttaraAreas.length > 0);
  const dhakaDist = BD_DISTRICTS.find((d) => d.name_en === 'Dhaka')!;
  const uttaraUpz = getThanasByDistrict(dhakaDist.id).find((u) =>
    u.name_en.toLowerCase().includes('uttara')
  )!;
  assert.equal(resolveDefaultPostCode(dhakaDist.id, uttaraUpz.id), '1230');
});

test('Pathao export fills canonical city, zone, area and postal address from selected district/thana', () => {
  const result = buildCourierBulkExportBundle({
    orders: [{
      id: 'pathao-geo-fallback', orderNo: 'PB-GEO-1', customerName: 'Fixture Customer',
      customerPhone: '01711000000', districtId: 47, upazilaId: 5064,
      streetAddress: 'House 24, Road 7/A', status: 'confirmed', courierProvider: 'manual',
      codCollectablePoisha: 123400, createdAt: '2026-12-12T10:00:00Z', items: [],
    }],
    orderLines: [], products: [], format: 'pathao',
    siteSettings: { pathaoDefaultStoreName: 'Panchabindu' },
  });
  const row = result.previewRows[0]!;
  assert.equal(row.isReady, true, `computed Pathao routing should be ready: ${row.missingFields.map((field) => field.columnName).join(', ')}`);
  assert.equal(row.values['RecipientCity(*)'], 'Dhaka');
  assert.equal(row.values['RecipientZone(*)'], 'Dhanmondi');
  assert.match(row.values['RecipientAddress(*)']!, /1209/);
  assert.equal(row.editSeed.postCode, '1209');
});

test('Pathao 14-column, Steadfast 6-column, and BD Post 18-column CSV schemas & formula-injection escaping', () => {
  const erp = readErpState();

  // Formula injection check: strings starting with =, +, -, @ are prefixed with ', numbers stay clean
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"');
  assert.equal(escapeCsvCell('+8801711000000'), '"\'+8801711000000"');
  assert.equal(escapeCsvCell('0.5'), '0.5');
  assert.equal(escapeCsvCell(1000), '1000');

  // Export Pathao CSV with forceExportFlagged = true
  const pathaoResult = buildCourierBulkExportBundle({
    orders: erp.orders,
    orderLines: erp.orderLines,
    products: erp.products,
    siteSettings: erp.siteSettings,
    format: 'pathao',
    statuses: ['pending_confirmation', 'confirmed', 'packed', 'shipped', 'delivered'],
    forceExportFlagged: true,
    storeNameOverride: 'Panchabindu Main Store',
  });

  assert.deepEqual(pathaoResult.headers, [...PATHAO_CSV_HEADERS]);
  assert.ok(pathaoResult.csvContent.startsWith('\uFEFFItemType,StoreName,MerchantOrderId,'));
  assert.ok(pathaoResult.previewRows.length > 0);
  for (const row of pathaoResult.previewRows) {
    assert.equal(row.values['StoreName'], 'Panchabindu Main Store');
    const weightNum = Number(row.values['ItemWeight']);
    assert.ok(weightNum >= 0.1 && weightNum <= 10, `Invalid weight ${row.values['ItemWeight']}`);
    const amountNum = Number(row.values['AmountToCollect(*)']);
    assert.ok(Number.isInteger(amountNum) && amountNum >= 0);
  }

  // Export Steadfast 6-column CSV
  const steadfastResult = buildCourierBulkExportBundle({
    orders: erp.orders,
    orderLines: erp.orderLines,
    products: erp.products,
    siteSettings: erp.siteSettings,
    format: 'steadfast',
    statuses: ['pending_confirmation', 'confirmed', 'packed', 'shipped', 'delivered'],
    forceExportFlagged: true,
  });
  assert.deepEqual(steadfastResult.headers, [...STEADFAST_CSV_HEADERS]);

  // Export BD Post 18-column CSV
  const bdPostResult = buildCourierBulkExportBundle({
    orders: erp.orders,
    orderLines: erp.orderLines,
    products: erp.products,
    siteSettings: erp.siteSettings,
    format: 'bd_post',
    statuses: ['pending_confirmation', 'confirmed', 'packed', 'shipped', 'delivered'],
    forceExportFlagged: true,
  });
  assert.deepEqual(bdPostResult.headers, [...BD_POST_CSV_HEADERS]);
  assert.equal(bdPostResult.headers.length, 18);
  assert.equal(bdPostResult.headers[0], 'Order_No');
  assert.equal(bdPostResult.headers[11], 'Post_Code');
  const fallbackBdPost = buildCourierBulkExportBundle({
    orders: [{
      id: 'bdpost-geo-fallback', orderNo: 'PB-BDPOST-GEO', customerName: 'Fixture Customer',
      customerPhone: '01711000000', districtId: 47, upazilaId: 5064,
      streetAddress: 'House 24, Road 7/A', postCode: '', status: 'confirmed', courierProvider: 'manual',
      codCollectablePoisha: 123400, createdAt: '2026-12-12T10:00:00Z', items: [],
    }],
    orderLines: [], products: [], format: 'bd_post',
    siteSettings: { courierSenderNameBn: 'Panchabindu', courierSenderPhone: '01711111111', courierSenderAddressBn: 'Dhaka', courierSenderPostCode: '1205' },
  });
  assert.equal(fallbackBdPost.previewRows[0]?.values.Post_Code, '1209');

  // Backwards-compatible 0-arg generateBulkCourierBookingCsv()
  const legacyCsv = generateBulkCourierBookingCsv();
  assert.ok(legacyCsv.includes('Invoice,Recipient_Name,Recipient_Phone'));
});

test('Missing-field red warning detection, inline updateOrderCourierMeta, and autoSyncOrdersCourierGeo', () => {
  const adminCtx = getActorSecurityContext('usr-super-admin')!;
  assert.ok(adminCtx);

  const erp = readErpState();
  const target = erp.orders.find((o) =>
    ['pending_confirmation', 'confirmed', 'packed'].includes(o.status)
  );
  assert.ok(target, 'Must have at least one editable order');

  // Snapshot original values to restore after test
  const origSnapshot = {
    streetAddress: target.streetAddress,
    postCode: target.postCode,
    recipientCity: target.recipientCity,
    recipientZone: target.recipientZone,
    recipientArea: target.recipientArea,
    totalWeightGrams: target.totalWeightGrams,
    pathaoStoreName: target.pathaoStoreName,
    totalPayablePoisha: target.totalPayablePoisha,
  };

  try {
    // 1. Trigger red missing-field flags by evaluating readiness with empty city, zone, postCode, and short streetAddress
    const lines = erp.orderLines.filter((l) => l.orderId === target.id);
    const brokenOrder = {
      ...target,
      streetAddress: 'Short',
      postCode: '',
      recipientCity: '',
      recipientZone: '',
      pathaoStoreName: '',
    };
    const readinessBefore = evaluateOrderCourierReadiness({
      order: brokenOrder,
      orderLines: lines,
      products: erp.products,
      siteSettings: { ...erp.siteSettings, pathaoDefaultStoreName: '' },
      format: 'pathao',
      storeNameOverride: '',
    });
    assert.equal(readinessBefore.isReady, false);
    assert.equal(readinessBefore.pathaoReady, false);
    assert.ok(readinessBefore.missingCellKeys.includes('RecipientAddress(*)'));
    assert.ok(readinessBefore.missingCellKeys.includes('RecipientCity(*)'));
    assert.ok(readinessBefore.missingCellKeys.includes('RecipientZone(*)'));
    assert.ok(readinessBefore.missingCellKeys.includes('StoreName'));

    // 2. Inline updateOrderCourierMeta fixes address, postCode, city, zone, weight without mutating financial snapshot
    const updateRes = updateOrderCourierMeta(adminCtx, {
      orderNo: target.orderNo,
      districtId: 1,
      upazilaId: 567,
      streetAddress: 'House 14, Road 6, Sector 6, Uttara, Dhaka',
      postCode: '1230',
      recipientCity: 'Dhaka',
      recipientZone: 'Uttara',
      recipientArea: 'Uttara Sector 6',
      totalWeightGrams: 750,
      pathaoStoreName: 'Panchabindu Main',
    });
    assert.equal(updateRes.success, true, updateRes.errorBn);
    assert.ok(updateRes.courierReadiness);
    assert.equal(updateRes.courierReadiness.pathaoReady, true);
    assert.equal(updateRes.courierReadiness.steadfastReady, true);

    const reloaded = readErpState().orders.find((o) => o.orderNo === target.orderNo)!;
    assert.equal(reloaded.totalPayablePoisha, origSnapshot.totalPayablePoisha);
    assert.equal(reloaded.postCode, '1230');
    assert.equal(reloaded.recipientCity, 'Dhaka');
    assert.equal(reloaded.recipientZone, 'Uttara');
    assert.equal(reloaded.totalWeightGrams, 750);

    // 3. Verify autoSyncOrdersCourierGeo batch syncs orders
    const syncRes = autoSyncOrdersCourierGeo(adminCtx, {
      orderNos: [target.orderNo],
    });
    assert.equal(syncRes.success, true);
    assert.equal(syncRes.syncedCount, 1);

    // 4. Verify getSanitizedOrdersForActor includes courierReadiness on ordersGrid
    const rows = getSanitizedOrdersForActor(adminCtx);
    assert.ok(rows.length > 0);
    assert.ok(rows[0].courierReadiness);

    // 5. Verify generateCourierBulkExport service
    const bundle = generateCourierBulkExport({
      format: 'pathao',
      statuses: ['pending_confirmation', 'confirmed', 'packed', 'shipped', 'delivered'],
      forceIncludeFlagged: true,
      storeNameOverride: 'Panchabindu Main',
    });
    assert.ok(bundle.totalMatchedCount > 0);
  } finally {
    // Restore original order fields so persistent store stays clean
    const stateAfter = readErpState();
    const ordToRestore = stateAfter.orders.find((o) => o.orderNo === target.orderNo);
    if (ordToRestore) {
      Object.assign(ordToRestore, origSnapshot);
      writeErpState(stateAfter);
    }
  }
});

test('Customer Default Delivery Area profile lookup & geo auto-sync by phone + WORKSPACE_ACTIONS parity', () => {
  const erp = readErpState();
  const sampleOrder = erp.orders[0];
  assert.ok(sampleOrder);

  const profile = getCustomerDefaultProfileByPhone(sampleOrder.customerPhone);
  assert.ok(profile);
  assert.equal(isValidBdPostCode(profile.postCode), true);
  assert.ok(profile.recipientCity.length >= 2);
  assert.ok(profile.recipientZone.length >= 2);

  // Verify WORKSPACE_ACTIONS parity with app/api/admin/workspace/route.ts
  const routeSource = fs.readFileSync(
    new URL('../../../app/api/admin/workspace/route.ts', import.meta.url),
    'utf8',
  );
  const schemaOperations = [
    ...routeSource.matchAll(/operation:\s*z\.literal\('([^']+)'\)/g),
  ]
    .map((m) => m[1])
    .sort();
  assert.deepEqual(Object.keys(WORKSPACE_ACTIONS).sort(), schemaOperations);
});

test('Multi-Courier Hub CSV formats (RedX, CarryBee, Paperfly, eCourier, Generic) build valid formula-safe sheets', () => {
  const sampleOrder = {
    id: 'ord-hub-csv-1',
    orderNo: 'PB-HUB-001',
    customerName: '=HYPERLINK("bad") Rahim',
    customerPhone: '01711223344',
    districtId: 47,
    upazilaId: 5064,
    streetAddress: 'House 12, Road 4, Dhanmondi, Dhaka',
    postCode: '1209',
    recipientCity: 'Dhaka',
    recipientZone: 'Dhanmondi',
    recipientArea: 'Road 4',
    status: 'confirmed' as const,
    courierProvider: 'redx' as const,
    codCollectablePoisha: 145000,
    totalPayablePoisha: 145000,
    totalWeightGrams: 1200,
    createdAt: '2026-12-20T09:00:00Z',
    items: [{ productTitleBn: 'খাঁটি সরিষার তেল', quantity: 2, unitPricePoisha: 72500 }],
  };

  const formatExpectations = [
    { format: 'redx' as const, headers: REDX_CSV_HEADERS, amountHeader: 'Cash Collection Amount', addrHeader: 'Delivery Address' },
    { format: 'carrybee' as const, headers: CARRYBEE_CSV_HEADERS, amountHeader: 'COD Amount', addrHeader: 'Recipient Address' },
    { format: 'paperfly' as const, headers: PAPERFLY_CSV_HEADERS, amountHeader: 'Package Price', addrHeader: 'Delivery Address' },
    { format: 'ecourier' as const, headers: ECOURIER_CSV_HEADERS, amountHeader: 'product_price', addrHeader: 'recipient_address' },
    { format: 'generic' as const, headers: GENERIC_COURIER_CSV_HEADERS, amountHeader: 'COD Amount (BDT)', addrHeader: 'Delivery Address' },
  ];

  for (const spec of formatExpectations) {
    assert.deepEqual(getCourierFormatHeaders(spec.format), spec.headers);
    assert.equal(getCourierAmountHeader(spec.format), spec.amountHeader);
    assert.equal(getCourierAddressHeader(spec.format), spec.addrHeader);

    const bundle = buildCourierBulkExportBundle({
      format: spec.format,
      orders: [sampleOrder],
      orderLines: [],
      products: [],
      statuses: ['confirmed'],
    });

    assert.equal(bundle.totalMatchedCount, 1, `${spec.format} should match sample order`);
    assert.equal(bundle.readyCount, 1, `${spec.format} should be ready`);
    assert.equal(bundle.flaggedCount, 0, `${spec.format} should have zero warnings`);
    assert.deepEqual(bundle.headers, spec.headers);
    assert.equal(bundle.previewRows[0].values[spec.amountHeader], '1450');
    // Formula injection neutralization in CSV output
    assert.ok(bundle.csvContent.includes(`'=HYPERLINK`), `${spec.format} must neutralize leading =`);
  }
});

