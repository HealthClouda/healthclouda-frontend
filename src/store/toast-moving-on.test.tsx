import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, act, cleanup } from '@testing-library/react';
import { useToastStore } from './toast';
import { Modal } from '@/components/ui/Modal';
import { SlidePanel } from '@/components/ui/SlidePanel';
import { useDashboardPage, useDashboardDetail } from '@/hooks/use-dashboard-page';
import type { NavItem } from '@/components/layout/Sidebar';

/**
 * An error stays until read (WCAG 2.2.1), but it also stayed after the person
 * had moved on: Verify was refused, the next action went through, and the old
 * refusal still covered part of the page. Moving on clears it: opening another
 * dialog, or going to another page. Something else saving does not (toast.test.ts).
 */
const NAV = [{ id: 'home', label: 'Home' }, { id: 'users', label: 'Users' }] as unknown as NavItem[];
const add = (m: string, t: 'error' | 'warning' | 'success' = 'error') => act(() => useToastStore.getState().add(m, t));
/** An error that has been on screen long enough to read. */
const addOld = (m: string) => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 10_000);
  add(m);
  now.mockRestore();
};
const shown = () => useToastStore.getState().toasts.map((t) => t.message);

beforeEach(() => {
  useToastStore.setState({ toasts: [] });
  window.history.replaceState(null, '', '/superadmin');
});
afterEach(cleanup);

describe('an error clears once the person moves on', () => {
  it('opening a dialog clears it; one raised while the dialog is open stays', () => {
    const { rerender } = render(<Modal open={false} onClose={() => {}} title="Suspend" />);
    addOld('Verify was refused');
    rerender(<Modal open onClose={() => {}} title="Suspend" />);
    expect(shown()).toEqual([]);

    add('Suspend failed');
    rerender(<Modal open={false} onClose={() => {}} title="Suspend" />);
    expect(shown()).toEqual(['Suspend failed']);
  });

  it('going to another page clears it; pressing the current page does not', () => {
    const { result } = renderHook(() => useDashboardPage(NAV));
    addOld('Verify was refused');
    act(() => result.current[1]('home'));
    expect(shown()).toEqual(['Verify was refused']);
    act(() => result.current[1]('users'));
    expect(shown()).toEqual([]);
  });

  it('opening a record and pressing browser Back each clear it', () => {
    const { result } = renderHook(() => useDashboardDetail('users'));
    addOld('First');
    act(() => result.current[1]('u-1'));
    expect(shown()).toEqual([]);
    addOld('Second');
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(shown()).toEqual([]);
  });

  it('opening a side panel clears it too', () => {
    const { rerender } = render(<SlidePanel open={false} onClose={() => {}} title="Edit">x</SlidePanel>);
    addOld('Verify was refused');
    rerender(<SlidePanel open onClose={() => {}} title="Edit">x</SlidePanel>);
    expect(shown()).toEqual([]);
  });

  it('an error that appeared just before the click stays: nobody has read it yet', () => {
    const { result } = renderHook(() => useDashboardPage(NAV));
    add('The setup email was not sent');
    act(() => result.current[1]('users'));
    expect(shown()).toEqual(['The setup email was not sent']);
  });

  it('a warning is left for the person to dismiss', () => {
    const { result } = renderHook(() => useDashboardPage(NAV));
    add('Saved, but the email was not sent', 'warning');
    act(() => result.current[1]('users'));
    expect(shown()).toEqual(['Saved, but the email was not sent']);
  });
});
