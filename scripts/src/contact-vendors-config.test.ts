import test from 'node:test';
import assert from 'node:assert/strict';
import * as web from '../../artifacts/panchabindu/src/lib/storefront/storefront-config';
import * as api from '../../artifacts/api-server/imported/src/lib/storefront/storefront-config';

const vendor = { id: 'v1', nameBn: 'কারিগর', nameEn: 'Artisan', titleBn: '', titleEn: '', descriptionBn: '', descriptionEn: '', imageUrl: '/assets/hero-handloom.jpg', enabled: true };
test('vendor profile defaults and validation are consistent in both schemas', () => {
  for (const module of [web, api]) {
    const config = module.getStorefrontConfig({});
    assert.deepEqual(config.contactVendors, []);
    const parsed = module.storefrontConfigSchema.parse({ ...config, contactVendors: [vendor] });
    assert.deepEqual(parsed.contactVendors, [vendor]);
    assert.equal(module.storefrontConfigSchema.safeParse({ ...config, contactVendors: [vendor, vendor] }).success, false);
    assert.equal(module.storefrontConfigSchema.safeParse({ ...config, contactVendors: [{ ...vendor, imageUrl: 'javascript:alert(1)' }] }).success, false);
    assert.equal(module.storefrontConfigSchema.safeParse({ ...config, contactVendors: Array.from({ length: 31 }, (_, i) => ({ ...vendor, id: String(i) })) }).success, false);
  }
});

test('legacy navigation upgrade respects limits and retains independent controls', () => {
  for (const module of [web, api]) {
    const config = module.getStorefrontConfig({});
    assert.equal(config.navigation.findIndex(link => link.href === '/about') + 1, config.navigation.findIndex(link => link.href === '/contact'));
    const legacy = { id:'contact', labelBn:'আমাদের পরিচিতি', labelEn:'Our story', href:'/contact', enabled:true };
    const links = [legacy, ...Array.from({length:11}, (_, i) => ({id:`custom-${i}`,labelBn:`লিংক ${i}`,labelEn:`Link ${i}`,href:`/custom-${i}`,enabled:true}))];
    const updated = module.getStorefrontConfig({ storefront: { ...config, navigation: links } });
    assert.equal(updated.navigation.length, 12);
    assert.equal(updated.navigation[0].href, '/about');
    assert.doesNotThrow(() => module.getStorefrontConfig({ storefront: updated }));
    assert.equal(updated.navigation.filter(link => link.id.startsWith('custom-')).length, 11);
    const edited = { ...config, navigation:config.navigation.filter(link=>link.href!=='/contact') };
    assert.equal(module.getStorefrontConfig({ storefront:edited }).navigation.some(link=>link.href==='/contact'),false);
  }
});
