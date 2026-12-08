import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { buildInternalReportPage2Pdf } from './internal-report-page2';

test('buildInternalReportPage2Pdf produces a valid A4 PDF', async () => {
  const result = await buildInternalReportPage2Pdf({
    orderNo: 'PB-261208-0014',
    createdAtIso: '2026-12-08T10:15:00+06:00',
    orderStatus: 'প্রসেসিং',
    fraudRiskTierBn: 'নিরাপদ (Low Risk)',
    addressQualityScore: 85,
    customerName: 'মোঃ রফিকুল ইসলাম',
    customerPhone: '01712345678',
    customerFullAddressBn: 'ধানমন্ডি, ঢাকা — বাড়ি ১২',
    postCode: '1205',
    recipientCity: 'ঢাকা',
    recipientZone: 'ধানমন্ডি',
    totalWeightGrams: 1250,
    courierReadinessReady: true,
    printCount: 1,
    isReprintWarning: false,
    escrowHoldDays: 7,
    estimatedMaturityDaysLabelBn: 'ডেলিভারির ৭ দিন পর উত্তোলনযোগ্য',
    branding: { brandNameBn: 'পঞ্চবিন্দু' },
    checklistItemsBn: ['পণ্য সংগ্রহ', 'চূড়ান্ত পরিদর্শন'],
    lines: [
      {
        lineNo: 1,
        vendorCode: 'VND-01',
        vendorBusinessName: 'সাপ্লায়ার এ',
        internalVendorSku: 'SKU-INT-1',
        publicSku: 'PB-HONEY-500',
        productNameBn: 'প্রিমিয়াম খাঁটি মধু ৫০০ গ্রাম',
        variantTitleBn: 'সুন্দরবন',
        quantity: 2,
        unitSalePricePoisha: 65000,
        lineSaleSubtotalPoisha: 130000,
        snapSupplierCostPoisha: 50000,
        snapSupplierProfitPoisha: 10000,
        snapSupplierPayablePoisha: 60000,
        lineSupplierCostTotalPoisha: 100000,
        lineSupplierProfitTotalPoisha: 20000,
        lineSupplierPayableTotalPoisha: 120000,
        snapPlatformMarginPoisha: 30000,
        linePlatformMarginTotalPoisha: 60000,
        commissionBp: 1500,
        allocatedPromoDiscountPoisha: 7500,
        lineNetPlatformMarginPoisha: 52500,
      },
    ],
    accountingSummary: {
      grossMerchandiseSubtotalPoisha: 200000,
      promoDiscountPoisha: 15000,
      customerDeliveryChargePoisha: 8000,
      estimatedActualCourierCostPoisha: 11000,
      deliverySubsidyPoisha: 3000,
      packagingMaterialCostPoisha: 1500,
      totalCustomerPayablePoisha: 195000,
      advancePaidPoisha: 50000,
      codCollectablePoisha: 145000,
      totalSupplierCostPoisha: 100000,
      totalSupplierProfitPoisha: 20000,
      totalSupplierPayableEscrowPoisha: 120000,
      grossPlatformMarginPoisha: 60000,
      estimatedVatOnMarginPoisha: 2250,
      netPlatformRetainedProfitPoisha: 43250,
      vendorSplitBreakdown: [
        {
          vendorCode: 'VND-01',
          vendorNameBn: 'সাপ্লায়ার এ',
          itemsCount: 1,
          totalUnits: 2,
          supplierCostPoisha: 100000,
          supplierProfitPoisha: 20000,
          supplierPayablePoisha: 120000,
          platformMarginPoisha: 60000,
        },
      ],
    },
  });
  const doc = await PDFDocument.load(result.bytes);
  assert.ok(result.bytes.length > 2000);
  assert.ok(doc.getPageCount() >= 1 && doc.getPageCount() <= 3);
  const size = doc.getPage(0).getSize();
  assert.ok(Math.abs(size.width - 595.28) < 1);
  assert.ok(Math.abs(size.height - 841.89) < 1);
});

test('long private fields wrap over continuation pages without dropping text or running below the margin', async () => {
  const events: import('./internal-report-page2').InternalReportLayoutEvent[] = [];
  const name = 'SUPPLIER'.repeat(80);
  const address = 'ADDRESS'.repeat(1600);
  const note = 'NOTE'.repeat(500);
  const checklist = 'CHECK'.repeat(500);
  const result = await buildInternalReportPage2Pdf({
    orderNo: 'PB-TEST-123', createdAtIso: '2026-12-08T10:15:00+06:00',
    customerFullAddressBn: address, printCount: 0, isReprintWarning: false,
    escrowHoldDays: 7, estimatedMaturityDaysLabelBn: '', internalStaffNote: note,
    checklistItemsBn: [checklist], branding: { brandNameBn: 'PB' },
    lines: [{ lineNo: 1, vendorCode: 'VND-1', vendorBusinessName: name,
      vendorContactPhone: '01700000000', vendorPayoutMethodBn: 'bank',
      internalVendorSku: 'INT-ABC', publicSku: 'PUB-ABC', productNameBn: 'PRODUCT',
      variantTitleBn: 'VARIANT', warehouseBinCode: 'BIN-12', consignmentLotRef: 'LOT-9',
      quantity: 2, snapSupplierCostPoisha: 12345, allocatedPromoDiscountPoisha: 123 }],
  }, { observeLine: (event) => events.push(event) });
  assert.ok(result.pageCount > 3);
  const values = (label: string) => events.filter((e) => e.kind === 'value' && e.label === label).map((e) => e.text).join('');
  assert.equal(values('পূর্ণ ঠিকানা'), address);
  assert.equal(values('সরবরাহকারী').replace(/\s/g, ''), `VND-1·${name}`);
  assert.equal(values('সরবরাহকারীর ফোন'), '01700000000');
  assert.equal(values('গুদাম বিন'), 'BIN-12');
  assert.equal(values('কনসাইনমেন্ট লট'), 'LOT-9');
  assert.ok(events.some((e) => e.kind === 'label' && e.label === 'একক সরবরাহ খরচ'));
  assert.ok(!events.some((e) => e.kind === 'label' && e.label === 'মোট সরবরাহ খরচ'), 'unavailable financial figures must not be invented as zero');
  assert.equal(values('ঠিকানা স্কোর'), '—');
  assert.equal(values('কুরিয়ার স্ট্যাটাস'), '—');
  const paras = events.filter((e) => e.kind === 'paragraph').map((e) => e.text).join('');
  assert.ok(paras.includes(note));
  assert.ok(paras.includes(checklist));
  assert.ok(events.every((e) => e.y >= 54 && e.y <= 808), 'all observed baselines fit inside page margins');
  const addressPages = new Set(events.filter((e) => e.kind === 'value' && e.label === 'পূর্ণ ঠিকানা').map((e) => e.page));
  assert.ok(addressPages.size > 1, 'long address must continue on later pages');
});
