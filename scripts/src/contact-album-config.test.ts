import test from 'node:test';
import assert from 'node:assert/strict';
import * as frontend from '../../artifacts/panchabindu/src/lib/storefront/storefront-config';
import * as backend from '../../artifacts/api-server/imported/src/lib/storefront/storefront-config';

const item = { id: 'one', imageUrl: 'https://example.com/photo.webp', labelBn: 'ছবি', labelEn: 'Photo', enabled: true };
test('album config survives frontend and backend validation and old configs get a default', () => {
  for (const module of [frontend, backend]) {
    const old = module.getStorefrontConfig({});
    assert.deepEqual(old.contactAlbum, []);
    const saved = module.storefrontConfigSchema.parse({ ...old, contactAlbum: [item] });
    assert.deepEqual(module.getStorefrontConfig({ storefront: saved }).contactAlbum, [item]);
    assert.equal(module.storefrontConfigSchema.safeParse({ ...old, contactAlbum: [{ ...item, imageUrl: 'javascript:alert(1)' }] }).success, false);
    assert.equal(module.storefrontConfigSchema.safeParse({ ...old, contactAlbum: [item, item] }).success, false);
    assert.equal(module.storefrontConfigSchema.safeParse({ ...old, contactAlbum: Array.from({ length: 21 }, (_, i) => ({ ...item, id: String(i) })) }).success, false);
  }
});

test('both config schemas allow social placeholders but reject unsafe URLs', () => {
  for (const module of [frontend, backend]) {
    const base = module.getStorefrontConfig({});
    const social = { id: 'fb', labelBn: 'ফেসবুক', labelEn: 'Facebook', href: '', enabled: false };
    assert.deepEqual(module.storefrontConfigSchema.parse({ ...base, socialLinks: [social] }).socialLinks, [social]);
    assert.equal(module.storefrontConfigSchema.safeParse({ ...base, socialLinks: [{ ...social, href: 'javascript:alert(1)' }] }).success, false);
  }
});
