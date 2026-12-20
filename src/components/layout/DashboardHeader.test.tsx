import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DashboardHeader } from './DashboardHeader';
import type { User } from '@/types/auth';

const user = { id: 'u1', first_name: 'Sade', last_name: 'A', role: 'SUPERADMIN' } as unknown as User;

describe('w5-b6 group 4a — notifications dropdown', () => {
  it('closes on Escape and gives focus back to the bell', () => {
    render(<DashboardHeader user={user} pageTitle="Dashboard" onMenuClick={vi.fn()} />);
    const bell = screen.getByRole('button', { name: '0 unread notifications' });
    fireEvent.click(bell);
    bell.focus();
    expect(screen.getByText('Notifications')).toBeInTheDocument();
    fireEvent.keyDown(bell, { key: 'Escape' });
    expect(screen.queryByText('Notifications')).toBeNull();
    expect(bell).toHaveFocus();
  });

  it('an Escape meant for something else does not close it or steal focus', () => {
    render(<><DashboardHeader user={user} pageTitle="Dashboard" onMenuClick={vi.fn()} /><button>Elsewhere</button></>);
    fireEvent.click(screen.getByRole('button', { name: '0 unread notifications' }));
    const other = screen.getByRole('button', { name: 'Elsewhere' });
    fireEvent.keyDown(other, { key: 'Escape' });
    expect(screen.getByText('Notifications')).toBeInTheDocument();
  });

  it('closes when focus leaves the bell and its dropdown', () => {
    render(<><DashboardHeader user={user} pageTitle="Dashboard" onMenuClick={vi.fn()} /><button>Elsewhere</button></>);
    const bell = screen.getByRole('button', { name: '0 unread notifications' });
    fireEvent.click(bell);
    fireEvent.blur(bell, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(screen.queryByText('Notifications')).toBeNull();
  });
});

// Group 5: on a phone (below 640px) the header hid the page's only h1, and the
// patient dashboard is a phone screen. The heading is now visually hidden there
// but still read out.
describe('page heading on a phone (group 5)', () => {
  it('the title h1 is visually hidden below 640px, not removed', () => {
    render(<DashboardHeader user={user} pageTitle="My records" onMenuClick={vi.fn()} />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'My records' });
    // Review of #239: `sm:not-sr-only` also sets white-space: normal (Tailwind 4)
    // and beat whitespace-nowrap, so a desktop title could wrap. Hidden on
    // phones only instead, so desktop keeps exactly its old classes.
    expect(h1.className).toMatch(/(^|\s)max-sm:sr-only(\s|$)/);
    expect(h1.className).not.toMatch(/not-sr-only/);
    expect(h1.className).not.toMatch(/(^|\s)sr-only(\s|$)/);
    expect(h1.className).toMatch(/(^|\s)whitespace-nowrap(\s|$)/);
    expect(h1.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('with a breadcrumb, a phone still gets an h1 naming the current step', () => {
    render(<DashboardHeader user={user} pageTitle="Organisations" crumb={{ label: 'Third Clinic', onBack: vi.fn() }} onMenuClick={vi.fn()} />);
    const phone = screen.getAllByRole('heading', { level: 1, name: 'Third Clinic' })
      .find((h) => /(^|\s)sr-only(\s|$)/.test(h.className) && /sm:hidden/.test(h.className));
    expect(phone).toBeDefined();
  });
});

// Group 5 (walk of #238): notices showed no time and could not be opened.
describe('notification items (group 5)', () => {
  it('shows when each notice arrived', () => {
    const created_at = new Date(Date.now() - 5 * 60_000).toISOString();
    render(<DashboardHeader user={user} pageTitle="D" onMenuClick={vi.fn()} notificationCount={1}
      notifications={[{ id: 'n1', message: 'Walk Test sent a message.', read: false, created_at }]} />);
    fireEvent.click(screen.getByRole('button', { name: '1 unread notifications' }));
    expect(screen.getByText(/5 min|5m|minutes ago/i)).toBeInTheDocument();
  });

  it('a notice with somewhere to go is a button that goes there and closes the list', () => {
    const onOpen = vi.fn();
    render(<DashboardHeader user={user} pageTitle="D" onMenuClick={vi.fn()} notificationCount={1}
      notifications={[{ id: 'n1', message: 'Walk Test sent a message.', read: false, created_at: new Date().toISOString(), onOpen }]} />);
    fireEvent.click(screen.getByRole('button', { name: '1 unread notifications' }));
    fireEvent.click(screen.getByRole('button', { name: /Walk Test sent a message\./ }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.queryByText('Notifications')).toBeNull();
  });

  it('a notice with nowhere to go stays plain text', () => {
    render(<DashboardHeader user={user} pageTitle="D" onMenuClick={vi.fn()} notificationCount={1}
      notifications={[{ id: 'n1', message: 'Merge escalated.', read: false, created_at: new Date().toISOString() }]} />);
    fireEvent.click(screen.getByRole('button', { name: '1 unread notifications' }));
    expect(screen.queryByRole('button', { name: /Merge escalated\./ })).toBeNull();
    expect(screen.getByText('Merge escalated.')).toBeInTheDocument();
  });
});
