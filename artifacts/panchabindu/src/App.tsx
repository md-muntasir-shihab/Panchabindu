import { Suspense, useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Route, Switch, Redirect, useLocation, useSearch, Router as WouterRouter } from 'wouter';
import { ErrorBoundary } from '@/components/error-boundary';
import { lazyWithRetry } from '@/lib/lazy-with-retry';
import NotFound from '@/pages/not-found';
import LoadingPage from '@/pages/loading';
import ErrorPage from '@/pages/error-page';
import LegalPage from '@/pages/legal-page';
import ResetPasswordPage from '@/pages/reset-password';
import { HomepageClient } from '@/components/storefront/homepage-client';
import { AccountClient } from '@/components/storefront/account-client';
import { CategoryDetailClient } from '@/components/storefront/category-detail-client';
import { CheckoutClient } from '@/components/storefront/checkout-client';
import { ContactClient } from '@/components/storefront/contact-client';
import { ShopCatalogClient } from '@/components/storefront/shop-catalog-client';
import { OrderTrackingClient } from '@/components/storefront/order-tracking-client';
import { ProductDetailClient } from '@/components/storefront/product-detail-client';
const AdminErpClient = lazyWithRetry(() =>
  import('@/components/admin/admin-erp-client').then((m) => ({ default: m.AdminErpClient }))
);
const VendorClient = lazyWithRetry(() =>
  import('@/components/vendor/vendor-client').then((m) => ({ default: m.VendorClient }))
);
import { PageDataRefreshContext } from '@/lib/page-data/context';
import { applyMetadata, type PageMetadata } from '@/lib/page-data/head';
import { ConsentBanner } from '@/lib/analytics/consent-banner';
import { configureExternalAnalytics, trackApiFailure, trackPageView } from '@/lib/analytics/tracker';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 0 } },
});

interface PageDataPayload {
  page: string;
  props: Record<string, unknown>;
  metadata?: PageMetadata;
  jsonLd?: unknown;
}

async function fetchPageData(path: string, search: string): Promise<PageDataPayload> {
  const sp = new URLSearchParams(search);
  const qs = new URLSearchParams({ pagePath: path });
  const q = sp.get('q');
  const category = sp.get('category');
  if (q !== null) qs.set('q', q);
  if (category !== null) qs.set('category', category);
  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetch(`/api/page-data?${qs.toString()}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    if (!(err instanceof DOMException && err.name === 'AbortError')) {
      const msg = err instanceof Error ? err.message : 'Network request failed';
      trackApiFailure('/api/page-data', 0, Date.now() - startedAt, msg);
    }
    throw err;
  }
  if (response.status >= 500) {
    trackApiFailure('/api/page-data', response.status, Date.now() - startedAt, `HTTP ${response.status} /api/page-data`);
  }
  let body: { success?: boolean; data?: PageDataPayload } | null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (body?.success && body.data) return body.data;
  throw new Error(`PAGE_DATA_FAILED_${response.status}`);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function renderPage(data: PageDataPayload): ReactNode {
  const p = data.props as any;
  switch (data.page) {
    case 'home':
      return <HomepageClient {...(p as ComponentProps<typeof HomepageClient>)} />;
    case 'account':
      return <AccountClient {...(p as ComponentProps<typeof AccountClient>)} />;
    case 'admin':
      return (
        <Suspense fallback={<LoadingPage />}>
          <AdminErpClient {...(p as ComponentProps<typeof AdminErpClient>)} />
        </Suspense>
      );
    case 'checkout':
      return <CheckoutClient {...(p as ComponentProps<typeof CheckoutClient>)} />;
    case 'contact':
      return <ContactClient {...(p as ComponentProps<typeof ContactClient>)} />;
    case 'search':
    case 'reset-password':
      return <ResetPasswordPage />;
    case 'shop':
      return <ShopCatalogClient {...(p as ComponentProps<typeof ShopCatalogClient>)} />;
    case 'vendor':
      return (
        <Suspense fallback={<LoadingPage />}>
          <VendorClient />
        </Suspense>
      );
    case 'category':
      return <CategoryDetailClient {...(p as ComponentProps<typeof CategoryDetailClient>)} />;
    case 'legal':
      return <LegalPage {...(p as ComponentProps<typeof LegalPage>)} />;
    case 'tracking':
      return <OrderTrackingClient {...(p as ComponentProps<typeof OrderTrackingClient>)} />;
    case 'product':
      return (
        <>
          {data.jsonLd ? (
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{ __html: JSON.stringify(data.jsonLd).replace(/</g, '\\u003c') }}
            />
          ) : null}
          <ProductDetailClient {...(p as ComponentProps<typeof ProductDetailClient>)} />
        </>
      );
    default:
      return <NotFound />;
  }
}

function PageDataRoute() {
  const [location] = useLocation();
  const search = useSearch();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['page-data', location, search],
    gcTime: location.startsWith('/order-tracking') ? 0 : 5 * 60_000,
    queryFn: () => fetchPageData(location, search),
    placeholderData: (prev, prevQuery) =>
      prevQuery && prevQuery.queryKey[1] === location ? prev : undefined,
  });

  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  useEffect(() => {
    if (!data) return;
    applyMetadata(data.metadata);
    const siteSettings = data.props?.siteSettings as
      | { storefront?: { metaPixelId?: string; ga4MeasurementId?: string } }
      | undefined;
    if (siteSettings?.storefront) {
      configureExternalAnalytics({
        metaPixelId: siteSettings.storefront.metaPixelId,
        ga4MeasurementId: siteSettings.storefront.ga4MeasurementId,
      });
    }
  }, [data]);

  // First-party page view: consent-gated and staff-excluded inside the tracker.
  useEffect(() => {
    trackPageView(location);
  }, [location]);

  if (isPending) return <LoadingPage />;
  if (isError || !data) return <ErrorPage reset={() => void refetchRef.current()} />;

  return (
    <PageDataRefreshContext.Provider value={() => void refetchRef.current()}>
      {renderPage(data)}
    </PageDataRefreshContext.Provider>
  );
}

function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);
  return null;
}

function KeyedPage() {
  const [location] = useLocation();
  return <PageDataRoute key={location} />;
}

function Router() {
  return (
    <RoutedErrorBoundary>
      <ScrollToTop />
      <Switch>
        <Route path="/" component={KeyedPage} />
        <Route path="/account" component={KeyedPage} />
        <Route path="/admin" component={KeyedPage} />
        <Route path="/categories"><Redirect to="/shop" /></Route>
        <Route path="/checkout" component={KeyedPage} />
        <Route path="/contact" component={KeyedPage} />
        <Route path="/search" component={KeyedPage} />
        <Route path="/reset-password" component={KeyedPage} />
        <Route path="/shop" component={KeyedPage} />
        <Route path="/vendor" component={KeyedPage} />
        <Route path="/category/:slug" component={KeyedPage} />
        <Route path="/legal/:slug" component={KeyedPage} />
        <Route path="/order-tracking" component={KeyedPage} />
        <Route path="/order-tracking/:orderNo" component={KeyedPage} />
        <Route path="/product/:slug" component={KeyedPage} />
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <Router />
      </WouterRouter>
      {/* First-party analytics only (consent-gated tracker). The former third-party
          @vercel/analytics beacon was removed: it fired before consent and contradicted
          the "no external analytics" rule. See docs/lean/tracking-plan.md. */}
      {/* First-party consent banner; renders only when no choice exists yet. */}
      <ConsentBanner />
    </QueryClientProvider>
  );
}

export default App;
