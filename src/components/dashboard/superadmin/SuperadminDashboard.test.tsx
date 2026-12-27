import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup, act } from '@testing-library/react';
import { SuperadminDashboard } from './SuperadminDashboard';
import type { User } from '@/types/auth';
import { formatDate, formatDateTime } from '@/lib/utils';

/**
 * D1 Superadmin pages (sprint plan Thu 13 Aug row) — rebuilt onto the shared
 * shell (DashboardShell/DataTable/SlidePanel) with two new write workflows
 * the old page never had: user invite (POST /auth/users/) and user
 * suspend/activate (DELETE / POST .../activate/). Endpoints verified live
 * against the schema 2026-08-14 before building — see types/dashboard.ts.
 */

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/superadmin',
}));

vi.mock('@/lib/client-api', () => ({
  dataGet: vi.fn(),
  dataAction: vi.fn(),
  dataUpload: vi.fn(),
  dataDownload: vi.fn(),
  redirectToSignin: vi.fn(),
  ClientApiError: class ClientApiError extends Error {
    constructor(public status: number, public data: unknown, message: string) {
      super(message);
      this.name = 'ClientApiError';
    }
  },
}));

import { dataGet, dataAction, dataUpload, dataDownload, ClientApiError } from '@/lib/client-api';
const dataGetMock = vi.mocked(dataGet);
const dataUploadMock = vi.mocked(dataUpload);
const dataDownloadMock = vi.mocked(dataDownload);
const dataActionMock = vi.mocked(dataAction);

const user = {
  id: 'sa1', email: 'admin@healthclouda.com', first_name: 'Zainab', last_name: 'Bello', role: 'SUPERADMIN',
} as unknown as User;

// CAPTURED LIVE 2026-08-29 (FLAG-222) — GET /superadmin/dashboard/.
// Was `{total_organizations, active_organizations, total_users, total_patients}`:
// three of those four fields do not exist, so three tiles rendered '–' against
// real data while this fixture kept the tests green.
const stats = {
  total_users: 4382, total_orgs: 27, active_organizations: 25, total_patients: 3106,
  monthly_revenue: 0, active_records: 900,
};

const activeOrg = {
  id: 'org-1', org_id: 'HCL-NG-DEMO-01', name: 'Demo Clinic', slug: 'demo-clinic', org_type: 'CLINIC',
  email: 'contact@demo-clinic.test', city: 'Lagos', state: 'Lagos', country_name: 'Nigeria',
  is_active: true, is_verified: true, total_staff: 5, total_patients: 21, created_at: '2026-06-01T00:00:00Z',
};
const orgsEnvelope = { count: 1, next: null, previous: null, results: [activeOrg] };

// GET /org/<id>/ (OrganizationOrgAdmin). The two fields that matter here are
// `address` and `country_code`: OrganizationList carries NEITHER, which is why
// the edit panel must prefill from the detail endpoint and not the list row.
const orgDetail = {
  ...activeOrg,
  address: '12 Awolowo Road, Ikoyi',
  country_code: 'NG',
  license_number: 'LIC-001',
  verified_at: '2026-06-02T00:00:00Z',
  total_episodes: 16,
  updated_at: '2026-08-01T00:00:00Z',
  // Backend #293 fields, shaped as captured live 2026-10-24. verified_by is
  // null with verified_at set: true of every org on dev today.
  verified_by: null,
  staff_by_role: { DOCTOR: 2, NURSE: 1, ORGANIZATION_ADMIN: 1, RECEPTIONIST: 1 },
  org_admins: [{ id: 'u-9', email: 'ngozi@demo-clinic.test', full_name: 'Ngozi Eze', role: 'ORGANIZATION_ADMIN' }],
};

const pendingUser = {
  id: 'u-1', first_name: 'Chidi', last_name: 'Okafor', email: 'chidi@demo-clinic.test', role: 'DOCTOR',
  is_active: true, last_login: null, date_joined: '2026-08-10T00:00:00Z', organization: { id: 'org-1', name: 'Demo Clinic', org_id: 'HCL-NG-DEMO-01' },
};
const activeUser = {
  id: 'u-2', first_name: 'Amara', last_name: 'Nwosu', email: 'amara@demo-clinic.test', role: 'NURSE',
  is_active: true, last_login: '2026-08-13T09:00:00Z', date_joined: '2026-07-01T00:00:00Z', organization: { id: 'org-1', name: 'Demo Clinic', org_id: 'HCL-NG-DEMO-01' },
};
const usersEnvelope = { count: 2, next: null, previous: null, results: [pendingUser, activeUser] };
// w5-b2 / backend FLAG-647: a suspended user who never signed in, exactly the
// shape of all 8 suspended users on dev. Kept out of usersEnvelope so the other
// Users tests keep their two rows.
const suspendedUser = {
  id: 'u-3', first_name: 'Sani', last_name: 'Bello', email: 'sani@demo-clinic.test', role: 'NURSE',
  is_active: false, is_suspended: true, last_login: null, date_joined: '2026-08-01T00:00:00Z',
  organization: { id: 'org-1', name: 'Demo Clinic', org_id: 'HCL-NG-DEMO-01' },
};
// Review of #219: switched off WITHOUT being suspended (an org admin deactivating
// one staff member does this), never signed in. Not "Invite pending", no Resend.
const inactiveUser = {
  id: 'u-4', first_name: 'Ife', last_name: 'Adeola', email: 'ife@demo-clinic.test', role: 'RECEPTIONIST',
  is_active: false, is_suspended: false, last_login: null, date_joined: '2026-08-02T00:00:00Z',
  organization: { id: 'org-1', name: 'Demo Clinic', org_id: 'HCL-NG-DEMO-01' },
};
const suspendedDetail = { ...suspendedUser, phone: null, force_password_change: true, password_changed_at: null };

// GET /auth/users/<id>/ (UserDetail, live schema 2026-10-24): the list fields
// plus force_password_change and password_changed_at.
const activeUserDetail = {
  ...activeUser, phone: '+2348011111111',
  force_password_change: false, password_changed_at: '2026-07-02T10:00:00Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  dataGetMock.mockImplementation(async (path: string) => {
    if (path.startsWith('/org/org-')) return orgDetail;
    if (path.startsWith('/org/')) return orgsEnvelope;
    if (path === '/auth/users/u-2/') return activeUserDetail;
    if (path.startsWith('/auth/users/')) return usersEnvelope;
    return { count: 0, next: null, previous: null, results: [] };
  });
  dataActionMock.mockResolvedValue({});
});

/** Suspend the organisation on screen, giving the reason the dialog asks for. */
function suspendOrg() {
  fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox', { name: /reason/i }), { target: { value: ' licence withdrawn ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
}

async function openPage(name: string, expectText: string) {
  render(<SuperadminDashboard user={user} initialStats={stats} />);
  fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(screen.getByText(expectText)).toBeInTheDocument());
}

// w2-k1: "View" opens the organisation's detail view; Edit is a button on it.
async function openOrgDetail() {
  await openPage('Organisations', 'Demo Clinic');
  fireEvent.click(screen.getByRole('button', { name: 'View' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Demo Clinic', level: 2 })).toBeInTheDocument());
  await waitFor(() => expect(screen.getByText('12 Awolowo Road, Ikoyi')).toBeInTheDocument());
}

describe('Superadmin — Overview', () => {
  // The server ignores `?page_size=` and returns its own page of 20 (measured
  // against api-dev 2026-08-17, FLAG-013), so "Recent Organisations" has to cap
  // client-side. The single-org fixture hid this: it only shows above 5.
  it('caps Recent Organisations at 5 even when the server returns a full page', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...activeOrg, id: `org-${i + 1}`, name: `Clinic ${i + 1}`, slug: `clinic-${i + 1}`,
    }));
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/org/org-')) return orgDetail;
      if (path.startsWith('/org/')) return { count: 20, next: null, previous: null, results: many };
      return { count: 0, next: null, previous: null, results: [] };
    });

    render(<SuperadminDashboard user={user} initialStats={stats} />);
    await waitFor(() => expect(screen.getByText('Clinic 1')).toBeInTheDocument());
    expect(screen.getByText('Clinic 5')).toBeInTheDocument();
    expect(screen.queryByText('Clinic 6')).not.toBeInTheDocument();
  });
});

// GET /superadmin/health/ — shape from backend #294 (read from its source, not a
// live capture: Railway builds were paused, so #294 wasn't deployed yet). It
// answers 503 WITH this same body when any service errors.
const healthy = {
  status: 'healthy', timestamp: '2026-10-22T19:00:00Z',
  services: {
    database: { status: 'ok', engine: 'postgresql' },
    cache: { status: 'ok' },
    worker: { status: 'ok', workers: 1 },
    storage: { status: 'ok' },
  },
  system: { python_version: '3.11.9', django_version: '4.2.27' },
  records: { organizations: 27, users: 4382, patients: 3106, episodes: 900, referrals: 41 },
};
const workerDown = {
  ...healthy, status: 'unhealthy',
  services: { ...healthy.services, worker: { status: 'error', error: 'No background worker replied' } },
};

describe('Superadmin — Overview: System Health card (b5)', () => {
  function withHealth(health: unknown) {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/superadmin/health/')) {
        if (health instanceof Error) throw health;
        return health;
      }
      if (path.startsWith('/org/')) return orgsEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
  }

  it('shows Healthy and one OK row per service from GET /superadmin/health/', async () => {
    withHealth(healthy);
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    const card = await screen.findByRole('region', { name: 'System Health' });
    await waitFor(() => expect(within(card).getByText('Healthy')).toBeInTheDocument());
    for (const name of ['Database', 'Cache (Redis)', 'Background worker', 'File storage']) {
      expect(within(card).getByText(name)).toBeInTheDocument();
    }
    expect(within(card).getAllByText('OK')).toHaveLength(4);
    expect(within(card).getByText(/django 4\.2\.27/i)).toBeInTheDocument();
    expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('/superadmin/health/'));
  });

  // The 503 carries the per-service report. A card that treated every non-2xx as
  // "couldn't load" would hide WHICH service is down, the one thing it is for.
  it('reads the 503 body: shows Unhealthy and names the failed service', async () => {
    withHealth(new ClientApiError(503, workerDown, 'Service unavailable'));
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    const card = await screen.findByRole('region', { name: 'System Health' });
    await waitFor(() => expect(within(card).getByText('Unhealthy')).toBeInTheDocument());
    expect(within(card).getByText('No background worker replied')).toBeInTheDocument();
    expect(within(card).getAllByText('OK')).toHaveLength(3);
    expect(within(card).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows "Not configured" in neutral, not as a failure', async () => {
    withHealth({ ...healthy, services: { ...healthy.services, worker: { status: 'not_configured' } } });
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    const card = await screen.findByRole('region', { name: 'System Health' });
    await waitFor(() => expect(within(card).getByText('Not configured')).toBeInTheDocument());
    expect(within(card).getByText('Healthy')).toBeInTheDocument();
  });

  // No report at all means the backend itself didn't answer: that IS the outage signal.
  it('says no report was available, with a retry, when the server does not answer', async () => {
    withHealth(new Error('Network down'));
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    const card = await screen.findByRole('region', { name: 'System Health' });
    expect(await within(card).findByRole('alert')).toHaveTextContent(/could not get a health report/i);
    expect(within(card).getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  // dev ran the pre-#294 backend when this was built (Railway builds paused): its
  // body has no `services`. The card must degrade, not take the overview down.
  it('handles a reply without a service report without breaking the overview', async () => {
    withHealth({ status: 'healthy', database: { status: 'connected' } });
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    const card = await screen.findByRole('region', { name: 'System Health' });
    expect(await within(card).findByRole('alert')).toHaveTextContent(/could not get a health report/i);
    expect(await screen.findByText('Demo Clinic')).toBeInTheDocument();
  });

  // A status this card doesn't know (an older shape, or a new one like 'degraded')
  // used to reach StatusBadge as undefined and crash the whole overview.
  it('shows an unknown service status as "Unknown" without breaking the overview', async () => {
    withHealth({ ...healthy, services: { ...healthy.services, worker: { status: 'degraded' } } });
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    const card = await screen.findByRole('region', { name: 'System Health' });
    await waitFor(() => expect(within(card).getByText('Unknown')).toBeInTheDocument());
    expect(within(card).getAllByText('OK')).toHaveLength(3);
    expect(await screen.findByText('Demo Clinic')).toBeInTheDocument();
  });

  // Once a report has arrived, a service it leaves out is "Not reported", not the
  // loading ellipsis: "…" forever reads as still checking.
  it('shows a service missing from the report as "Not reported", not as still loading', async () => {
    const { worker: _omitted, ...withoutWorker } = healthy.services;
    withHealth({ ...healthy, services: withoutWorker });
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    const card = await screen.findByRole('region', { name: 'System Health' });
    await waitFor(() => expect(within(card).getByText('Not reported')).toBeInTheDocument());
    expect(within(card).queryByText('…')).not.toBeInTheDocument();
  });
});

describe('Superadmin — Organisations page', () => {
  it('lists organisations from the real /org/ envelope', async () => {
    await openPage('Organisations', 'Demo Clinic');
    expect(screen.getByText('demo-clinic')).toBeInTheDocument();
  });

  it('opens the Add Organisation panel and submits POST /org/', async () => {
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: /add organisation/i }));
    const panel = screen.getByRole('dialog');
    fireEvent.change(within(panel).getByLabelText(/organisation name/i), { target: { value: 'New Clinic' } });
    fireEvent.change(within(panel).getByLabelText('Email'), { target: { value: 'new@clinic.test' } });
    // Type has no default since group 4b.
    fireEvent.change(within(panel).getByLabelText('Type'), { target: { value: 'CLINIC' } });
    fireEvent.change(within(panel).getByLabelText(/address/i), { target: { value: '1 Main St' } });
    fireEvent.change(within(panel).getByLabelText(/city/i), { target: { value: 'Abuja' } });
    fireEvent.change(within(panel).getByLabelText(/state/i), { target: { value: 'FCT' } });

    fireEvent.click(within(panel).getByRole('button', { name: /^add organisation$/i }));

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith('/org/', 'POST', expect.objectContaining({ name: 'New Clinic', email: 'new@clinic.test' }));
    });
  });

  it('prefills the edit panel from GET /org/<id>/, so the stored address is visible', async () => {
    await openOrgDetail();
    dataGetMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith('/org/org-1/'));
    const panel = screen.getByRole('dialog');
    await waitFor(() => {
      expect(within(panel).getByLabelText(/address/i)).toHaveValue('12 Awolowo Road, Ikoyi');
    });
  });

  it('edit PATCHes only what changed and never blanks the untouched address', async () => {
    await openOrgDetail();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const panel = screen.getByRole('dialog');
    await waitFor(() => expect(within(panel).getByLabelText(/address/i)).toHaveValue('12 Awolowo Road, Ikoyi'));

    // Change only the phone — the classic "admin corrects a phone number" edit.
    fireEvent.change(within(panel).getByLabelText(/phone/i), { target: { value: '+2348000000000' } });
    fireEvent.click(within(panel).getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith('/org/org-1/', 'PATCH', { phone: '+2348000000000' });
    });
    const body = dataActionMock.mock.calls[0][2] as Record<string, unknown>;
    expect(body).not.toHaveProperty('address');
    expect(body).not.toHaveProperty('country_code');
  });

  it('blocks Save while the detail fetch is still in flight', async () => {
    await openOrgDetail();
    let release: (v: unknown) => void = () => {};
    dataGetMock.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    const panel = screen.getByRole('dialog');
    expect(within(panel).getByRole('button', { name: /save changes/i })).toBeDisabled();
    release(orgDetail);
    await waitFor(() => expect(within(panel).getByRole('button', { name: /save changes/i })).toBeEnabled());
  });

  it('gives the organisations search box an accessible name', async () => {
    await openPage('Organisations', 'Demo Clinic');
    expect(screen.getByRole('textbox', { name: /search organisations/i })).toBeInTheDocument();
  });

  it('suspending an organisation needs a reason, and a refused one keeps the dialog and the text', async () => {
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    const dialog = screen.getByRole('dialog');
    const go = within(dialog).getByRole('button', { name: 'Suspend' });
    const box = within(dialog).getByRole('textbox', { name: /reason/i });
    expect(go).toBeDisabled();
    fireEvent.change(box, { target: { value: '   ' } });
    expect(go).toBeDisabled();
    dataActionMock.mockRejectedValueOnce(new ClientApiError(400, { code: 'BAD_REQUEST', details: { reason: ['Too long.'] }, error: 'reason: Too long.' }, 'reason: Too long.'));
    fireEvent.change(box, { target: { value: 'because' } });
    fireEvent.click(go);
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Too long.'));
    expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: /reason/i })).toHaveValue('because');
    // Reopened, it starts empty.
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: /reason/i })).toHaveValue('');
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).toBeNull();
  });

  it('activating an organisation asks for no reason', async () => {
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/org/') ? { ...orgsEnvelope, results: [{ ...activeOrg, is_active: false }] } : { count: 0, next: null, previous: null, results: [] });
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));
    const dialog = await screen.findByRole('dialog', { name: 'Activate Organisation' });
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Activate' })).toBeEnabled();
  });

  it('suspend action still calls the superadmin suspend endpoint, not generic org DELETE', async () => {
    await openPage('Organisations', 'Demo Clinic');
    suspendOrg();
    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith('/superadmin/organizations/org-1/suspend/', 'POST', { reason: 'licence withdrawn' });
    });
  });
});

