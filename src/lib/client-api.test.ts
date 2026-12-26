import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { waitFor } from '@testing-library/react';
import { dataGet, dataUpload, dataDownload } from './client-api';

/**
 * Regression guard for PR #49 (fix/auth-layer): "single-flight refresh".
 *
 * The backend rotates AND blacklists refresh tokens. If two requests 401 at the
 * same time and each fires its own /auth/refresh, the second refresh presents a
 * now-blacklisted token → 401 → the user is logged out. proxyFetch must funnel
 * concurrent 401s through ONE in-flight refresh, then retry each request.
 */

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

// jsdom's window.location is read-only and its href setter throws; replace it so
// redirectToSignin() is observable instead of blowing up.
let currentLocation: { pathname: string; href: string };
function stubLocation(pathname: string) {
  currentLocation = { pathname, href: '' };
  Object.defineProperty(window, 'location', {
    value: currentLocation,
    writable: true,
    configurable: true,
  });
}

describe('client-api — single-flight refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubLocation('/acme/receptionist');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refreshes ONCE for concurrent 401s, then retries both requests', async () => {
    let dataAttempts = 0;
    const fetchMock = vi.fn((input: string) => {
      if (input.includes('/api/auth/refresh')) {
        return Promise.resolve(jsonResponse({ success: true }, 200));
      }
      // First attempt of each concurrent request 401s; the post-refresh retry succeeds.
      dataAttempts += 1;
      return Promise.resolve(
        dataAttempts <= 2 ? jsonResponse({ detail: 'expired' }, 401) : jsonResponse({ ok: true }, 200),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const [a, b] = await Promise.all([dataGet('/a/'), dataGet('/b/')]);

    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });

    const refreshCalls = fetchMock.mock.calls.filter((c) =>
      String(c[0]).includes('/api/auth/refresh'),
    );
    expect(refreshCalls).toHaveLength(1);
  });

  it('GLOBAL-5: surfaces 429 as a friendly "try again shortly" message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ detail: 'throttled' }, 429)),
    );

    await expect(dataGet('/a/')).rejects.toThrow(/try again shortly/i);
  });

  it('redirects to the ORG signin (not /signin) when the refresh itself fails', async () => {
    const fetchMock = vi.fn((input: string) => {
      if (input.includes('/api/auth/refresh')) {
        return Promise.resolve(jsonResponse({ detail: 'session expired' }, 401));
      }
      return Promise.resolve(jsonResponse({ detail: 'expired' }, 401));
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(dataGet('/a/')).rejects.toThrow();
    // Org-aware: a receptionist under /acme goes back to /acme/signin.
    expect(currentLocation.href).toBe('/acme/signin');
  });
});

/**
 * Build 5 / FLAG-044 — SESSION_IDLE_EXPIRED / SESSION_MAX_AGE_EXPIRED.
 *
 * The load-bearing rule under test: neither code may ever trigger a refresh
 * attempt (contract point 2 — the backend would just repeat the refusal), and
 * an ORDINARY 401 (no `code`) must still run today's refresh-and-retry
 * unchanged — the two `it`s above already cover that as a positive control,
 * so this block only adds the two new codes.
 */
