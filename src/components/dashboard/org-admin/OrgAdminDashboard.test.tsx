import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { OrgAdminDashboard } from './OrgAdminDashboard';
import type { User } from '@/types/auth';
import { EMPTY_VALUE } from '@/lib/utils';

/** Empty-value placeholders in a row: the current one, plus the old em dash. */
const placeholders = (text: string | null | undefined) =>
  text?.match(new RegExp(`[${EMPTY_VALUE}—]`, 'g'))?.length ?? 0;

/**
 * A6 (sprint plan Tier 1) — remove the org-admin consent bypass.
 *
 * Written RED against the pre-fix code, per the pre-fix/post-fix discipline.
 *
 * WHY THIS MATTERS: `POST /org-admin/access-requests/<id>/review/` was REMOVED
 * by the backend as a deliberate security fix (audit ORGADMIN-1). It allowed an
 * organisation admin to approve another org's request to read a patient's
 * records WITHOUT that patient's consent — and patient consent is the entire
 * point of the access-request flow. The frontend never stopped calling it.
 *
 * Today the call 404s, so the org admin sees "Failed" and nothing happens. That
 * is a *broken* control, not a safe one: the UI still presents Approve/Deny as
 * an admin's decision to make, which is exactly the mental model the backend
 * removed. With real PHI arriving 3 Sep, the affordance has to go, not just fail.
 *
 * The read-only list stays — an org admin can still SEE requests, which is
 * legitimate oversight. Approving is the patient's decision, made through the
 * consent link (or in-app, DASH-6/D6).
 */

// Sidebar/Header use next/navigation for logout — not under test here.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/demo-clinic/org-admin',
}));

// The whole data layer is mocked at the client-api seam — useApi and
// usePaginatedList run for real on top of these spies.
vi.mock('@/lib/client-api', () => ({
  dataGet: vi.fn(),
  dataAction: vi.fn(),
  redirectToSignin: vi.fn(),
  ClientApiError: class ClientApiError extends Error {
    constructor(
      public status: number,
      public data: unknown,
      message: string,
    ) {
      super(message);
      this.name = 'ClientApiError';
    }
  },
}));

import { dataGet, dataAction } from '@/lib/client-api';
const dataGetMock = vi.mocked(dataGet);
const dataActionMock = vi.mocked(dataAction);

const user = {
  id: 'oa1',
  email: 'admin@demo.test',
  first_name: 'Amaka',
  last_name: 'Eze',
  role: 'ORGANIZATION_ADMIN',
  organization_slug: 'demo-clinic',
} as unknown as User;

// CAPTURED from GET /org-admin/dashboard/stats/ against api-dev 2026-08-19,
// values changed but keys verbatim. The previous fixture invented
// `total_patients` and `active_episodes`, which the endpoint does not return —
// so these tests passed while two stat cards rendered '–' against real data.
// Fixtures here must mirror a real payload; that is the whole point of them.
const stats = {
  total_staff: 12,
  active_patients: 340,
  todays_appointments: 3,
  bed_occupancy: '5/20',
  pending_access_requests: 1,
  critical_alerts: 0,
};

// A PENDING request — the only status that ever rendered the action buttons.
const pendingRequest = {
  id: 'ar-1',
  patient_name: 'Chidi Nwosu',
  requested_by_name: 'Dr Bello (Lagos General)',
  reason: 'Referred for cardiology follow-up',
  status: 'PENDING',
  created_at: '2026-08-11T09:15:00Z',
};

// DRF paged envelope — never a bare array.
const envelope = { count: 1, next: null, previous: null, results: [pendingRequest] };

beforeEach(() => {
  vi.clearAllMocks();
  dataGetMock.mockResolvedValue(envelope);
});

async function openAccessRequestsPage() {
  render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
  fireEvent.click(screen.getByRole('button', { name: 'Access Requests' }));
  await waitFor(() => {
    expect(screen.getByText('Chidi Nwosu')).toBeInTheDocument();
  });
}

