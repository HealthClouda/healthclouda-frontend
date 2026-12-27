import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ApiError } from '@/lib/api';
import OrgSigninPage from './page';
import NotFound from './not-found';

const publicFetch = vi.fn();
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  publicFetch: (...args: unknown[]) => publicFetch(...args),
}));
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND'); },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const open = () => OrgSigninPage({ params: Promise.resolve({ slug: 'demo-clinic' }) });

// New staff land here straight after setting their password.
describe('organisation sign-in page', () => {
  beforeEach(() => { publicFetch.mockReset(); });

  it.each([
    ['the server has a problem', new ApiError(503, null)],
    ['the server cannot be reached', new TypeError('fetch failed')],
  ])('still offers the form when %s', async (_, error) => {
    publicFetch.mockRejectedValue(error);
    render(await open());
    expect(screen.getByRole('button', { name: /^sign in$/i })).toBeInTheDocument();
  });

  it('is not found when the organisation is unknown or switched off', async () => {
    publicFetch.mockRejectedValue(new ApiError(404, null));
    await expect(open()).rejects.toThrow('NOT_FOUND');
  });

  it('says what to do instead of a bare 404', () => {
    render(<NotFound />);
    expect(screen.getByText(/ask your organisation's admin/i)).toBeInTheDocument();
  });
});
