import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { buildInternalReportPage2Pdf, type InternalReportLayoutEvent } from './internal-report-page2';
import { buildOrderPrintDocumentPdf } from './order-print-document';
import { DEFAULT_PDF_DESIGN } from './design';

test('buildInternalReportPage2Pdf produces a valid A4 PDF and renders Taka platform margin without bp commission', async () => {
  const events: InternalReportLayoutEvent[] = [];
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
  }, { observeLine: (event) => events.push(event) });
  const doc = await PDFDocument.load(result.bytes);
  assert.ok(result.bytes.length > 2000);
  assert.equal(doc.getPageCount(), 1, 'standard multi-section internal report must fit on 1 A4 page');
  const size = doc.getPage(0).getSize();
  assert.ok(Math.abs(size.width - 595.28) < 1);
  assert.ok(Math.abs(size.height - 841.89) < 1);
  // Vendor commission must display strictly in Taka (৳), never bp/percentage
  const labels = events.filter((e) => e.kind === 'label').map((e) => e.label);
  assert.ok(labels.includes('একক প্ল্যাটফর্ম মার্জিন'));
  assert.ok(labels.includes('মোট প্ল্যাটফর্ম মার্জিন'));
  assert.equal(labels.includes('কমিশন (bp)'), false);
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
  }, { observeLine: (event) => events.push(event), autoFitSinglePage: false });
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
  const outOfBounds = events.filter((e) => e.kind !== 'identity' && (e.y < 54 || e.y > 808));
  assert.ok(!outOfBounds.length, `all observed baselines fit inside page margins: ${JSON.stringify(outOfBounds.slice(0, 8))}`);
  const addressPages = new Set(events.filter((e) => e.kind === 'value' && e.label === 'পূর্ণ ঠিকানা').map((e) => e.page));
  assert.ok(addressPages.size > 1, 'long address must continue on later pages');
});

test('admin labels, custom fields and the VAT formula reach the rendered page', async () => {
  const events: import('./internal-report-page2').InternalReportLayoutEvent[] = [];
  const design = {
    ...DEFAULT_PDF_DESIGN,
    labels: {
      ...DEFAULT_PDF_DESIGN.labels,
      page2Accounting: 'কাস্টম হিসাব শিরোনাম',
      page2CustomFieldsTitle: 'কাস্টম তথ্য',
      page2Signoffs: 'স্বাক্ষর অংশ',
    },
    customFields: [
      { key: 'gift', label: 'উপহার', value: 'হ্যাঁ', showOnPage1: false, showOnPage2: true },
    ],
    sectionGapPt: 18,
    financial: { vatOnMarginBps: 1000 },
  };
  await buildInternalReportPage2Pdf(
    {
      orderNo: 'PB-TEST-900',
      createdAtIso: '2026-12-09T10:15:00+06:00',
      printCount: 0,
      isReprintWarning: false,
      escrowHoldDays: 7,
      estimatedMaturityDaysLabelBn: '',
      branding: { brandNameBn: 'PB' },
      checklistItemsBn: ['একটি'],
      lines: [
        {
          lineNo: 1,
          vendorCode: 'VND-1',
          vendorBusinessName: 'ভেন্ডর',
          internalVendorSku: 'INT-1',
          publicSku: 'PUB-1',
          productNameBn: 'পণ্য',
          variantTitleBn: 'ভ্যারিয়েন্ট',
          quantity: 1,
          snapSupplierCostPoisha: 1000,
        },
      ],
      accountingSummary: {
        grossMerchandiseSubtotalPoisha: 200000,
        promoDiscountPoisha: 0,
        customerDeliveryChargePoisha: 0,
        estimatedActualCourierCostPoisha: 0,
        deliverySubsidyPoisha: 0,
        packagingMaterialCostPoisha: 0,
        totalCustomerPayablePoisha: 200000,
        advancePaidPoisha: 0,
        codCollectablePoisha: 200000,
        totalSupplierCostPoisha: 100000,
        totalSupplierProfitPoisha: 0,
        totalSupplierPayableEscrowPoisha: 100000,
        grossPlatformMarginPoisha: 60000,
        estimatedVatOnMarginPoisha: 2250,
        netPlatformRetainedProfitPoisha: 43250,
      },
    },
    { design, observeLine: (event) => events.push(event) },
  );
  const labels = events.filter((event) => event.kind === 'label').map((event) => event.label);
  const fieldValue = (label: string) => events.filter((event) => event.kind === 'value' && event.label?.includes(label)).map((event) => event.text).join('');
  assert.match(fieldValue('নথিভুক্ত আনুমানিক ট্যাক্স প্রভিশন'), /২২[.,]৫০/, 'recorded provision remains the financial engine value');
  assert.match(fieldValue('ট্যাক্স প্রিভিউ (১০.০০%)'), /১০০(?:[.,]০০)?/, 'preview rate is calculated separately and does not replace the recorded amount');
  assert.ok(labels.includes('কাস্টম হিসাব শিরোনাম'), 'admin label must replace the section title');
  assert.ok(labels.includes('কাস্টম তথ্য'), 'custom field heading must print');
  assert.ok(labels.includes('স্বাক্ষর অংশ'), 'renamed sign-off section must print');
  assert.ok(
    labels.includes('উপহার'),
    'custom field label is printed with its value',
  );
  assert.ok(
    labels.some((label) => label?.includes('ট্যাক্স প্রিভিউ (১০.০০%)')),
    'VAT preview label must show the configured rate',
  );
});

