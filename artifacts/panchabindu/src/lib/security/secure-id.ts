const BASE36_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * Cryptographically unbiased random integer in [min, maxInclusive]
 * using Web Crypto (`globalThis.crypto.getRandomValues`) so it runs identically
 * in both Node 22 server runtimes and browser bundles.
 */
export function cryptoRandomInt(min: number, maxInclusive: number): number {
  if (!Number.isInteger(min) || !Number.isInteger(maxInclusive) || maxInclusive < min) {
    throw new RangeError(`Invalid integer range [${min}, ${maxInclusive}]`);
  }
  const span = maxInclusive - min + 1;
  if (span === 1) return min;

  const limit = Math.floor(0x1_0000_0000 / span) * span;
  const buf = new Uint32Array(1);
  while (true) {
    globalThis.crypto.getRandomValues(buf);
    const val = buf[0]!;
    if (val < limit) {
      return min + (val % span);
    }
  }
}

/**
 * Cryptographically unbiased base-36 string of exact `length` characters.
 */
export function cryptoRandomBase36(length: number): string {
  if (!Number.isInteger(length) || length <= 0) {
    throw new RangeError(`Invalid base36 length: ${length}`);
  }
  const limit = 252; // largest multiple of 36 <= 256 (36 * 7)
  const out: string[] = [];
  const buf = new Uint8Array(Math.max(16, length * 2));
  while (out.length < length) {
    globalThis.crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && out.length < length; i++) {
      const byte = buf[i]!;
      if (byte < limit) {
        out.push(BASE36_ALPHABET[byte % 36]!);
      }
    }
  }
  return out.join('');
}
