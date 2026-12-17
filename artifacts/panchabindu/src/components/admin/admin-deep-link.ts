'use client';

import * as React from 'react';

export type FocusScope =
  | 'order'
  | 'product'
  | 'variant'
  | 'vendor'
  | 'payout'
  | 'reversal'
  | 'lot'
  | 'proposal'
  | 'kyc'
  | 'vendor_request'
  | 'inquiry'
  | 'support_ticket'
  | 'courier_claim'
  | 'email_log'
  | 'section';

export interface FocusHighlight {
  scope: FocusScope;
  id: string;
  nonce: number;
}

export function focusTargetAttr(scope: FocusScope, id: string): string {
  return `${scope}:${id}`;
}

function isElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (el.getClientRects().length === 0) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

function findTargetElement(attrValue: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(attrValue)
      : attrValue.replace(/(["\\])/g, '\\$1');
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-focus-target="${escaped}"]`)
  );
  for (const el of candidates) {
    if (isElementVisible(el)) return el;
  }
  const allNodes = document.querySelectorAll<HTMLElement>('[data-focus-target]');
  for (const node of allNodes) {
    if (node.dataset.focusTarget === attrValue && isElementVisible(node)) {
      return node;
    }
  }
  return null;
}

/**
 * Watches a transient FocusHighlight token and, once the matching visible
 * `[data-focus-target="scope:id"]` element mounts in the DOM, smoothly scrolls
 * it into view and applies `.admin-entity-highlight` for ~2 seconds.
 */
export function useEntityHighlight(
  focus: FocusHighlight | null | undefined,
  options?: {
    scopes?: ReadonlyArray<FocusScope>;
    durationMs?: number;
    maxWaitMs?: number;
    onSettled?: () => void;
  }
) {
  const durationMs = options?.durationMs ?? 2000;
  const maxWaitMs = options?.maxWaitMs ?? 4500;
  const onSettledRef = React.useRef(options?.onSettled);
  onSettledRef.current = options?.onSettled;
  const scopesKey = options?.scopes ? options.scopes.join(',') : '';

  React.useEffect(() => {
    if (!focus || !focus.id) return;
    if (scopesKey) {
      const allowed = scopesKey.split(',');
      if (!allowed.includes(focus.scope)) return;
    }

    const attrValue = focusTargetAttr(focus.scope, focus.id);
    const startedAt = Date.now();
    let activeEl: HTMLElement | null = null;
    let clearTimer: number | undefined;
    let pollTimer: number | undefined;
    let settleScrollTimer: number | undefined;
    let cancelled = false;

    const triggerHighlight = (el: HTMLElement) => {
      activeEl = el;
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const scrollBehavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

      el.scrollIntoView({
        behavior: scrollBehavior,
        block: 'center',
        inline: 'nearest',
      });

      // Re-verify scroll position once any closing drawer releases body scroll lock.
      settleScrollTimer = window.setTimeout(() => {
        if (cancelled || !el.isConnected || !isElementVisible(el)) return;
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight || 800;
        if (rect.top < 64 || rect.bottom > vh - 32) {
          el.scrollIntoView({
            behavior: scrollBehavior,
            block: 'center',
            inline: 'nearest',
          });
        }
      }, 240);

      // Restart animation cleanly if the same target is highlighted twice
      el.classList.remove('admin-entity-highlight');
      void el.offsetWidth;
      el.classList.add('admin-entity-highlight');

      clearTimer = window.setTimeout(() => {
        el.classList.remove('admin-entity-highlight');
        if (!cancelled) onSettledRef.current?.();
      }, durationMs);
    };

    const attempt = () => {
      if (cancelled) return;
      const el = findTargetElement(attrValue);
      if (el) {
        triggerHighlight(el);
        return;
      }
      if (Date.now() - startedAt < maxWaitMs) {
        pollTimer = window.setTimeout(attempt, 90);
      }
    };

    // Wait briefly so closing drawers (Vaul scroll lock) and tab transitions settle first.
    pollTimer = window.setTimeout(attempt, 160);

    return () => {
      cancelled = true;
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
      if (settleScrollTimer !== undefined) window.clearTimeout(settleScrollTimer);
      if (clearTimer !== undefined) window.clearTimeout(clearTimer);
      activeEl?.classList.remove('admin-entity-highlight');
    };
  }, [focus?.nonce, focus?.scope, focus?.id, durationMs, maxWaitMs, scopesKey]);
}
