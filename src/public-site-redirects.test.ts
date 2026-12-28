import { describe, expect, it, vi, afterEach } from 'vitest';
import { getRedirectUrl, unstable_getResponseFromNextConfig } from 'next/experimental/testing/server';

/** Where the real next.config.ts sends `path`, or null when it is served here. */
async function destination(vercelEnv: string, path: string) {
  vi.stubEnv('VERCEL_ENV', vercelEnv);
  vi.resetModules();
  const { default: nextConfig } = await import('../next.config');
  const res = await unstable_getResponseFromNextConfig({
    url: `https://healthclouda.com${path}`,
    nextConfig,
  });
  return getRedirectUrl(res);
}

afterEach(() => vi.unstubAllEnvs());

describe('healthclouda.com is the front page only; everybody signs in on beta', () => {
  it.each([
    ['/signin', 'https://beta.healthclouda.com/signin'],
    ['/superadmin/signin', 'https://beta.healthclouda.com/superadmin/signin'],
    ['/some-hospital', 'https://beta.healthclouda.com/some-hospital'],
    ['/some-hospital/signin', 'https://beta.healthclouda.com/some-hospital/signin'],
    ['/api-hospital', 'https://beta.healthclouda.com/api-hospital'],
    ['/api/auth/login', 'https://beta.healthclouda.com/api/auth/login'],
    ['/api/contact/some-hospital', 'https://beta.healthclouda.com/api/contact/some-hospital'],
    ['/set-password?token=abc123', 'https://beta.healthclouda.com/set-password?token=abc123'],
  ])('forwards %s', async (path, expected) => {
    expect(await destination('production', path)).toBe(expected);
  });

  it.each(['/', '/api/contact', '/robots.txt', '/icon.png', '/assets/images/Hero_picture.png', '/_next/static/chunk'])(
    'serves %s itself',
    async path => {
      expect(await destination('production', path)).toBeNull();
    },
  );

  it.each(['preview', 'development'])('forwards nothing on %s (dev, beta and pull requests)', async env => {
    expect(await destination(env, '/signin')).toBeNull();
  });
});