test('refunds and multiple settlements retain separate statuses and actual net amounts', async () => {
  const events: InternalReportLayoutEvent[] = [];
  await buildInternalReportPage2Pdf({
    orderNo: 'ORD-TEST', createdAtIso: '2026-12-08T10:00:00Z', printCount: 0, isReprintWarning: false, escrowHoldDays: 7, estimatedMaturityDaysLabelBn: '', checklistItemsBn: [], lines: [], branding: { brandNameBn: 'PB' },
    courierSettlements: [
      { reference: 'SET-1', provider: 'pathao', expectedCodPoisha: 81000, remittedPoisha: 65000, feePoisha: 13000, shortPaymentPoisha: 3000, settledAt: '2026-12-08', recordedBy: 'staff' },
      { reference: 'SET-2', provider: 'pathao', expectedCodPoisha: 0, remittedPoisha: 3000, feePoisha: 0, shortPaymentPoisha: 0, settledAt: '2026-12-09', recordedBy: 'staff' },
    ],
    refunds: [{ code: 'REF-1', amountPoisha: 20000, status: 'pending_approval', channel: 'bkash_manual', requestedBy: 'staff', createdAt: '2026-12-09' }],
  }, { observeLine: (event) => events.push(event) });
  assert.ok(events.some((event) => event.text.includes('SET-1')));
  assert.ok(events.some((event) => event.text.includes('SET-2')));
  assert.ok(events.some((event) => event.text.includes('pending_approval')));
  assert.ok(events.some((event) => event.label === 'নথিভুক্ত নেট জমা' && event.text.includes('৬৫০')));
  assert.equal(events.filter((event) => event.kind === 'label' && event.label === 'এই রেকর্ডের ঘাটতি').length, 2);
});

test('all activity entries beyond 40 render in order on continuation pages', async () => {
  const observed: InternalReportLayoutEvent[] = [];
  const activityLog = Array.from({ length: 65 }, (_, index) => ({
    actionCode: `ACTION-${String(index).padStart(3, '0')}`,
    summaryBn: `Unique activity summary ${String(index).padStart(3, '0')}`,
    actorUsername: 'audit-user', createdAt: '2026-12-09T12:00:00Z',
  }));
  const result = await buildInternalReportPage2Pdf({
    orderNo: 'ORD-HISTORY-TEST', createdAtIso: '2026-12-09T12:00:00Z',
    printCount: 0, isReprintWarning: false, escrowHoldDays: 0,
    estimatedMaturityDaysLabelBn: '', checklistItemsBn: [], lines: [],
    branding: { brandNameBn: 'PB' }, activityLog,
  }, { observeLine: (event) => observed.push(event) });
  assert.ok(result.pageCount > 1);
  const paragraphs = observed.filter((event) => event.kind === 'paragraph');
  const actionLines = paragraphs.filter((event) => /ACTION-\d{3}/.test(event.text));
  assert.equal(actionLines.length, 65);
  assert.deepEqual(actionLines.map((event) => event.text.match(/ACTION-\d{3}/)?.[0]), activityLog.map((event) => event.actionCode));
  for (const event of activityLog) assert.ok(paragraphs.some((line) => line.text.includes(event.summaryBn)));
  assert.ok(new Set(actionLines.map((line) => line.page)).size > 1);
  assert.ok(observed.every((line) => line.kind === 'identity' || (line.y >= 54 && line.y <= 808)));
});

test('internal report shows order identity on the first and continuation pages', async () => {
  const events: InternalReportLayoutEvent[] = [];
  const orderNo = 'ORD-IDENTITY-12345678901234567890123456789012345678901234567890';
  const result = await buildInternalReportPage2Pdf({
    orderNo, createdAtIso: '2026-12-08T20:30:00Z', printCount: 2, isReprintWarning: true,
    escrowHoldDays: 0, estimatedMaturityDaysLabelBn: '', checklistItemsBn: [], lines: [], branding: { brandNameBn: 'PB' },
    activityLog: Array.from({ length: 35 }, (_, i) => ({ actionCode: `EVENT-${i}`, summaryBn: 'Test activity', actorUsername: 'test', createdAt: '2026-12-09T00:00:00Z' })),
  }, { observeLine: (event) => events.push(event), autoFitSinglePage: false });
  assert.ok(result.pageCount > 1);
  const normalized = (text: string) => text.replace(/\s/g, '');
  assert.equal(normalized(events.filter((e) => e.label === 'header-order').map((e) => e.text).join('')), orderNo);
  assert.ok(events.some((e) => e.label === 'header-date' && e.text.includes('৯')));
  for (let page = 2; page <= result.pageCount; page++) {
    const header = events.filter((e) => e.page === page && e.label === 'running-identity').map((e) => e.text).join('');
    assert.ok(normalized(header).includes(orderNo));
    assert.ok(header.includes('৯'));
  }
});