/**
 * Stand-up w2-k1. "View" used to open the edit form. It now opens a detail view
 * built on backend #293's org detail fields and `/auth/users/?organization=`,
 * both captured live 2026-10-24.
 */
describe('Superadmin — organisation detail view (w2-k1)', () => {
  it('"View" opens the detail view, not the edit form, and reads the org and its staff', async () => {
    await openOrgDetail();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(dataGetMock).toHaveBeenCalledWith('/org/org-1/');
    expect(dataGetMock).toHaveBeenCalledWith(expect.stringMatching(/^\/auth\/users\/\?.*organization=org-1/));
    expect(screen.getByText('HCL-NG-DEMO-01')).toBeInTheDocument();
  });

  it('shows staff, patient and episode counts', async () => {
    await openOrgDetail();
    for (const [label, value] of [['Active staff', '5'], ['Patients', '21'], ['Episodes', '16']]) {
      const card = screen.getByText(label, { selector: 'p, span, div' }).closest('div.rounded-card') as HTMLElement;
      expect(card).toHaveTextContent(value);
    }
  });

  it('says the verifier was not recorded when verified_at is set but verified_by is null', async () => {
    await openOrgDetail();
    const verification = screen.getByRole('region', { name: 'Verification' });
    expect(verification).toHaveTextContent(/verified on 02 Jun 2026/i);
    expect(verification).toHaveTextContent(/verifier not recorded/i);
  });

  it('names the verifier when the backend recorded one', async () => {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path === '/org/org-1/') return { ...orgDetail, verified_by: { id: 'sa1', email: 'admin@healthclouda.com', full_name: 'Zainab Bello', role: 'SUPERADMIN' } };
      if (path.startsWith('/org/')) return orgsEnvelope;
      if (path.startsWith('/auth/users/')) return usersEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
    await openOrgDetail();
    expect(screen.getByRole('region', { name: 'Verification' })).toHaveTextContent(/by Zainab Bello/);
  });

  it('lists the org admins, and warns when there are none', async () => {
    await openOrgDetail();
    const admins = screen.getByRole('region', { name: 'Organisation admins' });
    expect(within(admins).getByText('Ngozi Eze')).toBeInTheDocument();
    expect(within(admins).getByText('ngozi@demo-clinic.test')).toBeInTheDocument();

    cleanupAndRenderWith({ ...orgDetail, org_admins: [] });
    await openOrgDetail();
    expect(screen.getByRole('region', { name: 'Organisation admins' })).toHaveTextContent(/no organisation admin/i);
  });

  it('shows staff by role, with readable role names', async () => {
    await openOrgDetail();
    const byRole = screen.getByRole('region', { name: 'Staff by role' });
    expect(byRole).toHaveTextContent('Doctor2');
    expect(byRole).toHaveTextContent('Org Admin1');
  });

  it('lists the staff from /auth/users/?organization=<id>', async () => {
    await openOrgDetail();
    const staff = screen.getByRole('region', { name: 'Staff' });
    await waitFor(() => expect(within(staff).getByText('Amara Nwosu')).toBeInTheDocument());
  });

  it('Back returns to the organisations table', async () => {
    await openOrgDetail();
    fireEvent.click(screen.getByRole('button', { name: /back to organisations/i }));
    expect(screen.getByRole('textbox', { name: /search organisations/i })).toBeInTheDocument();
  });

  it('suspending from the detail view uses the superadmin endpoint and re-reads the org', async () => {
    await openOrgDetail();
    dataGetMock.mockClear();
    suspendOrg();
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/superadmin/organizations/org-1/suspend/', 'POST', { reason: 'licence withdrawn' }));
    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith('/org/org-1/'));
  });

  // Found in @Bastoh's browser pass on #205: after Suspend the tile said 0 staff
  // but the Staff table still listed everyone as Active, because only the org
  // was re-read. Suspending an org deactivates all of its staff (backend), so
  // the table must re-read too.
  it('re-reads the Staff table after Suspend, so it matches the tile', async () => {
    await openOrgDetail();
    const staffRow = () => within(screen.getByRole('region', { name: 'Staff' })).getByText('Amara Nwosu').closest('tr') as HTMLElement;
    // "before" must be Active, not merely contain "active" (which "Inactive" does).
    await waitFor(() => expect(staffRow()).not.toHaveTextContent(/inactive/i));
    expect(staffRow()).toHaveTextContent('Active'); // cells run together, so no \b

    // From here on the backend reports the suspended state.
    dataGetMock.mockImplementation(async (path: string) => {
      if (path === '/org/org-1/') return { ...orgDetail, is_active: false, total_staff: 0, staff_by_role: {} };
      if (path.startsWith('/org/')) return { ...orgsEnvelope, results: [{ ...activeOrg, is_active: false }] };
      if (path.startsWith('/auth/users/')) {
        return { ...usersEnvelope, results: usersEnvelope.results.map((u) => ({ ...u, is_active: false })) };
      }
      return { count: 0, next: null, previous: null, results: [] };
    });
    suspendOrg();

    await waitFor(() => expect(screen.getByRole('region', { name: 'Staff by role' })).toHaveTextContent(/no active staff/i));
    await waitFor(() => expect(staffRow()).toHaveTextContent(/inactive/i));
  });

  // Found in the browser walk of #205 (predates it): the toast was built as
  // `${action}d`, so it read "suspendd" and "verifyd".
  it('confirms in plain English: "Organisation suspended successfully"', async () => {
    await openOrgDetail();
    suspendOrg();
    // The Toaster isn't rendered here; the message lands in the toast store.
    const { useToastStore } = await import('@/store/toast');
    await waitFor(() => expect(useToastStore.getState().toasts.map((t) => t.message))
      .toContain('Organisation suspended successfully'));
  });

  it('the Suspend confirmation says the staff will be deactivated', async () => {
    await openOrgDetail();
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/every staff member at this organisation will be deactivated/i);
  });

  // Review of #205: useApi keeps the previous data while the next path loads,
  // so View B briefly rendered A's page, with Suspend bound to A. Suspending
  // in that window would deactivate every staff member at the wrong org.
  it('opening a second organisation never shows the first one while it loads', async () => {
    const otherOrg = { ...activeOrg, id: 'org-2', org_id: 'HCL-NG-OTHER-02', name: 'Other Clinic', slug: 'other-clinic' };
    dataGetMock.mockImplementation(async (path: string) => {
      if (path === '/org/org-1/') return orgDetail;
      if (path === '/org/org-2/') return new Promise(() => {}); // still loading
      if (path.startsWith('/org/')) return { ...orgsEnvelope, count: 2, results: [activeOrg, otherOrg] };
      if (path.startsWith('/auth/users/')) return usersEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
    await openPage('Organisations', 'Other Clinic');
    fireEvent.click(screen.getAllByRole('button', { name: 'View' })[0]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Demo Clinic', level: 2 })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /back to organisations/i }));
    fireEvent.click((await screen.findAllByRole('button', { name: 'View' }))[1]);

    expect(screen.getByText(/loading organisation/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Demo Clinic', level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspend' })).not.toBeInTheDocument();
  });

  // Review of #205: org_admins counts ACTIVE admins only, and suspending an org
  // deactivates all of its staff, so every suspended org looked admin-less.
  it('does not warn "no organisation admin" on a suspended organisation', async () => {
    cleanupAndRenderWith({ ...orgDetail, is_active: false, total_staff: 0, staff_by_role: {}, org_admins: [] });
    await openOrgDetail();
    const admins = screen.getByRole('region', { name: 'Organisation admins' });
    expect(admins).not.toHaveTextContent(/nobody at this organisation/i);
    expect(admins).toHaveTextContent(/suspended/i);
  });

  // Review of #205: staging's backend does not send the #293 fields yet.
  it('renders without the #293 fields instead of crashing', async () => {
    const { staff_by_role: _r, org_admins: _a, ...older } = orgDetail;
    cleanupAndRenderWith(older);
    await openOrgDetail();
    expect(screen.getByRole('region', { name: 'Staff by role' })).toBeInTheDocument();
  });

  it('calls the staff tile "Active staff", since it counts active staff only', async () => {
    await openOrgDetail();
    expect(screen.getByText('Active staff')).toBeInTheDocument();
  });

  it('shows a deactivated staff member who never signed in as Inactive, not "Invite pending"', async () => {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path === '/org/org-1/') return orgDetail;
      if (path.startsWith('/org/')) return orgsEnvelope;
      if (path.startsWith('/auth/users/')) return { ...usersEnvelope, results: [{ ...pendingUser, is_active: false }] };
      return { count: 0, next: null, previous: null, results: [] };
    });
    await openOrgDetail();
    const staff = screen.getByRole('region', { name: 'Staff' });
    const row = (await within(staff).findByText('Chidi Okafor')).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent(/inactive/i);
    expect(row).not.toHaveTextContent(/invite pending/i);
  });
});

function cleanupAndRenderWith(detail: Record<string, unknown>) {
  cleanup();
  dataGetMock.mockImplementation(async (path: string) => {
    if (path === '/org/org-1/') return detail;
    if (path.startsWith('/org/')) return orgsEnvelope;
    if (path.startsWith('/auth/users/')) return usersEnvelope;
    return { count: 0, next: null, previous: null, results: [] };
  });
}

