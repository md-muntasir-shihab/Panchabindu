import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { exportOrderPdfs } from './bulk-pdf-export';

async function success(orderNos: string[], failures: Array<{orderNo: string; error: string}> = []) {
  const zip = new JSZip();
  for (const orderNo of orderNos) zip.file(`PB_20261209_ORDER-${orderNo}_FULL.pdf`, 'pdf');
  const zipBase64 = await zip.generateAsync({ type: 'base64' });
  return new Response(JSON.stringify({ type: 'done', generated: orderNos, failures, zipBase64 }) + '\n');
}
const run = (orderNos: string[], request: (url: string, init: RequestInit) => Promise<Response>) => exportOrderPdfs({ orderNos, request, reprintReason: '', bn: false });

test('partial batch failure continues and produces separate PDFs', async () => {
  const orders = Array.from({length: 51}, (_, i) => `O${i}`);
  let calls = 0;
  const result = await run(orders, async (_url, init) => {
    const batch = JSON.parse(String(init.body)).orderNos as string[];
    calls++;
    return calls === 1 ? success(batch.slice(1), [{orderNo: batch[0]!, error: 'failed'}]) : success(batch);
  });
  assert.equal(calls, 2); assert.equal(result.generated.length, 50);
  assert.deepEqual(result.failures, [{orderNo: 'O0', error: 'failed', kind: 'failed'}]);
  assert.equal(result.files.length, 50);
  assert.ok(result.files.every((file) => file.name.endsWith('.pdf') && file.blob.type === 'application/pdf'));
  assert.deepEqual(result.files.map((file) => file.orderNo), result.generated);
});

test('lost response is uncertain and subsequent orders are not attempted', async () => {
  const orders = Array.from({length: 101}, (_, i) => `O${i}`);
  let calls = 0;
  const result = await run(orders, async (_url, init) => {
    if (++calls === 2) throw new Error('network');
    return success(JSON.parse(String(init.body)).orderNos);
  });
  assert.equal(calls, 2); assert.equal(result.generated.length, 50);
  assert.equal(result.failures.filter((f) => f.kind === 'uncertain').length, 50);
  assert.equal(result.failures.filter((f) => f.kind === 'not_attempted').length, 1);
});

test('rate limit and malformed committed response are distinguished', async () => {
  const limited = await run(['O1'], async () => new Response(JSON.stringify({code: 'RATE_LIMITED'}), { status: 429, headers: {'Retry-After': '12'} }));
  assert.equal(limited.failures[0]?.kind, 'not_attempted'); assert.match(limited.failures[0]!.error, /12 seconds/);
  const invalid = await run(['O1'], async () => new Response('{"type":"done"}'));
  assert.equal(invalid.failures[0]?.kind, 'uncertain');
});

test('does not accept a ZIP entry belonging to another order', async () => {
  const response = await success(['O2']);
  const event = await response.json(); event.generated = ['O1'];
  const result = await run(['O1'], async () => new Response(JSON.stringify(event)));
  assert.equal(result.failures[0]?.kind, 'uncertain'); assert.equal(result.files.length, 0);
});

test('two-page overflow is reported as a definite order failure, not an uncertain commit', async () => {
  const orders = ['O1', 'O2'];
  const result = await run(orders, async () => new Response(JSON.stringify({
    type: 'error', code: 'PRINT_LAYOUT_OVERFLOW',
    failures: orders.map((orderNo) => ({ orderNo, error: 'PRINT_LAYOUT_OVERFLOW: needs 3 pages' })),
  })));
  assert.equal(result.generated.length, 0);
  assert.deepEqual(result.failures.map((failure) => failure.kind), ['failed', 'failed']);
  assert.match(result.failures[0]!.error, /needs 3 pages/);
});

test('all failed batch does not prevent next batch', async () => {
  const orders = Array.from({length: 51}, (_, i) => `O${i}`);
  let calls = 0;
  const result = await run(orders, async (_url, init) => {
    const batch = JSON.parse(String(init.body)).orderNos as string[];
    if (++calls === 1) return new Response(JSON.stringify({type:'error', code:'NO_DOCUMENT_GENERATED', failures: batch.map(orderNo => ({orderNo, error:'ORDER_NOT_FOUND'}))}));
    return success(batch);
  });
  assert.equal(result.failures.length, 50); assert.equal(result.generated.length, 1);
});

test('streams incremental queued and rendering progress events from chunked NDJSON body', async () => {
  const zip = new JSZip();
  zip.file('PB_20261209_ORDER-O1_FULL.pdf', 'pdf1');
  zip.file('PB_20261209_ORDER-O2_FULL.pdf', 'pdf2');
  const zipBase64 = await zip.generateAsync({ type: 'base64' });
  const encoder = new TextEncoder();
  const payloadLines = [
    JSON.stringify({ type: 'start', total: 2, copy: 'full' }) + '\n',
    JSON.stringify({ type: 'progress', orderNo: 'O1', status: 'queued' }) + '\n',
    // Split a single JSON line across two chunks to verify buffering
    JSON.stringify({ type: 'progress', orderNo: 'O1', status: 'rendering' }).slice(0, 20),
    JSON.stringify({ type: 'progress', orderNo: 'O1', status: 'rendering' }).slice(20) + '\n',
    JSON.stringify({ type: 'progress', orderNo: 'O2', status: 'rendering' }) + '\n',
    JSON.stringify({ type: 'done', generated: ['O1', 'O2'], failures: [], zipBase64 }) + '\n',
  ];
  const progressSeen: Array<{ orderNo: string; status: string }> = [];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of payloadLines) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  const result = await exportOrderPdfs({
    orderNos: ['O1', 'O2'],
    reprintReason: '',
    bn: false,
    request: async () => new Response(stream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }),
    onProgress: (event) => progressSeen.push({ orderNo: event.orderNo, status: event.status }),
  });
  assert.deepEqual(result.generated, ['O1', 'O2']);
  assert.deepEqual(progressSeen, [
    { orderNo: 'O1', status: 'queued' },
    { orderNo: 'O1', status: 'rendering' },
    { orderNo: 'O2', status: 'rendering' },
    { orderNo: 'O1', status: 'done' },
    { orderNo: 'O2', status: 'done' },
  ]);
});