test('physical checklist starts the internal report with empty printed squares and independent manual sign-off', async () => {
  const events: InternalReportLayoutEvent[] = [];
  const result = await buildInternalReportPage2Pdf({
    orderNo: 'ORD-PAPER-QC', createdAtIso: '2026-12-12T12:00:00Z',
    printCount: 0, isReprintWarning: false, escrowHoldDays: 7,
    estimatedMaturityDaysLabelBn: '', branding: { brandNameBn: 'PB' },
    checklistItemsBn: [], lines: [], qcSignoffs: { packingOfficer: 'prior-user' },
  }, { observeLine: (event) => events.push(event) });
  const doc = await PDFDocument.load(result.bytes);
  const squareCounts = doc.getPages().map((page) => {
    const refs = page.node.Contents();
    const streams = refs instanceof PDFArray ? Array.from({ length: refs.size() }, (_, i) => refs.get(i)) : [refs];
    const drawing = streams.map((ref) => {
      const stream = doc.context.lookup(ref);
      return stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1') : '';
    }).join('');
    return (drawing.match(/0 12 l\n12 12 l\n12 0 l\nh\nB/g) ?? []).length;
  });
  assert.ok(squareCounts.reduce((sum, value) => sum + value, 0) >= 30, `large unmarked vector squares must be drawn: ${squareCounts}`);
  assert.ok(events.some((event) => event.text.includes('Packed By')));
  assert.ok(events.some((event) => event.text.includes('Admin Signature')));
  assert.ok(events.some((event) => event.text.includes('Exceptions')));
  assert.ok(events.some((event) => event.text.includes('prior-user')));
  assert.ok(events.some((event) => event.page === 1 && event.text.includes('Order ID matches')));
});

test('multiple partial payments keep TrxID, status, dates and reviewed-by separate from submitted amounts', async () => {
  const events: InternalReportLayoutEvent[] = [];
  await buildInternalReportPage2Pdf({
    orderNo: 'ORD-PARTIAL', createdAtIso: '2026-12-12T12:00:00Z',
    printCount: 0, isReprintWarning: false, escrowHoldDays: 0,
    estimatedMaturityDaysLabelBn: '', branding: { brandNameBn: 'PB' },
    checklistItemsBn: [], lines: [], paymentSubmissions: [
      { trxId: 'TRX-APPROVED-1', provider: 'bkash', amountPoisha: 3000, status: 'approved', submittedAt: '2026-12-12T12:00:00Z', reviewedAt: '2026-12-12T13:00:00Z', reviewedByUsername: 'qc-admin' },
      { trxId: 'TRX-PENDING-2', provider: 'nagad', amountPoisha: 7000, status: 'pending_verification', submittedAt: '2026-12-12T14:00:00Z', reviewNote: 'PRIVATE-NOTE' },
    ],
  }, { observeLine: (event) => events.push(event) });
  const values = (label: string) => events.filter((event) => event.kind === 'value' && event.label === label).map((event) => event.text).join('');
  assert.ok(values('Transaction ID / TrxID').includes('TRX-APPROVED-1'));
  assert.ok(values('Transaction ID / TrxID').includes('TRX-PENDING-2'));
  assert.equal(events.filter((event) => event.kind === 'label' && event.label === 'যাচাইকৃত পরিমাণ').length, 1);
  assert.ok(values('যাচাইকারী').includes('qc-admin'));
  assert.ok(values('যাচাই নোট (অভ্যন্তরীণ)').includes('PRIVATE-NOTE'));
  assert.ok(values('যাচাইকৃত জমা (রেকর্ডসমূহ)').includes('৩০'));
  assert.ok(values('যাচাই-অপেক্ষমাণ জমা (প্রাপ্তি নয়)').includes('৭০'));
});

