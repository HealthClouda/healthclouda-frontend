'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { NavItem } from '@/components/layout/Sidebar';
import { clearErrorToasts } from '@/store/toast';

// pushState fires no event, so the hook's own changes notify through this set.
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  const onPop = () => { clearErrorToasts(); onChange(); };
  listeners.add(onChange);
  window.addEventListener('popstate', onPop);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('popstate', onPop);
  };
}

// Not decoded: nav ids are plain ASCII, and decoding a garbled link (`#%E0%A4%A`) throws.
const readHash = () => window.location.hash.slice(1);

// `#<screen>/<id>`: the id goes into an API path, so only a plain id is taken:
// no `/`, `.` or `%` can steer the request to another route (group 5).
const PLAIN_ID = /^[A-Za-z0-9-]{1,64}$/;

function pushHash(target: string) {
  const { pathname, search } = window.location;
  // `null`, not the current state: Next.js only records the new URL (and so
  // keeps it on its own later address writes) when the state isn't its own.
  window.history.pushState(null, '', target ? `#${target}` : pathname + search);
  clearErrorToasts();
  listeners.forEach((l) => l());
}

/**
 * The dashboard's current screen, kept in the address as `#<nav id>` so browser
 * Back/Forward move between screens and a reload stays on the same one. The first
 * nav item is the home screen and has no hash. An unknown or "Soon" id falls back
 * to home.
 */
export function useDashboardPage(nav: NavItem[]): [string, (page: string) => void] {
  const home = nav[0].id;
  const hash = useSyncExternalStore(subscribe, readHash, () => '');
  const screen = hash.split('/')[0];
  const page = nav.some((n) => n.id === screen && !n.soon) ? screen : home;

  const setPage = useCallback((next: string) => {
    // Compare with the live address, not the rendered page: a double click runs
    // before the re-render, and a bad `#billing` must still clear on Home.
    const target = next === home ? '' : next;
    if (readHash() === target) return;
    pushHash(target);
  }, [home]);

  return [page, setPage];
}

/**
 * The record open on a screen (an organisation's detail view), kept in the
 * address as `#<screen>/<id>` so browser Back closes it and a reload keeps it
 * open. Opening pushes a history entry; closing goes to the bare screen.
 */
export function useDashboardDetail(screen: string): [string | null, (id: string | null) => void] {
  const hash = useSyncExternalStore(subscribe, readHash, () => '');
  const [at, id] = hash.split('/');
  const open = at === screen && id !== undefined && PLAIN_ID.test(id) ? id : null;

  const setOpen = useCallback((next: string | null) => {
    const target = next ? `${screen}/${next}` : screen;
    if (readHash() === target) return;
    pushHash(target);
  }, [screen]);

  return [open, setOpen];
}