/**
 * FLAG-205 correction. The Role dropdown was dropped from this page while
 * building D1, on the reasoning that `?role=` was absent from the live schema
 * and would therefore be silently ignored (the GLOBAL-2 / FLAG-004 class).
 *
 * That reasoning was wrong. @Qeeyat measured it against `api-dev` 2026-08-19:
 * `/auth/users/?role=DOCTOR` narrows 7 → 2, while `?is_active=true` on the same
 * endpoint returned all 7 — so an unknown param IS silently ignored here, which
 * is what makes the `?role=` result real filtering rather than coincidence.
 * (Since backend #293, `?is_active=` is honoured too and all four filters are
 * published — see the w2-k2 block below.)
 *
 * These tests can only prove we send the param; that it is HONOURED rests on
 * that live measurement, recorded in FLAG-205 and HANDOFF.md.
 */
describe('Superadmin — Users page: role filter (FLAG-205)', () => {
  it('sends ?role= when a role is chosen', async () => {
    await openPage('Users', 'Chidi Okafor');
    dataGetMock.mockClear();

    fireEvent.change(screen.getByLabelText(/filter by role/i), { target: { value: 'DOCTOR' } });

    await waitFor(() => {
      expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('role=DOCTOR'));
    });
  });

  it('combines the role filter with an active search rather than replacing it', async () => {
    await openPage('Users', 'Chidi Okafor');
    fireEvent.change(screen.getByRole('textbox', { name: /search users/i }), { target: { value: 'chidi' } });
    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('search=chidi')));

    dataGetMock.mockClear();
    fireEvent.change(screen.getByLabelText(/filter by role/i), { target: { value: 'NURSE' } });

    await waitFor(() => {
      const paths = dataGetMock.mock.calls.map(([p]) => p as string);
      expect(paths.some((p) => p.includes('role=NURSE') && p.includes('search=chidi'))).toBe(true);
    });
  });

  it('clearing the role filter drops the param entirely', async () => {
    await openPage('Users', 'Chidi Okafor');
    fireEvent.change(screen.getByLabelText(/filter by role/i), { target: { value: 'DOCTOR' } });
    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('role=DOCTOR')));

    dataGetMock.mockClear();
    fireEvent.change(screen.getByLabelText(/filter by role/i), { target: { value: '' } });

    await waitFor(() => expect(dataGetMock).toHaveBeenCalled());
    for (const [path] of dataGetMock.mock.calls) {
      expect(path).not.toContain('role=');
    }
  });

  it('changing the role filter never requests a stale page number', async () => {
    // usePaginatedList resets to page 1 during render when the endpoint changes
    // (#78). Asserting across EVERY recorded call, not just the last, is what
    // catches an effect-based reset that fires after the bad request goes out.
    await openPage('Users', 'Chidi Okafor');
    dataGetMock.mockClear();

    fireEvent.change(screen.getByLabelText(/filter by role/i), { target: { value: 'DOCTOR' } });

    await waitFor(() => expect(dataGetMock).toHaveBeenCalled());
    for (const [path] of dataGetMock.mock.calls) {
      expect(path).not.toContain('page=2');
    }
  });
});

/**
 * Stand-up w2-k2. Backend #293 published `?is_active=` and `?organization=` on
 * /auth/users/. Measured on api-dev 2026-10-24 as superadmin, against a control
 * (`?nonsense_param=1` → 10 of 10): is_active=false → 0, organization=<id> → 1,
 * organization=<unknown uuid> → 0, organization=not-a-uuid → 400. So both are
 * really honoured, and these tests pin that we send them.
 */
describe('Superadmin — Users page: status and organisation filters (w2-k2)', () => {
  it('sends ?is_active=false for Suspended and ?is_active=true for Active', async () => {
    await openPage('Users', 'Chidi Okafor');
    dataGetMock.mockClear();
    fireEvent.change(screen.getByLabelText(/filter by status/i), { target: { value: 'false' } });
    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('is_active=false')));

    dataGetMock.mockClear();
    fireEvent.change(screen.getByLabelText(/filter by status/i), { target: { value: 'true' } });
    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('is_active=true')));
  });

  it('lists organisations to filter by, and sends ?organization=<id> with the other filters', async () => {
    await openPage('Users', 'Chidi Okafor');
    const orgFilter = screen.getByLabelText(/filter by organisation/i);
    await waitFor(() => expect(within(orgFilter).getByRole('option', { name: 'Demo Clinic' })).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/filter by role/i), { target: { value: 'DOCTOR' } });
    dataGetMock.mockClear();
    fireEvent.change(orgFilter, { target: { value: 'org-1' } });

    await waitFor(() => {
      const paths = dataGetMock.mock.calls.map(([p]) => p as string);
      expect(paths.some((p) => p.startsWith('/auth/users/?') && p.includes('organization=org-1') && p.includes('role=DOCTOR'))).toBe(true);
    });
  });

  it('"All" drops the status and organisation params entirely', async () => {
    await openPage('Users', 'Chidi Okafor');
    fireEvent.change(screen.getByLabelText(/filter by status/i), { target: { value: 'false' } });
    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('is_active=false')));

    dataGetMock.mockClear();
    fireEvent.change(screen.getByLabelText(/filter by status/i), { target: { value: '' } });
    await waitFor(() => expect(dataGetMock).toHaveBeenCalled());
    for (const [path] of dataGetMock.mock.calls) {
      expect(path).not.toContain('is_active=');
      expect(path).not.toContain('organization=');
    }
    // w5-b2: "All" means everyone, suspended users included (owner, 2026-11-18).
    expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('include_suspended=true'));
  });

  it('opts in to suspended users only for "All", not for Active or Suspended', async () => {
    await openPage('Users', 'Chidi Okafor');
    for (const value of ['true', 'false']) {
      dataGetMock.mockClear();
      fireEvent.change(screen.getByLabelText(/filter by status/i), { target: { value } });
      await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining(`is_active=${value}`)));
      for (const [path] of dataGetMock.mock.calls) expect(path).not.toContain('include_suspended');
    }
  });

  it('says to adjust the filters when a filter, not a search, empties the list', async () => {
    await openPage('Users', 'Chidi Okafor');
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/org/')) return orgsEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
    fireEvent.change(screen.getByLabelText(/filter by status/i), { target: { value: 'false' } });
    await waitFor(() => expect(screen.getByText(/adjusting your search or filters/i)).toBeInTheDocument());
  });
});

describe('Superadmin — user detail panel (w2-k2)', () => {
  async function openDetail() {
    await openPage('Users', 'Amara Nwosu');
    fireEvent.click(screen.getByRole('button', { name: /view details for amara nwosu/i }));
    const panel = screen.getByRole('dialog');
    await waitFor(() => expect(within(panel).getByText('+2348011111111')).toBeInTheDocument());
    return panel;
  }

  it('opens from the user name and reads GET /auth/users/<id>/', async () => {
    const panel = await openDetail();
    expect(dataGetMock).toHaveBeenCalledWith('/auth/users/u-2/');
    expect(within(panel).getByText('amara@demo-clinic.test')).toBeInTheDocument();
    expect(within(panel).getByText('Demo Clinic')).toBeInTheDocument();
  });

  it('shows the account facts the list cannot: password last changed and whether a change is due', async () => {
    const panel = await openDetail();
    expect(within(panel).getByText('Password last changed')).toBeInTheDocument();
    expect(within(panel).getByText('Must change password at next sign-in')).toBeInTheDocument();
    expect(within(panel).getByText('No')).toBeInTheDocument();
  });

  it('suspends from the panel through the same confirmed DELETE as the table', async () => {
    const panel = await openDetail();
    fireEvent.click(within(panel).getByRole('button', { name: 'Suspend' }));
    const confirm = screen.getAllByRole('dialog').find((d) => d !== panel)!;
    fireEvent.change(within(confirm).getByRole('textbox', { name: /reason/i }), { target: { value: 'left the clinic' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/auth/users/u-2/suspend/', 'POST', { reason: 'left the clinic' }));
  });

  // w5-b1 / FLAG-252: backend #309 emails the user a one-time link; the admin
  // never sees a password. The reset also signs the user out everywhere, so it
  // goes through a confirm dialog that says so.
  async function openResetConfirm() {
    const panel = await openDetail();
    fireEvent.click(within(panel).getByRole('button', { name: /reset password/i }));
    const confirm = screen.getAllByRole('dialog').find((d) => d !== panel)!;
    expect(confirm.textContent).toMatch(/signed out on every device/i);
    return confirm;
  }

  it('Reset password confirms, then POSTs /auth/users/<id>/send-password-reset/', async () => {
    const confirm = await openResetConfirm();
    fireEvent.click(within(confirm).getByRole('button', { name: /send reset link/i }));
    await waitFor(() => expect(dataActionMock)
      .toHaveBeenCalledWith('/auth/users/u-2/send-password-reset/', 'POST', undefined));
    const { useToastStore } = await import('@/store/toast');
    await waitFor(() => expect(useToastStore.getState().toasts.map((t) => t.message))
      .toContain('Password reset link sent'));
  });

  it('a throttled reset (429) shows the message and does not retry', async () => {
    const { useToastStore } = await import('@/store/toast');
    useToastStore.setState({ toasts: [] }); // earlier tests leave toasts in the store
    dataActionMock.mockRejectedValueOnce(
      new ClientApiError(429, null, 'Too many requests. Please try again shortly.'));
    const confirm = await openResetConfirm();
    fireEvent.click(within(confirm).getByRole('button', { name: /send reset link/i }));
    await waitFor(() => expect(useToastStore.getState().toasts.map((t) => t.message))
      .toContain('Too many requests. Please try again shortly.'));
    expect(useToastStore.getState().toasts.map((t) => t.message)).not.toContain('Password reset link sent');
    expect(dataActionMock.mock.calls.filter(([p]) => p === '/auth/users/u-2/send-password-reset/'))
      .toHaveLength(1);
  });

  // Suspended: can't sign in anyway. Pending: never signed in, so "signed out,
  // password stops working" is untrue (Resend in the row is the action).
  // Own account (signed in as sa1): would sign the admin out with a dead password.
  it.each([
    ['a suspended user', { is_active: false }],
    ['an invite-pending user', { last_login: null }],
    ['your own account', { id: 'sa1' }],
  ])('offers no Reset password on %s', async (_label, override) => {
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) =>
      path === '/auth/users/u-2/' ? { ...activeUserDetail, ...override } : base(path));
    const panel = await openDetail();
    // Loaded-anchor is the email: on your own account Suspend is hidden too (#227).
    expect(within(panel).getByText('amara@demo-clinic.test')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /reset password/i })).not.toBeInTheDocument();
  });
});

// GET /contact/contact-list/ (SUPERADMIN): shape from backend #295, which added
// created_at (source, 2026-10-22). Paginated, newest first.
const contactMessage = {
  id: '7c1f2a64-0b8e-4c55-9d1e-2f3a4b5c6d7e',
  first_name: 'Amaka', last_name: 'Eze', email: 'amaka.eze@example.com', phone_number: '08031234567',
  message: 'We run two clinics in Enugu and would like a demo.',
  created_at: '2026-10-20T09:15:00Z',
};

describe('Superadmin — Messages page (w2-b4)', () => {
  function withMessages(envelope: unknown) {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/contact/contact-list/')) return envelope;
      if (path.startsWith('/org/')) return orgsEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
  }

  it('is no longer "Soon": the Messages item can be opened', () => {
    render(<SuperadminDashboard user={user} initialStats={stats} />);
    expect(screen.getByRole('button', { name: 'Messages' })).toBeEnabled();
  });

  it('lists contact-form messages: who, how to reply, what they said and when', async () => {
    withMessages({ count: 1, next: null, previous: null, results: [contactMessage] });
    await openPage('Messages', 'Amaka Eze');

    expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('/contact/contact-list/'));
    expect(screen.getByRole('link', { name: 'amaka.eze@example.com' })).toHaveAttribute('href', 'mailto:amaka.eze@example.com');
    expect(screen.getByText('08031234567')).toBeInTheDocument();
    expect(screen.getByText('We run two clinics in Enugu and would like a demo.')).toBeInTheDocument();
    expect(screen.getByText(formatDateTime(contactMessage.created_at))).toBeInTheDocument(); // the received date
  });

  // Review of #203: the email comes from the PUBLIC contact form, and the
  // backend's validator accepts `x?bcc=...&a=@example.com`. Unencoded, `?`
  // `&` `=` became mailto fields: a hidden Bcc on the superadmin's reply.
  it('a hostile contact-form email cannot add fields to the reply link', async () => {
    const hostile = 'x?bcc=spy%40evil.test&a=@example.com';
    withMessages({ count: 1, next: null, previous: null, results: [{ ...contactMessage, email: hostile }] });
    await openPage('Messages', 'Amaka Eze');
    const href = screen.getByRole('link', { name: hostile }).getAttribute('href')!;
    expect(href.startsWith('mailto:')).toBe(true);
    expect(href.slice('mailto:'.length)).not.toMatch(/[?&=]/);
  });

  it('gives the page a title in the header', async () => {
    withMessages({ count: 1, next: null, previous: null, results: [contactMessage] });
    await openPage('Messages', 'Amaka Eze');
    expect(screen.getByRole('heading', { name: 'Messages', level: 1 })).toBeInTheDocument();
  });

  it('says so when nobody has written in yet', async () => {
    withMessages({ count: 0, next: null, previous: null, results: [] });
    await openPage('Messages', 'No messages yet');
    expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('/contact/contact-list/'));
  });
});

// Group 4c (backend #326): handled state, unread badge, in-app reply, and the bell.
const openMessage = { ...contactMessage, handled_at: null, handled_by_name: null, replies: [] };
const handledMessage = {
  ...contactMessage, id: 'm-2', first_name: 'Bayo', last_name: 'Ade', email: 'bayo@example.com',
  handled_at: '2026-10-21T10:00:00Z', handled_by_name: 'Zainab Bello',
  replies: [{ id: 'r-1', body: 'Thanks Bayo, demo booked.', sent_by_name: 'Zainab Bello', created_at: '2026-10-21T10:00:00Z', email_sent_at: '2026-10-21T10:00:05Z' }],
};