test('part 3 PDF renders profit calculation formula, supplier product/lot split, confirmation fields, and honors visibility toggles', async () => {
  const events: InternalReportLayoutEvent[] = [];
  await buildInternalReportPage2Pdf({
    orderNo: 'PB-P3-VERIFY',
    createdAtIso: '2026-12-15T10:00:00Z',
    printedAtIso: '2026-12-15T11:30:00Z',
    printCount: 2,
    isReprintWarning: true,
    escrowHoldDays: 7,
    estimatedMaturityDaysLabelBn: 'ডেলিভারির ৭ দিন পর উত্তোলনযোগ্য',
    branding: { brandNameBn: 'পঞ্চবিন্দু' },
    checklistItemsBn: ['পণ্যের রং, সাইজ ও কোয়ালিটি যাচাই'],
    qcConfirmation: {
      warehouseStaff: 'রহিম',
      supplierConfirmed: true,
      packingStaff: 'করিম',
      qcCheckedBy: 'জামাল',
      internalRemarks: 'ALL-VERIFIED-NOTE',
    },
    lines: [],
    accountingSummary: {
      grossMerchandiseSubtotalPoisha: 100000,
      promoDiscountPoisha: 5000,
      customerDeliveryChargePoisha: 10000,
      estimatedActualCourierCostPoisha: 12000,
      deliverySubsidyPoisha: 2000,
      packagingMaterialCostPoisha: 1000,
      totalCustomerPayablePoisha: 105000,
      advancePaidPoisha: 20000,
      codCollectablePoisha: 85000,
      totalSupplierCostPoisha: 60000,
      totalSupplierProfitPoisha: 10000,
      totalSupplierPayableEscrowPoisha: 70000,
      grossPlatformMarginPoisha: 30000,
      estimatedVatOnMarginPoisha: 1500,
      netPlatformRetainedProfitPoisha: 20500,
      vendorSplitBreakdown: [
        {
          vendorCode: 'VND-01',
          vendorNameBn: 'সাপ্লায়ার ১',
          productLotSummary: 'সরিষার তেল ×২ (LOT-9)',
          itemsCount: 1,
          totalUnits: 2,
          supplierCostPoisha: 60000,
          supplierProfitPoisha: 10000,
          supplierPayablePoisha: 70000,
          platformMarginPoisha: 30000,
        },
      ],
    },
  }, { observeLine: (event) => events.push(event) });

  const allText = events.map((e) => e.text).join(' ');
  assert.ok(allText.includes('লাভের ফর্মুলা:'), 'Profit Calculation Formula must render');
  assert.ok(allText.includes('LOT-9'), 'Vendor split product/lot summary must render');
  assert.ok(allText.includes('রহিম'), 'Warehouse staff must render');
  assert.ok(allText.includes('ALL-VERIFIED-NOTE'), 'Internal remarks must render');
  assert.ok(allText.includes('Internal Warehouse & Accounts Copy'), 'Final verification footer must render');

  // Verify sectionVisibility can hide optional Part 3 sections cleanly.
  const hiddenEvents: InternalReportLayoutEvent[] = [];
  await buildInternalReportPage2Pdf({
    orderNo: 'PB-P3-HIDDEN',
    createdAtIso: '2026-12-15T10:00:00Z',
    printCount: 1,
    isReprintWarning: false,
    escrowHoldDays: 7,
    estimatedMaturityDaysLabelBn: '',
    branding: { brandNameBn: 'পঞ্চবিন্দু' },
    checklistItemsBn: [],
    lines: [],
    sectionVisibility: {
      profitFormula: false,
      qcChecklist: false,
      confirmation: false,
      paymentSubmissions: false,
    },
    accountingSummary: {
      grossMerchandiseSubtotalPoisha: 100000,
      promoDiscountPoisha: 0,
      customerDeliveryChargePoisha: 0,
      estimatedActualCourierCostPoisha: 0,
      deliverySubsidyPoisha: 0,
      packagingMaterialCostPoisha: 0,
      totalCustomerPayablePoisha: 100000,
      advancePaidPoisha: 0,
      codCollectablePoisha: 100000,
      totalSupplierCostPoisha: 60000,
      totalSupplierProfitPoisha: 10000,
      totalSupplierPayableEscrowPoisha: 70000,
      grossPlatformMarginPoisha: 30000,
      estimatedVatOnMarginPoisha: 0,
      netPlatformRetainedProfitPoisha: 30000,
    },
  }, { observeLine: (event) => hiddenEvents.push(event) });
  const hiddenText = hiddenEvents.map((e) => e.text).join(' ');
  assert.ok(!hiddenText.includes('লাভের ফর্মুলা:'));
  assert.ok(!hiddenText.includes('Order ID matches'));
  assert.ok(!hiddenText.includes('Warehouse Staff'));
});

