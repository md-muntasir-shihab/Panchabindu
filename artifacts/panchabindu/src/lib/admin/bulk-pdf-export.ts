import JSZip from 'jszip';

export type ExportFailureKind = 'failed' | 'not_attempted' | 'uncertain';
export interface ExportFailure { orderNo: string; error: string; kind: ExportFailureKind }
export interface ExportProgress { orderNo: string; status: 'queued' | 'rendering' | 'done' | 'failed'; error?: string }
export interface ExportFile { orderNo: string; name: string; blob: Blob }
export interface ExportResult { files: ExportFile[]; failures: ExportFailure[]; generated: string[] }
interface Event { type?: string; code?: string; orderNo?: string; status?: ExportProgress['status']; error?: string; zipBase64?: string; generated?: string[]; failures?: Array<{orderNo: string; error: string}> }

const BATCH_SIZE = 50;
const filenameForOrder = (name: string, orderNo: string) => /^PB_\d{8}_ORDER-(.+)_(?:FULL|REPRINT-\d{2,3})\.pdf$/.exec(name)?.[1] === orderNo;

/**
 * No automatic retry: a timed-out response may already have committed a print. The user is
 * shown uncertain orders explicitly and must supply a reprint reason before retrying them.
 */
export async function exportOrderPdfs(options: {
  orderNos: string[];
  reprintReason: string;
  bn: boolean;
  request: (url: string, init: RequestInit) => Promise<Response>;
  onProgress?: (progress: ExportProgress) => void;
}): Promise<ExportResult> {
  const orders = Array.from(new Set(options.orderNos));
  const files: ExportFile[] = [];
  const names = new Set<string>();
  const failures: ExportFailure[] = [];
  const generated: string[] = [];
  const message = (bn: string, en: string) => options.bn ? bn : en;
  const uncertain = message('ফলাফল নিশ্চিত নয়; পুনর্মুদ্রণের কারণ দিয়ে আবার চেষ্টা করুন।', 'Outcome unknown; retry with a reprint reason.');
  const notAttempted = message('পরবর্তী ব্যাচ পাঠানো হয়নি।', 'This later batch was not submitted.');
  const stopBatch = (offset: number, kind: ExportFailureKind, error: string) => {
    for (const orderNo of orders.slice(offset, offset + BATCH_SIZE)) failures.push({ orderNo, error, kind });
    for (const orderNo of orders.slice(offset + BATCH_SIZE)) failures.push({ orderNo, error: notAttempted, kind: 'not_attempted' });
  };
  for (let offset = 0; offset < orders.length; offset += BATCH_SIZE) {
    const batch = orders.slice(offset, offset + BATCH_SIZE);
    let response: Response;
    try {
      response = await options.request('/api/admin/print/bulk/stream', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
        body: JSON.stringify({ orderNos: batch, copy: 'full', format: 'zip', ...(options.reprintReason.trim() ? { reprintReason: options.reprintReason.trim() } : {}) }),
      });
    } catch {
      stopBatch(offset, 'uncertain', uncertain); break;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const retryAfter = Number(response.headers.get('retry-after'));
      const error = data.code === 'REPRINT_REASON_REQUIRED'
        ? message('পুনর্মুদ্রণের কারণ লিখুন।', 'Enter a reprint reason.')
        : data.code === 'RATE_LIMITED'
        ? message(`অনেক অনুরোধ হয়েছে; ${Number.isFinite(retryAfter) && retryAfter > 0 ? `${retryAfter} সেকেন্ড` : 'কিছুক্ষণ'} পরে আবার চেষ্টা করুন।`, `Rate limit reached; retry ${Number.isFinite(retryAfter) && retryAfter > 0 ? `after ${retryAfter} seconds` : 'later'}.`)
        : response.status >= 500 ? uncertain : message('সার্ভার ব্যাচটি গ্রহণ করেনি।', 'The server rejected this batch.');
      stopBatch(offset, response.status >= 500 ? 'uncertain' : 'not_attempted', error); break;
    }
    try {
      const events: Event[] = [];
      const handleLine = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        const parsed = JSON.parse(trimmed) as Event;
        events.push(parsed);
        if (
          parsed.type === 'progress' &&
          typeof parsed.orderNo === 'string' &&
          batch.includes(parsed.orderNo) &&
          (parsed.status === 'queued' || parsed.status === 'rendering')
        ) {
          options.onProgress?.({ orderNo: parsed.orderNo, status: parsed.status });
        }
      };

      const reader = response.body?.getReader();
      if (reader) {
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) {
              buffer += decoder.decode(value, { stream: true });
              let nl = buffer.indexOf('\n');
              while (nl !== -1) {
                handleLine(buffer.slice(0, nl));
                buffer = buffer.slice(nl + 1);
                nl = buffer.indexOf('\n');
              }
            }
          }
          buffer += decoder.decode();
          if (buffer.trim()) handleLine(buffer);
        } finally {
          reader.releaseLock();
        }
      } else {
        for (const line of (await response.text()).split('\n')) {
          handleLine(line);
        }
      }

      const terminal = events.filter((event) => event.type === 'done' || event.type === 'error');
      if (terminal.length !== 1) throw new Error('Invalid response');
      const result = terminal[0]!;
      const reported = result.failures ?? [];
      if (!Array.isArray(reported) || reported.some((failure) => !failure || !batch.includes(failure.orderNo) || typeof failure.error !== 'string')) throw new Error('Invalid failures');
      const succeeded = result.type === 'done' && Array.isArray(result.generated) ? result.generated : [];
      if (result.type === 'error' && !['NO_DOCUMENT_GENERATED', 'PRINT_LAYOUT_OVERFLOW'].includes(result.code ?? '')) throw new Error('Server error');
      const accounted = [...succeeded, ...reported.map((failure) => failure.orderNo)];
      if (accounted.length !== batch.length || new Set(accounted).size !== batch.length || accounted.some((orderNo) => !batch.includes(orderNo))) throw new Error('Incomplete result');
      if (succeeded.length) {
        if (!result.zipBase64) throw new Error('Missing archive');
        const bytes = Uint8Array.from(atob(result.zipBase64), (char) => char.charCodeAt(0));
        const part = await JSZip.loadAsync(bytes, { checkCRC32: true });
        const entries = Object.entries(part.files);
        if (entries.length !== succeeded.length) throw new Error('Invalid archive');
        const staged: ExportFile[] = [];
        const seenOrders = new Set<string>();
        for (const [name, file] of entries) {
          const matching = succeeded.filter((orderNo) => filenameForOrder(name, orderNo));
          if (file.dir || matching.length !== 1 || seenOrders.has(matching[0]!) || names.has(name)) throw new Error('Invalid archive entry');
          seenOrders.add(matching[0]!);
          staged.push({ orderNo: matching[0]!, name, blob: new Blob([await file.async('uint8array') as BlobPart], { type: 'application/pdf' }) });
        }
        if (seenOrders.size !== succeeded.length) throw new Error('Missing order PDF');
        for (const file of staged) { files.push(file); names.add(file.name); }
        generated.push(...succeeded);
      }
      for (const orderNo of succeeded) options.onProgress?.({ orderNo, status: 'done' });
      for (const failure of reported) {
        failures.push({ ...failure, kind: 'failed' });
        options.onProgress?.({ orderNo: failure.orderNo, status: 'failed', error: failure.error });
      }
    } catch {
      // A malformed/truncated response or corrupt archive can follow a successful DB commit.
      stopBatch(offset, 'uncertain', uncertain); break;
    }
  }
  return { files, failures, generated };
}
