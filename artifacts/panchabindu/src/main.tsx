// Keep this first: zod reads its JIT setting while a schema is being constructed, and
// the modules imported below build theirs at load time — configuring later is a no-op.
import '@/lib/zod-runtime-config';
// Capture the one-shot browser event before any lazily loaded storefront mounts.
import '@/lib/pwa/install';
import { createRoot } from 'react-dom/client';
import { injectSpeedInsights } from '@vercel/speed-insights';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { initClientObservability } from '@/lib/observability/sentry';
import { installLifecycle } from '@/lib/analytics/tracker';

import './index.css';

// Fire-and-forget: loads the SDK chunk only when VITE_SENTRY_DSN is configured at build time.
void initClientObservability();

// First-party analytics lifecycle (idle/visibility/beacon/error hooks). Consent-gated
// internally; registering listeners is passive and sends nothing by itself.
installLifecycle();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

// Vercel Speed Insights: tracks Core Web Vitals and performance metrics.
injectSpeedInsights();

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
