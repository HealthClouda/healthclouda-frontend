import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

vi.mock('@/lib/client-api', () => ({
  dataGet: vi.fn(),
  dataAction: vi.fn(),
  ClientApiError: class ClientApiError extends Error {
    constructor(public status: number, public data: unknown, message: string) {
      super(message);
      this.name = 'ClientApiError';
    }
  },
}));

import { dataGet, ClientApiError } from '@/lib/client-api';
import { usePaginatedList } from './use-api';

const dataGetMock = vi.mocked(dataGet);

/**
 * Group 5 (review of #238, and its twin on every filtered list): an action that
 * moves the only row of a later page out of the view (suspend under "Active",
 * accept a request under "Requested", handle a message under "Open") was
 * followed by a refetch of that same page. It no longer exists, DRF answers
 * 404 "Invalid page", and the table showed an error instead of the page before.
 */
describe('usePaginatedList when its page stops existing', () => {
  let rows = 21;
  beforeEach(() => {
    rows = 21;
    dataGetMock.mockReset();
    dataGetMock.mockImplementation(async (path: string) => {
      const page = Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? 1);
      const pages = Math.max(1, Math.ceil(rows / 20));
      if (page > pages) throw new ClientApiError(404, { detail: 'Invalid page.' }, 'Invalid page.');
      const start = (page - 1) * 20;
      return { count: rows, next: null, previous: null, results: Array.from({ length: Math.min(20, rows - start) }, (_, i) => ({ id: start + i })) };
    });
  });

  it('steps back to the last page that exists, with no error shown', async () => {
    const { result } = renderHook(() => usePaginatedList<{ id: number }>('/things/?status=open'));
    await waitFor(() => expect(result.current.count).toBe(21));
    act(() => result.current.setPage(2));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    rows = 20; // the action moved the only row on page 2 out of the view
    act(() => { void result.current.refetch(); });

    await waitFor(() => expect(result.current.page).toBe(1));
    await waitFor(() => expect(result.current.items).toHaveLength(20));
    expect(result.current.error).toBeNull();
  });

  // Review of #239: from page 3, the stale 404 was still in state on the render
  // for page 2, so the list stepped a second time and landed on page 1.
  it('from page 3 it lands on page 2, the real last page, not page 1', async () => {
    rows = 41;
    const { result } = renderHook(() => usePaginatedList<{ id: number }>('/things/?status=open'));
    await waitFor(() => expect(result.current.count).toBe(41));
    act(() => result.current.setPage(3));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    rows = 40;
    act(() => { void result.current.refetch(); });

    await waitFor(() => expect(result.current.items).toHaveLength(20));
    expect(result.current.page).toBe(2);
  });

  it('a 404 on the first page is still an error', async () => {
    dataGetMock.mockRejectedValue(new ClientApiError(404, {}, 'Not found.'));
    const { result } = renderHook(() => usePaginatedList('/missing/'));
    await waitFor(() => expect(result.current.error).toBe('Not found.'));
    expect(result.current.page).toBe(1);
  });

  it('any other failure on a later page is shown, not swallowed', async () => {
    const { result } = renderHook(() => usePaginatedList('/things/'));
    await waitFor(() => expect(result.current.count).toBe(21));
    act(() => result.current.setPage(2));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    dataGetMock.mockRejectedValueOnce(new ClientApiError(500, {}, 'Server error.'));
    act(() => { void result.current.refetch(); });
    await waitFor(() => expect(result.current.error).toBe('Server error.'));
    expect(result.current.page).toBe(2);
  });
});
