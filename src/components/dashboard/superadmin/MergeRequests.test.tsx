import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { SuperadminDashboard } from './SuperadminDashboard';
import { useToastStore } from '@/store/toast';
import type { User } from '@/types/auth';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/superadmin',
}));
vi.mock('@/lib/client-api', () => ({
  dataGet: vi.fn(), dataAction: vi.fn(), dataUpload: vi.fn(), dataDownload: vi.fn(), redirectToSignin: vi.fn(),
  ClientApiError: class ClientApiError extends Error {
    constructor(public status: number, public data: unknown, message: string) { super(message); }
  },
}));

import { dataGet, dataAction, ClientApiError } from '@/lib/client-api';
const dataGetMock = vi.mocked(dataGet);
const dataActionMock = vi.mocked(dataAction);

const user = { id: 'sa1', email: 'sa@example.test', first_name: 'Zainab', last_name: 'Bello', role: 'SUPERADMIN' } as unknown as User;
const stats = { total_users: 1, total_orgs: 1, active_organizations: 1, total_patients: 1, monthly_revenue: 0, active_records: 1 };

// Shaped from the live dev schema, 2026-12-25 (backend #341). Made-up people.
const kept = {
  id: 'p-1', healthclouda_id: 'HCL-KEEP01', first_name: 'Tolu', last_name: 'Ade', date_of_birth: '1985-03-12', gender: 'M',
  phone: '08033334444', email: 'tolu@example.test', registration_incomplete: false, has_portal_login: false,
  hospitals: [{ name: 'Demo Clinic', open_episode: true, admitted: false }], created_at: '2026-06-01T00:00:00Z',
};
const hidden = {
  ...kept, id: 'p-2', healthclouda_id: 'HCL-HIDE02', phone: '08055556666', email: null,
  hospitals: [{ name: 'Demo Clinic', open_episode: false, admitted: false }, { name: 'Second Hospital', open_episode: false, admitted: true }],
};
const request = {
  id: 'mr-1', status: 'ESCALATED', reason: 'Same man, registered twice', resolution_note: '',
  duplicate: 'p-2', survivor: 'p-1', duplicate_name: 'Tolu Ade', survivor_name: 'Tolu Ade',
  duplicate_healthclouda_id: 'HCL-HIDE02', survivor_healthclouda_id: 'HCL-KEEP01',
  organization_name: 'Demo Clinic', flagged_by_name: 'Ify Okonkwo', flagged_by: 'u-1',
  confirmed_by: null, confirmed_at: null, undone_by: null, undone_at: null, rows_moved: {}, created_at: '2026-12-20T00:00:00Z',
};
const page = (results: unknown[]) => ({ count: results.length, next: null, previous: null, results });

function serve(over: Record<string, unknown> = {}, records: { duplicate?: object; survivor?: object } = {}, notifs: unknown[] = []) {
  const current = { ...request, ...over };
  dataGetMock.mockImplementation(async (path: string) => {
    if (path === '/patients/merge-requests/mr-1/') {
      return { ...current, duplicate_record: { ...hidden, ...records.duplicate }, survivor_record: { ...kept, ...records.survivor } };
    }
    if (path.startsWith('/patients/merge-requests/')) return page([current]);
    if (path.startsWith('/auth/me/notifications/')) return page(notifs);
    return page([]);
  });
}

async function openRequest(heading = 'Are these the same person?') {
  window.location.hash = '#records/mr-1';
  render(<SuperadminDashboard user={user} initialStats={stats as never} />);
  await screen.findByRole('heading', { name: heading });
}
const row = (label: RegExp) => screen.getByRole('rowheader', { name: label }).closest('tr')!;

beforeEach(() => { dataActionMock.mockResolvedValue({} as never); serve(); });
afterEach(() => { cleanup(); vi.clearAllMocks(); window.location.hash = ''; });

