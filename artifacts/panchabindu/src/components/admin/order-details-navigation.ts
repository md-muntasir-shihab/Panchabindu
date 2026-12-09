/** Move to a section within the order sheet without changing the URL or order data. */
export function focusOrderDetailsSection(section: HTMLElement | null): void {
  if (!section) return;
  section.scrollIntoView({ block: 'start', behavior: 'auto' });
  section.focus({ preventScroll: true });
}
