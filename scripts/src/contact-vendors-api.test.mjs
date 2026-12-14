import assert from 'node:assert/strict';
import test from 'node:test';
import { adminRequest, loginAdmin, readWorkspace, useServer } from './admin-test-helpers.mjs';

const server = useServer({ label: 'vendor-showcase' });
const profile = (id, enabled = true) => ({ id, nameBn: `ভেন্ডর ${id}`, nameEn: `Vendor ${id}`, titleBn: 'কারুশিল্পী', titleEn: 'Artisan', descriptionBn: 'পরিচিতি', descriptionEn: 'Introduction', imageUrl: '/assets/hero-handloom.jpg', enabled });

test('admin saves, updates, hides and removes vendor profiles and public page data follows', async () => {
  const session = await loginAdmin(server.baseUrl);
  const workspace = await readWorkspace(server.baseUrl, session);
  const settings = workspace.siteSettings;
  const publicPage = async () => (await (await fetch(`${server.baseUrl}/api/page-data?pagePath=%2Fcontact`)).json()).data.props.siteSettings.storefront.contactVendors;
  const current = (await (await fetch(`${server.baseUrl}/api/page-data?pagePath=%2Fcontact`)).json()).data.props.siteSettings;
  const content = { ...current, maintenanceMessageEn: settings.maintenanceMessageEn ?? 'Please try again later.', promoCampaign: { ...current.promoCampaign, enabled: false }, storefront: { ...current.storefront, contactVendors: [profile('one'), profile('two', false)] } };
  const save = async () => adminRequest(server.baseUrl, session, 'POST', '/api/admin/workspace', { operation: 'update_storefront_content', content });
  let result = await save();
  assert.equal(result.status, 200, result.text);
  assert.equal(result.json.success, true, result.text);
  assert.deepEqual(await publicPage(), content.storefront.contactVendors);
  let reread = await readWorkspace(server.baseUrl, session);
  assert.deepEqual(reread.siteSettings.storefront.contactVendors, content.storefront.contactVendors);
  content.storefront.contactVendors = [{ ...profile('two'), descriptionBn: 'আপডেট' }];
  result = await save(); assert.equal(result.json.success, true, result.text);
  assert.deepEqual(await publicPage(), content.storefront.contactVendors);
  content.storefront.contactVendors = [{ ...profile('bad'), imageUrl: 'javascript:alert(1)' }];
  result = await save(); assert.notEqual(result.status, 200);
  assert.equal((await publicPage())[0].id, 'two');
  content.storefront.contactVendors = [];
  result = await save(); assert.equal(result.json.success, true, result.text);
  assert.deepEqual(await publicPage(), []);
});
