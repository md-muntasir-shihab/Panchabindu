import { z } from 'zod';

/** Request shape shared by the batch PDF route and the NDJSON progress route. */
export const MAX_BULK_ORDERS = 50;
export const MAX_BULK_BODY_BYTES = 8 * 1024;

function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export const bulkBodySchema = z
  .object({
    orderNos: z.array(z.string().trim().min(1).max(64)).min(1).max(MAX_BULK_ORDERS),
    copy: z.enum(['full', 'customer']),
    format: z.enum(['pdf', 'zip']).optional(),
    reprintReason: z
      .string()
      .trim()
      .max(500)
      .refine((v) => !hasAsciiControlChars(v), 'Invalid control characters in reprintReason')
      .optional(),
  })
  .strict();

export type BulkBodyInput = z.infer<typeof bulkBodySchema>;
