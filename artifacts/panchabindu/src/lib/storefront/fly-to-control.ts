/** Decorative feedback only: never changes cart/wishlist state or blocks interaction. */
export function prepareFlyToControl(source: HTMLElement, destination: 'cart' | 'wishlist', imageUrl: string): () => void {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const target = Array.from(document.querySelectorAll<HTMLElement>(`[data-fly-target="${destination}"]`))
    .find((element) => { const rect = element.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight && getComputedStyle(element).visibility !== 'hidden'; });
  if (!target || typeof source.animate !== 'function') return () => {};
  const start = source.getBoundingClientRect();
  const end = target.getBoundingClientRect();
  return () => {
    const token = document.createElement('div');
    token.className = 'store-flying-item';
    token.setAttribute('aria-hidden', 'true');
    const image = document.createElement('img');
    image.src = imageUrl;
    image.alt = '';
    token.append(image);
    const x = start.left + start.width / 2 - 25;
    const y = start.top + start.height / 2 - 25;
    token.style.left = `${x}px`; token.style.top = `${y}px`;
    document.body.appendChild(token);
    const dx = end.left + end.width / 2 - x - 25;
    const dy = end.top + end.height / 2 - y - 25;
    try {
      const animation = token.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: 0 },
        { transform: `translate(${dx * 0.52}px, ${dy * 0.52 - 55}px) scale(.75)`, opacity: 1, offset: .55 },
        { transform: `translate(${dx}px, ${dy}px) scale(.18)`, opacity: .15, offset: 1 },
      ], { duration: 650, easing: 'cubic-bezier(.25,.75,.25,1)' });
      animation.onfinish = () => token.remove();
      animation.oncancel = () => token.remove();
    } catch { token.remove(); }
  };
}