describe('Superadmin — Messages: handled, unread badge and reply (group 4c)', () => {
  function withInbox(opts: { unread?: number; notifs?: unknown[] } = {}) {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path === '/contact/contact-list/unread-count/') return { count: opts.unread ?? 1 };
      if (path.startsWith('/contact/contact-list/?handled=true')) return { count: 1, next: null, previous: null, results: [handledMessage] };
      if (path.startsWith('/contact/contact-list/?handled=false')) return { count: 1, next: null, previous: null, results: [openMessage] };
      if (path.startsWith('/contact/contact-list/')) return { count: 2, next: null, previous: null, results: [openMessage, handledMessage] };
      if (path.startsWith('/auth/me/notifications/')) return { count: 0, next: null, previous: null, results: opts.notifs ?? [] };
      return { count: 0, next: null, previous: null, results: [] };
    });
  }

  it('the Messages tab carries the open count', async () => {
    withInbox({ unread: 3 });
    render(<SuperadminDashboard user={user} initialStats={stats} />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Messages/ })).toHaveTextContent('3'));
  });

  it('shows Open and Handled (and by whom), and the reply that was sent', async () => {
    withInbox();
    await openPage('Messages', 'Amaka Eze');
    const openRow = screen.getByText('Amaka Eze').closest('tr')!;
    const doneRow = screen.getByText('Bayo Ade').closest('tr')!;
    expect(within(openRow).getByText('Open')).toBeInTheDocument();
    expect(within(doneRow).getByText('Handled')).toBeInTheDocument();
    expect(within(doneRow).getByText('by Zainab Bello')).toBeInTheDocument();
    expect(within(doneRow).getByText('Thanks Bayo, demo booked.')).toBeInTheDocument();
    expect(within(doneRow).queryByText(/not sent yet/)).not.toBeInTheDocument();
  });

  it('a reply the provider has not accepted yet says so', async () => {
    withInbox();
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) => path === '/contact/contact-list/?page_size=20'
      ? { count: 1, next: null, previous: null, results: [{ ...openMessage, replies: [{ ...handledMessage.replies[0], email_sent_at: null }] }] }
      : base(path));
    await openPage('Messages', 'Amaka Eze');
    expect(screen.getByText(/Sending… \(not sent yet\)/)).toBeInTheDocument();
  });

  it('the filter asks the server for open or handled only', async () => {
    withInbox();
    await openPage('Messages', 'Amaka Eze');
    fireEvent.change(screen.getByRole('combobox', { name: 'Show' }), { target: { value: 'false' } });
    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('/contact/contact-list/?handled=false')));
    await waitFor(() => expect(screen.queryByText('Bayo Ade')).not.toBeInTheDocument());
  });

  describe('refreshes by itself', () => {
    const notice = { id: 'n-9', message: 'New enquiry from Chidi', notification_type: 'CONTACT_ENQUIRY', is_read: false, created_at: '2026-12-22T09:00:00Z' };
    const late = { ...openMessage, id: 'm-9', first_name: 'Chidi', last_name: 'Obi' };
    let arrived = false;
    let opened = 2;
    beforeEach(() => {
      arrived = false;
      opened = 2;
      withInbox();
      const base = dataGetMock.getMockImplementation()!;
      dataGetMock.mockImplementation(async (path: string) => {
        // One came in and another was handled meanwhile: `count` alone looks unchanged.
        if (path === '/contact/contact-list/unread-count/') return arrived
          ? { count: opened, changed_at: '2026-12-22T09:00:00Z' } : { count: 1, changed_at: '2026-12-21T09:00:00Z' };
        if (path === '/auth/me/notifications/unread-count/') return { count: arrived ? 1 : 0 };
        if (arrived && path.startsWith('/auth/me/notifications/')) return { count: 1, next: null, previous: null, results: [notice] };
        if (arrived && path.startsWith('/contact/contact-list/')) return { count: 3, next: null, previous: null, results: [late, openMessage, handledMessage] };
        return base(path);
      });
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
    const badge = () => screen.getByRole('button', { name: /Messages/ });
    // The first counts to arrive refetch the lists once; let that land.
    const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(100); });
    const pass30s = () => act(async () => { await vi.advanceTimersByTimeAsync(30_000); });

    it('a new enquiry reaches the badge, the bell and the open list without a reload', async () => {
      await openPage('Messages', 'Amaka Eze');
      await waitFor(() => expect(badge()).toHaveTextContent('1'));
      arrived = true;
      dataGetMock.mockClear();
      await pass30s();
      await waitFor(() => expect(badge()).toHaveTextContent('2'));
      expect(await screen.findByText('Chidi Obi')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
      expect(await screen.findByText('New enquiry from Chidi')).toBeInTheDocument();
      // A timer must never count as the person being active, or an abandoned screen stays signed in.
      expect(dataGetMock.mock.calls.length).toBeGreaterThan(0);
      for (const [, opts] of dataGetMock.mock.calls) expect(opts).toEqual({ background: true });
    });

    it('the open list follows any change, even when the count stays the same', async () => {
      opened = 1;
      await openPage('Messages', 'Amaka Eze');
      await waitFor(() => expect(badge()).toHaveTextContent('1'));
      await settle();
      arrived = true;
      await pass30s();
      expect(await screen.findByText('Chidi Obi')).toBeInTheDocument();
      expect(badge()).toHaveTextContent('1');
    });

    it('the timer asks for counts only; the bell list is fetched when something changed', async () => {
      // Reading the list is logged as a person's action, so a timer must not do it.
      render(<SuperadminDashboard user={user} initialStats={stats} />);
      await waitFor(() => expect(badge()).toHaveTextContent('1'));
      await pass30s();
      dataGetMock.mockClear();
      await pass30s();
      expect(dataGetMock.mock.calls.map(([p]) => p).sort()).toEqual([
        '/auth/me/notifications/unread-count/', '/contact/contact-list/unread-count/',
      ]);
    });

    it('asks nothing while the tab is hidden, and catches up when it is shown', async () => {
      render(<SuperadminDashboard user={user} initialStats={stats} />);
      await waitFor(() => expect(badge()).toHaveTextContent('1'));
      await settle();
      const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      arrived = true;
      dataGetMock.mockClear();
      await pass30s();
      expect(dataGetMock).not.toHaveBeenCalled();
      visible.mockReturnValue('visible');
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await waitFor(() => expect(badge()).toHaveTextContent('2'));
    });
  });

  it('Mark handled posts, Reopen deletes, and both refresh the badge', async () => {
    withInbox();
    await openPage('Messages', 'Amaka Eze');
    const before = dataGetMock.mock.calls.filter(([p]) => p === '/contact/contact-list/unread-count/').length;

    fireEvent.click(within(screen.getByText('Amaka Eze').closest('tr')!).getByRole('button', { name: 'Mark handled' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith(`/contact/${openMessage.id}/handled/`, 'POST', undefined));
    fireEvent.click(within(screen.getByText('Bayo Ade').closest('tr')!).getByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/contact/m-2/handled/', 'DELETE', undefined));

    await waitFor(() => expect(
      dataGetMock.mock.calls.filter(([p]) => p === '/contact/contact-list/unread-count/').length,
    ).toBeGreaterThan(before));
  });

  it('Reply: says where it goes, needs text, and sends the trimmed text', async () => {
    withInbox();
    await openPage('Messages', 'Amaka Eze');
    fireEvent.click(within(screen.getByText('Amaka Eze').closest('tr')!).getByRole('button', { name: 'Reply' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/amaka\.eze@example\.com/)).toBeInTheDocument();
    expect(within(dialog).getByText(/comes back to the team inbox/)).toBeInTheDocument();

    const send = within(dialog).getByRole('button', { name: 'Send reply' });
    fireEvent.change(within(dialog).getByLabelText('Your reply'), { target: { value: '   ' } });
    expect(send).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Your reply'), { target: { value: '  Happy to help.  ' } });
    fireEvent.click(send);
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith(
      `/contact/${openMessage.id}/reply/`, 'POST', { body: 'Happy to help.' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a refused reply keeps the dialog open with the text and the reason', async () => {
    withInbox();
    dataActionMock.mockRejectedValueOnce(new ClientApiError(400, { details: { body: ['Reply cannot be blank.'] } }, 'Bad request'));
    await openPage('Messages', 'Amaka Eze');
    fireEvent.click(within(screen.getByText('Amaka Eze').closest('tr')!).getByRole('button', { name: 'Reply' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Your reply'), { target: { value: 'Hello' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send reply' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Reply cannot be blank.');
    expect(within(dialog).getByLabelText('Your reply')).toHaveValue('Hello');
  });

  // Review of #238: only a field error kept the dialog; a 429 (the reply route is
  // throttled), a 5xx or a network error closed it and the typed reply was gone.
  it('any failed send keeps the dialog open with the text, and says why', async () => {
    withInbox();
    dataActionMock.mockRejectedValueOnce(new ClientApiError(429, {}, 'Too many requests'));
    await openPage('Messages', 'Amaka Eze');
    fireEvent.click(within(screen.getByText('Amaka Eze').closest('tr')!).getByRole('button', { name: 'Reply' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Your reply'), { target: { value: 'A long careful reply' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send reply' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Too many requests');
    expect(within(dialog).getByLabelText('Your reply')).toHaveValue('A long careful reply');
  });

  // Review of #238: under a filter, acting on the only row of a later page
  // refetched that page after it ceased to exist (DRF 404 "Invalid page").
  it('handling the last row on a later filtered page goes back a page instead of showing an error', async () => {
    withInbox();
    let handledOnce = false;
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/contact/contact-list/?handled=false')
        ? (path.includes('page=2')
          ? (handledOnce
            ? Promise.reject(new ClientApiError(404, { detail: 'Invalid page.' }, 'Invalid page.'))
            : { count: 21, next: null, previous: 'p1', results: [openMessage] })
          : { count: handledOnce ? 20 : 21, next: handledOnce ? null : 'p2', previous: null, results: [{ ...openMessage, id: 'm-first', first_name: 'First', last_name: 'Page' }] })
        : base(path));
    dataActionMock.mockImplementation(async () => { handledOnce = true; return {}; });
    await openPage('Messages', 'Amaka Eze');
    fireEvent.change(screen.getByRole('combobox', { name: 'Show' }), { target: { value: 'false' } });
    await screen.findByText('First Page');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Amaka Eze');
    const page2Calls = () => dataGetMock.mock.calls.filter(([p]) => String(p).includes('handled=false') && String(p).includes('page=2')).length;
    const before = page2Calls();

    fireEvent.click(within(screen.getByText('Amaka Eze').closest('tr')!).getByRole('button', { name: 'Mark handled' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith(`/contact/${openMessage.id}/handled/`, 'POST', undefined));
    await screen.findByText('First Page');
    expect(screen.queryByText('Invalid page.')).not.toBeInTheDocument();
    expect(page2Calls()).toBeGreaterThanOrEqual(before);
  });

  it('the bell shows a new enquiry notice, and Mark all read marks it', async () => {
    withInbox({ notifs: [{ id: 'n-1', notification_type: 'CONTACT_ENQUIRY', title: 'New website enquiry', message: 'Amaka Eze sent a message through the website contact form.', is_read: false, created_at: '2026-10-20T09:15:00Z' }] });
    render(<SuperadminDashboard user={user} initialStats={stats} />);
    const bell = await screen.findByRole('button', { name: '1 unread notifications' });
    fireEvent.click(bell);
    expect(screen.getByText('Amaka Eze sent a message through the website contact form.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/auth/me/notifications/n-1/read/', 'PATCH', undefined));
  });
});

// ─── Group 5: superadmin polish ─────────────────────────────────────
describe('Group 5 — superadmin polish', () => {
  function withInbox(opts: { notifs?: unknown[]; list?: unknown } = {}) {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path === '/contact/contact-list/unread-count/') return { count: 0 };
      if (path.startsWith('/contact/contact-list/')) return opts.list ?? { count: 1, next: null, previous: null, results: [openMessage] };
      if (path.startsWith('/auth/me/notifications/')) return { count: 0, next: null, previous: null, results: opts.notifs ?? [] };
      if (path.startsWith('/org/org-')) return orgDetail;
      if (path.startsWith('/org/')) return orgsEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
  }

  it('an empty Open filter says "No open messages", not "0 open"', async () => {
    withInbox({ list: { count: 0, next: null, previous: null, results: [] } });
    await openPage('Messages', 'No messages yet');
    fireEvent.change(screen.getByRole('combobox', { name: 'Show' }), { target: { value: 'false' } });
    expect(await screen.findByText('No open messages')).toBeInTheDocument();
    expect(screen.queryByText('0 open')).not.toBeInTheDocument();
  });

  it('a long sender email breaks only after its @ or a dot', async () => {
    withInbox();
    await openPage('Messages', 'Amaka Eze');
    const link = screen.getByRole('link', { name: 'amaka.eze@example.com' });
    expect(link.className).not.toMatch(/break-all/);
    expect(link.querySelectorAll('wbr').length).toBe(3); // amaka. | eze@ | example.
  });

  it('a new-enquiry notice opens Messages and is marked read', async () => {
    withInbox({ notifs: [{ id: 'n-1', notification_type: 'CONTACT_ENQUIRY', title: 'New website enquiry', message: 'Amaka Eze sent a message through the website contact form.', is_read: false, created_at: '2026-10-20T09:15:00Z' }] });
    render(<SuperadminDashboard user={user} initialStats={stats} />);
    fireEvent.click(await screen.findByRole('button', { name: '1 unread notifications' }));
    fireEvent.click(screen.getByRole('button', { name: /Amaka Eze sent a message/ }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Messages', level: 2 })).toBeInTheDocument());
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/auth/me/notifications/n-1/read/', 'PATCH', undefined));
  });

  it('opening an organisation puts it in the address, and browser Back returns to the list', async () => {
    withInbox();
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Demo Clinic', level: 2 })).toBeInTheDocument());
    expect(window.location.hash).toBe('#organizations/org-1');
    act(() => { window.history.back(); });
    await waitFor(() => expect(window.location.hash).toBe('#organizations'));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Demo Clinic', level: 2 })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'View' })).toBeInTheDocument();
  });
});

describe('Superadmin — Users page', () => {
  it('gives the users search box an accessible name', async () => {
    await openPage('Users', 'Chidi Okafor');
    expect(screen.getByRole('textbox', { name: /search users/i })).toBeInTheDocument();
  });

  it('labels a never-logged-in user as invite pending, not Active/Inactive', async () => {
    await openPage('Users', 'Chidi Okafor');
    expect(screen.getByText('Invite pending')).toBeInTheDocument();
  });

  it('only offers Resend on the pending user, not the active one', async () => {
    await openPage('Users', 'Chidi Okafor');
    const pendingRow = screen.getByText('Chidi Okafor').closest('tr')!;
    const activeRow = screen.getByText('Amara Nwosu').closest('tr')!;
    expect(pendingRow.querySelector('button[class*="text-primary"]')?.textContent).toMatch(/resend/i);
    expect(activeRow.textContent).not.toMatch(/resend/i);
  });

  it('resend calls POST /auth/users/<id>/resend-setup-email/', async () => {
    await openPage('Users', 'Chidi Okafor');
    fireEvent.click(screen.getByRole('button', { name: /resend/i }));
    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith('/auth/users/u-1/resend-setup-email/', 'POST', undefined);
    });
  });

  async function openSuspendDialog() {
    await openPage('Users', 'Chidi Okafor');
    const activeRow = screen.getByText('Amara Nwosu').closest('tr')!;
    fireEvent.click(within(activeRow).getByRole('button', { name: 'Suspend' }));
    return screen.getByRole('dialog');
  }

  it('suspending a user POSTs the trimmed reason to /suspend/ (backend #325)', async () => {
    const dialog = await openSuspendDialog();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /reason/i }), { target: { value: '  left the clinic  ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith('/auth/users/u-2/suspend/', 'POST', { reason: 'left the clinic' });
    });
  });

  it('Suspend stays disabled until the reason has real text', async () => {
    const dialog = await openSuspendDialog();
    const go = within(dialog).getByRole('button', { name: 'Suspend' });
    expect(go).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /reason/i }), { target: { value: '   ' } });
    expect(go).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /reason/i }), { target: { value: 'x' } });
    expect(go).toBeEnabled();
  });

  it('Escape while the suspend is in flight does not close the dialog, so a 400 is still seen', async () => {
    let reject!: (e: unknown) => void;
    dataActionMock.mockReturnValueOnce(new Promise((_, r) => { reject = r; }));
    const dialog = await openSuspendDialog();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /reason/i }), { target: { value: 'because' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    reject(new ClientApiError(400, { code: 'BAD_REQUEST', details: { reason: ['Too long.'] }, error: 'reason: Too long.' }, 'reason: Too long.'));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Too long.'));
  });

  it('a 400 shows the server message under the field and keeps the dialog and text', async () => {
    dataActionMock.mockRejectedValueOnce(new ClientApiError(400, { code: 'BAD_REQUEST', details: { reason: ['Ensure this field has no more than 500 characters.'] }, error: 'reason: Ensure this field has no more than 500 characters.' }, 'reason: Ensure this field has no more than 500 characters.'));
    const dialog = await openSuspendDialog();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /reason/i }), { target: { value: 'because' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Ensure this field has no more than 500 characters.'));
    expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: /reason/i })).toHaveValue('because');
  });

  it('the reason box is cleared when the dialog is reopened', async () => {
    const dialog = await openSuspendDialog();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /reason/i }), { target: { value: 'stale' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    const activeRow = screen.getByText('Amara Nwosu').closest('tr')!;
    fireEvent.click(within(activeRow).getByRole('button', { name: 'Suspend' }));
    expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: /reason/i })).toHaveValue('');
  });

  it('invite submits POST /auth/users/ without a password field', async () => {
    await openPage('Users', 'Chidi Okafor');
    fireEvent.click(screen.getByRole('button', { name: /invite user/i }));
    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: 'Tunde' } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: 'Bakare' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'tunde@demo-clinic.test' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'DOCTOR' } });
    await waitFor(() => expect(screen.getByLabelText('Organisation')).toHaveTextContent('Demo Clinic'));
    fireEvent.change(screen.getByLabelText('Organisation'), { target: { value: 'org-1' } });

    fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith('/auth/users/', 'POST', expect.objectContaining({ email: 'tunde@demo-clinic.test', role: 'DOCTOR' }));
    });
    const [, , body] = dataActionMock.mock.calls.find((c) => c[0] === '/auth/users/')!;
    expect(body).not.toHaveProperty('password');
  });

  it('does not submit the invite when required fields are missing', async () => {
    await openPage('Users', 'Chidi Okafor');
    fireEvent.click(screen.getByRole('button', { name: /invite user/i }));
    fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));
    expect(dataActionMock).not.toHaveBeenCalledWith('/auth/users/', 'POST', expect.anything());
  });
});

