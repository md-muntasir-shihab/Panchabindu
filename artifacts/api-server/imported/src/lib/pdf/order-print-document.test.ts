import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { buildOrderPrintDocumentPdf } from './order-print-document';

const invoice = () => ({
  orderNo: 'PB-1', createdAtIso: '2026-12-08T10:15:00+06:00',
  branding: { brandNameBn: 'পঞ্চবিন্দু', brandNameEn: 'Panchabindu', supportPhone: '', senderAddressBn: '', senderPostCode: '' },
  customer: { name: 'ক্রেতা', phone: '01700000000' },
  address: { districtNameBn: 'ঢাকা', upazilaNameBn: 'ধানমন্ডি', streetAddress: 'রোড ১', landmark: '' },
  totals: { subtotalPoisha: 10000, productDiscountPoisha: 0, couponDiscountPoisha: 0, deliveryChargePoisha: 0,
    additionalChargePoisha: 0, totalPayablePoisha: 10000, advancePaidPoisha: 0, codCollectablePoisha: 10000 },
  payment: { methodBn: 'COD', statusBn: 'অপেক্ষমান' },
  items: [{ nameBn: 'পণ্য', variantBn: '', publicSku: 'SKU', quantity: 1, unitPricePoisha: 10000, lineTotalPoisha: 10000 }],
  courier: { providerBn: 'স্টেডফাস্ট', consignmentId: '', trackingCode: '', trackingUrl: '', totalWeightGrams: 500 },
  packagingChecklistBn: [], footerNoteBn: '',
});
const internal = (orderNo: string) => ({
  orderNo, createdAtIso: '2026-12-08T10:15:00+06:00', printCount: 0, isReprintWarning: false,
  escrowHoldDays: 0, estimatedMaturityDaysLabelBn: '', checklistItemsBn: [], lines: [], branding: { brandNameBn: 'PB' },
});

test('single-order document refuses to combine data for different orders', async () => {
  await assert.rejects(buildOrderPrintDocumentPdf({ page1: invoice(), page2: internal('PB-2') }), /same order/);
  await assert.rejects(buildOrderPrintDocumentPdf({ page1: { ...invoice(), orderNo: ' ' } }), /same order/);
});

test('customer-only and matching internal documents are valid and distinct', async () => {
  const customer = await buildOrderPrintDocumentPdf({ page1: invoice() });
  const full = await buildOrderPrintDocumentPdf({ page1: invoice(), page2: internal('PB-1') });
  assert.equal((await PDFDocument.load(customer.bytes)).getPageCount(), customer.pageCount);
  assert.equal((await PDFDocument.load(full.bytes)).getPageCount(), full.pageCount);
  assert.ok(full.pageCount > customer.pageCount);
});

test('customer-only rendering never reads extra internal or financial properties', async () => {
  const page1 = invoice();
  const denyRead = () => { throw new Error('internal data read during customer rendering'); };
  Object.defineProperty(page1, 'internalPart3', { get: denyRead });
  Object.defineProperty(page1.items[0]!, 'supplierCostPoisha', { get: denyRead });
  Object.defineProperty(page1.customer, 'internalStaffNote', { get: denyRead });
  const result = await buildOrderPrintDocumentPdf({ page1 });
  assert.ok(result.bytes.length > 1000);
});