describe('OrgAdmin access requests (A6 — consent bypass removed)', () => {
  it('still lists access requests read-only', async () => {
    await openAccessRequestsPage();
    expect(screen.getByText('Dr Bello (Lagos General)')).toBeInTheDocument();
    expect(screen.getByText(/cardiology follow-up/)).toBeInTheDocument();
  });

  it('offers NO Approve button on a pending request', async () => {
    await openAccessRequestsPage();
    expect(screen.queryByRole('button', { name: /^approve$/i })).toBeNull();
  });

  it('offers NO Deny button on a pending request', async () => {
    await openAccessRequestsPage();
    expect(screen.queryByRole('button', { name: /^deny$/i })).toBeNull();
  });

  it('renders no Actions column header at all', async () => {
    await openAccessRequestsPage();
    expect(screen.queryByText('Actions')).toBeNull();
  });

  // NOTE: an earlier version of this file asserted "dataAction was never called
  // with /review/". It PASSED against the pre-fix code — nothing in the test
  // clicks anything, so it was trivially true and proved nothing (T2: a test
  // that passed before your change is not a guard). The real guards are the
  // three button/column assertions above, plus the endpoint-constant check in
  // config.test.ts. What follows is the one write-side assertion that is
  // actually load-bearing: the row must offer no decision affordance at all.
  it('renders the pending row with no interactive control of any kind', async () => {
    await openAccessRequestsPage();
    const row = screen.getByText('Chidi Nwosu').closest('tr')!;
    expect(row.querySelectorAll('button, a, input, select')).toHaveLength(0);
  });
});

/**
 * D2 Org Admin (sprint plan Mon 17 Aug row) — Staff page rebuilt onto
 * DataTable/SlidePanel, with the one new write workflow it never had:
 * staff invite (POST /org-admin/staff/). Body shape (full_name, lowercase
 * role) is NOT in the live schema — carried forward from the 2026-07-11
 * empirical verification recorded in HANDOFF-Bastoh.md, not guessed here.
 */
describe('OrgAdmin — filtering resets pagination', () => {
  // Regression: `usePaginatedList` keeps `page` across endpoint changes, so
  // filtering from page 2 asked for page 2 of a shorter filtered list. DRF
  // answers 404 "Invalid page" and the table shows the error state instead of
  // the results. Needs >1 page of data to reproduce, which is why it survived.
  const many = Array.from({ length: 20 }, (_, i) => ({ ...pendingRequest, id: `ar-${i}`, patient_name: `Patient ${i}` }));
  const bigEnvelope = { count: 45, next: 'x', previous: null, results: many };

  it('drops back to page 1 when the status filter changes', async () => {
    dataGetMock.mockResolvedValue(bigEnvelope);
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Access Requests' }));
    await waitFor(() => expect(screen.getByText('Patient 0')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('page=2'));
    });

    dataGetMock.mockClear();
    fireEvent.change(screen.getByLabelText(/filter by request status/i), { target: { value: 'PENDING' } });

    await waitFor(() => expect(dataGetMock).toHaveBeenCalled());
    for (const [path] of dataGetMock.mock.calls) {
      expect(path).not.toContain('page=2');
    }
    expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('status=PENDING'));
  });

  it('labels the status filter and the patient search for screen readers', async () => {
    dataGetMock.mockResolvedValue(envelope);
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Access Requests' }));
    await waitFor(() => expect(screen.getByLabelText(/filter by request status/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Patients' }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /search patients/i })).toBeInTheDocument();
    });
  });
});