describe('client-api — session-expiry codes never trigger a refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubLocation('/acme/receptionist');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('SESSION_IDLE_EXPIRED on the ORIGINAL request: no refresh attempted, ends the session and redirects with the reason', async () => {
    // Deliberately a normal 200, not a throw: if the code under test wrongly
    // calls refresh anyway, this must NOT crash the test — the explicit
    // "no refresh call happened" assertion below is what has to catch that,
    // not an incidental exception (a test that can pass for the wrong reason
    // proves nothing).
    const fetchMock = vi.fn((input: string) => {
      if (input.includes('/api/auth/refresh')) return Promise.resolve(jsonResponse({ success: true }, 200));
      if (input.includes('/api/auth/logout')) return Promise.resolve(jsonResponse({ success: true }, 200));
      return Promise.resolve(jsonResponse({ error: 'expired', code: 'SESSION_IDLE_EXPIRED' }, 401));
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(dataGet('/a/')).rejects.toThrow();
    // `endSessionAndRedirect` is fire-and-forget from `proxyFetch` (a real
    // navigation does not need to wait for the best-effort logout call) —
    // `waitFor` tolerates that instead of racing a synchronous equality check.
    await waitFor(() => expect(currentLocation.href).toBe('/acme/signin?reason=idle'));
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/api/auth/refresh'))).toBe(false);
  });

  // `/signin` is the patients' portal: it refuses a superadmin's correct password.
  it.each([
    ['an idle session', { error: 'expired', code: 'SESSION_IDLE_EXPIRED' }, '/superadmin/signin?reason=idle'],
    ['a refresh that fails with no reason', { detail: 'expired' }, '/superadmin/signin'],
  ])('sends a superadmin to their own sign-in page: %s', async (_name, body, target) => {
    stubLocation('/superadmin');
    vi.stubGlobal('fetch', vi.fn((input: string) => Promise.resolve(
      input.includes('/api/auth/logout') ? jsonResponse({ success: true }, 200) : jsonResponse(body, 401))));
    await expect(dataGet('/a/')).rejects.toThrow();
    await waitFor(() => expect(currentLocation.href).toBe(target));
  });

  it('SESSION_MAX_AGE_EXPIRED returned BY THE REFRESH CALL: no retry, ends the session with the 12h-cap reason', async () => {
    let dataAttempts = 0;
    const fetchMock = vi.fn((input: string) => {
      if (input.includes('/api/auth/refresh')) {
        return Promise.resolve(jsonResponse({ detail: 'expired', code: 'SESSION_MAX_AGE_EXPIRED' }, 401));
      }
      if (input.includes('/api/auth/logout')) return Promise.resolve(jsonResponse({ success: true }, 200));
      dataAttempts += 1;
      // Ordinary 401 on the original call — no code — so a refresh IS attempted.
      return Promise.resolve(jsonResponse({ detail: 'expired' }, 401));
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(dataGet('/a/')).rejects.toThrow();
    await waitFor(() => expect(currentLocation.href).toBe('/acme/signin?reason=max_age'));
    // Exactly one attempt at the original endpoint — the retry-after-refresh
    // path never fires because the refresh itself carried the code.
    expect(dataAttempts).toBe(1);
  });
});

describe('FLAG-611 — a mid-session forced password change goes to the change-password page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubLocation('/acme/doctor');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the browser to /change-password on a 403 FORCE_PASSWORD_CHANGE', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(
      jsonResponse({ error: 'You must change your password before continuing.', code: 'FORCE_PASSWORD_CHANGE' }, 403),
    )));
    await expect(dataGet('/doctor/queue/')).rejects.toThrow();
    expect(currentLocation.href).toBe('/change-password');
  });

  it('leaves any other 403 alone', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({ error: 'Nope', code: 'FORBIDDEN' }, 403))));
    await expect(dataGet('/x/')).rejects.toThrow();
    expect(currentLocation.href).toBe('');
  });
});

describe('client-api: files', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('dataUpload posts the FormData itself, with no JSON Content-Type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: 'c-1' }, 201));
    vi.stubGlobal('fetch', fetchMock);
    const form = new FormData();
    await dataUpload('/superadmin/organizations/o/credentials/', form);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/action?path=%2Fsuperadmin%2Forganizations%2Fo%2Fcredentials%2F');
    expect(init.body).toBe(form);
    expect(init.headers).toBeUndefined();
  });

  it('dataUpload throws the server field errors on a 400', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ file: ['Too big.'] }, 400)));
    await expect(dataUpload('/x/', new FormData())).rejects.toMatchObject({ status: 400, data: { file: ['Too big.'] } });
  });

  it('dataUpload turns a bodiless 413 into a readable sentence', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Request Entity Too Large', { status: 413 })));
    await expect(dataUpload('/x/', new FormData())).rejects.toMatchObject({
      status: 413, message: 'The file is too large to upload (4 MB maximum).',
    });
  });

  it('dataUpload words any other non-JSON failure plainly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 })));
    await expect(dataUpload('/x/', new FormData())).rejects.toMatchObject({
      status: 502, message: 'The upload did not go through. Please try again.',
    });
  });

  it('dataDownload returns the bytes and the file name from the header', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('%PDF', {
      status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="licence.pdf"' },
    })));
    const { blob, filename } = await dataDownload('/x/file/');
    expect(filename).toBe('licence.pdf');
    expect(await blob.text()).toBe('%PDF');
  });
});