test('Page 2 normalizes Devanagari brand text, shows CALL NOT CONFIRMED only when pending, and renders COD/MFS fees, discount bearer, payout status, and reconciliation', async () => {
  const pendingEvents: InternalReportLayoutEvent[] = [];
  await buildInternalReportPage2Pdf({
    orderNo: 'PB-AUDIT-01',
    createdAtIso: '2026-12-15T10:00:00Z',
    printCount: 1,
    isReprintWarning: false,
    callStatus: 'pending',
    callAttempts: 2,
    fraudRiskScore: 34,
    escrowHoldDays: 7,
    estimatedMaturityDaysLabelBn: 'ডেলিভারির ৭ দিন পর উত্তোলনযোগ্য',
    branding: { brandNameBn: 'पंचবিন্দু' },
    checklistItemsBn: [],
    lines: [],
    accountingSummary: {
      grossMerchandiseSubtotalPoisha: 100000,
      promoDiscountPoisha: 5000,
      discountBorneBy: 'vendor',
      customerDeliveryChargePoisha: 8000,
      estimatedActualCourierCostPoisha: 10000,
      deliverySubsidyPoisha: 2000,
      packagingMaterialCostPoisha: 1000,
      estimatedCodFeePoisha: 830,
      codFeeBp: 100,
      estimatedMfsFeePoisha: 370,
      mfsFeeBp: 185,
      totalCustomerPayablePoisha: 103000,
      advancePaidPoisha: 20000,
      codCollectablePoisha: 83000,
      totalSupplierCostPoisha: 60000,
      totalSupplierProfitPoisha: 10000,
      totalSupplierPayableEscrowPoisha: 65000,
      grossPlatformMarginPoisha: 30000,
      estimatedVatOnMarginPoisha: 1500,
      netPlatformRetainedProfitPoisha: 24300,
      netCashReconciliationPoisha: 24300,
      vendorSplitBreakdown: [
        {
          vendorCode: 'VND-01',
          vendorNameBn: 'সাপ্লায়ার ১',
          itemsCount: 1,
          totalUnits: 1,
          supplierCostPoisha: 60000,
          supplierProfitPoisha: 10000,
          supplierPayablePoisha: 65000,
          platformMarginPoisha: 30000,
          payoutStatus: 'escrow',
          releaseDueDateLabelBn: '২২ ডিসেম্বর ২০২৬',
        },
      ],
    },
  }, { observeLine: (event) => pendingEvents.push(event) });

  const pendingText = pendingEvents.map((e) => e.text).join(' ');
  assert.ok(!pendingText.includes('पंच'), 'Devanagari fallback must be normalized to Bengali পঞ্চবিন্দু');
  assert.ok(pendingText.includes('পঞ্চবিন্দু'), 'Normalized Bengali brand name must render');
  assert.ok(pendingText.includes('CALL NOT CONFIRMED'), 'Pending call status must display warning');
  assert.ok(pendingText.includes('COD চার্জ'), 'Courier COD fee must render');
  assert.ok(pendingText.includes('MFS'), 'MFS gateway/cash-out fee must render');
  assert.ok(pendingText.includes('ডিসকাউন্ট বহনকারী'), 'Discount bearer must render');
  assert.ok(pendingText.includes('নেট ক্যাশ সমন্বয়'), 'Net Cash Reconciliation must render');
  assert.ok(pendingText.includes('পেআউট অবস্থা'), 'Vendor payout status must render');
  assert.ok(pendingText.includes('রিলিজ / প্রদেয় তারিখ'), 'Vendor release/due date must render');

  const confirmedEvents: InternalReportLayoutEvent[] = [];
  await buildInternalReportPage2Pdf({
    orderNo: 'PB-AUDIT-02',
    createdAtIso: '2026-12-15T10:00:00Z',
    printCount: 1,
    isReprintWarning: false,
    callStatus: 'confirmed_yes',
    callAttempts: 1,
    escrowHoldDays: 7,
    estimatedMaturityDaysLabelBn: '',
    branding: { brandNameBn: 'পঞ্চবিন্দু' },
    checklistItemsBn: [],
    lines: [],
    accountingSummary: {
      grossMerchandiseSubtotalPoisha: 100000,
      promoDiscountPoisha: 0,
      customerDeliveryChargePoisha: 0,
      estimatedActualCourierCostPoisha: 0,
      deliverySubsidyPoisha: 0,
      packagingMaterialCostPoisha: 0,
      totalCustomerPayablePoisha: 100000,
      advancePaidPoisha: 0,
      codCollectablePoisha: 100000,
      totalSupplierCostPoisha: 60000,
      totalSupplierProfitPoisha: 10000,
      totalSupplierPayableEscrowPoisha: 70000,
      grossPlatformMarginPoisha: 30000,
      estimatedVatOnMarginPoisha: 0,
      netPlatformRetainedProfitPoisha: 30000,
    },
  }, { observeLine: (event) => confirmedEvents.push(event) });

  const confirmedText = confirmedEvents.map((e) => e.text).join(' ');
  assert.ok(!confirmedText.includes('CALL NOT CONFIRMED'), 'Confirmed call status must not display warning');
});

function inspectPageTextAndFontScales(doc: PDFDocument, pageIndex: number): {
  glyphFontSizesPt: number[];
  latinTextSizesPt: number[];
  minGlyphY: number;
  maxGlyphY: number;
  minGlyphX: number;
  maxGlyphX: number;
} {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  const refs =
    contents instanceof PDFArray
      ? Array.from({ length: contents.size() }, (_, i) => contents.get(i))
      : [contents];
  const raw = refs
    .map((ref) => {
      const stream = doc.context.lookup(ref);
      return stream instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
        : '';
    })
    .join('\n');

  const tokens = raw
    .replace(/\((?:\\.|[^\\()])*\)/g, ' () ')
    .replace(/<[0-9A-Fa-f\s]*>/g, ' <hex> ')
    .split(/\s+/)
    .filter(Boolean);

  type Matrix = [number, number, number, number, number, number];
  const mul = (m: Matrix, n: Matrix): Matrix => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const tx = (m: Matrix, x: number, y: number): [number, number] => [
    m[0] * x + m[2] * y + m[4],
    m[1] * x + m[3] * y + m[5],
  ];

  const nums: number[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  let currentBlockPts: Array<[number, number]> = [];
  const glyphFontSizesPt: number[] = [];
  const latinTextSizesPt: number[] = [];
  let minGlyphY = Infinity;
  let maxGlyphY = -Infinity;
  let minGlyphX = Infinity;
  let maxGlyphX = -Infinity;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (/^[-+]?\d*\.?\d+$/.test(token)) {
      nums.push(Number(token));
      continue;
    }
    switch (token) {
      case 'q':
        stack.push(ctm);
        currentBlockPts = [];
        break;
      case 'Q': {
        const scale = Math.max(Math.abs(ctm[0]), Math.abs(ctm[3]));
        if (scale > 0 && scale < 0.5 && currentBlockPts.length > 0) {
          // Bangla glyph outlines scale 1000-unit EM space by fontSize / 1000.
          const pt = scale * 1000;
          if (pt >= 4) {
            glyphFontSizesPt.push(pt);
            for (const [gx, gy] of currentBlockPts) {
              if (gy < minGlyphY) minGlyphY = gy;
              if (gy > maxGlyphY) maxGlyphY = gy;
              if (gx < minGlyphX) minGlyphX = gx;
              if (gx > maxGlyphX) maxGlyphX = gx;
            }
          }
        }
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        break;
      }
      case 'cm': {
        const m = nums.slice(-6);
        if (m.length === 6) ctm = mul(ctm, [m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!]);
        break;
      }
      case 'm':
      case 'l': {
        const [x, y] = nums.slice(-2);
        if (x !== undefined && y !== undefined) currentBlockPts.push(tx(ctm, x, y));
        break;
      }
      case 'c':
        for (let k = 0; k < 3; k += 1) {
          const x = nums[nums.length - 6 + k * 2];
          const y = nums[nums.length - 5 + k * 2];
          if (x !== undefined && y !== undefined) currentBlockPts.push(tx(ctm, x, y));
        }
        break;
      case 'Tf': {
        const sz = nums[nums.length - 1];
        if (sz !== undefined && sz > 0) latinTextSizesPt.push(sz);
        break;
      }
      default:
        break;
    }
    nums.length = 0;
  }

  return { glyphFontSizesPt, latinTextSizesPt, minGlyphY, maxGlyphY, minGlyphX, maxGlyphX };
}