describe('FLAG-222 — stat tiles must read the fields the API actually sends', () => {
  it('renders every tile from the captured /superadmin/dashboard/ payload', async () => {
    // The fixture above IS the live shape. Before this, the tiles read
    // total_organizations / active_organizations / total_patients — none of
    // which exist — so three of four rendered '–' on real data while these
    // tests stayed green against our own type.
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    expect(await screen.findByText('4382')).toBeInTheDocument(); // total_users
    expect(screen.getByText('27')).toBeInTheDocument();          // total_orgs
    expect(screen.getByText('900')).toBeInTheDocument();         // active_records

    // No tile may render the empty placeholder from a payload this complete —
    // that is precisely what the bug looked like on screen.
    expect(screen.queryByText('–')).not.toBeInTheDocument();
  });

  // FLAG-051 — the two tiles removed under FLAG-222 are back: the backend now
  // sends `active_organizations` and `total_patients` (issue #158). Each tile
  // must read its own field; in particular Total Patients must not fall back
  // to `active_records`, which counts episodes.
  it('shows Active Organisations and Total Patients from their own fields', async () => {
    render(<SuperadminDashboard user={user} initialStats={stats} />);

    const activeOrgs = await screen.findByText('Active Organisations');
    // The tile itself, not a tag path (StatCard's markup changed in group 3c).
    expect(activeOrgs.closest('.rounded-card')?.textContent).toContain('25');
    const patients = screen.getByText('Total Patients');
    expect(patients.closest('.rounded-card')?.textContent).toContain('3106');
    expect(patients.closest('.rounded-card')?.textContent).not.toContain('900');
  });
});

// ─── FLAG-061 — Audit Logs read the AuditLog shape ─────────────────────────
// Shape read from the live schema 2026-09-30 (PaginatedAuditLogList →
// AuditLog). This row is a real one from api-dev (28 Sep, FLAG-601's audit of
// an off-duty doctor named as attending). The page read `performed_by` /
// `user` / `description`, none of which exist, so every row said "System".
const overrideEntry = {
  id: 'log-1', user_email: 'nurse@demo.test', user_role: 'NURSE', action: 'CREATE',
  resource_type: 'Admission', resource_id: 'a161c35d-7d41-4b16-8076-1bebc2d56e21',
  resource_repr: 'CREATE Admission', reason: 'Off-duty doctor named as attending on admission',
  ip_address: '13.223.229.170', created_at: '2026-09-28T01:13:32.954039Z', changes: {},
  metadata: { route: 'emergency', attending_doctor_on_duty_override: true },
};
const systemEntry = {
  ...overrideEntry, id: 'log-2', user_email: '', user_role: '', action: 'READ', resource_type: 'Patient',
  resource_repr: 'Patient HCL-A2XLXC', reason: '', metadata: {},
};

describe('FLAG-061 — Audit Logs show who, what and why', () => {
  const auditCalls = () => dataGetMock.mock.calls.map(c => c[0] as string).filter(p => p.startsWith('/audit/logs/'));

  beforeEach(() => {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/audit/logs/')) return { count: 2, next: null, previous: null, results: [overrideEntry, systemEntry] };
      if (path.startsWith('/org/')) return orgsEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
  });

  it('names the person who did it, with their role, instead of "System"', async () => {
    await openPage('Audit Logs', 'nurse@demo.test');
    // Scoped to the table: the record-type filter also offers "Nurse" (API requests).
    expect(within(screen.getByRole('table')).getByText('Nurse')).toBeInTheDocument();
  });

  it('shows the reason and the record that was touched', async () => {
    await openPage('Audit Logs', 'Off-duty doctor named as attending on admission');
    expect(screen.getAllByText(/Admission/).length).toBeGreaterThan(0);
    expect(screen.getByText('Viewed Patient HCL-A2XLXC')).toBeInTheDocument();
  });

  it('reads as sentences: no codes and no addresses', async () => {
    dataGetMock.mockImplementation(async (path: string) => path.startsWith('/audit/logs/')
      ? { count: 2, next: null, previous: null, results: [
        { ...overrideEntry, id: 'a', user_email: 'anonymous', user_role: 'ANONYMOUS', action: 'UNAUTHENTICATED', resource_type: 'Doctor', resource_repr: 'UNAUTHENTICATED /api/v1/doctor/dashboard/', metadata: { status_code: 401 } },
        { ...overrideEntry, id: 'b', action: 'UPDATE', resource_type: 'Organization', resource_repr: 'ZZ Test Hospital (HCL-NG-ZZ-TEST-AB12)', reason: 'Licence withdrawn', changes: { is_active: { old: 'True', new: 'False' } } },
      ] } : { count: 0, next: null, previous: null, results: [] });
    await openPage('Audit Logs', 'Suspended ZZ Test Hospital');
    const table = screen.getByRole('table');
    expect(table).toHaveTextContent('Not signed in');
    expect(table).not.toHaveTextContent(/UNAUTHENTICATED|ANONYMOUS|anonymous|\/api\//);
    expect(within(screen.getByLabelText('Action')).getByRole('option', { name: 'Not signed in' })).toHaveValue('UNAUTHENTICATED');
  });

  it('says "System" only when the entry really has no user', async () => {
    await openPage('Audit Logs', 'nurse@demo.test');
    // Scoped to the table: the sidebar also has a "System" section heading.
    expect(within(screen.getByRole('table')).getAllByText('System')).toHaveLength(1);
  });

  it('filters by action on the server', async () => {
    await openPage('Audit Logs', 'nurse@demo.test');
    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'LOGIN_FAILURE' } });
    await waitFor(() => expect(auditCalls().some(p => p.includes('action=LOGIN_FAILURE'))).toBe(true));
  });

  // Review of #172: the backend's audit filters are filterset_fields, so all
  // EXACT. A free-text box that sends partial text reports "No matching
  // entries" when entries exist, the worst failure on an audit screen.
  it('offers record types as the exact values the backend writes, not free text', async () => {
    await openPage('Audit Logs', 'nurse@demo.test');
    const select = screen.getByLabelText('Record type');
    expect(select.tagName).toBe('SELECT');
    const values = Array.from((select as HTMLSelectElement).options).map(o => o.value);
    // Re-review of #172: all 28 values the three backend writers produce
    // (AuditMiddleware's URL prefixes, the save signals + coverage table,
    // and log_action callers), read from backend develop 4 Oct, plus 'Duty'
    // (backend FLAG-622, 6 Oct).
    const ALL = [
      'Admission', 'AdmissionRequest', 'Appointment', 'Bed', 'BillingRecord', 'Episode', 'OrgAccessRequest',
      'Organization', 'Patient', 'PatientCheckIn', 'PatientConsent', 'Prescription', 'Referral', 'User', 'VitalsRecord',
      'Auth', 'Doctor', 'Episodes', 'Nurse', 'Organizations', 'Patients', 'Receptionist', 'Referrals', 'Superadmin', 'Ward',
      'Action', 'Duty', 'PatientMerge', 'PatientMergeUndo',
    ];
    for (const v of ALL) expect(values).toContain(v);
    expect(values.filter(v => v !== '')).toHaveLength(ALL.length);
    // The look-alike pairs are told apart: a save vs an API request (reads included).
    const groups = Array.from(select.querySelectorAll('optgroup')).map(g => g.getAttribute('label'));
    expect(groups).toEqual(['Record changes', 'API requests (including reads)', 'Other actions']);
    const episodes = (select as HTMLSelectElement).querySelector('option[value="Episodes"]');
    expect(episodes?.closest('optgroup')?.getAttribute('label')).toBe('API requests (including reads)');
    fireEvent.change(select, { target: { value: 'Admission' } });
    await waitFor(() => expect(auditCalls().some(p => p.includes('resource_type=Admission'))).toBe(true));
  });

  it('sends the email only once it is a full address, and says so meanwhile', async () => {
    await openPage('Audit Logs', 'nurse@demo.test');
    const box = screen.getByLabelText('Full email address');
    fireEvent.change(box, { target: { value: 'doctor@' } });
    expect(await screen.findByText(/Enter the full email address, exactly as registered/)).toBeInTheDocument();
    await new Promise(r => setTimeout(r, 500));
    expect(auditCalls().some(p => p.includes('user_email='))).toBe(false);

    fireEvent.change(box, { target: { value: 'doctor@demo.test' } });
    await waitFor(() => expect(auditCalls().some(p => p.includes('user_email=doctor%40demo.test'))).toBe(true), { timeout: 3000 });
    expect(screen.queryByText(/Enter the full email address/)).toBeNull();
  });

  it('never sends a partial patient record ID (the backend 400s on a non-UUID)', async () => {
    await openPage('Audit Logs', 'nurse@demo.test');
    fireEvent.change(screen.getByLabelText(/Patient record ID/), { target: { value: '421839bb-3f00' } });
    expect(await screen.findByText('Enter the full record ID')).toBeInTheDocument();
    await new Promise(r => setTimeout(r, 500));
    expect(auditCalls().some(p => p.includes('patient='))).toBe(false);
  });

  it('filters by patient record ID on the server', async () => {
    await openPage('Audit Logs', 'nurse@demo.test');
    fireEvent.change(screen.getByLabelText(/Patient record ID/), { target: { value: '421839bb-3f00-4c93-9379-137bc3862939' } });
    await waitFor(() => expect(auditCalls().some(p => p.includes('patient=421839bb-3f00-4c93-9379-137bc3862939'))).toBe(true), { timeout: 3000 });
  });
});

