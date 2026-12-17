import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const fixtureDir = mkdtempSync(path.join(tmpdir(), 'pb-ux-reg-'));
mkdirSync(path.join(fixtureDir, '.data'), { recursive: true });
process.chdir(fixtureDir);

process.env.NODE_ENV = 'test';
process.env.APP_URL = 'https://panchabindu.example';
process.env.PANCHABINDU_BYPASS_AUTH = '0';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.CREDENTIALS_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const accountRoute = await import(
  new URL('../../artifacts/api-server/imported/app/api/account/orders/route.ts', import.meta.url).href
);
const checkoutRoute = await import(
  new URL('../../artifacts/api-server/imported/app/api/orders/route.ts', import.meta.url).href
);
const workspaceRoute = await import(
  new URL('../../artifacts/api-server/imported/app/api/admin/workspace/route.ts', import.meta.url).href
);
const erpStoreMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/db/repository.ts', import.meta.url).href
);
const httpMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/http.ts', import.meta.url).href
);
const phase4bMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/admin/phase4b-service.ts', import.meta.url).href
);
const mapperMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/pdf/order-document-mapper.ts', import.meta.url).href
);
const cryptoMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/security/crypto-session.ts', import.meta.url).href
);
const adminStoreMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/admin/admin-store.ts', import.meta.url).href
);
const socialMod = await import(
  new URL('../../artifacts/panchabindu/src/lib/storefront/social-platform.ts', import.meta.url).href
);

