import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('copied Apps Script refuses missing or incorrect secrets before touching a sheet', () => {
  const source = fs.readFileSync(new URL('../../../../../panchabindu/src/components/admin/sync-health-panel.tsx', import.meta.url), 'utf8');
  const script = source.match(/const APPS_SCRIPT_CODE_GS = `([\s\S]*?)`;/)?.[1];
  assert.ok(script);
  let expected: string | null = null;
  let touches = 0;
  const context = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => expected }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => { touches++; return { getSheetByName: () => ({ clearContents() {} }) }; } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text: string) => ({ setMimeType: () => JSON.parse(text) }) },
  });
  vm.runInContext(script, context);
  const invoke = (secret: string) => context.doPost({ postData: { contents: JSON.stringify({ sharedSecret: secret, tabs: { Orders: [] } }) } });
  assert.equal(invoke('anything').ok, false);
  expected = 'secret';
  assert.equal(invoke('wrong').ok, false);
  assert.equal(touches, 0);
  assert.equal(invoke('secret').ok, true);
  assert.equal(touches, 1);
});