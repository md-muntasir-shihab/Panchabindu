import assert from 'node:assert/strict';
import test from 'node:test';
import { adminRequest, loginAdmin, readWorkspace, useServer } from './admin-test-helpers.mjs';
const server = useServer({ label:'footer-policy' });
test('editable policy pages publish the saved content and retain separate About page', async () => {
  const session=await loginAdmin(server.baseUrl);
  const ws=await readWorkspace(server.baseUrl,session);
  const get=async path=>(await (await fetch(`${server.baseUrl}/api/page-data?${new URLSearchParams({pagePath:path})}`)).json()).data;
  let home=await get('/');
  const original=home.props.siteSettings;
  const updated={...original,maintenanceMessageEn:ws.siteSettings.maintenanceMessageEn??'Please try again later.',promoCampaign:{...original.promoCampaign,enabled:false},legalPages:{...original.legalPages,privacy:{...original.legalPages.privacy,titleBn:'পরীক্ষার গোপনীয়তা',contentBn:'অ্যাডমিন সম্পাদিত বিবরণ'},return_policy:{...original.legalPages.return_policy,contentEn:'Edited return policy'},terms:{...original.legalPages.terms,contentEn:'Edited terms'}}};
  const result=await adminRequest(server.baseUrl,session,'POST','/api/admin/workspace',{operation:'update_storefront_content',content:updated});
  assert.equal(result.status,200,result.text);
  for (const slug of ['privacy','return_policy','terms']) {
    const data=await get(`/legal/${slug}`);
    assert.equal(data.page,'legal');
    assert.deepEqual(data.props.page,updated.legalPages[slug]);
  }
  assert.equal((await get('/about')).page,'about');
  const saved=(await readWorkspace(server.baseUrl,session)).siteSettings.legalPages;
  assert.deepEqual(saved.privacy,updated.legalPages.privacy);
});
