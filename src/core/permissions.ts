export function hostPatternForUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}/*`;
  } catch {
    return null;
  }
}

/**
 * Must be called synchronously from a user gesture: waiting on an earlier
 * await (for example chrome.permissions.contains) can lose the gesture and
 * cause Chrome to reject the request.
 */
export async function ensureHostPermission(url: string): Promise<boolean> {
  const origin = hostPatternForUrl(url);
  if (!origin) return false;
  const permissions = (globalThis as any).chrome?.permissions;
  if (typeof permissions?.request !== 'function') return false;
  try {
    return await permissions.request({ origins: [origin] });
  } catch {
    return false;
  }
}
