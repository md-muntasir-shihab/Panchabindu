import { backendRoute } from '@/src/lib/db/backend-route';
// app/api/storefront/route.ts
// Public Storefront Catalog, Config & Delivery Quote API (Section 21.1 & docs/api/api-contract.md)
// Enforces:
//   - Standard response envelope { success, data, request_id }
//   - Strict zero-leak StorefrontProductDTO (never exposes vendorId, supplierCostPoisha, supplierProfitPoisha, or platformMarginPoisha)
//   - Integer Poisha string (price_paisa) + numeric Poisha + currency: "BDT"

import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import {
  getPublicProductBySlug,
  getPublicStorefrontData,
  sanitizeSiteSettingsForPublic,
} from '@/src/lib/db/repository';
import { cryptoRandomBase36 } from '@/src/lib/security/secure-id';
import {
  BD_DISTRICTS,
  getDistrictById,
  getDistrictDeliveryRates,
  getUpazilasByDistrict,
} from '@/src/lib/geo/bd-geocode';
import { calculateDeliveryCharge } from '@/src/lib/money';

function createRequestId(): string {
  return `req_${Date.now()}_${cryptoRandomBase36(6)}`;
}

function parseBoundedIntParam(
  raw: string | null,
  fallback: number,
  min: number,
  max: number
): number | null {
  if (raw === null || raw.trim() === '') return fallback;
  if (!/^-?\d+$/.test(raw.trim())) return null;
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

async function handleGET(req: NextRequest) {
  const requestId = createRequestId();
  const { searchParams } = new URL(req.url);
  const slug = searchParams.get('slug');
  const categorySlug = searchParams.get('category');
  const quoteDistrictId = searchParams.get('districtId');
  const quoteWeightGrams = parseBoundedIntParam(
    searchParams.get('weightGrams'),
    500,
    1,
    1_000_000
  );
  const quoteSubtotalPoisha = parseBoundedIntParam(
    searchParams.get('subtotalPoisha'),
    0,
    0,
    1_000_000_000
  );
  const quoteMethod =
    searchParams.get('deliveryMethod') === 'post_office'
      ? 'post_office'
      : 'courier';

  if ((slug && slug.length > 200) || (categorySlug && categorySlug.length > 120)) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'INVALID_QUERY_PARAM',
          message: 'অনুরোধের প্যারামিটার সঠিক নয়।',
          field_errors: {},
        },
        request_id: requestId,
      },
      { status: 400 }
    );
  }

  // 1. Single Product Lookup by Slug
  if (slug) {
    const { siteSettings, categories, product, reviews, relatedProducts } =
      getPublicProductBySlug(slug);
    if (!product) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'PRODUCT_NOT_FOUND',
            message: 'পণ্যটি খুঁজে পাওয়া যায়নি।',
            field_errors: {},
          },
          request_id: requestId,
        },
        { status: 404 }
      );
    }

    const minVariantPrice = Math.min(
      ...product.variants.map((v) => v.salePricePoisha)
    );

    return NextResponse.json({
      success: true,
      data: {
        currency: 'BDT',
        product: {
          ...product,
          price_paisa: String(minVariantPrice),
          currency: 'BDT',
        },
        reviews,
        relatedProducts,
        categories,
        siteSettings: sanitizeSiteSettingsForPublic(siteSettings),
      },
      request_id: requestId,
    });
  }

  // 2. Delivery Quote Calculation (if districtId is queried)
  const { siteSettings, categories, products } = getPublicStorefrontData();

  if (quoteDistrictId !== null) {
    const distIdNum = parseBoundedIntParam(quoteDistrictId, -1, 1, 999);
    const district = distIdNum !== null ? getDistrictById(distIdNum) : undefined;
    if (!district) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'INVALID_DISTRICT',
            message: 'নির্বাচিত জেলা সঠিক নয়।',
            field_errors: { districtId: 'Invalid district ID' },
          },
          request_id: requestId,
        },
        { status: 400 }
      );
    }

    if (quoteWeightGrams === null || quoteSubtotalPoisha === null) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'INVALID_QUOTE_PARAMS',
            message: 'ওজন বা অর্ডার মূল্যের মান সঠিক নয়।',
            field_errors: {
              ...(quoteWeightGrams === null ? { weightGrams: 'Must be an integer between 1 and 1000000' } : {}),
              ...(quoteSubtotalPoisha === null ? { subtotalPoisha: 'Must be an integer between 0 and 1000000000' } : {}),
            },
          },
          request_id: requestId,
        },
        { status: 400 }
      );
    }

    const rates = getDistrictDeliveryRates(
      district.id,
      siteSettings.bdPostDefaultPerKgPoisha
    );
    const quote = calculateDeliveryCharge({
      method: quoteMethod,
      totalWeightGrams: Math.max(100, quoteWeightGrams),
      orderSubtotalPoisha: quoteSubtotalPoisha,
      freeDeliveryThresholdPoisha: siteSettings.freeDeliveryThresholdPoisha,
      isGlobalFreeDelivery: siteSettings.globalFreeDelivery,
      isAllItemsFreeDelivery: false,
      courierBaseRate1KgPoisha: rates.base1KgPoisha,
      courierExtraPerKgPoisha: rates.extraPerKgPoisha,
      bdPostPerKgPoisha: rates.bdPostPerKgPoisha,
    });

    return NextResponse.json({
      success: true,
      data: {
        currency: 'BDT',
        district,
        upazilas: getUpazilasByDistrict(district.id),
        deliveryQuote: {
          ...quote,
          final_charge_paisa: String(quote.finalChargePoisha),
        },
      },
      request_id: requestId,
    });
  }

  // 3. Full Storefront Config, Categories & Zero-Leak Catalog
  let filteredProducts = products;
  if (categorySlug) {
    const targetCategory = categories.find(
      (c) => c.slug === categorySlug || c.id === categorySlug
    );
    if (targetCategory) {
      filteredProducts = products.filter(
        (p) => p.categoryId === targetCategory.id
      );
    }
  }

  const enrichedProducts = filteredProducts.map((p) => {
    const minPrice =
      p.variants.length > 0
        ? Math.min(...p.variants.map((v) => v.salePricePoisha))
        : 0;
    return {
      ...p,
      price_paisa: String(minPrice),
      currency: 'BDT',
    };
  });

  return NextResponse.json({
    success: true,
    data: {
      currency: 'BDT',
      siteSettings: sanitizeSiteSettingsForPublic(siteSettings),
      categories,
      products: enrichedProducts,
      districtsCount: BD_DISTRICTS.length,
    },
    request_id: requestId,
  });
}

export const GET = backendRoute(handleGET);
