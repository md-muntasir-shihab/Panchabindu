/**
 * Keeps a stored selection valid when its option list arrives (or changes) later.
 *
 * The Messaging Hub mounts before the workspace snapshot has orders and templates, so
 * `selectedOrderNo` / `selectedEventKey` could stay '' (or point at an event key that no
 * longer exists) while the <select> visibly showed the first option — the Generate button
 * stayed disabled, and a preview could be rendered for a different event than the one on
 * screen.
 */
export function resolveSelectedOption<T extends string>(
  current: T | '',
  options: readonly T[]
): T | '' {
  if (current && options.includes(current)) return current;
  return options[0] ?? '';
}
