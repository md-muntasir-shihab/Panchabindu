import assert from 'node:assert/strict';
import test from 'node:test';
import { adminRequest, loginAdmin, readWorkspace, useServer } from './admin-test-helpers.mjs';
const server = useServer({ label:'footer-settings' });
test('footer configuration saved by admin reaches public page data', async () => {
  const session = await loginAdmin(server.baseUrl);
  const workspace = await readWorkspace(server.baseUrl, session);
  const page = async () => (await (await fetch(`${server.baseUrl}/api/page-data?pagePath=%2Fshop`)).json()).data.props.siteSettings;
  const current = await page();
  const content = { ...current, maintenanceMessageEn:workspace.siteSettings.maintenanceMessageEn ?? 'Please try again later.', promoCampaign:{ ...current.promoCampaign, enabled:false }, storefront:{ ...current.storefront, footerTextBn:'ফুটার পরীক্ষার তথ্য', footerTextEn:'Footer test details', footerNoteBn:'পরীক্ষা নোট', footerLinks:[{id:'test',labelBn:'পরীক্ষা',labelEn:'Test link',href:'/contact',enabled:true},{id:'hidden',labelBn:'লুকানো',labelEn:'Hidden',href:'/shop',enabled:false}], socialLinks:[{id:'fb',labelBn:'ফেসবুক',labelEn:'Facebook',href:'https://facebook.com/',enabled:true}] } };
  const result=await adminRequest(server.baseUrl, session,'POST','/api/admin/workspace',{operation:'update_storefront_content',content});
  assert.equal(result.status,200,result.text);
  const updated=await page();
  assert.equal(updated.storefront.footerTextBn,'ফুটার পরীক্ষার তথ্য');
  assert.deepEqual(updated.storefront.footerLinks,content.storefront.footerLinks);
  assert.deepEqual(updated.storefront.socialLinks,content.storefront.socialLinks);
  assert.equal((await readWorkspace(server.baseUrl,session)).siteSettings.storefront.footerNoteBn,'পরীক্ষা নোট');
});
