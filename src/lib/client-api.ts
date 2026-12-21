'use client';

/**
 * Client data layer — ALL browser-side API access goes through here.
 *
 * Responsibilities:
 *  - Route every request through the Next.js proxy (/api/data, /api/action).
 *  - On 401: refresh the session ONCE (single-flight — the backend rotates and
 *    blacklists refresh tokens, so concurrent refreshes log the user out),
 *    then retry the original request once. Only redirect to signin if the
 *    refresh itself fails.
 *  - Keep redirects org-aware (staff go back to /{slug}/signin, not /signin).
 *
 * This module is also the swap point for the offline-first data layer planned
 * for the staging phase (IndexedDB-first reads, outbox writes) — components
 * must never call fetch() directly.
 */

import { BACKGROUND_HEADER } from './config';
import { changePasswordPath, getOrgSlugFromPathname } from './router';
import { sessionExpiryCodeFrom, SESSION_EXPIRY_REASON, type SessionExpiryCode } from './session-expiry-code';

// ── Background requests (FLAG-073) ─────────────────────────────
/**
 * Marks a request the page makes on its own (live-update polling and the
 * silent refetch it triggers), not because a person did something. The
 * backend (FLAG-625) still refuses an expired session, but does NOT count a
 * marked request as activity: it never extends the 15-minute idle window or
 * keeps a doctor on duty. Without it, an unattended tab that polls would keep
 * itself signed in forever, which is exactly what `use-heartbeat.ts` forbids.
 * Our proxy routes forward it; the browser never talks to the backend.
 */
const BACKGROUND_HEADERS: Record<string, string> = { [BACKGROUND_HEADER]: '1' };

// ── Single-flight session refresh ──────────────────────────────
type RefreshResult = { ok: true } | { ok: false; code?: SessionExpiryCode };
let refreshInFlight: Promise<RefreshResult> | null = null;

/**
 * Single-flight refresh. Exported so the heartbeat (`use-heartbeat.ts`) can
 * reuse THIS promise rather than starting a second, competing refresh: the
 * backend rotates and blacklists refresh tokens, so two in-flight refreshes
 * race and one of them logs the user out.
 */
export function refreshSession(opts?: { background?: boolean }): Promise<RefreshResult> {
  // A refresh started by a background request is not activity either. If a
  // person's request joins it while it is in flight, that request is itself
  // activity when it is retried, so nothing is lost.
  refreshInFlight ??= fetch('/api/auth/refresh', {
    method: 'POST',
    ...(opts?.background ? { headers: BACKGROUND_HEADERS } : {}),
  })
    .then(async (r): Promise<RefreshResult> => {
      if (r.ok) return { ok: true };
      const body = await r.json().catch(() => null);
      return { ok: false, code: sessionExpiryCodeFrom(body) ?? undefined };
    })
    .catch((): RefreshResult => ({ ok: false }))
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

let endingSessionInFlight: Promise<void> | null = null;

export function redirectToSignin(): void {
  const slug = getOrgSlugFromPathname(window.location.pathname);
  window.location.href = slug ? `/${slug}/signin` : '/signin';
}

/**
 * Ends the session the same way logout does (clears the httpOnly cookies
 * server-side), then lands on the right signin page with a plain-language
 * reason — build 5 / FLAG-044. Never call this instead of a refresh attempt;
 * call it INSTEAD of attempting one, because the backend would just return
 * the same code again.
 */
export async function endSessionAndRedirect(code: SessionExpiryCode): Promise<void> {
  // N concurrent 401s carrying a code would otherwise fire N logouts and N
  // navigations. Single-flight, the same shape as `refreshSession` — callers
  // that arrive while one is running share it. Deliberately NOT a permanent
  // latch: after this resolves the page is navigating anyway, and a latch
  // would silently disable the next sign-out in any context that outlives a
  // navigation (a test file, or a client-side route change).
  endingSessionInFlight ??= (async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
    const slug = getOrgSlugFromPathname(window.location.pathname);
    const base = slug ? `/${slug}/signin` : '/signin';
    window.location.href = `${base}?reason=${SESSION_EXPIRY_REASON[code]}`;
  })().finally(() => {
    endingSessionInFlight = null;
  });
  return endingSessionInFlight;
}

