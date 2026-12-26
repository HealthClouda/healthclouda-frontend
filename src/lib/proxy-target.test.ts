import { describe, it, expect, vi } from 'vitest';

// A base with no path, the shape under which a leading "@" would otherwise move the host.
vi.mock('@/lib/config', () => ({ API_BASE_URL: 'https://api.example.test' }));

import { backendUrl } from './proxy-target';

describe('backendUrl', () => {
  it('builds the URL for an ordinary path', () => {
    expect(backendUrl('/auth/me/?a=1')).toBe('https://api.example.test/auth/me/?a=1');
  });

  it.each(['@evil.example/x', 'evil.example/x', '', 'https://evil.example/x'])(
    'refuses %j', (path) => {
      expect(backendUrl(path)).toBeNull();
    });
});