test('heavy multi-item order auto-compacts onto 1 single A4 Page 2 keeping all records and >= 6.0pt font floor', async () => {
  const events: InternalReportLayoutEvent[] = [];
  const lines = Array.from({ length: 6 }, (_, idx) => ({
    lineNo: idx + 1,
    vendorCode: `VND-0${(idx % 3) + 1}`,
    vendorBusinessName: `সাপ্লায়ার ${(idx % 3) + 1}`,
    vendorContactPhone: `0171000000${idx}`,
    vendorPayoutMethodBn: idx % 2 === 0 ? 'বিকাশ' : 'ব্যাংক',
    weightGrams: 500 + idx * 100,
    warehouseBinCode: `BIN-${idx + 1}`,
    consignmentLotRef: `LOT-2026-${idx + 1}`,
    internalVendorSku: `SKU-INT-${idx + 1}`,
    publicSku: `PB-BULK-${idx + 1}`,
    productNameBn: `প্রিমিয়াম অর্গানিক পণ্য ${idx + 1}`,
    variantTitleBn: `৫০০ গ্রাম প্যাক #${idx + 1}`,
    quantity: 2,
    unitSalePricePoisha: 45000,
    lineSaleSubtotalPoisha: 90000,
    snapSupplierCostPoisha: 30000,
    snapSupplierProfitPoisha: 5000,
    snapSupplierPayablePoisha: 35000,
    lineSupplierCostTotalPoisha: 60000,
    lineSupplierProfitTotalPoisha: 10000,
    lineSupplierPayableTotalPoisha: 70000,
    snapPlatformMarginPoisha: 10000,
    linePlatformMarginTotalPoisha: 20000,
    allocatedPromoDiscountPoisha: 2500,
    lineNetPlatformMarginPoisha: 17500,
  }));

  const input: import('./internal-report-page2').InternalReportPage2Input = {
    orderNo: 'PB-HEAVY-2612',
    createdAtIso: '2026-12-15T10:15:00+06:00',
    printedAtIso: '2026-12-15T11:00:00+06:00',
    orderStatus: 'processing',
    orderSource: 'web',
    callStatus: 'pending',
    callAttempts: 2,
    fraudRiskTierBn: 'নিরাপদ',
    addressQualityScore: 92,
    riskScore: 12,
    customerName: 'মোঃ তানভীর আহমেদ চৌধুরী',
    customerPhone: '01712345678',
    customerPublicId: 'CUST-8899',
    customerFullAddressBn: 'ফ্ল্যাট ৪-বি, বাড়ি ২১, রোড ৯/এ, ধানমন্ডি, ঢাকা-১২০৯',
    postCode: '1209',
    recipientCity: 'ঢাকা',
    recipientZone: 'ধানমন্ডি',
    totalWeightGrams: 4500,
    courierReadinessReady: true,
    courierProvider: 'steadfast',
    consignmentId: 'SF-778899',
    trackingCode: 'TRK-778899',
    paymentMethod: 'bkash_manual',
    paymentStatus: 'partial',
    manualPaymentTrxId: 'TRX-H-1',
    paymentVerifiedBy: 'admin-rafi',
    printCount: 1,
    isReprintWarning: false,
    escrowHoldDays: 7,
    estimatedMaturityDaysLabelBn: 'ডেলিভারির ৭ দিন পর উত্তোলনযোগ্য',
    internalStaffNote: 'INTERNAL-HEAVY-NOTE: ক্রেতার নির্দেশনা অনুযায়ী ভঙ্গুর লেবেল নিশ্চিত করুন।',
    packagingStatusBn: 'প্যাকড',
    checklistItemsBn: ['কাচের বোতল বাবল র‍্যাপ যাচাই', 'মেয়াদ ও ব্যাচ নম্বর মিলানো', 'সীল অক্ষত আছে', 'গিফট কার্ড সংযুক্ত'],
    branding: { brandNameBn: 'পঞ্চবিন্দু' },
    lines,
    paymentSubmissions: [
      { trxId: 'TRX-H-1', provider: 'bkash', amountPoisha: 50000, status: 'approved', submittedAt: '2026-12-15T10:10:00Z', reviewedByUsername: 'admin-rafi' },
      { trxId: 'TRX-H-2', provider: 'nagad', amountPoisha: 25000, status: 'pending_verification', submittedAt: '2026-12-15T10:12:00Z', reviewNote: 'যাচাই চলমান' },
    ],
    courierSettlements: [
      { reference: 'SET-H-1', provider: 'steadfast', expectedCodPoisha: 465000, remittedPoisha: 450000, feePoisha: 15000, shortPaymentPoisha: 0, settledAt: '2026-12-16', recordedBy: 'accounts' },
    ],
    refunds: [
      { code: 'REF-H-1', amountPoisha: 10000, status: 'approved', channel: 'bkash', requestedBy: 'support', createdAt: '2026-12-16' },
    ],
    activityLog: Array.from({ length: 8 }, (_, idx) => ({
      actionCode: `HEAVY-ACT-${idx + 1}`,
      summaryBn: `অর্ডার ধাপ ${idx + 1} সম্পন্ন`,
      actorUsername: 'ops-user',
      createdAt: '2026-12-15T10:20:00Z',
    })),
    qcSignoffs: { packingOfficer: 'packer-1', qcReviewer: 'qc-2', financialReviewer: 'fin-3' },
    qcConfirmation: { warehouseStaff: 'staff-a', supplierConfirmed: true, internalRemarks: 'QC-OK-HEAVY' },
    accountingSummary: {
      grossMerchandiseSubtotalPoisha: 540000,
      promoDiscountPoisha: 15000,
      customerDeliveryChargePoisha: 10000,
      estimatedActualCourierCostPoisha: 13000,
      deliverySubsidyPoisha: 3000,
      packagingMaterialCostPoisha: 2000,
      estimatedCodFeePoisha: 4650,
      codFeeBp: 100,
      estimatedMfsFeePoisha: 925,
      mfsFeeBp: 185,
      totalCustomerPayablePoisha: 535000,
      advancePaidPoisha: 75000,
      codCollectablePoisha: 460000,
      totalSupplierCostPoisha: 360000,
      totalSupplierProfitPoisha: 60000,
      totalSupplierPayableEscrowPoisha: 420000,
      grossPlatformMarginPoisha: 120000,
      estimatedVatOnMarginPoisha: 4500,
      netPlatformRetainedProfitPoisha: 91925,
      vendorSplitBreakdown: [1, 2, 3].map((v) => ({
        vendorCode: `VND-0${v}`,
        vendorNameBn: `সাপ্লায়ার ${v}`,
        itemsCount: 2,
        totalUnits: 4,
        supplierCostPoisha: 120000,
        supplierProfitPoisha: 20000,
        supplierPayablePoisha: 140000,
        platformMarginPoisha: 40000,
      })),
    },
  };

  const design = {
    ...DEFAULT_PDF_DESIGN,
    fontScale: 0.85,
    customFields: [{ key: 'batch', label: 'ব্যাচ কোড', value: 'B-99', showOnPage1: false, showOnPage2: true }],
  };

  const result = await buildInternalReportPage2Pdf(input, {
    design,
    observeLine: (event) => events.push(event),
  });
  const doc = await PDFDocument.load(result.bytes);
  assert.equal(result.pageCount, 1, 'heavy 6-item full order internal report must auto-compact onto 1 A4 page');
  assert.equal(doc.getPageCount(), 1);

  const renderedText = events.map((e) => e.text).join(' ');
  for (let idx = 1; idx <= 6; idx += 1) {
    assert.ok(renderedText.includes(`SKU-INT-${idx}`), `must keep SKU-INT-${idx}`);
    assert.ok(renderedText.includes(`PB-BULK-${idx}`), `must keep PB-BULK-${idx}`);
    assert.ok(renderedText.includes(`BIN-${idx}`), `must keep BIN-${idx}`);
    assert.ok(renderedText.includes(`LOT-2026-${idx}`), `must keep LOT-2026-${idx}`);
  }
  for (let idx = 1; idx <= 8; idx += 1) {
    assert.ok(renderedText.includes(`HEAVY-ACT-${idx}`), `must keep HEAVY-ACT-${idx}`);
  }
  assert.ok(renderedText.includes('TRX-H-1'));
  assert.ok(renderedText.includes('TRX-H-2'));
  assert.ok(renderedText.includes('SET-H-1'));
  assert.ok(renderedText.includes('REF-H-1'));
  assert.ok(renderedText.includes('INTERNAL-HEAVY-NOTE'));
  assert.ok(renderedText.includes('QC-OK-HEAVY'));
  assert.ok(renderedText.includes('B-99'));

  // Enforce >= 6.0pt font-size floor (ignoring the 5.5pt vector '!' glyph inside the call-warning triangle)
  // and 36pt A4 page margins even when fontScale is pushed to 0.85.
  const metrics = inspectPageTextAndFontScales(doc, 0);
  const nonBadgeBanglaSizes = metrics.glyphFontSizesPt;
  assert.ok(nonBadgeBanglaSizes.length > 50, 'must draw Bangla vector glyphs');
  assert.ok(
    nonBadgeBanglaSizes.every((pt) => pt >= 5.99),
    `all Bangla font sizes must stay >= 6.0pt floor (min observed: ${Math.min(...nonBadgeBanglaSizes)})`,
  );
  const textLatinSizes = metrics.latinTextSizesPt.filter((pt) => Math.abs(pt - 5.5) > 0.05);
  assert.ok(
    textLatinSizes.every((pt) => pt >= 5.99),
    `all Latin text font sizes must stay >= 6.0pt floor (min observed: ${Math.min(...textLatinSizes)})`,
  );
  assert.ok(metrics.minGlyphY >= 36, `bottom margin 36pt respected (minY=${metrics.minGlyphY})`);
  assert.ok(metrics.minGlyphX >= 32, `left margin respected (minX=${metrics.minGlyphX})`);
  assert.ok(metrics.maxGlyphX <= 595.28 - 32, `right margin respected (maxX=${metrics.maxGlyphX})`);

  // End-to-end full 2-page PDF document integration (1 Customer/Courier page + 1 Admin Page 2).
  const fullDoc = await buildOrderPrintDocumentPdf(
    {
      page1: {
        orderNo: 'PB-HEAVY-2612',
        createdAtIso: '2026-12-15T10:15:00+06:00',
        branding: { brandNameBn: 'পঞ্চবিন্দু', brandNameEn: 'Panchabindu', supportPhone: '', senderAddressBn: '', senderPostCode: '' },
        customer: { name: 'মোঃ তানভীর আহমেদ চৌধুরী', phone: '01712345678' },
        address: { districtNameBn: 'ঢাকা', upazilaNameBn: 'ধানমন্ডি', streetAddress: 'ফ্ল্যাট ৪-বি, বাড়ি ২১', landmark: '' },
        totals: {
          subtotalPoisha: 540000, productDiscountPoisha: 15000, couponDiscountPoisha: 0,
          deliveryChargePoisha: 10000, additionalChargePoisha: 0, totalPayablePoisha: 535000,
          advancePaidPoisha: 75000, codCollectablePoisha: 460000,
        },
        payment: { methodBn: 'bKash', statusBn: 'আংশিক' },
        items: lines.map((l) => ({
          nameBn: l.productNameBn,
          variantBn: l.variantTitleBn,
          publicSku: l.publicSku,
          quantity: l.quantity,
          unitPricePoisha: l.unitSalePricePoisha ?? 0,
          lineTotalPoisha: l.lineSaleSubtotalPoisha ?? 0,
        })),
        courier: { providerBn: 'স্টেডফাস্ট', consignmentId: 'SF-778899', trackingCode: 'TRK-778899', trackingUrl: '', totalWeightGrams: 4500 },
        packagingChecklistBn: [],
        footerNoteBn: '',
      },
      page2: input,
    },
    { copy: 'full', design, requireExactlyTwoPages: true },
  );
  assert.equal(fullDoc.pageCount, 2, 'full PDF with heavy Page 2 fits strict 2-page A4 contract');
});

