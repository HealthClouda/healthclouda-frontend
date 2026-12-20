import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDashboardPage, useDashboardDetail } from './use-dashboard-page';
import type { NavItem } from '@/components/layout/Sidebar';

/**
 * Group 3 of the w5-b6 walk: every screen lived at one address, so browser Back
 * left the app, reload dropped you on Dashboard, and no screen could be linked.
 * Each screen now has its own `#id`, and Back/Forward move between screens.
 */
const NAV: NavItem[] = [
  { id: 'overview', label: 'Dashboard', icon: null },
  { id: 'users', label: 'Users', icon: null },
  { id: 'audit', label: 'Audit Logs', icon: null },
  { id: 'billing', label: 'Billing', icon: null, soon: true },
];

function goTo(hash: string) {
  window.history.replaceState(null, '', hash ? `/superadmin${hash}` : '/superadmin');
}

afterEach(() => goTo(''));

describe('useDashboardPage', () => {
  it('starts on the first nav item when the address has no screen', () => {
    goTo('');
    const { result } = renderHook(() => useDashboardPage(NAV));
    expect(result.current[0]).toBe('overview');
  });

  it('opens the screen named in the address (reload keeps you where you were)', () => {
    goTo('#users');
    const { result } = renderHook(() => useDashboardPage(NAV));
    expect(result.current[0]).toBe('users');
  });

  it('ignores an unknown screen and a "Soon" screen in the address', () => {
    goTo('#nope');
    expect(renderHook(() => useDashboardPage(NAV)).result.current[0]).toBe('overview');
    goTo('#billing');
    expect(renderHook(() => useDashboardPage(NAV)).result.current[0]).toBe('overview');
  });

  it('changing screen adds a history entry with the screen in the address', () => {
    goTo('');
    const before = window.history.length;
    const { result } = renderHook(() => useDashboardPage(NAV));
    act(() => result.current[1]('audit'));
    expect(result.current[0]).toBe('audit');
    expect(window.location.hash).toBe('#audit');
    expect(window.history.length).toBe(before + 1);
    // Back to the first screen drops the hash rather than writing #overview.
    act(() => result.current[1]('overview'));
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/superadmin');
  });

  it('re-picking the current screen adds no history entry', () => {
    goTo('#users');
    const before = window.history.length;
    const { result } = renderHook(() => useDashboardPage(NAV));
    act(() => result.current[1]('users'));
    expect(window.history.length).toBe(before);
  });

  it('browser Back/Forward (popstate) switches the screen', () => {
    goTo('#users');
    const { result } = renderHook(() => useDashboardPage(NAV));
    act(() => {
      goTo('#audit');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(result.current[0]).toBe('audit');
  });

  // Review of #228.
  it('a garbled address (bad % escape) falls back to home instead of crashing', () => {
    goTo('#%E0%A4%A');
    const { result } = renderHook(() => useDashboardPage(NAV));
    expect(result.current[0]).toBe('overview');
  });

  it('a double click on one screen adds one history entry, not two', () => {
    goTo('');
    const before = window.history.length;
    const { result } = renderHook(() => useDashboardPage(NAV));
    const set = result.current[1];
    act(() => { set('users'); set('users'); });
    expect(window.history.length).toBe(before + 1);
  });

  it('picking home from a bad address clears it', () => {
    goTo('#billing');
    const { result } = renderHook(() => useDashboardPage(NAV));
    act(() => result.current[1]('overview'));
    expect(window.location.hash).toBe('');
  });
});

// Group 5 (from #233): opening an organisation was in-page state, so browser
// Back skipped past it to the previous screen. The open record now lives in
// the address as `#<screen>/<id>`.
describe('useDashboardDetail (group 5)', () => {
  it('reads the open record from the address, and the screen is still the screen', () => {
    goTo('#users/u-42');
    const page = renderHook(() => useDashboardPage(NAV));
    const detail = renderHook(() => useDashboardDetail('users'));
    expect(page.result.current[0]).toBe('users');
    expect(detail.result.current[0]).toBe('u-42');
  });

  it('opening pushes a history entry, so Back closes the record and stays on the screen', () => {
    goTo('#users');
    const { result } = renderHook(() => useDashboardDetail('users'));
    act(() => result.current[1]('u-42'));
    expect(window.location.hash).toBe('#users/u-42');
    expect(result.current[0]).toBe('u-42');
    act(() => { window.history.back(); });
    return new Promise<void>((done) => setTimeout(() => {
      expect(window.location.hash).toBe('#users');
      expect(result.current[0]).toBeNull();
      done();
    }, 50));
  });

  it('closing goes back to the bare screen address', () => {
    goTo('#users/u-42');
    const { result } = renderHook(() => useDashboardDetail('users'));
    act(() => result.current[1](null));
    expect(window.location.hash).toBe('#users');
    expect(result.current[0]).toBeNull();
  });

  // The id goes into an API path: a crafted link must not reach another route.
  it.each(['../../auth/users', 'a.b', 'a%2Fb', 'a b', 'x'.repeat(65)])('ignores an id that is not a plain id: %s', (bad) => {
    goTo(`#users/${bad}`);
    const { result } = renderHook(() => useDashboardDetail('users'));
    expect(result.current[0]).toBeNull();
  });

  it('an id under another screen is not this screen’s record', () => {
    goTo('#audit/u-42');
    const { result } = renderHook(() => useDashboardDetail('users'));
    expect(result.current[0]).toBeNull();
  });
});
