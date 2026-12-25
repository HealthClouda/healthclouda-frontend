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

// Shaped from the live dev answer, 2026-12-25 (backend #342). Made-up person.
const ngozi = {
  id: 'p-1', healthclouda_id: 'HCL-NGOZI1', first_name: 'Ngozi', last_name: 'Balogun', date_of_birth: '1990-05-04', gender: 'F',
  phone: '08035550101', email: null, registration_incomplete: false, has_portal_login: false, created_at: '2026-06-01T00:00:00Z',
  hospitals: [
    { name: 'Demo Clinic', open_episode: true, admitted: false, removed: false },
    { name: 'Second Hospital', open_episode: false, admitted: false, removed: true },
  ],
};
let patient = ngozi;
let result: object;
const page = (results: unknown[]) => ({ count: results.length, next: null, previous: null, results });
const searches = () => dataGetMock.mock.calls.map(([p]) => String(p)).filter((p) => p.startsWith('/superadmin/patients/?'));

beforeEach(() => {
  patient = ngozi;
  result = { count: 1, returned: 1, truncated: false, results: [ngozi] };
  dataActionMock.mockResolvedValue({} as never);
  dataGetMock.mockImplementation(async (path: string) => {
    if (path === '/superadmin/patients/p-1/') return patient;
    if (path.startsWith('/superadmin/patients/')) return result;
    return page([]);
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); window.location.hash = ''; useToastStore.setState({ toasts: [] }); });

async function findPatients(text = 'ngozi') {
  window.location.hash = '#records';
  render(<SuperadminDashboard user={user} initialStats={stats as never} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Find a patient' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'HCL-ID, name or phone' }), { target: { value: text } });
}
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Search' }));
async function openCorrection() {
  window.location.hash = '#records/patient-p-1';
  render(<SuperadminDashboard user={user} initialStats={stats as never} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Correct details' }));
  return screen.getByRole('dialog', { name: 'Correct details' });
}
const saveButton = (panel: HTMLElement) => within(panel).getByRole('button', { name: 'Save correction' });

describe('Superadmin: find a patient', () => {
  it('searches when asked, not on each key, because every patient shown is logged', async () => {
    await findPatients('ngozi b&c');
    expect(searches()).toEqual([]);
    submit();
    expect(await screen.findByText('Ngozi Balogun')).toBeInTheDocument();
    expect(searches()).toEqual(['/superadmin/patients/?query=ngozi%20b%26c']);
  });

  it('needs three characters', async () => {
    await findPatients(' ng ');
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
  });

  it('shows which hospitals hold the patient, what is open, and which removed them', async () => {
    await findPatients(); submit();
    const row = (await screen.findByText('Ngozi Balogun')).closest('tr')!;
    expect(row).toHaveTextContent('Demo Clinic (open episode)');
    expect(row).toHaveTextContent('Second Hospital (removed this patient)');
  });

  it('says when matches were left out', async () => {
    result = { count: 57, returned: 20, truncated: true, results: [ngozi] };
    await findPatients(); submit();
    expect(await screen.findByText(/Showing 20 of 57/)).toBeInTheDocument();
  });

  it('says when nobody was found', async () => {
    result = { count: 0, returned: 0, truncated: false, results: [] };
    await findPatients(); submit();
    expect(await screen.findByText('No patient found')).toBeInTheDocument();
  });

  it('coming back from a patient keeps the results without searching again', async () => {
    await findPatients(); submit();
    fireEvent.click(await screen.findByRole('button', { name: 'View HCL-NGOZI1' }));
    await screen.findByRole('heading', { name: 'Ngozi Balogun' });
    expect(window.location.hash).toBe('#records/patient-p-1');
    fireEvent.click(screen.getByRole('button', { name: '← Back to records' }));
    expect(await screen.findByRole('button', { name: 'View HCL-NGOZI1' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'HCL-ID, name or phone' })).toHaveValue('ngozi');
    expect(searches()).toHaveLength(1);
  });
});

describe('Superadmin: correct a patient', () => {
  it('sends only what changed, with the reason, once the patient has agreed', async () => {
    const panel = await openCorrection();
    fireEvent.change(within(panel).getByLabelText('First name'), { target: { value: ' Ngozika ' } });
    expect(saveButton(panel)).toBeDisabled();
    fireEvent.change(within(panel).getByLabelText('Why is this being corrected?'), { target: { value: 'ID card seen' } });
    expect(saveButton(panel)).toBeDisabled();
    fireEvent.click(within(panel).getByRole('checkbox'));
    fireEvent.click(saveButton(panel));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/patients/p-1/', 'PATCH', { first_name: 'Ngozika', reason: 'ID card seen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('Details corrected for HCL-NGOZI1');
  });

  it('a reason alone is not a correction, and a name cannot be blanked', async () => {
    const panel = await openCorrection();
    fireEvent.click(within(panel).getByRole('checkbox'));
    fireEvent.change(within(panel).getByLabelText('Why is this being corrected?'), { target: { value: 'x' } });
    expect(saveButton(panel)).toBeDisabled();
    fireEvent.change(within(panel).getByLabelText('Last name'), { target: { value: ' ' } });
    expect(saveButton(panel)).toBeDisabled();
  });

  it('an emergency record with no surname can still have its date of birth corrected', async () => {
    patient = { ...ngozi, last_name: '' };
    const panel = await openCorrection();
    fireEvent.change(within(panel).getByLabelText('Date of birth'), { target: { value: '1991-01-02' } });
    fireEvent.change(within(panel).getByLabelText('Why is this being corrected?'), { target: { value: 'ID seen' } });
    fireEvent.click(within(panel).getByRole('checkbox'));
    expect(saveButton(panel)).toBeEnabled();
  });

  // Review of #245. A date input reports '' while it is half typed, and 0090 for a two-digit year.
  it.each([['half typed or cleared', ''], ['a two-digit year', '0090-05-04']])('does not save a date of birth that is %s', async (_, value) => {
    const panel = await openCorrection();
    fireEvent.change(within(panel).getByLabelText('Why is this being corrected?'), { target: { value: 'ID seen' } });
    fireEvent.click(within(panel).getByRole('checkbox'));
    fireEvent.change(within(panel).getByLabelText('First name'), { target: { value: 'Ngozika' } });
    expect(saveButton(panel)).toBeEnabled();
    fireEvent.change(within(panel).getByLabelText('Date of birth'), { target: { value } });
    expect(saveButton(panel)).toBeDisabled();
  });

  it('a refusal stays in the panel in the server’s words', async () => {
    dataActionMock.mockRejectedValue(new ClientApiError(400, { details: { date_of_birth: ['Date of birth cannot be in the future.'] } }, 'Validation failed'));
    const panel = await openCorrection();
    fireEvent.change(within(panel).getByLabelText('Date of birth'), { target: { value: '1991-01-02' } });
    fireEvent.change(within(panel).getByLabelText('Why is this being corrected?'), { target: { value: 'ID seen' } });
    fireEvent.click(within(panel).getByRole('checkbox'));
    fireEvent.click(saveButton(panel));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Date of birth cannot be in the future.');
  });
});
