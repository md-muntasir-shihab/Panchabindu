'use client';

import * as React from 'react';

export type FocusScope =
  | 'order'
  | 'product'
  | 'variant'
  | 'vendor'
  | 'payout'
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

function findTargetElement(attrValue: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(attrValue)
      : attrValue.replace(/(["\\])/g, '\\$1');
  const direct = document.querySelector<HTMLElement>(`[data-focus-target="${escaped}"]`);
  if (direct) return direct;
  const nodes = document.querySelectorAll<HTMLElement>('[data-focus-target]');
  for (const node of nodes) {
    if (node.dataset.focusTarget === attrValue) return node;
  }
  return null;
}

/**
 * Watches a transient FocusHighlight token and, once the matching
 * `[data-focus-target="scope:id"]` element mounts in the DOM, smoothly scrolls
 * it to center and applies `.admin-entity-highlight` for ~1.8 seconds.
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
  const durationMs = options?.durationMs ?? 1850;
  const maxWaitMs = options?.maxWaitMs ?? 2400;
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
    let cancelled = false;

    const triggerHighlight = (el: HTMLElement) => {
      activeEl = el;
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      el.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });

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

    // Slight initial defer lets React commit tab switches and drawer mounts first.
    pollTimer = window.setTimeout(attempt, 40);

    return () => {
      cancelled = true;
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
      if (clearTimer !== undefined) window.clearTimeout(clearTimer);
      activeEl?.classList.remove('admin-entity-highlight');
    };
  }, [focus?.nonce, focus?.scope, focus?.id, durationMs, maxWaitMs, scopesKey]);
}
