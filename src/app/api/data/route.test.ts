import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return { ...actual, getAccessToken: vi.fn().mockResolvedValue('an-access-token') };
});

import { GET } from './route';
import { BACKGROUND_HEADER } from '@/lib/config';

/**
 * FLAG-073 — the read proxy forwards the background marker, and nothing else
 * new: a live-update poll must reach the backend marked as one, or it counts
 * as activity and an unattended tab never idles out (backend FLAG-625).
 */
describe('GET /api/data — background marker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function sentHeaders(extra: Record<string, string>): Promise<Record<string, string>> {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await GET(new NextRequest('http://localhost/api/data?path=/auth/me/updates/', { headers: extra }));
    return fetchMock.mock.calls[0][1].headers as Record<string, string>;
  }

  it('forwards it when the browser sent it', async () => {
    const headers = await sentHeaders({ [BACKGROUND_HEADER]: '1' });
    expect(headers[BACKGROUND_HEADER]).toBe('1');
    expect(headers.Authorization).toBe('Bearer an-access-token');
  });

  it('leaves an ordinary read unmarked, and ignores any other value', async () => {
    expect((await sentHeaders({}))[BACKGROUND_HEADER]).toBeUndefined();
    expect((await sentHeaders({ [BACKGROUND_HEADER]: 'yes' }))[BACKGROUND_HEADER]).toBeUndefined();
  });

  it('does not forward the browser’s other headers', async () => {
    const headers = await sentHeaders({ Cookie: 'x=y', 'X-Forwarded-For': '1.2.3.4' });
    expect(Object.keys(headers).sort()).toEqual(['Authorization', 'Content-Type']);
  });
});

describe('GET /api/data: files', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('streams a non-JSON body through with its type and file name', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('%PDF-1.4', {
      status: 200,
      headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="licence.pdf"' },
    })));
    const res = await GET(new NextRequest('http://localhost/api/data?path=/superadmin/organizations/o/credentials/c/file/'));
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain('licence.pdf');
    expect(await res.text()).toBe('%PDF-1.4');
  });

  it('serves an HTML body as an inert download, whatever the upstream claimed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<script>1</script>', {
      status: 200,
      headers: { 'content-type': 'text/html', 'content-disposition': 'inline; filename="a/../b\"c.html"' },
    })));
    const res = await GET(new NextRequest('http://localhost/api/data?path=/x/file/'));
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment/);
    expect(res.headers.get('content-disposition')).not.toMatch(/[\\/]|"c/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe('sandbox');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('keeps an allowed type', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x', { status: 200, headers: { 'content-type': 'image/png' } })));
    const res = await GET(new NextRequest('http://localhost/api/data?path=/x/file/'));
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toBe('attachment');
  });

  it('refuses a path that is not rooted at the backend, without calling it', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await GET(new NextRequest('http://localhost/api/data?path=evil.example/x'));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