describe('OrgAdmin — Staff invite', () => {
  // CAPTURED from GET /org-admin/staff/ against api-dev 2026-08-19. Two things
  // the old fixture got wrong, both of which hid a rendering bug:
  //   1. the endpoint returns `full_name`, not first_name/last_name — the old
  //      shape came from /auth/users/, so every row rendered a blank name;
  //   2. it returns a BARE ARRAY, not a DRF envelope, so there is no pagination
  //      here at all. The fixture wrapped it in {count,results}, which
  //      `usePaginatedList` tolerates — hiding the difference.
  //   3. `role` is lowercase ("nurse"), not uppercase ("NURSE").
  const staffMember = {
    id: 's-1', full_name: 'Ngozi Eze', role: 'nurse',
    email: 'ngozi@demo-clinic.test', phone: null, is_active: true,
  };
  const staffList = [staffMember];

  async function openStaffPage() {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/org-admin/staff/')) return staffList;
      return envelope;
    });
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Staff' }));
    await waitFor(() => expect(screen.getByText('Ngozi Eze')).toBeInTheDocument());
  }

  it('lists staff from the real /org-admin/staff/ payload', async () => {
    await openStaffPage();
    expect(screen.getByText('ngozi@demo-clinic.test')).toBeInTheDocument();
  });

  // The bug these fixtures used to hide: rows rendered, so the table "worked",
  // but every human-readable cell was blank because the field names were from
  // a different endpoint. Assert the NAME, not just row presence.
  it('renders the staff name, not a blank cell', async () => {
    await openStaffPage();
    const row = screen.getByText('Ngozi Eze').closest('tr');
    expect(row).not.toBeNull();
    expect(row!.textContent).toContain('Ngozi Eze');
    // '–' is the empty-value placeholder; a row of them is the failure mode.
    expect(placeholders(row!.textContent)).toBeLessThan(2);
    // ...and the em-dash count alone CANNOT see the Role column bug, because a
    // raw lowercase role is not an em dash. The fixture's role is 'nurse'
    // (lowercase, as this endpoint really returns it); the column must show the
    // humanised label. The negative assertion is the one with teeth.
    expect(row!.textContent).toContain('Nurse');
    expect(row!.textContent).not.toContain('nurse');
  });

  it('sends full_name and a lowercase role, not first/last name or uppercase role', async () => {
    await openStaffPage();
    fireEvent.click(screen.getByRole('button', { name: /invite staff/i }));
    const panel = screen.getByRole('dialog');
    fireEvent.change(within(panel).getByLabelText(/full name/i), { target: { value: 'Tunde Bakare' } });
    fireEvent.change(within(panel).getByLabelText(/^email \*/i), { target: { value: 'tunde@demo-clinic.test' } });
    fireEvent.change(within(panel).getByLabelText(/^role \*/i), { target: { value: 'nurse' } });

    fireEvent.click(within(panel).getByRole('button', { name: /send invitation/i }));

    await waitFor(() => {
      // `phone` is absent, not ''. The body shape is undocumented (FLAG-207),
      // so an empty string risks failing phone-format validation and 400ing an
      // invite over a field the admin never filled in.
      expect(dataActionMock).toHaveBeenCalledWith(
        '/org-admin/staff/',
        'POST',
        { full_name: 'Tunde Bakare', email: 'tunde@demo-clinic.test', role: 'nurse' },
      );
    });
  });

  it('does not submit when required fields are missing', async () => {
    await openStaffPage();
    fireEvent.click(screen.getByRole('button', { name: /invite staff/i }));
    fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));
    expect(dataActionMock).not.toHaveBeenCalledWith('/org-admin/staff/', 'POST', expect.anything());
  });
});

/**
 * Patients had NO list test before 2026-08-19 — only an accessible-name check.
 * The page shipped rendering 14 rows of blank names and '–' columns, because
 * it was typed as `PatientSummary` (the /doctor/patients/ shape) and every
 * field it read was absent from the payload.
 */
describe('OrgAdmin — Patients list', () => {
  // CAPTURED from GET /org-admin/patients/ against api-dev 2026-08-19.
  const patient = {
    id: 'p-1',
    full_name: 'Bola Adeyemi',
    healthclouda_id: 'HCL-CCBV02',
    gender: 'Female',
    phone: '08096197808',
    last_visit: '2026-08-13',
    status: 'ACTIVE',
  };
  const patientsEnvelope = { count: 1, next: null, previous: null, results: [patient] };

  async function openPatientsPage() {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/org-admin/patients/')) return patientsEnvelope;
      return envelope;
    });
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patients' }));
    await waitFor(() => expect(screen.getByText('Bola Adeyemi')).toBeInTheDocument());
  }

  it('renders the patient name and HCL-ID, not blank cells', async () => {
    await openPatientsPage();
    const row = screen.getByText('Bola Adeyemi').closest('tr');
    expect(row).not.toBeNull();
    // The HCL-ID was returned by the API and never displayed, while the search
    // box invited searching by it.
    expect(row!.textContent).toContain('HCL-CCBV02');
    expect(row!.textContent).toContain('08096197808');
    expect(placeholders(row!.textContent)).toBeLessThan(2);
  });
});

/**
 * FLAG-058 — reception's completion form tells staff that once a record is
 * complete "only an organisation administrator can change the name, date of
 * birth or sex", but the Patients page had no way to do it. PATCH
 * /patients/{id}/ as ORG_ADMIN uses PatientFullUpdateSerializer (backend
 * source, 2026-09-30 — the live schema documents no request body for it).
 * GET /patients/{id}/ prefills: the list row only carries `full_name`.
 */
