import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import * as React from 'react';
import {
  FINANCIAL_TERM_GLOSSARY,
  FunctionInfoBadge,
  InfoTooltip,
  type FinancialGlossaryKey,
} from './primitives';

describe('FINANCIAL_TERM_GLOSSARY & FunctionInfoBadge popup guide integrity', () => {
  it('ensures every glossary term includes complete Bengali & English popup sections', () => {
    const keys = Object.keys(FINANCIAL_TERM_GLOSSARY) as FinancialGlossaryKey[];
    assert.ok(keys.length >= 16, 'Expected at least 16 glossary terms');

    for (const key of keys) {
      const def = FINANCIAL_TERM_GLOSSARY[key];
      assert.ok(def.titleBn.trim().length > 2, `${key} missing titleBn`);
      assert.ok(def.termEn.trim().length > 2, `${key} missing termEn`);
      assert.ok(def.explanationBn.trim().length > 10, `${key} missing explanationBn`);
      assert.ok(def.explanationEn.trim().length > 10, `${key} missing explanationEn`);
      assert.ok(def.whereItWorksBn && def.whereItWorksBn.trim().length > 5, `${key} missing whereItWorksBn`);
      assert.ok(def.whereItWorksEn && def.whereItWorksEn.trim().length > 5, `${key} missing whereItWorksEn`);
      assert.ok(def.onOffBehaviorBn && def.onOffBehaviorBn.trim().length > 5, `${key} missing onOffBehaviorBn`);
      assert.ok(def.onOffBehaviorEn && def.onOffBehaviorEn.trim().length > 5, `${key} missing onOffBehaviorEn`);
      assert.ok(def.impactBn.trim().length > 5, `${key} missing impactBn`);
      assert.ok(def.impactEn.trim().length > 5, `${key} missing impactEn`);
    }
  });

  it('renders FunctionInfoBadge trigger button with aria-haspopup="dialog" and normal-case reset', () => {
    const html = renderToStaticMarkup(
      React.createElement(FunctionInfoBadge, {
        locale: 'bn',
        titleBn: 'অর্ডার ও গ্রাহকের পরিচয় কলাম',
        descriptionBn: 'অর্ডার নম্বর ও গ্রাহকের পরিচয় দেখায়।',
        whereItWorksBn: 'সকল অর্ডার টেবিলের প্রথম কলামে কাজ করে।',
        onOffBehaviorBn: 'অর্ডার নম্বরে ক্লিক করলে ড্রয়ার খোলে।',
      })
    );

    assert.ok(html.includes('aria-haspopup="dialog"'), 'Trigger must advertise dialog popup');
    assert.ok(html.includes('aria-expanded="false"'), 'Trigger starts collapsed');
    assert.ok(html.includes('normal-case'), 'Wrapper must reset table header uppercase');
  });

  it('renders InfoTooltip trigger button with glossary term label', () => {
    const html = renderToStaticMarkup(
      React.createElement(InfoTooltip, {
        termKey: 'supplier_payable',
        locale: 'bn',
      })
    );

    assert.ok(html.includes('aria-haspopup="dialog"'));
    assert.ok(html.includes(FINANCIAL_TERM_GLOSSARY.supplier_payable.titleBn));
  });
});