test('auto-compaction fits 35 activity entries onto 1 page and preserves running identity if 150 entries overflow', async () => {
  const fit35 = await buildInternalReportPage2Pdf({
    orderNo: 'ORD-AUTO-35',
    createdAtIso: '2026-12-08T20:30:00Z',
    printCount: 1,
    isReprintWarning: false,
    escrowHoldDays: 0,
    estimatedMaturityDaysLabelBn: '',
    checklistItemsBn: [],
    lines: [],
    branding: { brandNameBn: 'পঞ্চবিন্দু' },
    activityLog: Array.from({ length: 35 }, (_, i) => ({
      actionCode: `EVENT-${i}`,
      summaryBn: 'Test activity',
      actorUsername: 'test',
      createdAt: '2026-12-09T00:00:00Z',
    })),
  });
  assert.equal(fit35.pageCount, 1, '35 short activity entries must auto-compact onto 1 A4 page');

  const overflowEvents: InternalReportLayoutEvent[] = [];
  const overflow150 = await buildInternalReportPage2Pdf({
    orderNo: 'ORD-OVERFLOW-150',
    createdAtIso: '2026-12-08T20:30:00Z',
    printCount: 1,
    isReprintWarning: false,
    escrowHoldDays: 0,
    estimatedMaturityDaysLabelBn: '',
    checklistItemsBn: [],
    lines: [],
    branding: { brandNameBn: 'পঞ্চবিন্দু' },
    activityLog: Array.from({ length: 150 }, (_, i) => ({
      actionCode: `EV-${String(i).padStart(3, '0')}`,
      summaryBn: `Activity entry ${i}`,
      actorUsername: 'audit',
      createdAt: '2026-12-09T00:00:00Z',
    })),
  }, { observeLine: (event) => overflowEvents.push(event) });
  assert.ok(overflow150.pageCount > 1, 'pathological 150 events cannot shrink past 6pt floor and must spill cleanly');
  const p2Headers = overflowEvents.filter((e) => e.page === 2 && e.label === 'running-identity').map((e) => e.text).join('');
  assert.ok(p2Headers.includes('ORD-OVERFLOW-150'), 'continuation page must carry running identity');
  const allObs = overflowEvents.map((e) => e.text).join(' ');
  assert.ok(allObs.includes('EV-000') && allObs.includes('EV-149'), 'no activity entries dropped on overflow');
});