describe('Superadmin: merge requests under Records', () => {
  it('opens on the requests that need a decision, and View opens one', async () => {
    window.location.hash = '#records';
    render(<SuperadminDashboard user={user} initialStats={stats as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'View HCL-HIDE02 into HCL-KEEP01' }));
    expect(dataGetMock.mock.calls.map(([p]) => p)).toContain('/patients/merge-requests/?status=ESCALATED&page_size=20');
    await screen.findByRole('heading', { name: 'Are these the same person?' });
    expect(window.location.hash).toBe('#records/mr-1');
  });

  it('coming back from a request keeps the filter and re-reads the list', async () => {
    window.location.hash = '#records';
    render(<SuperadminDashboard user={user} initialStats={stats as never} />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Show' }), { target: { value: 'MERGED' } });
    fireEvent.click(await screen.findByRole('button', { name: 'View HCL-HIDE02 into HCL-KEEP01' }));
    fireEvent.click(await screen.findByRole('button', { name: '← Back to records' }));
    expect(await screen.findByRole('combobox', { name: 'Show' })).toHaveValue('MERGED');
  });

  it('marks what differs, in words, and does not call a blank a difference', async () => {
    await openRequest();
    expect(within(row(/^Phone/)).getByText('Different')).toBeInTheDocument();
    expect(within(row(/^Name/)).queryByText('Different')).not.toBeInTheDocument();
    expect(within(row(/^Email/)).queryByText('Different')).not.toBeInTheDocument();
    expect(within(row(/^Hospitals/)).getByText('Second Hospital')).toHaveTextContent('Second Hospital (admitted now)');
  });

  it('merges only after the confirm, naming which record is hidden', async () => {
    await openRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Merge records' }));
    expect(dataActionMock).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Everything on HCL-HIDE02 moves to HCL-KEEP01');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Merge records' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/patients/merge-requests/mr-1/confirm/', 'POST', undefined));
    // The Toaster isn't rendered here; the message lands in the toast store.
    await waitFor(() => expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('Records merged'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a refusal stays in the dialog in the server’s words', async () => {
    dataActionMock.mockRejectedValue(new ClientApiError(409, {}, 'Both records are currently admitted (Demo Clinic and Second Hospital).'));
    await openRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Merge records' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge records' }));
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Both records are currently admitted');
  });

  it('closing as not a duplicate needs a reason', async () => {
    await openRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Not a duplicate' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Close request' })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Why are they different people?'), { target: { value: ' Father and son ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close request' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/patients/merge-requests/mr-1/reject/', 'POST', { resolution_note: 'Father and son' }));
  });

  it('warns when the hidden record holds the portal sign-in', async () => {
    serve({}, { duplicate: { has_portal_login: true } });
    await openRequest();
    expect(screen.getByText(/signs in to the portal with HCL-HIDE02/)).toBeInTheDocument();
  });

  it.each([
    ['MERGED', ['Undo merge'], 'Record that is hidden'],
    ['FLAGGED', [], 'Record that would be hidden'],
    ['REJECTED', [], 'Second record'],
    ['UNDONE', [], 'Second record'],
  ])('a %s request offers only %j and heads the other record "%s"', async (status, expected, title) => {
    serve({ status });
    await openRequest('Merge request'); // decided, so no longer a question
    const offered = ['Merge records', 'Not a duplicate', 'Undo merge'].filter((name) => screen.queryByRole('button', { name }));
    expect(offered).toEqual(expected);
    expect(screen.getByRole('columnheader', { name: new RegExp(title) })).toBeInTheDocument();
  });

  // Review of #244: false "Different" marks push towards rejecting a real duplicate.
  it('the same phone in its local and international form is not a difference', async () => {
    serve({}, { duplicate: { phone: '+2348033334444' } });
    await openRequest();
    expect(within(row(/^Phone/)).queryByText('Different')).not.toBeInTheDocument();
  });

  it('a missing surname is not a difference, a different one is', async () => {
    serve({}, { duplicate: { last_name: '' } });
    await openRequest();
    expect(within(row(/^Name/)).queryByText('Different')).not.toBeInTheDocument();
    cleanup();
    serve({}, { duplicate: { last_name: 'Okoro' } });
    await openRequest();
    expect(within(row(/^Name/)).getByText('Different')).toBeInTheDocument();
  });

  it('offers no action on old data when the reload after a merge fails', async () => {
    await openRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Merge records' }));
    dataGetMock.mockRejectedValue(new Error('Connection lost'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Merge records' }));
    expect(await screen.findByText('Connection lost')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Merge records' })).not.toBeInTheDocument();
  });

  it('a notice opened while already on Records reloads the waiting requests', async () => {
    serve({}, {}, [{ id: 'n-1', notification_type: 'PATIENT_MERGE_ESCALATED', title: 't', message: 'Demo Clinic asked to merge HCL-HIDE02 into HCL-KEEP01.', is_read: false, created_at: '2026-12-25T09:00:00Z' }]);
    window.location.hash = '#records';
    render(<SuperadminDashboard user={user} initialStats={stats as never} />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Show' }), { target: { value: 'MERGED' } });
    const waitingLoads = () => dataGetMock.mock.calls.filter(([p]) => String(p).includes('status=ESCALATED')).length;
    const before = waitingLoads();
    fireEvent.click(await screen.findByRole('button', { name: '1 unread notifications' }));
    fireEvent.click(screen.getByRole('button', { name: /Demo Clinic asked to merge/ }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Show' })).toHaveValue('ESCALATED'));
    expect(waitingLoads()).toBeGreaterThan(before);
  });

  it('the bell notice opens Records and is marked read', async () => {
    serve({}, {}, [{ id: 'n-1', notification_type: 'PATIENT_MERGE_ESCALATED', title: 't', message: 'Demo Clinic asked to merge HCL-HIDE02 into HCL-KEEP01.', is_read: false, created_at: '2026-12-25T09:00:00Z' }]);
    render(<SuperadminDashboard user={user} initialStats={stats as never} />);
    fireEvent.click(await screen.findByRole('button', { name: '1 unread notifications' }));
    fireEvent.click(screen.getByRole('button', { name: /Demo Clinic asked to merge/ }));
    expect(await screen.findByRole('heading', { name: 'Records', level: 2 })).toBeInTheDocument();
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/auth/me/notifications/n-1/read/', 'PATCH', undefined));
  });
});