describe('FLAG-061 — Overview "Recent Activity" shows real entries', () => {
  it('lists the latest audit entries with the person who did them', async () => {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/audit/logs/')) return { count: 2, next: null, previous: null, results: [overrideEntry, systemEntry] };
      // The real /superadmin/activity/ body — neither a list nor {results} —
      // which is why this box always said "No recent activity".
      if (path.startsWith('/superadmin/activity/')) return { period: { days: 7 }, limit: 50, activity: { recent_users: [], recent_patients: [] } };
      if (path.startsWith('/org/')) return orgsEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
    render(<SuperadminDashboard user={user} initialStats={stats} />);
    expect(await screen.findByText('nurse@demo.test')).toBeInTheDocument();
    expect(screen.queryByText('No recent activity')).not.toBeInTheDocument();
  });
});

describe('Superadmin — Users page: a suspended user (w5-b2, backend FLAG-647)', () => {
  beforeEach(() => {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/org/')) return orgsEnvelope;
      if (path === '/auth/users/u-3/') return suspendedDetail;
      if (path.startsWith('/auth/users/')) return { count: 4, next: null, previous: null, results: [pendingUser, activeUser, suspendedUser, inactiveUser] };
      return { count: 0, next: null, previous: null, results: [] };
    });
  });

  it('labels the row Suspended, not "Invite pending", even though they never signed in', async () => {
    await openPage('Users', 'Sani Bello');
    const row = screen.getByText('Sani Bello').closest('tr')!;
    expect(within(row).getByText('Suspended')).toBeInTheDocument();
    expect(within(row).queryByText('Invite pending')).toBeNull();
    // Positive control: the never-signed-in active user is still "Invite pending".
    const pending = screen.getByText('Chidi Okafor').closest('tr')!;
    expect(within(pending).getByText('Invite pending')).toBeInTheDocument();
  });

  it('offers Activate but not Resend on a suspended row', async () => {
    await openPage('Users', 'Sani Bello');
    const row = screen.getByText('Sani Bello').closest('tr')!;
    expect(within(row).getByRole('button', { name: 'Activate' })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /resend/i })).toBeNull();
    // Positive control: the pending user keeps Resend.
    const pending = screen.getByText('Chidi Okafor').closest('tr')!;
    expect(within(pending).getByRole('button', { name: /resend/i })).toBeInTheDocument();
  });

  it('labels a switched-off, never-signed-in user Inactive, with Activate and no Resend', async () => {
    await openPage('Users', 'Ife Adeola');
    const row = screen.getByText('Ife Adeola').closest('tr')!;
    expect(within(row).getByText('Inactive')).toBeInTheDocument();
    expect(within(row).queryByText('Invite pending')).toBeNull();
    expect(within(row).queryByText('Suspended')).toBeNull();
    expect(within(row).getByRole('button', { name: 'Activate' })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /resend/i })).toBeNull();
  });

  it('says Suspended in the panel, with Activate and no Reset password', async () => {
    await openPage('Users', 'Sani Bello');
    fireEvent.click(screen.getByRole('button', { name: /view details for sani bello/i }));
    const panel = screen.getByRole('dialog');
    await waitFor(() => expect(within(panel).getByText('sani@demo-clinic.test')).toBeInTheDocument());
    expect(within(panel).getByText('Suspended')).toBeInTheDocument();
    expect(within(panel).queryByText('Invite pending')).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Activate' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /reset password/i })).toBeNull();
  });
});

// ─── w5-b6 walk (23 Nov): group 1 layout fixes ─────────────────────────────
// An <svg> with no size draws as large as its box allows. Inside a Button that
// made "Send Invitation" 190×107 px with an 87 px plane, and "+ Invite User" /
// "+ Add Organisation" 60 px tall with the label wrapped. An icon is sized if
// it carries a width class itself or its parent sizes it (`[&>svg]:w-…`).
function unsizedButtonIcons(): string[] {
  return [...document.querySelectorAll('button svg')]
    .filter((svg) => {
      const own = svg.getAttribute('class') ?? '';
      const parent = svg.parentElement?.getAttribute('class') ?? '';
      return !/(^|\s)(w|size)-/.test(own) && !svg.hasAttribute('width') && !parent.includes('[&>svg]:w-');
    })
    .map((svg) => svg.closest('button')!.textContent!.trim() || svg.closest('button')!.getAttribute('aria-label') || '?');
}

// The filters were `${inputClass} h-9 w-auto`: inputClass already holds
// `h-[42px] w-full`, and between two conflicting Tailwind classes the
// stylesheet order wins, not the class order. Full width won, so the Users
// filters stacked into three 42px rows and Audit Logs into four.
function conflictingFilterClasses(): string[] {
  return [...document.querySelectorAll('select, input')]
    .map((el) => el.getAttribute('class') ?? '')
    .filter((c) => (/\bh-9\b/.test(c) && c.includes('h-[42px]')) || (/\bw-full\b/.test(c) && /\bw-(auto|56|72)\b/.test(c)));
}

describe('w5-b6 group 1 — every icon inside a button has a size', () => {
  it('Overview', async () => {
    await openPage('Dashboard', 'Recent Organisations');
    expect(unsizedButtonIcons()).toEqual([]);
  });

  it('Organisations, with the Add Organisation panel open', async () => {
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: /add organisation/i }));
    expect(unsizedButtonIcons()).toEqual([]);
  });

  it('Users, with the Invite User panel open', async () => {
    await openPage('Users', 'Chidi Okafor');
    fireEvent.click(screen.getByRole('button', { name: /invite user/i }));
    expect(screen.getByRole('button', { name: /send invitation/i })).toBeInTheDocument();
    expect(unsizedButtonIcons()).toEqual([]);
  });
});

describe('w5-b6 group 1 — filter controls do not fight the form input size', () => {
  it('Users filters', async () => {
    await openPage('Users', 'Chidi Okafor');
    expect(screen.getByRole('combobox', { name: /filter by role/i })).toBeInTheDocument();
    expect(conflictingFilterClasses()).toEqual([]);
  });

  it('Audit Logs filters', async () => {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/audit/logs/')) return { count: 1, next: null, previous: null, results: [overrideEntry] };
      if (path.startsWith('/org/')) return orgsEnvelope;
      return { count: 0, next: null, previous: null, results: [] };
    });
    await openPage('Audit Logs', 'nurse@demo.test');
    expect(conflictingFilterClasses()).toEqual([]);
  });
});

// ─── w5-b6 walk (23 Nov): group 2, hierarchy and colour ────────────────────
// Red was the loudest thing on every screen: a solid red Suspend on the org
// page and in the user panel, red/green Suspend/Activate on every table row,
// and a red warning treatment on Reset password. When everything is red,
// red stops meaning "this is dangerous". Solid red is reserved for the final
// confirm of a destructive action; everything before it is quieter.
const isSolidRed = (el: HTMLElement) => /(^|\s)bg-danger(\s|$)/.test(el.className);

describe('w5-b6 group 2 — red is reserved for the destructive confirm', () => {
  it('org detail: Edit is the main button; Suspend is outlined, not solid red', async () => {
    await openOrgDetail();
    expect(screen.getByRole('button', { name: 'Edit' }).className).toMatch(/(^|\s)bg-primary(\s|$)/);
    const suspend = screen.getByRole('button', { name: 'Suspend' });
    expect(isSolidRed(suspend)).toBe(false);
    expect(suspend.className).toMatch(/text-danger/);
  });

  it('organisations table: row actions are neutral until hovered', async () => {
    await openPage('Organisations', 'Demo Clinic');
    const row = screen.getByText('Demo Clinic').closest('tr')!;
    const suspend = within(row).getByRole('button', { name: 'Suspend' });
    expect(suspend.className.split(/\s+/)).not.toContain('text-danger');
    expect(suspend.className).toMatch(/hover:text-danger/);
  });

  it('users table: row actions are neutral until hovered', async () => {
    await openPage('Users', 'Amara Nwosu');
    const row = screen.getByText('Amara Nwosu').closest('tr')!;
    const suspend = within(row).getByRole('button', { name: 'Suspend' });
    expect(suspend.className.split(/\s+/)).not.toContain('text-danger');
  });

  it('user panel: no Close button in the footer (× and Escape close it); Suspend outlined', async () => {
    await openPage('Users', 'Amara Nwosu');
    fireEvent.click(screen.getByRole('button', { name: /view details for amara nwosu/i }));
    const panel = screen.getByRole('dialog');
    await waitFor(() => expect(within(panel).getByText('+2348011111111')).toBeInTheDocument());
    expect(within(panel).queryByRole('button', { name: /^close$/i })).toBeNull();
    expect(isSolidRed(within(panel).getByRole('button', { name: 'Suspend' }))).toBe(false);
  });

  it('reset password confirm: an amber warning, not red, and names the address the link goes to', async () => {
    await openPage('Users', 'Amara Nwosu');
    fireEvent.click(screen.getByRole('button', { name: /view details for amara nwosu/i }));
    const panel = screen.getByRole('dialog');
    await waitFor(() => expect(within(panel).getByText('+2348011111111')).toBeInTheDocument());
    fireEvent.click(within(panel).getByRole('button', { name: /reset password/i }));
    const send = await screen.findByRole('button', { name: /send reset link/i });
    expect(isSolidRed(send)).toBe(false);
    expect(send.className).toMatch(/(^|\s)bg-primary(\s|$)/);
    expect(screen.getByText(/email a link to amara@demo-clinic\.test/i)).toBeInTheDocument();
    // It signs the user out on every device (owner, 23 Nov): amber warning
    // triangle, not the blue "i" of routine information.
    const dialog = screen.getAllByRole('dialog').find((d) => d !== panel)!;
    const icon = dialog.querySelector('[data-icon="warning"]');
    expect(icon).not.toBeNull();
    expect(icon!.parentElement!.className).toContain('bg-warning-bg');
  });

  it('panel footers: Cancel is not stretched to the size of the main action', async () => {
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: /add organisation/i }));
    const panel = screen.getByRole('dialog');
    expect(within(panel).getByRole('button', { name: 'Cancel' }).className.split(/\s+/)).not.toContain('flex-1');
  });
});

describe('w5-b6 group 2 — badges carry distinct meanings', () => {
  it('Verified is not the same green pill as Active', async () => {
    await openPage('Organisations', 'Demo Clinic');
    const row = screen.getByText('Demo Clinic').closest('tr')!;
    const active = within(row).getByText('Active');
    const verified = within(row).getByText(/verified/i);
    expect(verified.className).not.toBe(active.className);
  });

  it('users table: roles read as words, and Doctor and Nurse are told apart', async () => {
    await openPage('Users', 'Amara Nwosu');
    const doctorRow = screen.getByText('Chidi Okafor').closest('tr')!;
    const nurseRow = screen.getByText('Amara Nwosu').closest('tr')!;
    const doctor = within(doctorRow).getByText('Doctor');
    const nurse = within(nurseRow).getByText('Nurse');
    expect(doctor.className).not.toBe(nurse.className);
  });
});

