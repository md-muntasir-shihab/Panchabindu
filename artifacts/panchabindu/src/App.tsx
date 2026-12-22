import { Suspense, useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Route, Switch, Redirect, useLocation, useSearch, Router as WouterRouter } from 'wouter';
import { ErrorBoundary } from '@/components/error-boundary';
import { lazyWithRetry } from '@/lib/lazy-with-retry';
import { HomepageClient } from '@/components/storefront/homepage-client';
const NotFound = lazyWithRetry(() => import('@/pages/not-found'));
const LegalPage = lazyWithRetry(() => import('@/pages/legal-page'));
const ResetPasswordPage = lazyWithRetry(() => import('@/pages/reset-password'));
const AccountClient = lazyWithRetry(() =>
  import('@/components/storefront/account-client').then((m) => ({ default: m.AccountClient })),
);
const CategoryDetailClient = lazyWithRetry(() =>
  import('@/components/storefront/category-detail-client').then((m) => ({ default: m.CategoryDetailClient })),
);
const CheckoutClient = lazyWithRetry(() =>
  import('@/components/storefront/checkout-client').then((m) => ({ default: m.CheckoutClient })),
);
const ContactClient = lazyWithRetry(() =>
  import('@/components/storefront/contact-client').then((m) => ({ default: m.ContactClient })),
);
const ShopCatalogClient = lazyWithRetry(() =>
  import('@/components/storefront/shop-catalog-client').then((m) => ({ default: m.ShopCatalogClient })),
);
const OrderTrackingClient = lazyWithRetry(() =>
  import('@/components/storefront/order-tracking-client').then((m) => ({ default: m.OrderTrackingClient })),
);
const ProductDetailClient = lazyWithRetry(() =>
  import('@/components/storefront/product-detail-client').then((m) => ({ default: m.ProductDetailClient })),
);
const AdminErpClient = lazyWithRetry(() =>
  import('@/components/admin/admin-erp-client').then((m) => ({ default: m.AdminErpClient })),
);
const VendorClient = lazyWithRetry(() =>
  import('@/components/vendor/vendor-client').then((m) => ({ default: m.VendorClient })),
);
import LoadingPage from '@/pages/loading';
import ErrorPage from '@/pages/error-page';
import { PageDataRefreshContext } from '@/lib/page-data/context';
import { applyMetadata, type PageMetadata } from '@/lib/page-data/head';
import { ConsentBanner } from '@/lib/analytics/consent-banner';
import { configureExternalAnalytics, trackApiFailure, trackPageView } from '@/lib/analytics/tracker';
import { captureRecoveryParamsFromLocation, hasRecoveryCallback } from '@/lib/recovery-url-state';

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
      return (
        <Suspense fallback={<LoadingPage />}>
          <AccountClient {...(p as ComponentProps<typeof AccountClient>)} />
        </Suspense>
      );
    case 'admin':
      return (
        <Suspense fallback={<LoadingPage />}>
          <AdminErpClient {...(p as ComponentProps<typeof AdminErpClient>)} />
        </Suspense>
      );
    case 'checkout':
      return (
        <Suspense fallback={<LoadingPage />}>
          <CheckoutClient {...(p as ComponentProps<typeof CheckoutClient>)} />
        </Suspense>
      );
    case 'about':
    case 'contact':
      return (
        <Suspense fallback={<LoadingPage />}>
          <ContactClient {...(p as ComponentProps<typeof ContactClient>)} />
        </Suspense>
      );
    case 'reset-password':
      return (
        <Suspense fallback={<LoadingPage />}>
          <ResetPasswordPage />
        </Suspense>
      );
    case 'search':
    case 'shop':
      return (
        <Suspense fallback={<LoadingPage />}>
          <ShopCatalogClient {...(p as ComponentProps<typeof ShopCatalogClient>)} />
        </Suspense>
      );
    case 'vendor':
      return (
        <Suspense fallback={<LoadingPage />}>
          <VendorClient brand={p?.brand} />
        </Suspense>
      );
    case 'category':
      return (
        <Suspense fallback={<LoadingPage />}>
          <CategoryDetailClient {...(p as ComponentProps<typeof CategoryDetailClient>)} />
        </Suspense>
      );
    case 'legal':
      return (
        <Suspense fallback={<LoadingPage />}>
          <LegalPage {...(p as ComponentProps<typeof LegalPage>)} />
        </Suspense>
      );
    case 'tracking':
      return (
        <Suspense fallback={<LoadingPage />}>
          <OrderTrackingClient {...(p as ComponentProps<typeof OrderTrackingClient>)} />
        </Suspense>
      );
    case 'product':
      return (
        <Suspense fallback={<LoadingPage />}>
          {data.jsonLd ? (
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{ __html: JSON.stringify(data.jsonLd).replace(/</g, '\\u003c') }}
            />
          ) : null}
          <ProductDetailClient {...(p as ComponentProps<typeof ProductDetailClient>)} />
        </Suspense>
      );
    default:
      return (
        <Suspense fallback={<LoadingPage />}>
          <NotFound />
        </Suspense>
      );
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

function RecoveryRedirectGuard() {
  const [location, setLocation] = useLocation();
  useEffect(() => {
    captureRecoveryParamsFromLocation();
    if (location !== '/reset-password' && hasRecoveryCallback()) {
      setLocation('/reset-password', { replace: true });
    }
  }, [location, setLocation]);
  return null;
}

function Router() {
  const [location] = useLocation();
  if (typeof window !== 'undefined' && location !== '/reset-password' && hasRecoveryCallback()) {
    return <Redirect to="/reset-password" replace />;
  }
  return (
    <RoutedErrorBoundary>
      <RecoveryRedirectGuard />
      <ScrollToTop />
      <Switch>
        <Route path="/" component={KeyedPage} />
        <Route path="/account" component={KeyedPage} />
        <Route path="/admin" component={KeyedPage} />
        <Route path="/categories"><Redirect to="/shop" /></Route>
        <Route path="/checkout" component={KeyedPage} />
        <Route path="/about" component={KeyedPage} />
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
        <Route>
          <Suspense fallback={<LoadingPage />}>
            <NotFound />
          </Suspense>
        </Route>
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