test.after(() => {
  process.chdir(repoRoot);
  try {
    rmSync(fixtureDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {
    // Best-effort cleanup
  }
});

function makeAdminAuth(role) {
  const store = adminStoreMod.readAdminStore();
  let user = store.users.find((u) => u.roleSlug === role && u.isActive);
  if (!user) {
    const userId = `usr-ux-${role}`;
    user = {
      userId,
      username: `ux_${role}`,
      internalEmailAlias: `ux_${role}@internal.bongoconsign.local`,
      displayNameBn: `UX ${role}`,
      displayNameEn: `UX ${role}`,
      roleSlug: role,
      vendorId: role === 'vendor' ? '00000000-0000-4000-8000-000000000901' : null,
      passwordHash: cryptoMod.hashPassword('StrongAdminPass#2026'),
      mustChangePassword: false,
      totpEnrolled: true,
      require2fa: false,
      totpSecretEncrypted: cryptoMod.encryptSecretAtRest(
        cryptoMod.deriveSeededUserTotpSecret(userId),
      ),
      lastUsedTotpStep: null,
      backupCodeHashes: [],
      maxDiscountBp: role === 'super_admin' ? 5000 : 1000,
      maskCustomerPiiForVendor: role === 'vendor',
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntilIso: null,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };
    store.users.push(user);
    adminStoreMod.writeAdminStore(store);
  }
  const created = cryptoMod.createAdminSession({
    userId: user.userId,
    username: user.username,
    roleSlug: user.roleSlug,
  });
  return {
    cookie: `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${created.token}`,
    csrfToken: created.csrfToken,
  };
}

function extractCustomerCookie(res) {
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0] ?? '';
}

async function postJson(handler, url, body, auth) {
  const headers = {
    'content-type': 'application/json',
    origin: 'https://panchabindu.example',
    host: 'panchabindu.example',
  };
  if (typeof auth === 'string' && auth) {
    headers.cookie = auth;
  } else if (auth && typeof auth === 'object') {
    if (auth.cookie) headers.cookie = auth.cookie;
    if (auth.csrfToken) headers['x-csrf-token'] = auth.csrfToken;
  }
  return handler(
    new httpMod.ApiRequest(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
}

test('Default vs Extra address rules, editability, zero double-count, and Page 1 vs Page 2 print matching', async () => {
  const erpState = erpStoreMod.readErpState();
  const product = erpState.products.find((p) => p.status === 'active' && p.variants.length > 0);
  assert.ok(product, 'Expected at least one active product');
  product.variants[0].stockOnHand = 50;
  product.variants[0].stockAvailable = 50;
  erpStoreMod.writeErpState(erpState);
  const variant = product.variants[0];

  // 1. Register customer with main account identity
  const regRes = await postJson(accountRoute.POST, 'https://panchabindu.example/api/account/orders', {
    action: 'register',
    fullName: 'সাবিহা মুনতাহা',
    phone: '01755112233',
    email: 'sabiha.ux@example.com',
    password: 'StrongPassword#1',
  });
  assert.equal(regRes.status, 200, await regRes.clone().text());
  const customerCookie = extractCustomerCookie(regRes);
  assert.ok(customerCookie, 'Expected signed customer cookie');
  const regData = await regRes.json();
  const customerPublicId = regData.customerPublicId;
  assert.match(customerPublicId, /^USER-\d+$/);

  // 2. Save default delivery profile -> creates 1 canonical default entry (no double-counting)
  const profRes = await postJson(
    accountRoute.POST,
    'https://panchabindu.example/api/account/orders',
    {
      action: 'update_delivery_profile',
      customerName: 'সাবিহা মুনতাহা',
      districtId: 47,
      upazilaId: 365,
      streetAddress: 'বাসা ১৪, রোড ৬, ধানমন্ডি',
      landmark: 'ল্যাবএইডের পাশে',
    },
    customerCookie,
  );
  assert.equal(profRes.status, 200, await profRes.clone().text());
  const profJson = await profRes.json();
  assert.equal(profJson.savedAddresses.length, 1);
  assert.equal(profJson.savedAddresses[0].isDefault, true);
  assert.equal(profJson.savedAddresses[0].recipientName, undefined);
  assert.equal(profJson.savedAddresses[0].deliveryPhone, undefined);

  // 3. Add an Extra address with a custom gift recipient Name & Phone
  const addExtraRes = await postJson(
    accountRoute.POST,
    'https://panchabindu.example/api/account/orders',
    {
      action: 'upsert_address',
      addressType: 'other',
      label: 'মায়ের বাসা',
      recipientName: 'রাহেলা বেগম',
      deliveryPhone: '01844556677',
      districtId: 47,
      upazilaId: 365,
      streetAddress: 'বাসা ৯, রোড ২, উত্তরা সেক্টর ৭',
      landmark: 'পার্কের সামনে',
      isDefault: false,
    },
    customerCookie,
  );
  assert.equal(addExtraRes.status, 200, await addExtraRes.clone().text());
  const afterExtra = await addExtraRes.json();
  assert.equal(afterExtra.savedAddresses.length, 2);
  const extraAddr = afterExtra.savedAddresses.find((a) => !a.isDefault);
  assert.ok(extraAddr);
  assert.equal(extraAddr.recipientName, 'রাহেলা বেগম');
  assert.equal(extraAddr.deliveryPhone, '01844556677');

  // 4. Place an order to the Extra address -> verify main profile name is NOT hijacked!
  const ordRes = await postJson(
    checkoutRoute.POST,
    'https://panchabindu.example/api/orders',
    {
      idempotencyKey: crypto.randomUUID(),
      customerName: 'রাহেলা বেগম',
      customerPhone: '01844556677',
      districtId: 47,
      upazilaId: 365,
      streetAddress: 'বাসা ৯, রোড ২, উত্তরা সেক্টর ৭',
      landmark: 'পার্কের সামনে',
      deliveryMethod: 'courier',
      paymentMethod: 'cod',
      items: [{ productId: product.productId, variantId: variant.variantId, quantity: 1 }],
    },
    customerCookie,
  );
  assert.equal(ordRes.status, 200, await ordRes.clone().text());
  const ordJson = await ordRes.json();
  const orderNo = ordJson.order.orderNo;

  // Verify GET /api/account/orders still reports main profile name & phone (never hijacked)
  const accGet = await accountRoute.GET(
    new httpMod.ApiRequest('https://panchabindu.example/api/account/orders', {
      headers: { cookie: customerCookie },
    }),
  );
  const accData = await accGet.json();
  assert.equal(accData.fullName, 'সাবিহা মুনতাহা');
  assert.equal(accData.deliveryProfile.customerName, 'সাবিহা মুনতাহা');
  assert.equal(accData.deliveryProfile.customerPhone, '01755112233');
  assert.equal(accData.savedAddresses.length, 2);

  // 5. Order Print Slip Matching:
  //    Page 1 (Customer/Courier) shows Delivery Recipient ('রাহেলা বেগম' / '01844556677')
  //    Page 2 (Admin Internal Copy) shows ALL Delivery details PLUS permanent Customer ID, Account Holder Name & Primary Phone!
  const superAdminCtx = {
    userId: 'usr-ux-super_admin',
    username: 'ux_super_admin',
    roleSlug: 'super_admin',
    vendorId: null,
    mustChangePassword: false,
    totpEnrolled: true,
    require2fa: false,
    maxDiscountBp: 5000,
    maskCustomerPiiForVendor: false,
  };
  const slipBundleRes = phase4bMod.generateOrderPrintSlips(superAdminCtx, { orderNos: [orderNo] });
  assert.equal(slipBundleRes.success, true, slipBundleRes.errorBn);
  assert.equal(slipBundleRes.slips.length, 1);
  const slip = slipBundleRes.slips[0];
  assert.equal(slip.part1CourierSlip.customerName, 'রাহেলা বেগম');
  assert.equal(slip.part1CourierSlip.customerPhone, '01844556677');
  assert.equal(slip.part3InternalAccount.customerPublicId, customerPublicId);
  assert.equal(slip.part3InternalAccount.accountHolderName, 'সাবিহা মুনতাহা');
  assert.equal(slip.part3InternalAccount.accountHolderPhone, '01755112233');

  const page2 = mapperMod.mapSlipToPage2Input(slip.part3InternalAccount, {
    roleSlug: 'super_admin',
    checklistItemsBn: slip.part3InternalAccount?.checklistItemsBn ?? [],
  });
  assert.equal(page2.customerPublicId, customerPublicId);
  assert.equal(page2.accountHolderName, 'সাবিহা মুনতাহা');
  assert.equal(page2.accountHolderPhone, '01755112233');
  assert.equal(page2.customerName, 'রাহেলা বেগম');
  assert.equal(page2.customerPhone, '01844556677');

  // 6. Admin Customer Address CRUD RBAC:
  //    Forbidden roles (vendor, packaging_manager, marketing_manager) -> 403
  for (const deniedRole of ['vendor', 'packaging_manager', 'marketing_manager']) {
    const deniedRes = await postJson(
      workspaceRoute.POST,
      'https://panchabindu.example/api/admin/workspace',
      {
        action: 'admin_upsert_customer_address',
        customerPublicId,
        address: {
          label: 'Blocked',
          addressType: 'office',
          districtId: 47,
          upazilaId: 365,
          streetAddress: 'Blocked Address Road 10',
          isDefault: false,
        },
        reasonBn: 'অননুমোদিত চেষ্টা',
      },
      makeAdminAuth(deniedRole),
    );
    assert.equal(deniedRes.status, 403, `Expected 403 for role ${deniedRole}`);
  }

  //    Allowed role (customer_support) -> 200, updates address book ONLY, never mutates past order!
  const supportRes = await postJson(
    workspaceRoute.POST,
    'https://panchabindu.example/api/admin/workspace',
    {
      action: 'admin_upsert_customer_address',
      customerPublicId,
      address: {
        id: extraAddr.id,
        label: 'মায়ের বাসা (আপডেটেড)',
        addressType: 'other',
        recipientName: 'রাহেলা বেগম (আপডেটেড)',
        deliveryPhone: '01844556688',
        districtId: 47,
        upazilaId: 365,
        streetAddress: 'বাসা ১০, রোড ২, উত্তরা সেক্টর ৭',
        landmark: 'মসজিদের পাশে',
        isDefault: false,
      },
      reasonBn: 'গ্রাহকের অনুরোধে অতিরিক্ত ঠিকানা সংশোধন',
    },
    makeAdminAuth('customer_support'),
  );
  assert.equal(supportRes.status, 200, await supportRes.clone().text());
  const supportJson = await supportRes.json();
  assert.equal(supportJson.success, true);
  assert.equal(supportJson.savedAddresses.length, 2);
  const updatedExtra = supportJson.savedAddresses.find((a) => a.id === extraAddr.id);
  assert.equal(updatedExtra.label, 'মায়ের বাসা (আপডেটেড)');
  assert.equal(updatedExtra.deliveryPhone, '01844556688');

  // Verify historical order snapshot was NOT mutated by admin address book edit
  const slipsAfter = phase4bMod.generateOrderPrintSlips(superAdminCtx, { orderNos: [orderNo] });
  assert.equal(slipsAfter.slips[0].part1CourierSlip.customerPhone, '01844556677');
  assert.equal(slipsAfter.slips[0].part1CourierSlip.streetAddress, 'বাসা ৯, রোড ২, উত্তরা সেক্টর ৭');
});

test('Social platform resolver keeps all 7 platforms distinct even with placeholder Facebook URLs, and ContactSocialLinks has no arrows', () => {
  const placeholderHref = 'https://www.facebook.com/panchabindu.placeholder';
  const links = [
    { id: 'soc-fb', labelEn: 'Facebook', labelBn: 'ফেসবুক', href: placeholderHref },
    { id: 'soc-ig', labelEn: 'Instagram', labelBn: 'ইনস্টাগ্রাম', href: placeholderHref },
    { id: 'soc-x', labelEn: 'X', labelBn: 'এক্স', href: placeholderHref },
    { id: 'soc-li', labelEn: 'LinkedIn', labelBn: 'লিংকডইন', href: placeholderHref },
    { id: 'soc-wa', labelEn: 'WhatsApp Channel', labelBn: 'হোয়াটসঅ্যাপ চ্যানেল', href: placeholderHref },
    { id: 'soc-tg', labelEn: 'Telegram', labelBn: 'টেলিগ্রাম', href: placeholderHref },
    { id: 'soc-th', labelEn: 'Threads', labelBn: 'থ্রেডস', href: placeholderHref },
  ];

  const resolved = links.map((l) => socialMod.resolveSocialPlatform(l));
  assert.deepEqual(resolved, [
    'facebook',
    'instagram',
    'x',
    'linkedin',
    'whatsapp-channel',
    'telegram',
    'threads',
  ]);

  const contactSocialSource = readFileSync(
    path.join(repoRoot, 'artifacts/panchabindu/src/components/storefront/contact-social-links.tsx'),
    'utf8',
  );
  assert.doesNotMatch(contactSocialSource, /ArrowUpRight/);
});

test('Cart store addItem does not auto-open cart drawer', () => {
  const cartStoreSource = readFileSync(
    path.join(repoRoot, 'artifacts/panchabindu/src/store/use-cart-store.ts'),
    'utf8',
  );
  assert.doesNotMatch(cartStoreSource, /isDrawerOpen:\s*true/);
});
