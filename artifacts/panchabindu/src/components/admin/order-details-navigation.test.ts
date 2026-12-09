import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { focusOrderDetailsSection } from './order-details-navigation';

test('section navigation scrolls and moves keyboard focus without a second scroll', () => {
  const calls: unknown[] = [];
  const element = {
    scrollIntoView: (options: unknown) => calls.push(['scroll', options]),
    focus: (options: unknown) => calls.push(['focus', options]),
  } as unknown as HTMLElement;
  focusOrderDetailsSection(element);
  assert.deepEqual(calls, [['scroll', { block: 'start', behavior: 'auto' }], ['focus', { preventScroll: true }]]);
  assert.doesNotThrow(() => focusOrderDetailsSection(null));
});

test('each section shortcut has a focusable target and existing save guards remain', () => {
  const source = readFileSync(new URL('./order-details-sheet.tsx', import.meta.url), 'utf8');
  for (const ref of ['paymentCourierSectionRef', 'customerSectionRef', 'itemsSectionRef', 'statusSectionRef']) {
    assert.match(source, new RegExp(`ref: ${ref}, icon:`));
    assert.match(source, new RegExp(`ref=\\{${ref}\\}\\s+tabIndex=\\{-1\\}`));
  }
  assert.match(source, /aria-label=\{bn \? 'অর্ডারের বিভাগ' : 'Order detail sections'\}/);
  assert.match(source, /canEditOperations && \(/);
  assert.match(source, /disabled=\{isSaving\}/);
  assert.match(source, /onClick=\{\(\) => void handleSaveAllChanges\(\)\}/);
});
