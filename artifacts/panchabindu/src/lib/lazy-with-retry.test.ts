import assert from 'node:assert/strict';
import test from 'node:test';
import { isDynamicImportError } from './lazy-with-retry';

test('isDynamicImportError detects Vite and browser dynamic chunk fetch failures', () => {
  assert.equal(
    isDynamicImportError(new TypeError('Failed to fetch dynamically imported module: https://example.com/admin-erp-client.tsx')),
    true,
  );
  assert.equal(
    isDynamicImportError(new Error('Importing a module script failed.')),
    true,
  );
  assert.equal(
    isDynamicImportError(new Error('ChunkLoadError: Loading chunk 12 failed')),
    true,
  );
  assert.equal(
    isDynamicImportError(new Error('Cannot read properties of undefined')),
    false,
  );
});
