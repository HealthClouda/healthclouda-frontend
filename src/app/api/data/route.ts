import { type NextRequest } from 'next/server';
import { getAccessToken } from '@/lib/auth';
import { BACKGROUND_HEADER } from '@/lib/config';
import { backendUrl } from '@/lib/proxy-target';

const DOWNLOAD_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get('path');
  if (!path) return Response.json({ error: 'path required' }, { status: 400 });

  const target = backendUrl(path);
  if (!target) return Response.json({ error: 'invalid path' }, { status: 400 });

  const token = await getAccessToken();
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    // FLAG-073: a background poll must reach the backend marked as one, or it
    // counts as activity and an unattended tab never idles out (backend FLAG-625).
    if (req.headers.get(BACKGROUND_HEADER) === '1') headers[BACKGROUND_HEADER] = '1';
    const res = await fetch(target, {
      headers,
      cache: 'no-store',
    });
    // A file (licence download): only a known type is passed on, always as an
    // attachment, so a body is never rendered in our origin.
    const type = res.headers.get('content-type');
    if (res.ok && type && !type.includes('json')) {
      const mime = type.split(';')[0].trim().toLowerCase();
      const name = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get('content-disposition') ?? '')?.[1]
        ?.replace(/[\x00-\x1f\x7f"'\\/]/g, '').replace(/\.\.+/g, '.').trim();
      return new Response(res.body, {
        status: res.status,
        headers: {
          'Content-Type': DOWNLOAD_TYPES.includes(mime) ? mime : 'application/octet-stream',
          'Content-Disposition': name ? `attachment; filename="${name}"` : 'attachment',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': 'sandbox',
          'Cache-Control': 'private, no-store',
        },
      });
    }
    const data = await res.json().catch(() => null);
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ error: 'Upstream unreachable' }, { status: 502 });
  }
}