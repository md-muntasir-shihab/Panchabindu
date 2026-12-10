/**
 * Resolve the legacy development auth-bypass flag without ever enabling it by
 * omission or by a truthy-looking value such as "true".
 *
 * Only the disposable preview may opt in, and never on the shared port 3000.
 * Other launchers pass allowExplicitOptIn=false and therefore stay strict-auth.
 */
export function resolveAuthBypassPolicy({ requestedValue, port, allowExplicitOptIn }) {
  const explicitlyRequested = requestedValue === '1';
  const sharedPreviewPort = Number(port) === 3000;
  const enabled = explicitlyRequested && allowExplicitOptIn && !sharedPreviewPort;

  return {
    value: enabled ? '1' : '0',
    blockedReason: explicitlyRequested && !enabled
      ? sharedPreviewPort
        ? 'shared-preview-port'
        : 'launcher-does-not-allow-bypass'
      : null,
  };
}