describe('w5-b6 group 2 — review of #227', () => {
  it('unverified AND suspended org: Verify is the one blue button, not Verify + Activate', async () => {
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/org/org-') ? { ...orgDetail, is_verified: false, verified_at: null, is_active: false } : base(path));
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Activate' })).toBeInTheDocument());
    const solidBlue = ['Edit', 'Verify', 'Activate']
      .map((n) => screen.getByRole('button', { name: n }))
      .filter((b) => /(^|\s)bg-primary(\s|$)/.test(b.className))
      .map((b) => b.textContent);
    expect(solidBlue).toEqual(['Verify']);
  });

  it('row actions show their colour on keyboard focus too, not on hover only', async () => {
    await openPage('Users', 'Amara Nwosu');
    const row = screen.getByText('Amara Nwosu').closest('tr')!;
    expect(within(row).getByRole('button', { name: 'Suspend' }).className).toMatch(/focus-visible:text-danger/);
  });

  it('your own row offers no Suspend (the backend refuses it; the button was a dead end)', async () => {
    const me = { ...activeUser, id: 'sa1', first_name: 'Zainab', last_name: 'Bello', email: 'admin@healthclouda.com', role: 'SUPERADMIN', organization: null };
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/auth/users/?') || path === '/auth/users/'
        ? { count: 2, next: null, previous: null, results: [me, activeUser] }
        : path === '/auth/users/sa1/' ? { ...me, phone: null, force_password_change: false, password_changed_at: null } : base(path));
    await openPage('Users', 'Amara Nwosu');
    const myRow = within(screen.getByRole('table')).getByText('admin@healthclouda.com').closest('tr')!;
    expect(within(myRow).queryByRole('button', { name: 'Suspend' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /view details for zainab bello/i }));
    const panel = screen.getByRole('dialog');
    await waitFor(() => expect(within(panel).getByText('admin@healthclouda.com')).toBeInTheDocument());
    // Control: the panel does offer Suspend for someone else (see the Amara tests).
    expect(within(panel).getByText('Superadmin')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Suspend' })).toBeNull();
    // No button to show → no footer bar at all (it rendered as an empty 37px strip).
    expect(panel.querySelector('.border-t.flex-shrink-0')).toBeNull();
  });

  it('a lowercase role still gets its colour, not the neutral fallback', async () => {
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/auth/users/?') || path === '/auth/users/'
        ? { count: 1, next: null, previous: null, results: [{ ...activeUser, role: 'nurse' }] }
        : base(path));
    await openPage('Users', 'Amara Nwosu');
    const row = screen.getByText('Amara Nwosu').closest('tr')!;
    expect(within(row).getByText('Nurse').className).toMatch(/bg-teal-bg/);
  });
});

describe('w5-b6 group 3a — one address per screen', () => {
  it('opens the screen named in the address, so a reload stays put', async () => {
    window.history.replaceState(null, '', '/superadmin#users');
    render(<SuperadminDashboard user={user} initialStats={stats} />);
    await waitFor(() => expect(screen.getByText('Amara Nwosu')).toBeInTheDocument());
  });

  it('picking a screen puts it in the address, and browser Back returns to the last one', async () => {
    await openPage('Users', 'Amara Nwosu');
    expect(window.location.hash).toBe('#users');
    fireEvent.click(screen.getByRole('button', { name: 'Audit Logs' }));
    expect(window.location.hash).toBe('#audit');
    act(() => {
      window.history.replaceState(null, '', '/superadmin#users');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(screen.getByText('Amara Nwosu')).toBeInTheDocument());
  });
});

// ─── w5-b6 walk (23 Nov): group 3c, layout ────────────────────────────────
describe('w5-b6 group 3c — layout', () => {
  it('top bar: a breadcrumb on an organisation page, and its first step goes back', async () => {
    await openOrgDetail();
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByText('Demo Clinic').closest('li')).toHaveAttribute('aria-current', 'page');
    // Review of #233: the page keeps a level-1 heading while the breadcrumb shows.
    // Two in jsdom (no CSS): the breadcrumb's, and the phone-only one (group 5);
    // a browser shows exactly one at any width.
    expect(screen.getAllByRole('heading', { level: 1, name: 'Demo Clinic' }).length).toBeGreaterThan(0);
    fireEvent.click(within(crumbs).getByRole('button', { name: 'Organisations' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Demo Clinic', level: 2 })).toBeNull());
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    // The button just pressed is gone; focus lands on the list's heading, not <body>.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Organisations', level: 2 })));
  });

  it('overview: each table is one card, not a card inside a card', async () => {
    await openPage('Dashboard', 'Recent Organisations');
    for (const title of ['Recent Organisations', 'Recent Activity']) {
      const card = screen.getByRole('heading', { name: title }).closest('.rounded-card')!;
      expect(card.querySelector('.rounded-card')).toBeNull();
      expect(card.parentElement!.closest('.rounded-card')).toBeNull();
    }
  });

  it('organisation page: the Staff table is one card, and Details values sit next to their labels', async () => {
    await openOrgDetail();
    const staff = screen.getByRole('heading', { name: 'Staff' }).closest('.rounded-card')!;
    expect(staff.querySelector('.rounded-card')).toBeNull();
    expect(staff.parentElement!.closest('.rounded-card')).toBeNull();
    const row = screen.getByText('12 Awolowo Road, Ikoyi').closest('div')!;
    expect(row.className).not.toMatch(/justify-between/);
    expect(screen.getByText('12 Awolowo Road, Ikoyi').className).not.toMatch(/text-right/);
  });
});

describe('w5-b6 group 4a — an empty search offers a way back', () => {
  const empty = { count: 0, next: null, previous: null, results: [] };

  it('Organisations: Clear search empties the box and brings the list back', async () => {
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/org/') ? (path.includes('search=') ? empty : orgsEnvelope) : empty);
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.change(screen.getByLabelText('Search organisations'), { target: { value: 'zzz' } });
    const clear = await screen.findByRole('button', { name: 'Clear search' });
    fireEvent.click(clear);
    expect(screen.getByLabelText('Search organisations')).toHaveValue('');
    // The empty state unmounts, so focus goes to the search box, not <body>.
    expect(screen.getByLabelText('Search organisations')).toHaveFocus();
    await waitFor(() => expect(screen.getByText('Demo Clinic')).toBeInTheDocument());
  });

  it('Users: Clear filters resets the search and every filter', async () => {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/org/')) return orgsEnvelope;
      if (path.startsWith('/auth/users/')) return path.includes('role=') ? empty : usersEnvelope;
      return empty;
    });
    await openPage('Users', 'Chidi Okafor');
    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'NURSE' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    expect(screen.getByLabelText('Filter by role')).toHaveValue('');
    await waitFor(() => expect(screen.getByText('Chidi Okafor')).toBeInTheDocument());
  });

  it('Audit Logs: Clear filters resets them', async () => {
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/audit/logs/') && path.includes('action=') ? empty
        : path.startsWith('/org/') ? orgsEnvelope : empty);
    await openPage('Audit Logs', 'No audit logs');
    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'LOGIN_FAILURE' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    expect(screen.getByLabelText('Action')).toHaveValue('');
    await waitFor(() => expect(screen.getByText('No audit logs')).toBeInTheDocument());
  });

  it('Audit Logs: a half-typed email counts as a filter, so the message and Clear filters agree', async () => {
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/org/') ? orgsEnvelope : empty);
    await openPage('Audit Logs', 'No audit logs');
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'bob@' } });
    expect(await screen.findByText('No matching entries')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });

  it('positive control: an empty list with no search or filter offers nothing to clear', async () => {
    dataGetMock.mockImplementation(async () => empty);
    await openPage('Organisations', 'No organisations found');
    expect(screen.queryByRole('button', { name: /^clear/i })).toBeNull();
  });
});

describe('w5-b6 group 4a — confirm dialogs say what really happens', () => {
  it('Suspend user: signed out at once, cannot sign in until activated, records kept', async () => {
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/org/') ? orgsEnvelope
        : path.startsWith('/auth/users/') ? usersEnvelope : { count: 0, next: null, previous: null, results: [] });
    await openPage('Users', 'Chidi Okafor');
    const row = screen.getByText('Amara Nwosu').closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Suspend User' });
    expect(dialog).toHaveTextContent('Amara Nwosu will be signed out straight away');
    expect(dialog).toHaveTextContent("can't sign in until you activate them again");
    expect(dialog).toHaveTextContent('Their records are kept');
  });

  it('Activate organisation: staff come back on, but anyone switched off individually stays off', async () => {
    const suspendedOrg = { ...activeOrg, is_active: false };
    dataGetMock.mockImplementation(async (path: string) =>
      path.startsWith('/org/') ? { ...orgsEnvelope, results: [suspendedOrg] } : { count: 0, next: null, previous: null, results: [] });
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));
    const dialog = await screen.findByRole('dialog', { name: 'Activate Organisation' });
    expect(dialog).toHaveTextContent('The staff accounts switched off when "Demo Clinic" was suspended will be switched back on and able to sign in.');
    expect(dialog).toHaveTextContent('Anyone switched off individually, by you or by the organisation, stays off.');
  });
});

