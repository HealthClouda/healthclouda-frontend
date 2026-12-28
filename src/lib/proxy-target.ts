import { API_BASE_URL } from '@/lib/config';

/**
 * The backend URL for a proxied path, or null if the path would not stay
 * under the configured API base (same origin, same path prefix). Proxy hardening:
 * the check holds whatever shape the base URL has.
 */
export function backendUrl(path: string): string | null {
  if (!path.startsWith('/')) return null;
  try {
    const base = new URL(API_BASE_URL);
    const url = new URL(`${API_BASE_URL}${path}`);
    if (url.origin !== base.origin) return null;
    if (!url.pathname.startsWith(base.pathname.replace(/\/$/, ''))) return null;
    return url.toString();
  } catch {
    return null;
  }
}