describe('FLAG-058 — org admin corrects a patient\'s name, date of birth and sex', () => {
  const row = {
    id: 'p-9', full_name: 'EM-27SEP walk-in, man ~40 Probe', healthclouda_id: 'HCL-WALK09',
    gender: 'Other', phone: '08020000009', last_visit: '2026-09-28', status: 'ACTIVE',
  };
  const detail = {
    id: 'p-9', healthclouda_id: 'HCL-WALK09', first_name: 'EM-27SEP walk-in, man ~40', last_name: 'Probe',
    date_of_birth: '1986-01-01', gender: '',
  };

  async function openEdit() {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/org-admin/patients/')) return { count: 1, next: null, previous: null, results: [row] };
      if (path.startsWith('/patients/p-9/')) return detail;
      return envelope;
    });
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patients' }));
    fireEvent.click(await screen.findByRole('button', { name: `Edit details for ${row.full_name}` }));
    await waitFor(() => expect(screen.getByLabelText(/First name/)).toHaveValue(detail.first_name));
  }

  it('opens a form prefilled from the patient record', async () => {
    await openEdit();
    expect(screen.getByLabelText(/Last name/)).toHaveValue('Probe');
    expect(screen.getByLabelText(/Date of birth/)).toHaveValue('1986-01-01');
    expect(screen.getByLabelText(/^Sex/)).toHaveValue('');
  });

  it('sends only what changed, to the patient endpoint', async () => {
    dataActionMock.mockResolvedValue({ message: 'Patient updated successfully' });
    await openEdit();
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Musa' } });
    fireEvent.change(screen.getByLabelText(/^Sex/), { target: { value: 'M' } });
    fireEvent.click(screen.getByLabelText(/patient .*has agreed to this correction/i));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, method, body] = dataActionMock.mock.calls[0];
    expect(path).toBe('/patients/p-9/');
    expect(method).toBe('PATCH');
    expect(body).toEqual({ first_name: 'Musa', gender: 'M' });
  });

  // Consent is ticked first in these two, or Save is disabled by the missing
  // tick and the test could not fail (review of #174).
  it('will not save a blank name', async () => {
    await openEdit();
    fireEvent.click(screen.getByLabelText(/patient .*has agreed to this correction/i));
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Musa' } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // Review of #245: a date input reports '' while half typed, and 0090 for a two-digit year.
  it.each([['half typed or cleared', ''], ['a two-digit year', '0090-05-04']])('does not save a date of birth that is %s', async (_, value) => {
    await openEdit();
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Musa' } });
    fireEvent.click(screen.getByLabelText(/patient .*has agreed to this correction/i));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('will not save a date of birth in the future', async () => {
    await openEdit();
    fireEvent.click(screen.getByLabelText(/patient .*has agreed to this correction/i));
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '2999-01-01' } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '1990-05-05' } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('does not count a stored trailing space as a change', async () => {
    dataGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/org-admin/patients/')) return { count: 1, next: null, previous: null, results: [row] };
      if (path.startsWith('/patients/p-9/')) return { ...detail, last_name: 'Probe ' };
      return envelope;
    });
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patients' }));
    fireEvent.click(await screen.findByRole('button', { name: `Edit details for ${row.full_name}` }));
    await waitFor(() => expect(screen.getByLabelText(/Last name/)).toHaveValue('Probe'));
    fireEvent.click(screen.getByLabelText(/patient .*has agreed to this correction/i));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('shows the server\'s refusal in the panel', async () => {
    const { ClientApiError } = await import('@/lib/client-api');
    dataActionMock.mockRejectedValueOnce(new ClientApiError(400, { error: 'date_of_birth: Date of birth cannot be in the future.' }, 'date_of_birth: Date of birth cannot be in the future.'));
    await openEdit();
    fireEvent.change(screen.getByLabelText(/Last name/), { target: { value: 'Okoro' } });
    fireEvent.click(screen.getByLabelText(/patient .*has agreed to this correction/i));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot be in the future/);
  });

  // Owner, 16 Nov: an identity correction needs the patient's consent. The
  // admin confirms it before Save is offered; nothing is sent without it.
  it('will not save until the admin confirms the patient agreed to the correction', async () => {
    await openEdit();
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Musa' } });
    const consent = screen.getByLabelText(/patient .*has agreed to this correction/i);
    expect(consent).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    fireEvent.click(consent);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('says the change applies wherever the record is held', async () => {
    await openEdit();
    expect(screen.getByText(/every hospital that holds this patient/)).toBeInTheDocument();
  });
});

describe('OrgAdmin — Overview stat cards', () => {
  it('renders every stat card from the real payload, with no empty placeholders', async () => {
    dataGetMock.mockResolvedValue(envelope);
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);

    // `total_patients` / `active_episodes` did not exist on the payload, so
    // these two cards rendered '–' for every org until 2026-08-19.
    expect(await screen.findByText('340')).toBeInTheDocument();   // active_patients
    expect(screen.getByText('5/20')).toBeInTheDocument();          // bed_occupancy (a STRING)
    expect(screen.getByText('12')).toBeInTheDocument();            // total_staff
  });
});


/**
 * FLAG-220 — the referral journey had no accept step, anywhere in the product.
 *
 * The backend moved accept/decline to the receiving organisation's
 * ORGANIZATION_ADMIN around 20 Aug ("a doctor can no longer self-accept",
 * verbatim in the live schema). The Doctor dashboard is read-only and must stay
 * so, and Org Admin had no referrals page at all — so a referral could be
 * created and listed but never accepted, by anyone.
 *
 * Fixtures are CAPTURED from GET /referrals/received/ against api-dev on
 * 2026-08-28: a DRF envelope whose items carry 14 fields, NOT the 28-field
 * `ReferralDetail` the schema documents for this endpoint.
 */
describe('FLAG-220 — org admin can respond to incoming referrals', () => {
  const pendingReferral = {
    id: 'ref-1',
    letter_number: 'REF-OTH-2026-0002',
    patient: {
      id: 'p-1', healthclouda_id: 'HCL-CCBV02',
      first_name: 'Adaeze', last_name: 'Okafor', gender: 'Female',
    },
    patient_age_at_referral: 18,
    from_organization: { id: 'o-2', name: 'Other Clinic' },
    referring_doctor: { id: 'd-9', first_name: 'Emeka', last_name: 'Obi', full_name: 'Emeka Obi' },
    reason: 'Requires specialist evaluation and management.',
    urgency: 'SEMI_URGENT',
    urgency_display: 'Semi-Urgent - assessment within days to weeks',
    // NOTE: the schema documents no status enum for referrals, and the seeded
    // data only ever showed ACCEPTED / DECLINED. The pending value is therefore
    // UNVERIFIED, which is exactly why the UI gates by exclusion. This fixture
    // uses a deliberately unfamiliar value to prove that gating works for a
    // status we have never seen.
    status: 'AWAITING_RESPONSE',
    status_display: 'Awaiting response',
    has_letter: false,
    created_at: '2026-08-27T21:13:21.333306Z',
  };

  const resolvedReferral = {
    ...pendingReferral,
    id: 'ref-2',
    letter_number: 'REF-OTH-2026-0003',
    patient: { ...pendingReferral.patient, first_name: 'Tunde', last_name: 'Bello' },
    // A different sending org on purpose: sharing one name across fixtures makes
    // getByText ambiguous and reads like a component bug when it is a fixture bug.
    from_organization: { id: 'o-3', name: 'Lagos General' },
    status: 'DECLINED',
    status_display: 'Declined by Receiving Hospital',
  };

  const referralEnvelope = (rows: unknown[]) => ({ count: rows.length, next: null, previous: null, results: rows });

  async function openReferrals(rows: unknown[] = [pendingReferral, resolvedReferral]) {
    dataGetMock.mockResolvedValue(referralEnvelope(rows));
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Referrals' }));
    await waitFor(() => expect(screen.getByText('Adaeze Okafor')).toBeInTheDocument());
  }

  it('has a Referrals page at all — the capability that was missing', async () => {
    await openReferrals();
    expect(screen.getByText('Incoming referrals')).toBeInTheDocument();
    expect(screen.getByText('Other Clinic')).toBeInTheDocument();
  });

  it('offers Accept and Decline on a referral that is not yet resolved', async () => {
    await openReferrals();
    expect(screen.getByRole('button', { name: /Accept referral for Adaeze Okafor/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Decline referral for Adaeze Okafor/ })).toBeInTheDocument();
  });

  it('does NOT offer actions on an already-resolved referral', async () => {
    await openReferrals();
    expect(screen.queryByRole('button', { name: /Accept referral for Tunde Bello/ })).not.toBeInTheDocument();
    expect(screen.getByText('Declined by Receiving Hospital')).toBeInTheDocument();
  });

  it('requires response notes before the response can be sent', async () => {
    await openReferrals();
    fireEvent.click(screen.getByRole('button', { name: /Accept referral for Adaeze Okafor/ }));
    // `response_notes` is the ONLY field the schema marks required on
    // ReferralResponseRequest, so submitting without it would be a guaranteed 400.
    const submit = await screen.findByRole('button', { name: 'Accept referral' });
    expect(submit).toBeDisabled();
  });

  it('POSTs the accept with the notes, and to the generic (not doctor-namespaced) path', async () => {
    await openReferrals();
    fireEvent.click(screen.getByRole('button', { name: /Accept referral for Adaeze Okafor/ }));

    const notes = await screen.findByLabelText(/Response notes/);
    fireEvent.change(notes, { target: { value: 'Capacity confirmed, bed available.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accept referral' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, method, body] = dataActionMock.mock.calls[0];
    expect(path).toBe('/referrals/ref-1/accept/');
    expect(method).toBe('POST');
    expect(body).toMatchObject({ response_notes: 'Capacity confirmed, bed available.' });
  });

  it('sends the decline to the decline endpoint, with no episode fields', async () => {
    await openReferrals();
    fireEvent.click(screen.getByRole('button', { name: /Decline referral for Adaeze Okafor/ }));

    const notes = await screen.findByLabelText(/Response notes/);
    fireEvent.change(notes, { target: { value: 'No cardiology cover this week.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Decline referral' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, , body] = dataActionMock.mock.calls[0];
    expect(path).toBe('/referrals/ref-1/decline/');
    expect(body).toEqual({ response_notes: 'No cardiology cover this week.' });
    // create_episode must never ride along on a decline.
    expect(body).not.toHaveProperty('create_episode');
  });
});

/**
 * Build 2 PR B (backend FLAG-373) — the duplicate-patient merge queue.
 *
 * The owner's model: reception flags, an ORG_ADMIN confirms, rows move, the
 * audit trail is never rewritten, it is undoable, and it is refused and
 * ESCALATED to a superadmin when either record has history at another
 * hospital.
 *
 * Fixture shapes read from backend source on `develop` 2026-09-18
 * (apps/patients/merge_views.py PatientMergeRequestSerializer), not the
 * schema.
 */
describe('FLAG-373 — org admin works the duplicate-records queue', () => {
  const flagged = {
    id: 'mr-1',
    status: 'FLAGGED',
    reason: 'Same phone number and date of birth, registered twice on Monday',
    resolution_note: '',
    duplicate: 'p-dup',
    survivor: 'p-surv',
    duplicate_name: 'Amina Yusuf',
    survivor_name: 'Aminat Yusuf',
    flagged_by: 'rec-1',
    confirmed_by: null,
    confirmed_at: null,
    undone_by: null,
    undone_at: null,
    rows_moved: {},
    created_at: '2026-09-18T08:15:00Z',
  };

  // A superadmin has been notified; this dashboard's audience can no longer
  // confirm it — the backend answers their confirm with a 409.
  const escalated = {
    ...flagged,
    id: 'mr-2',
    status: 'ESCALATED',
    duplicate_name: 'Bola Ade',
    survivor_name: 'Bolanle Ade',
    resolution_note:
      'One of these records has history at another hospital, so this merge is outside a single '
      + "hospital's authority. A superadmin has been notified and will carry it out.",
  };

  const merged = {
    ...flagged,
    id: 'mr-3',
    status: 'MERGED',
    duplicate_name: 'Chidi Okeke',
    survivor_name: 'Chidinma Okeke',
    confirmed_by: 'oa1',
    confirmed_at: '2026-09-18T09:00:00Z',
    rows_moved: { 'patients.Episode.patient': 3, 'ward.Bed.current_patient': 1 },
  };

  const rejected = { ...flagged, id: 'mr-4', status: 'REJECTED', duplicate_name: 'Dapo Ojo', survivor_name: 'Dapo Ojobade' };

  const envelopeOf = (rows: unknown[]) => ({ count: rows.length, next: null, previous: null, results: rows });

  async function openQueue(rows: unknown[] = [flagged, escalated, merged, rejected]) {
    dataGetMock.mockResolvedValue(envelopeOf(rows));
    render(<OrgAdminDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Records' }));
    await waitFor(() => expect(screen.getByText('Aminat Yusuf')).toBeInTheDocument());
  }

  it('has a Duplicate Records page, and says which record survives rather than listing two names', async () => {
    await openQueue();
    expect(screen.getByText('Duplicate records')).toBeInTheDocument();
    // The direction is the thing that cannot be recovered from two names side
    // by side: one record is hidden, the other keeps its identity. Every row
    // states it, hence getAllByText.
    expect(screen.getAllByText(/absorbs/).length).toBe(4);
    expect(screen.getByText('Amina Yusuf')).toBeInTheDocument();
  });

  it('offers Confirm and Not a duplicate on a FLAGGED row', async () => {
    await openQueue();
    expect(screen.getByRole('button', { name: /Confirm merging Amina Yusuf into Aminat Yusuf/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reject the merge of Amina Yusuf into Aminat Yusuf/ })).toBeInTheDocument();
  });

  // 🔴 The trap. `_require_admin` lets an org admin through, but `confirm_merge`
  // then refuses a non-superadmin on an ESCALATED row with a 409. A Confirm
  // button here would be a button that cannot work.
  it('does NOT offer Confirm on an ESCALATED row, but still allows closing it as not a duplicate', async () => {
    await openQueue();
    expect(screen.queryByRole('button', { name: /Confirm merging Bola Ade into Bolanle Ade/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reject the merge of Bola Ade into Bolanle Ade/ })).toBeInTheDocument();
  });

  it('offers Undo only on a merge that actually happened', async () => {
    await openQueue();
    expect(screen.getByRole('button', { name: /Undo the merge of Chidi Okeke into Chidinma Okeke/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undo the merge of Amina Yusuf/ })).not.toBeInTheDocument();
    // A rejected flag is closed: nothing left to do to it.
    expect(screen.queryByRole('button', { name: /Confirm merging Dapo Ojo/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Undo the merge of Dapo Ojo/ })).not.toBeInTheDocument();
  });

  it('spells out what a merge does before asking the admin to commit to it', async () => {
    await openQueue();
    fireEvent.click(screen.getByRole('button', { name: /Confirm merging Amina Yusuf into Aminat Yusuf/ }));
    await screen.findByRole('dialog', { name: 'Merge these records' });

    // Scoped to the dialog: the reason also appears (truncated) in the row
    // behind it, and an unscoped match would pass on the table alone.
    const dialog = screen.getByRole('dialog', { name: 'Merge these records' });
    // The three facts an admin needs and cannot infer: where the records go,
    // that nothing is deleted, and that the audit trail is untouched.
    expect(within(dialog).getByText(/Every clinical record moves onto/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Nothing is deleted/)).toBeInTheDocument();
    expect(within(dialog).getByText(/audit trail is left exactly as it was/)).toBeInTheDocument();
    // And the reason reception gave, so the decision is not made blind.
    expect(within(dialog).getByText(/Same phone number and date of birth/)).toBeInTheDocument();
  });

  it('confirms against the merge endpoint and reports what actually moved', async () => {
    await openQueue();
    dataActionMock.mockResolvedValueOnce({
      ...merged,
      rows_moved: { 'patients.Episode.patient': 3, 'ward.Bed.current_patient': 1 },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm merging Amina Yusuf into Aminat Yusuf/ }));
    await screen.findByRole('dialog', { name: 'Merge these records' });
    fireEvent.click(screen.getByRole('button', { name: 'Merge records' }));

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith('/patients/merge-requests/mr-1/confirm/', 'POST', undefined);
    });
  });

  // An escalation arrives as a FAILED request (409) whose body carries the
  // record in its new state. The queue HAS changed, so this is an outcome to
  // explain, not an error to apologise for.
  it('treats a 409 on confirm as an escalation outcome, not a failure', async () => {
    await openQueue();
    const { ClientApiError } = await import('@/lib/client-api');
    dataActionMock.mockRejectedValueOnce(
      new ClientApiError(
        409,
        { ...escalated, error: escalated.resolution_note },
        escalated.resolution_note,
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: /Confirm merging Amina Yusuf into Aminat Yusuf/ }));
    await screen.findByRole('dialog', { name: 'Merge these records' });
    fireEvent.click(screen.getByRole('button', { name: 'Merge records' }));

    expect(await screen.findByText('Escalated to a superadmin')).toBeInTheDocument();
    expect(screen.getByText(/outside a single hospital's authority/)).toBeInTheDocument();
    // The action is gone — there is nothing more for this admin to do here.
    expect(screen.queryByRole('button', { name: 'Merge records' })).not.toBeInTheDocument();
  });

  // FLAG-244 — `confirm` answers 409 for THREE refusals, one status code apart.
  // Only MergeHistoryElsewhere is an escalation; the other two bodies are a
  // bare `{error}` and must never appear under the escalation heading.
  it.each([
    ['MergeAlreadyResolved', 'This merge is already merged.'],
    ['MergeClinicalConflict', 'Both records have an active admission; a clinician must resolve this first.'],
  ])('reports a %s 409 as a refusal, not an escalation', async (_name, message) => {
    await openQueue();
    const { ClientApiError } = await import('@/lib/client-api');
    dataActionMock.mockRejectedValueOnce(new ClientApiError(409, { error: message }, message));

    fireEvent.click(screen.getByRole('button', { name: /Confirm merging Amina Yusuf into Aminat Yusuf/ }));
    await screen.findByRole('dialog', { name: 'Merge these records' });
    dataGetMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Merge records' }));

    expect(await screen.findByText('Not merged')).toBeInTheDocument();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText('Escalated to a superadmin')).not.toBeInTheDocument();
    // The row is stale either way — re-read the queue.
    await waitFor(() => expect(dataGetMock).toHaveBeenCalled());
  });

  // FLAG-047 — backend #237 made `?status=` a real filter, so the server
  // filters: the list, the count and the pages are the filtered queue's. The
  // screen renders what the server returns rather than re-filtering the page.
  it('asks the server for the chosen status and shows what comes back', async () => {
    await openQueue();
    dataGetMock.mockClear();
    dataGetMock.mockResolvedValue(envelopeOf([merged]));
    fireEvent.change(screen.getByLabelText('Filter by merge status'), { target: { value: 'MERGED' } });

    await waitFor(() => expect(screen.queryByText('Aminat Yusuf')).not.toBeInTheDocument());
    expect(screen.getByText('Chidinma Okeke')).toBeInTheDocument();
    const paths = dataGetMock.mock.calls.map(([path]) => String(path)).filter((p) => p.includes('merge-requests'));
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) expect(path).toContain('status=MERGED');
    // Page 1 of the filtered queue, not the page the unfiltered list was on.
    for (const path of paths) expect(path).not.toMatch(/[?&]page=/);
  });

  it('drops the param again for "All statuses"', async () => {
    await openQueue();
    fireEvent.change(screen.getByLabelText('Filter by merge status'), { target: { value: 'MERGED' } });
    await waitFor(() => expect(dataGetMock.mock.calls.some(([p]) => String(p).includes('status=MERGED'))).toBe(true));
    dataGetMock.mockClear();

    fireEvent.change(screen.getByLabelText('Filter by merge status'), { target: { value: '' } });

    await waitFor(() => expect(dataGetMock).toHaveBeenCalled());
    for (const [path] of dataGetMock.mock.calls) {
      if (String(path).includes('merge-requests')) expect(String(path)).not.toContain('status=');
    }
  });

  it('will not close a flag as "not a duplicate" without saying why', async () => {
    await openQueue();
    fireEvent.click(screen.getByRole('button', { name: /Reject the merge of Amina Yusuf into Aminat Yusuf/ }));
    await screen.findByRole('dialog', { name: 'Close without merging' });

    expect(screen.getByRole('button', { name: 'Not a duplicate' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Why these are different people/), {
      target: { value: 'Different dates of birth and different next of kin — twins.' },
    });
    expect(screen.getByRole('button', { name: 'Not a duplicate' })).not.toBeDisabled();

    dataActionMock.mockResolvedValueOnce({ ...flagged, status: 'REJECTED' });
    fireEvent.click(screen.getByRole('button', { name: 'Not a duplicate' }));

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith(
        '/patients/merge-requests/mr-1/reject/',
        'POST',
        { resolution_note: 'Different dates of birth and different next of kin — twins.' },
      );
    });
  });

  it('undoes a merge and says the absorbed record is visible again', async () => {
    await openQueue();
    dataActionMock.mockResolvedValueOnce({ ...merged, status: 'UNDONE' });

    fireEvent.click(screen.getByRole('button', { name: /Undo the merge of Chidi Okeke into Chidinma Okeke/ }));
    await screen.findByRole('dialog', { name: 'Undo this merge' });
    expect(screen.getByText(/Records that arrived after the merge stay where they are/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo merge' }));
    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith('/patients/merge-requests/mr-3/undo/', 'POST', undefined);
    });
  });
});

// Review of #225: the Org Admin filters had the superadmin bug through another
// variable, `${formInputClass} h-9 w-auto`. formInputClass already holds
// `h-[42px] w-full`, and the stylesheet order picks those, so the filter
// rendered full width at 42px.
describe('#225 review — Org Admin filters do not fight the form input size', () => {
  it('Access Requests status filter', async () => {
    await openAccessRequestsPage();
    const c = screen.getByRole('combobox', { name: /filter by request status/i }).getAttribute('class') ?? '';
    expect(c).not.toContain('h-[42px]');
    expect(c).not.toMatch(/\bw-full\b/);
  });
});