describe('w5-b6 group 4b — Add Organisation', () => {
  async function openAdd() {
    await openPage('Organisations', 'Demo Clinic');
    fireEvent.click(screen.getByRole('button', { name: /add organisation/i }));
    return screen.getByRole('dialog');
  }
  function fillRequired(panel: HTMLElement) {
    fireEvent.change(within(panel).getByLabelText('Organisation name'), { target: { value: 'New Hospital' } });
    fireEvent.change(within(panel).getByLabelText('Email'), { target: { value: 'new@hospital.test' } });
    fireEvent.change(within(panel).getByLabelText('Address'), { target: { value: '1 Main St' } });
    fireEvent.change(within(panel).getByLabelText('City'), { target: { value: 'Abuja' } });
    fireEvent.change(within(panel).getByLabelText('State'), { target: { value: 'FCT' } });
  }

  it('Type has no default and must be chosen', async () => {
    const panel = await openAdd();
    expect(within(panel).getByLabelText('Type')).toHaveValue('');
    fillRequired(panel);
    fireEvent.click(within(panel).getByRole('button', { name: /^add organisation$/i }));
    expect(dataActionMock).not.toHaveBeenCalledWith('/org/', 'POST', expect.anything());
  });

  it('says which required fields are empty, goes to the first, and clears each as it is filled', async () => {
    const panel = await openAdd();
    const field = (name: string) => within(panel).getByLabelText(name);
    expect(field('Organisation name')).not.toBeInvalid(); // nothing is wrong yet
    fireEvent.change(field('Organisation name'), { target: { value: '   ' } });
    fireEvent.change(field('City'), { target: { value: 'Abuja' } });
    fireEvent.click(within(panel).getByRole('button', { name: /^add organisation$/i }));

    expect(field('Organisation name')).toBeInvalid(); // spaces are not a name
    expect(field('Organisation name')).toHaveAccessibleDescription('Enter the organisation name.');
    expect(field('Organisation name')).toHaveFocus();
    expect(field('Type')).toHaveAccessibleDescription('Choose a type.');
    for (const name of ['Email', 'Address', 'State']) expect(field(name)).toBeInvalid();
    for (const name of ['City', 'Phone (optional)', 'Licence number (optional)']) expect(field(name)).not.toBeInvalid();
    expect(dataActionMock).not.toHaveBeenCalled();

    fireEvent.change(field('Type'), { target: { value: 'HOSPITAL' } });
    expect(field('Type')).not.toBeInvalid();
    expect(field('Email')).toBeInvalid();
  });

  it('opens clean after a refused try', async () => {
    const panel = await openAdd();
    fireEvent.click(within(panel).getByRole('button', { name: /^add organisation$/i }));
    expect(within(panel).getByLabelText('Type')).toBeInvalid();
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /add organisation/i }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Type')).not.toBeInvalid();
  });

  it('is in three headed sections, with "(optional)" instead of asterisks', async () => {
    const panel = await openAdd();
    for (const s of ['Facility', 'Contact', 'Location']) expect(within(panel).getByRole('group', { name: s })).toBeInTheDocument();
    expect(within(panel).getByLabelText('Phone (optional)')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Licence number (optional)')).toBeInTheDocument();
    expect(panel.textContent).not.toContain('*');
  });

  it('sends the type and licence number chosen', async () => {
    dataActionMock.mockResolvedValueOnce({ organization: { id: 'org-new', name: 'New Hospital' } });
    const panel = await openAdd();
    fillRequired(panel);
    fireEvent.change(within(panel).getByLabelText('Type'), { target: { value: 'HOSPITAL' } });
    fireEvent.change(within(panel).getByLabelText('Licence number (optional)'), { target: { value: 'LIC-99' } });
    fireEvent.click(within(panel).getByRole('button', { name: /^add organisation$/i }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/org/', 'POST',
      expect.objectContaining({ org_type: 'HOSPITAL', license_number: 'LIC-99' })));
  });

  it('edit pre-fills the stored licence number', async () => {
    await openOrgDetail();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const panel = screen.getByRole('dialog');
    await waitFor(() => expect(within(panel).getByLabelText('Licence number (optional)')).toHaveValue('LIC-001'));
  });

  it('after saving, offers "Invite its first admin", which opens Invite User ready for that organisation', async () => {
    // A NEW organisation, not on the dropdown's first page of GET /org/ (review of #236):
    // the admin must still SEE it chosen, or they may pick another hospital.
    dataActionMock.mockResolvedValueOnce({ organization: { id: 'org-new', name: 'Zenith Hospital' } });
    const panel = await openAdd();
    fillRequired(panel);
    fireEvent.change(within(panel).getByLabelText('Type'), { target: { value: 'HOSPITAL' } });
    fireEvent.click(within(panel).getByRole('button', { name: /^add organisation$/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Invite its first admin' }));
    const invite = await screen.findByRole('dialog', { name: 'Invite User' });
    const org = within(invite).getByLabelText('Organisation') as HTMLSelectElement;
    expect(org).toHaveValue('org-new');
    expect(org.selectedOptions[0]?.textContent).toBe('Zenith Hospital');
    expect(within(invite).getByLabelText('Role')).toHaveValue('ORGANIZATION_ADMIN');
  });
});

describe('w5-b6 group 4b — Invite User asks "who for" first', () => {
  async function openInvite() {
    await openPage('Users', 'Chidi Okafor');
    fireEvent.click(screen.getByRole('button', { name: /invite user/i }));
    return screen.findByRole('dialog', { name: 'Invite User' });
  }

  it('starts on staff: organisation then role, and Super Admin is not a role choice', async () => {
    const panel = await openInvite();
    expect(within(panel).getByRole('radio', { name: 'Staff at an organisation' })).toBeChecked();
    const role = within(panel).getByLabelText('Role') as HTMLSelectElement;
    expect([...role.options].map(o => o.value)).not.toContain('SUPERADMIN');
    const org = within(panel).getByLabelText('Organisation');
    // Organisation comes before Role in the form.
    expect(org.compareDocumentPosition(role) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a platform super admin needs a deliberate choice, shows the warning, and is sent without an organisation', async () => {
    const panel = await openInvite();
    // The subtitle must not say "staff at an organisation" for a platform invite (review of #236).
    expect(panel).not.toHaveTextContent(/new staff member to an organisation/i);
    fireEvent.click(within(panel).getByRole('radio', { name: 'Platform super admin' }));
    expect(within(panel).getByText(/Full platform access/)).toBeInTheDocument();
    expect(within(panel).queryByLabelText('Organisation')).toBeNull();
    expect(within(panel).queryByLabelText('Role')).toBeNull();
    fireEvent.change(within(panel).getByLabelText('First name'), { target: { value: 'Ada' } });
    fireEvent.change(within(panel).getByLabelText('Last name'), { target: { value: 'Obi' } });
    fireEvent.change(within(panel).getByLabelText('Email'), { target: { value: 'ada@healthclouda.test' } });
    fireEvent.click(within(panel).getByRole('button', { name: /send invitation/i }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalledWith('/auth/users/', 'POST', expect.objectContaining({ role: 'SUPERADMIN' })));
    const [, , body] = dataActionMock.mock.calls.find((c) => c[0] === '/auth/users/')!;
    expect(body).not.toHaveProperty('organization');
  });

  it('says which fields are empty, and asks a platform super admin for no organisation or role', async () => {
    const panel = await openInvite();
    fireEvent.click(within(panel).getByRole('button', { name: /send invitation/i }));
    expect(within(panel).getByLabelText('Organisation')).toHaveAccessibleDescription('Choose an organisation.');
    expect(within(panel).getByLabelText('Organisation')).toHaveFocus();
    for (const name of ['Role', 'First name', 'Last name', 'Email']) expect(within(panel).getByLabelText(name)).toBeInvalid();
    expect(within(panel).getByLabelText('Phone (optional)')).not.toBeInvalid();
    expect(dataActionMock).not.toHaveBeenCalled();

    fireEvent.click(within(panel).getByRole('radio', { name: 'Platform super admin' }));
    fireEvent.click(within(panel).getByRole('button', { name: /send invitation/i }));
    expect(within(panel).getByLabelText('First name')).toHaveFocus();
  });

  it('switching back to staff clears the super admin role', async () => {
    const panel = await openInvite();
    fireEvent.click(within(panel).getByRole('radio', { name: 'Platform super admin' }));
    fireEvent.click(within(panel).getByRole('radio', { name: 'Staff at an organisation' }));
    expect(within(panel).getByLabelText('Role')).toHaveValue('');
    expect(within(panel).queryByText(/Full platform access/)).toBeNull();
  });
});

// Backend #329: facility licences. GET /superadmin/organizations/<id>/credentials/
// answers a bare array (no pagination, no file URL, only has_file).
describe('Superadmin: organisation licences (backend #329)', () => {
  const licence = {
    id: 'c-1', kind: 'FACILITY_REGISTRATION', issuing_body: 'State Ministry of Health', number: 'MOH/2024/778',
    expires_on: '2027-03-31', has_file: true, file_name: 'licence.pdf', uploaded_by_name: 'Zainab Bello',
    created_at: '2026-12-20T09:00:00Z', reviewed_by_name: null, reviewed_at: null, review_note: '',
  };
  const credPath = '/superadmin/organizations/org-1/credentials/';

  function withLicences(list: unknown[]) {
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) => (path === credPath ? list : base(path)));
  }
  const section = () => screen.getByRole('region', { name: 'Licences' });
  async function openUploadDialog() {
    await openOrgDetail();
    fireEvent.click(await screen.findByRole('button', { name: 'Upload licence' }));
    return screen.getByRole('dialog');
  }
  const pdf = (name = 'licence.pdf', size = 1024) => {
    const f = new File(['x'], name, { type: 'application/pdf' });
    Object.defineProperty(f, 'size', { value: size });
    return f;
  };
  async function toasts() {
    return (await import('@/store/toast')).useToastStore.getState().toasts.map((t) => t.message);
  }

  it('lists each licence: type, issuing body, number, expiry, uploader, review state', async () => {
    withLicences([licence]);
    await openOrgDetail();
    const row = (await within(section()).findByText('MOH/2024/778')).closest('tr')!;
    expect(row).toHaveTextContent('Facility registration');
    expect(row).toHaveTextContent('State Ministry of Health');
    expect(row).toHaveTextContent(formatDate('2027-03-31'));
    expect(row).toHaveTextContent('Zainab Bello');
    expect(row).toHaveTextContent('Not reviewed');
    expect(within(row).getByRole('button', { name: /download/i })).toBeInTheDocument();
  });

  it('marks an expired licence; one that ends today, or has no expiry date, is not marked', async () => {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    withLicences([
      { ...licence, id: 'c-old', number: 'OLD', expires_on: day(-1) },
      { ...licence, id: 'c-today', number: 'TODAY', expires_on: day(0) },
      { ...licence, id: 'c-none', number: 'NONE', expires_on: null },
    ]);
    await openOrgDetail();
    const row = async (n: string) => (await within(section()).findByText(n)).closest('tr')!;
    expect(within(await row('OLD')).getByText('Expired')).toBeInTheDocument();
    expect(await row('OLD')).toHaveTextContent(formatDate(day(-1))); // the date stays
    expect(within(await row('TODAY')).queryByText('Expired')).toBeNull();
    expect(within(await row('NONE')).queryByText('Expired')).toBeNull();
  });

  it('says so when there are none, and what Verify needs', async () => {
    withLicences([]);
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) =>
      path === '/org/org-1/' ? { ...orgDetail, is_verified: false, verified_at: null } : base(path));
    await openOrgDetail();
    expect(await within(section()).findByText(/no licences on file/i)).toBeInTheDocument();
    expect(screen.getByText(/verifying needs a facility registration licence on file/i)).toBeInTheDocument();
  });

  it('upload sends multipart with the typed fields, then closes, toasts and refreshes the list', async () => {
    withLicences([]);
    dataUploadMock.mockResolvedValue({});
    const dialog = await openUploadDialog();
    fireEvent.change(within(dialog).getByLabelText('Issuing body'), { target: { value: 'State Ministry of Health' } });
    fireEvent.change(within(dialog).getByLabelText('Number'), { target: { value: 'MOH/2024/778' } });
    fireEvent.change(within(dialog).getByLabelText(/expiry/i), { target: { value: '2027-03-31' } });
    const file = pdf();
    fireEvent.change(within(dialog).getByLabelText('File'), { target: { files: [file] } });
    const callsBefore = dataGetMock.mock.calls.filter(([p]) => p === credPath).length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));

    await waitFor(() => expect(dataUploadMock).toHaveBeenCalledTimes(1));
    const [path, form] = dataUploadMock.mock.calls[0];
    expect(path).toBe(credPath);
    expect(form).toBeInstanceOf(FormData);
    expect(Object.fromEntries((form as FormData).entries())).toMatchObject({
      kind: 'FACILITY_REGISTRATION', issuing_body: 'State Ministry of Health', number: 'MOH/2024/778',
      expires_on: '2027-03-31', file,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await toasts()).toContain('Licence uploaded');
    await waitFor(() => expect(dataGetMock.mock.calls.filter(([p]) => p === credPath).length).toBeGreaterThan(callsBefore));
  });

  it('a server field error shows under its field and the form keeps what was typed', async () => {
    withLicences([]);
    // The real wire shape (captured from api-dev): field errors sit under `details`,
    // and the flat `error` carries a "file: " prefix the user must not see.
    const refusal = 'Upload a PDF, PNG or JPEG file.';
    dataUploadMock.mockRejectedValue(new ClientApiError(
      400, { error: `file: ${refusal}`, code: 'BAD_REQUEST', details: { file: [refusal] } }, `file: ${refusal}`));
    const dialog = await openUploadDialog();
    fireEvent.change(within(dialog).getByLabelText('Issuing body'), { target: { value: 'State Ministry of Health' } });
    fireEvent.change(within(dialog).getByLabelText('Number'), { target: { value: 'MOH/2024/778' } });
    fireEvent.change(within(dialog).getByLabelText('File'), { target: { files: [pdf()] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));

    const msg = await within(dialog).findByText(refusal);
    expect(within(dialog).getByLabelText('File')).toHaveAccessibleDescription(msg.textContent!);
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).getByLabelText('Issuing body')).toHaveValue('State Ministry of Health');
    expect(within(dialog).getByLabelText('Number')).toHaveValue('MOH/2024/778');
  });

  it('an error goes away once its field is corrected; the others stay', async () => {
    withLicences([]);
    const dialog = await openUploadDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(await within(dialog).findByText('Enter the issuing body.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Issuing body'), { target: { value: 'MOH' } });
    expect(within(dialog).queryByText('Enter the issuing body.')).toBeNull();
    expect(within(dialog).getByText('Enter the licence number.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('File'), { target: { files: [pdf()] } });
    expect(within(dialog).queryByText('Choose a file.')).toBeNull();
  });

  it('a refused submit moves focus to the first field that needs fixing', async () => {
    withLicences([]);
    const dialog = await openUploadDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(within(dialog).getByLabelText('Issuing body')).toHaveFocus());
  });

  it('refuses a 4.5 MB file with the 4 MB message, without sending it', async () => {
    withLicences([]);
    const dialog = await openUploadDialog();
    fireEvent.change(within(dialog).getByLabelText('Issuing body'), { target: { value: 'MOH' } });
    fireEvent.change(within(dialog).getByLabelText('Number'), { target: { value: '1' } });
    fireEvent.change(within(dialog).getByLabelText('File'), { target: { files: [pdf('big.pdf', 4.5 * 1024 * 1024)] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(await within(dialog).findByText('That file is larger than 4 MB.')).toBeInTheDocument();
    expect(dataUploadMock).not.toHaveBeenCalled();
  });

  it('Facility registration needs an issuing body and a number before anything is sent', async () => {
    withLicences([]);
    const dialog = await openUploadDialog();
    fireEvent.change(within(dialog).getByLabelText('File'), { target: { files: [pdf()] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(await within(dialog).findByText('Enter the issuing body.')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter the licence number.')).toBeInTheDocument();
    expect(dataUploadMock).not.toHaveBeenCalled();
  });

  it('Download fetches the file route with the session, not a bare link', async () => {
    withLicences([licence]);
    dataDownloadMock.mockResolvedValue({ blob: new Blob(['%PDF']), filename: 'licence.pdf' });
    const create = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    await openOrgDetail();
    fireEvent.click(await within(section()).findByRole('button', { name: /download/i }));
    await waitFor(() => expect(dataDownloadMock).toHaveBeenCalledWith('/superadmin/organizations/org-1/credentials/c-1/file/'));
    await waitFor(() => expect(create).toHaveBeenCalled());
  });

  it('Download keeps the blob URL alive past the click (Safari) and revokes it later', async () => {
    withLicences([licence]);
    dataDownloadMock.mockResolvedValue({ blob: new Blob(['%PDF']), filename: 'licence.pdf' });
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: revoke });
    const attached: boolean[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      attached.push(document.body.contains(this));
    });
    await openOrgDetail();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.click(await within(section()).findByRole('button', { name: /download/i }));
      await waitFor(() => expect(click).toHaveBeenCalled());
      expect(attached).toEqual([true]);
      expect(revoke).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
      expect(revoke).toHaveBeenCalledWith('blob:x');
    } finally {
      vi.useRealTimers();
      click.mockRestore();
    }
  });

  it('after Verify the licence row is re-read, so Reviewed does not contradict the badge', async () => {
    const base = dataGetMock.getMockImplementation()!;
    let verified = false;
    dataGetMock.mockImplementation(async (path: string) => {
      if (path === credPath) return [verified ? { ...licence, reviewed_at: '2026-12-22T09:00:00Z', reviewed_by_name: 'Sade Admin' } : licence];
      if (path === '/org/org-1/') return { ...orgDetail, is_verified: verified, verified_at: null };
      return base(path);
    });
    dataActionMock.mockImplementation(async () => { verified = true; return {}; });
    await openOrgDetail();
    expect(await within(section()).findByText('Not reviewed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Verify' }));
    // section() inside waitFor: the re-read replaces the section, so an element held from before is stale.
    await waitFor(() => expect(section()).toHaveTextContent('Reviewed by Sade Admin'));
  });

  it('the Verify question says a licence is needed and where to upload it', async () => {
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) =>
      path === '/org/org-1/' ? { ...orgDetail, is_verified: false, verified_at: null } : base(path));
    await openOrgDetail();
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/facility registration licence.*Licences section of its page/i);
  });

  it('Verify refused with 400 shows the server sentence and does not claim success', async () => {
    (await import('@/store/toast')).useToastStore.setState({ toasts: [] });
    const base = dataGetMock.getMockImplementation()!;
    dataGetMock.mockImplementation(async (path: string) =>
      path === '/org/org-1/' ? { ...orgDetail, is_verified: false, verified_at: null } : base(path));
    const sentence = 'Add a facility registration licence before verifying this organisation.';
    dataActionMock.mockRejectedValue(new ClientApiError(400, { error: sentence, missing: ['FACILITY_REGISTRATION'] }, sentence));
    await openOrgDetail();
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Verify' }));
    await waitFor(async () => expect(await toasts()).toContain(sentence));
    expect(await toasts()).not.toContain('Organisation verified successfully');
  });
});