// ── Core fetch with 401 → refresh → retry ──────────────────────
async function proxyFetch(input: string, init?: RequestInit, background = false): Promise<Response> {
  let res = await fetch(input, init);
  // FLAG-611: flagged `force_password_change` mid-session (an administrator
  // set a temporary password). Every call but change-password now 403s with
  // this code; send the user to the one page that clears it.
  if (res.status === 403) {
    const body = (await res.clone().json().catch(() => null)) as { code?: unknown } | null;
    if (body?.code === 'FORCE_PASSWORD_CHANGE') window.location.href = changePasswordPath();
    return res;
  }
  if (res.status !== 401) return res;

  // The proxy routes (`/api/data`, `/api/action`) forward the backend's body
  // through verbatim, so a session-expiry code is visible here already. Do
  // NOT attempt a refresh in that case — it would just replay the same
  // refusal (contract point 2); end the session and say why instead.
  let code = sessionExpiryCodeFrom(await res.clone().json().catch(() => null));
  if (code) {
    void endSessionAndRedirect(code);
    return res;
  }

  const refreshed = await refreshSession({ background });
  if (!refreshed.ok) {
    if (refreshed.code) {
      void endSessionAndRedirect(refreshed.code);
    } else {
      redirectToSignin();
    }
    return res;
  }
  res = await fetch(input, init);
  if (res.status === 401) {
    code = sessionExpiryCodeFrom(await res.clone().json().catch(() => null));
    if (code) {
      void endSessionAndRedirect(code);
    } else {
      redirectToSignin();
    }
  }
  return res;
}

export class ClientApiError extends Error {
  constructor(
    public status: number,
    public data: unknown,
    message: string,
  ) {
    super(message);
    this.name = 'ClientApiError';
  }
}

function errorMessage(status: number, data: unknown): string {
  if (status === 429) return 'Too many requests. Please try again shortly.';
  const obj = data as Record<string, unknown> | null;
  const msg = obj?.detail ?? obj?.error;
  return typeof msg === 'string' ? msg : `Request failed (HTTP ${status})`;
}

// ── Public API ─────────────────────────────────────────────────

/**
 * Authenticated GET of a backend path (e.g. ENDPOINTS.REC_CHECK_INS).
 * `background: true` only for requests no person asked for (see BACKGROUND_HEADER).
 */
export async function dataGet<T = unknown>(path: string, opts?: { background?: boolean }): Promise<T> {
  const background = !!opts?.background;
  const res = await proxyFetch(
    `/api/data?path=${encodeURIComponent(path)}`,
    background ? { headers: BACKGROUND_HEADERS } : undefined,
    background,
  );
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ClientApiError(res.status, data, errorMessage(res.status, data));
  return data as T;
}

/** Authenticated write (POST/PATCH/PUT/DELETE) to a backend path. */
export async function dataAction<T = unknown>(
  path: string,
  method = 'POST',
  body?: unknown,
): Promise<T> {
  const res = await proxyFetch('/api/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, path, data: body }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ClientApiError(res.status, data, errorMessage(res.status, data));
  return data as T;
}

/** Authenticated multipart POST (file upload). Do not set Content-Type: the browser adds the boundary. */
export async function dataUpload<T = unknown>(path: string, form: FormData): Promise<T> {
  const res = await proxyFetch(`/api/action?path=${encodeURIComponent(path)}`, { method: 'POST', body: form });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // The host's own refusals (413, 502...) are not JSON: say something readable.
    const message = data ? errorMessage(res.status, data)
      : res.status === 413 ? 'The file is too large to upload (4 MB maximum).'
      : 'The upload did not go through. Please try again.';
    throw new ClientApiError(res.status, data, message);
  }
  return data as T;
}

/** Authenticated GET of a file. Returns the bytes and the server's file name, if it sent one. */
export async function dataDownload(path: string): Promise<{ blob: Blob; filename: string | null }> {
  const res = await proxyFetch(`/api/data?path=${encodeURIComponent(path)}`);
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ClientApiError(res.status, data, errorMessage(res.status, data));
  }
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get('content-disposition') ?? '');
  return { blob: await res.blob(), filename: match ? decodeURIComponent(match[1]) : null };
}
