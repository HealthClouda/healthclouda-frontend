import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReceptionistDashboard } from './ReceptionistDashboard';
import { ENDPOINTS } from '@/lib/config';
import type { User } from '@/types/auth';
import { useToastStore } from '@/store/toast';

/**
 * Pre-fix tests for CONTRACT-AUDIT PR 2 (error/pagination hygiene), written
 * RED against the buggy code per the pre-fix/post-fix discipline:
 *
 *  - GLOBAL-1: `?limit=` is not a DRF pagination param (`?page_size=` is) —
 *    the overview "preview" lists silently pull the default 20.
 *  - AUTH-6: `serverFetch` returns null on any failure; dashboards render
 *    `StatCard loading={!stats}` → stat tiles shimmer FOREVER after an
 *    expired-access-token server render. The client must fall back to
 *    fetching stats itself (client-api can refresh the session; the server
 *    render cannot).
 *  - UX-ERR-1: list pages render the EMPTY state ("No check-ins") when the
 *    fetch FAILED — clinically dangerous (empty queue ≠ failed fetch). Must
 *    show a distinct error state with retry.
 *  - PERF-1: Pagination.tsx exists but is never rendered — every list
 *    silently truncates at DRF's default 20 rows.
 *
 * Receptionist is the representative dashboard; the same shared hooks/
 * components fix all six roles.
 */

// Sidebar/Header use next/navigation for logout — not under test here.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/acme/receptionist',
}));

// The entire data layer is mocked at the client-api seam — useApi and
// friends run for real on top of these spies.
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

import { dataGet, dataAction, ClientApiError } from '@/lib/client-api';
const dataGetMock = vi.mocked(dataGet);
const dataActionMock = vi.mocked(dataAction);

const user = {
  id: 'u1',
  email: 'amara.eze@demo.test',
  first_name: 'Amara',
  last_name: 'Eze',
  role: 'RECEPTIONIST',
  organization_slug: 'acme',
} as unknown as User;

// Real backend field names (GLOBAL-6, shape verified live 2026-07-05).
const stats = {
  todays_patients: 10,
  pending_referrals: 1,
  bed_occupancy_rate: 40,
  emergency_occupancy_rate: 0,
  total_beds: 5,
  occupied_beds: 2,
  emergency_total: 0,
  emergency_occupied: 0,
  awaiting_assignment: 2,
  todays_checkins: 7,
  waiting_queue: 2,
  active_episodes: 10,
  on_duty_doctors: 1,
};

const emptyPage = { count: 0, next: null, previous: null, results: [] };

// Captured shape (FLAG-213, live 2026-08-19): checked_in_at,
// reason_for_visit and a NESTED assigned_doctor. The previous fixture used
// check_in_time / chief_complaint / a string doctor — fields the endpoint has
// never returned — so it agreed with the type and not with the API.
// Captured shape (FLAG-213, live 2026-08-19): checked_in_at,
// reason_for_visit and a NESTED assigned_doctor. The previous fixture used
// check_in_time / chief_complaint / a string doctor — fields this endpoint has
// never returned — so it agreed with the type and disagreed with the API.
function checkIn(i: number) {
  return {
    id: `ci-${i}`,
    queue_number: i,
    patient: { id: `p-${i}`, first_name: 'Patient', last_name: String(i), healthclouda_id: `HCL-000${i}` },
    checked_in_at: new Date().toISOString(),
    assigned_doctor: null,
    reason_for_visit: 'Headache',
    status: 'WAITING',
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Default: every GET resolves to an empty page (individual tests override).
  dataGetMock.mockResolvedValue(emptyPage);
  // The toast store is a real zustand store shared across tests — a leftover
  // success from one test would make a "did NOT claim success" assertion pass
  // or fail for the wrong reason.
  useToastStore.setState({ toasts: [] });
});

describe('GLOBAL-1 — DRF pagination param', () => {
  it('overview preview list requests ?page_size= (NOT ?limit=, which DRF ignores)', async () => {
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);

    await waitFor(() => {
      expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining('page_size=6'));
    });
    const limitCalls = dataGetMock.mock.calls.filter((c) => /[?&]limit=/.test(String(c[0])));
    expect(limitCalls).toHaveLength(0);
  });
});

describe('AUTH-6 — stat tiles must not shimmer forever when the server render failed', () => {
  it('falls back to fetching stats client-side when initialStats is null', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path.startsWith(ENDPOINTS.REC_STATS)
        ? Promise.resolve(stats)
        : Promise.resolve(emptyPage),
    );

    render(<ReceptionistDashboard user={user} initialStats={null} slug="acme" />);

    // The client data layer can single-flight-refresh an expired session;
    // the server render cannot — so the client MUST re-request stats.
    await waitFor(() => {
      expect(dataGetMock).toHaveBeenCalledWith(expect.stringContaining(ENDPOINTS.REC_STATS));
    });
    // …and the tile renders the value instead of an eternal shimmer.
    await waitFor(() => {
      expect(screen.getByText('7')).toBeInTheDocument();
    });
  });
});

describe('UX-ERR-1 — failed fetch must NOT render as an empty state', () => {
  it('shows an error state with retry, not "No check-ins", when the list fetch fails', async () => {
    dataGetMock.mockRejectedValue(new Error('Request failed (HTTP 500)'));

    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check-ins' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    });
    // The dangerous lie: an empty-queue message for a failed fetch.
    expect(screen.queryByText(/no check-ins/i)).not.toBeInTheDocument();
  });

  it('retry button refetches the list', async () => {
    dataGetMock.mockRejectedValue(new Error('Request failed (HTTP 500)'));

    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check-ins' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    });

    // Backend recovers; retry must actually refetch and render the list.
    dataGetMock.mockResolvedValue({ count: 1, next: null, previous: null, results: [checkIn(1)] });
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    await waitFor(() => {
      expect(screen.getByText('Patient 1')).toBeInTheDocument();
    });
  });
});

/**
 * Pre-fix tests for CONTRACT-AUDIT PR 3 (receptionist contract fixes), written
 * RED against the buggy code:
 *
 *  - GLOBAL-6 (receptionist slice): stats tiles read invented field names
 *    (`check_ins_today`, `pending_assignments`, `available_emergency_beds`,
 *    `incoming_referrals`); the backend actually returns `todays_checkins`,
 *    `awaiting_assignment`, `total_beds`/`occupied_beds`, `pending_referrals`
 *    (verified live 2026-07-05) — every tile renders undefined.
 *  - REC-3: `/receptionist/doctors/on-duty/` returns a DRF envelope
 *    ({count, results}) — verified live — but the code types it as a bare
 *    array, so `doctors.length` is undefined and the assign-doctor dropdown
 *    NEVER renders.
 *  - REC-2 + GLOBAL-3: search renders Email/DOB (deliberately dropped from
 *    the minimised response) and never shows `healthclouda_id` (HCL-…),
 *    `masked_phone`, or the 3 access flags — the fields that ARE returned.
 */

const liveStats = {
  todays_patients: 14,
  pending_referrals: 1,
  bed_occupancy_rate: 33.3,
  emergency_occupancy_rate: 0,
  total_beds: 9,
  occupied_beds: 3,
  emergency_total: 0,
  emergency_occupied: 0,
  awaiting_assignment: 2,
  todays_checkins: 5,
  waiting_queue: 2,
  active_episodes: 14,
  on_duty_doctors: 1,
};

describe('GLOBAL-6 — stats tiles must read the real backend field names', () => {
  it('renders todays_checkins / awaiting_assignment / available beds / pending_referrals', async () => {
    render(
      <ReceptionistDashboard
        user={user}
        initialStats={liveStats}
        slug="acme"
      />,
    );

    // 5 check-ins today, 2 awaiting assignment, 9-3=6 beds available, 1 pending referral.
    expect(await screen.findByText('5')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
  });
});

describe('REC-3 — doctors on-duty is a DRF envelope, not a bare array', () => {
  const onDutyEnvelope = {
    count: 1,
    results: [{
      id: 'd1',
      first_name: 'Emeka',
      last_name: 'Okafor',
      email: 'doctor@demo.test',
      is_on_duty: true,
      duty_toggled_at: '2026-07-05T16:35:02Z',
    }],
  };

  it('renders the on-duty strip and the assign-doctor dropdown from envelope.results', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path.startsWith(ENDPOINTS.REC_DOCTORS_ON_DUTY)
        ? Promise.resolve(onDutyEnvelope)
        : path.startsWith(ENDPOINTS.REC_CHECK_INS)
          ? Promise.resolve({ count: 1, next: null, previous: null, results: [checkIn(1)] })
          : Promise.resolve(emptyPage),
    );

    render(<ReceptionistDashboard user={user} initialStats={liveStats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check-ins' }));

    await waitFor(() => {
      expect(screen.getByText('Patient 1')).toBeInTheDocument();
    });
    // Unassigned check-in + a doctor on duty → the dropdown MUST exist.
    // Targeted by its accessible name: D4 added a status filter to this page,
    // so a bare getByRole('combobox') now matches two controls. The per-row
    // label is also what makes the dropdown usable by a screen reader at all.
    expect(screen.getByRole('combobox', { name: 'Assign a doctor to Patient 1' })).toBeInTheDocument();
    expect(screen.getAllByText(/Dr\. Emeka Okafor/).length).toBeGreaterThan(0);
  });
});

describe('REC-2 + GLOBAL-3 — search renders the minimised contract fields', () => {
  const searchResult = {
    id: 'f2cd8de9-8f85-45d2-bd0d-8311d12f3079',
    healthclouda_id: 'HCL-JOJU5R',
    first_name: 'Emeka',
    last_name: 'Adeyemi',
    masked_phone: '080•••3376',
    has_visited_org: true,
    has_pending_access_request: false,
    has_approved_access: false,
  };

  async function searchFor(term: string) {
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: term } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  }

  it('shows HCL-ID, masked phone and access status — not Email/DOB', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path.startsWith(ENDPOINTS.REC_PATIENT_SEARCH)
        ? Promise.resolve({ count: 1, results: [searchResult] })
        : Promise.resolve(emptyPage),
    );

    render(<ReceptionistDashboard user={user} initialStats={liveStats} slug="acme" />);
    await searchFor('ade');

    expect(await screen.findByText('HCL-JOJU5R')).toBeInTheDocument(); // GLOBAL-3
    expect(screen.getByText('080•••3376')).toBeInTheDocument();
    // has_visited_org=true, no pending request, no approved access → "visited" status.
    expect(screen.getByText(/visited/i)).toBeInTheDocument();
    // Columns for fields the minimised response deliberately drops must be gone.
    expect(screen.queryByText(/date of birth/i)).not.toBeInTheDocument();
  });

  it('surfaces approved access as the patient access status', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path.startsWith(ENDPOINTS.REC_PATIENT_SEARCH)
        ? Promise.resolve({
            count: 1,
            results: [{ ...searchResult, has_approved_access: true }],
          })
        : Promise.resolve(emptyPage),
    );

    render(<ReceptionistDashboard user={user} initialStats={liveStats} slug="acme" />);
    await searchFor('ade');

    expect(await screen.findByText(/access granted/i)).toBeInTheDocument();
  });
});

describe('PERF-1 — pagination UI', () => {
  it('renders page controls when the list has more rows than one page', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path.startsWith(ENDPOINTS.REC_CHECK_INS)
        ? Promise.resolve({
            count: 45, // > default page size → multiple pages
            next: 'next-url',
            previous: null,
            results: Array.from({ length: 20 }, (_, i) => checkIn(i)),
          })
        : Promise.resolve(emptyPage),
    );

    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check-ins' }));

    await waitFor(() => {
      expect(screen.getByText('Patient 0')).toBeInTheDocument();
    });
    // Pagination.tsx exposes aria-labels "Previous" / "Next" / "Page N".
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Page 2' })).toBeInTheDocument();
  });

  it('clicking page 2 requests ?page=2', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path.startsWith(ENDPOINTS.REC_CHECK_INS)
        ? Promise.resolve({
            count: 45,
            next: 'next-url',
            previous: null,
            results: Array.from({ length: 20 }, (_, i) => checkIn(i)),
          })
        : Promise.resolve(emptyPage),
    );

    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check-ins' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Page 2' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));

    await waitFor(() => {
      expect(dataGetMock).toHaveBeenCalledWith(
        expect.stringMatching(/receptionist\/check-ins\/.*[?&]page=2/),
      );
    });
  });
});

/**
 * D4 Receptionist. Contract facts these lock, all read from the live schema on
 * 2026-08-24 or captured live 2026-08-19 (FLAG-213) — not inferred:
 *
 *  - /receptionist/check-ins/ returns checked_in_at, reason_for_visit,
 *    a NESTED assigned_doctor and queue_number. check_in_time,
 *    chief_complaint and a string doctor never existed.
 *  - The same endpoint DEFAULTS TO TODAY and applies date before status, so
 *    the date must be sent explicitly or the queue silently shows one day.
 *  - POST /patients/ is RECEPTIONIST-allowed, requires only first/last name,
 *    and its 201 DOES carry id and healthclouda_id — NESTED under `patient`
 *    (backend #137, closed 2026-09-02; the schema still documents the request
 *    serializer in the response slot, which is what FLAG-216 misread).
 *  - has_portal_account is on PatientDetail only, never on a list or search.
 */
describe('D4 — the check-in queue reads the real payload', () => {
  const queue = {
    count: 2,
    next: null,
    previous: null,
    results: [
      {
        id: 'ci-1',
        queue_number: 1,
        patient: { id: 'p-1', first_name: 'Chidi', last_name: 'Nwosu', healthclouda_id: 'HCL-05CS2Q' },
        checked_in_at: '2026-08-24T09:15:00Z',
        assigned_doctor: null,
        checked_in_by: { first_name: 'Amara', last_name: 'Eze' },
        reason_for_visit: 'Persistent headache',
        status: 'WAITING',
      },
      {
        id: 'ci-2',
        queue_number: 2,
        patient: { id: 'p-2', first_name: 'Ngozi', last_name: 'Bello', healthclouda_id: 'HCL-CCBV02' },
        checked_in_at: '2026-08-24T09:40:00Z',
        assigned_doctor: { id: 'd-1', first_name: 'Ada', last_name: 'Obi' },
        checked_in_by: { first_name: 'Amara', last_name: 'Eze' },
        reason_for_visit: 'Follow-up',
        status: 'CALLED',
      },
    ],
  };

  async function openCheckIns() {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.REC_CHECK_INS)) return Promise.resolve(queue);
      return Promise.resolve(emptyPage);
    });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check-ins' }));
    await waitFor(() => expect(screen.getByText('Chidi Nwosu')).toBeInTheDocument());
  }

  it('renders reason, queue number and the nested doctor — not blank cells', async () => {
    await openCheckIns();
    const row = screen.getByText('Chidi Nwosu').closest('tr');
    expect(row!.textContent).toContain('Persistent headache');
    expect(row!.textContent).toContain('HCL-05CS2Q');
    // The pre-fix code read chief_complaint / check_in_time / a string doctor,
    // so every one of these cells rendered empty against this exact payload.
    const assigned = screen.getByText('Ngozi Bello').closest('tr');
    expect(assigned!.textContent).toContain('Ada Obi');
  });

  it('sends an explicit ?date= rather than relying on the server default', async () => {
    await openCheckIns();
    const paths = dataGetMock.mock.calls.map((c) => c[0] as string);
    // The overview ALSO hits this endpoint with its own ?page_size=6 preview
    // query, so select the list-page calls (usePaginatedList sends page_size=20).
    const pageCalls = paths.filter((p) => p.startsWith(ENDPOINTS.REC_CHECK_INS) && p.includes('page_size=20'));
    expect(pageCalls.length).toBeGreaterThan(0);
    const checkInCall = pageCalls[0];
    // 🪤 FLAG-213: this endpoint silently defaults to today, and status is
    // applied AFTER date. Sending the date explicitly is what makes the empty
    // queue explicable instead of looking broken.
    expect(checkInCall).toMatch(/\?date=\d{4}-\d{2}-\d{2}/);
  });

  it('refetches when the receptionist picks another date', async () => {
    await openCheckIns();
    const before = dataGetMock.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-08-13' } });
    await waitFor(() => expect(dataGetMock.mock.calls.length).toBeGreaterThan(before));
    const paths = dataGetMock.mock.calls.map((c) => c[0] as string);
    expect(paths.some((p) => p.includes('date=2026-08-13'))).toBe(true);
  });
});

describe('D4 — registering a patient', () => {
  async function openRegister() {
    dataGetMock.mockResolvedValue(emptyPage);
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Register patient' }));
    await screen.findByLabelText('First name *');
  }

  it('posts to /patients/ and omits fields the receptionist left blank', async () => {
    dataActionMock.mockResolvedValue({});
    await openRegister();

    fireEvent.change(screen.getByLabelText('First name *'), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('Last name *'), { target: { value: 'Bello' } });
    fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: '08030000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create patient record' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, method, body] = dataActionMock.mock.calls[0];
    expect(path).toBe(ENDPOINTS.PATIENTS);
    expect(method).toBe('POST');
    expect(body).toEqual({ first_name: 'Ada', last_name: 'Bello', phone: '08030000000' });
    // Empty optional fields must be ABSENT, not ''. The serializer treats the
    // two differently and '' for date_of_birth is a 400.
    expect(Object.keys(body as object)).not.toContain('date_of_birth');
    expect(Object.keys(body as object)).not.toContain('email');
  });

  async function registerAda() {
    fireEvent.change(screen.getByLabelText('First name *'), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('Last name *'), { target: { value: 'Bello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create patient record' }));
    return screen.findByText(/has been registered/);
  }

  it('reads the HealthClouda ID from the NESTED patient object (issue #101)', async () => {
    // 🪤 This is the whole point of the test. The 201 nests the identifiers:
    //   { message, patient: { id, healthclouda_id } }
    // Reading the top level returns `undefined`, which is indistinguishable
    // from the field being absent — the misreading that made FLAG-216 conclude
    // for four days that the HCL-ID handout could not be built.
    //
    // The fixture below carries the ID ONLY in the nested position, so this
    // test fails the moment someone "simplifies" the read to `body.healthclouda_id`.
    dataActionMock.mockResolvedValue({
      message: 'Patient registered successfully',
      patient: { id: 'p-1', healthclouda_id: 'HCL-5WO6SE', first_name: 'Ada', last_name: 'Bello' },
    });
    await openRegister();
    const notice = await registerAda();

    expect(notice.textContent).toContain('Ada Bello');
    // The moment the flow exists for: the desk can read it back immediately.
    expect(await screen.findByText('HCL-5WO6SE')).toBeInTheDocument();
    expect(screen.getByText(/read this back to the patient/i)).toBeInTheDocument();
    // And it must NOT be showing the "we could not get it" fallback.
    expect(screen.queryByText(/did not come back with this registration/)).not.toBeInTheDocument();
  });

  it('does not claim an HCL-ID it was never given', async () => {
    // The response shape here has already been documented wrongly once, so the
    // degraded path has to stay honest rather than assume.
    dataActionMock.mockResolvedValue({ message: 'Patient registered successfully' });
    await openRegister();
    const notice = await registerAda();

    expect(notice.textContent).toContain('Ada Bello');
    expect(screen.getByText(/did not come back with this registration/)).toBeInTheDocument();
    expect(screen.queryByText(/^HCL-/)).not.toBeInTheDocument();
  });

  it('never recovers a missing ID by searching for the patient it just created', async () => {
    // 🔴 The safety property, and the reason FLAG-216 refused to build this
    // with a workaround. Two same-name registrations minutes apart are
    // indistinguishable, so presenting the first search hit as "their" HCL-ID
    // can attach one patient's records to another — invisibly, at the desk.
    dataActionMock.mockResolvedValue({ message: 'Patient registered successfully' });
    await openRegister();
    dataGetMock.mockClear();
    await registerAda();

    // Registration must not trigger a patient search on its own. The desk can
    // still choose to search — that button is present — but nothing is
    // presented as the new patient's identifier without them confirming.
    const searches = dataGetMock.mock.calls.filter(([p]) =>
      String(p).startsWith(ENDPOINTS.REC_PATIENT_SEARCH),
    );
    expect(searches).toEqual([]);
    expect(screen.getByRole('button', { name: /Find Ada Bello/ })).toBeInTheDocument();
  });

  /**
   * 🔴 The copy button must never claim success it did not achieve.
   *
   * The failure is specific and happens at a desk: the receptionist trusts
   * "copied", pastes whatever was already on the clipboard, and a WRONG
   * identifier enters a record — the same harm the no-search rule above
   * prevents, arriving through the clipboard instead. `navigator.clipboard`
   * is absent in any non-secure context and `writeText` rejects on denied
   * permission, so both paths are real, not theoretical.
   */
  describe('the Copy button reports what actually happened', () => {
    async function registerAndFindCopy() {
      dataActionMock.mockResolvedValue({
        message: 'Patient registered successfully',
        patient: { id: 'p-1', healthclouda_id: 'HCL-5WO6SE', first_name: 'Ada', last_name: 'Bello' },
      });
      await openRegister();
      await registerAda();
      return screen.getByRole('button', { name: 'Copy' });
    }

    function setClipboard(value: unknown) {
      Object.defineProperty(navigator, 'clipboard', {
        value, configurable: true, writable: true,
      });
    }

    it('says copied only when the write resolved', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      setClipboard({ writeText });
      fireEvent.click(await registerAndFindCopy());

      await waitFor(() =>
        expect(useToastStore.getState().toasts.some((t) => t.type === 'success')).toBe(true),
      );
      expect(writeText).toHaveBeenCalledWith('HCL-5WO6SE');
    });

    it('says it failed when the write REJECTED, and leaves the ID on screen', async () => {
      setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });
      fireEvent.click(await registerAndFindCopy());

      await waitFor(() =>
        expect(useToastStore.getState().toasts.some((t) => t.type === 'error')).toBe(true),
      );
      // The claim that must not appear.
      expect(useToastStore.getState().toasts.some((t) => t.type === 'success')).toBe(false);
      // It is select-all, so a failed copy still leaves it copyable by hand.
      expect(screen.getByText('HCL-5WO6SE')).toBeInTheDocument();
    });

    it('says it failed when there is no clipboard API at all', async () => {
      setClipboard(undefined);
      fireEvent.click(await registerAndFindCopy());

      await waitFor(() =>
        expect(useToastStore.getState().toasts.some((t) => t.type === 'error')).toBe(true),
      );
      expect(useToastStore.getState().toasts.some((t) => t.type === 'success')).toBe(false);
    });
  });

  it('announces the handout panel — it appears after an async action', async () => {
    // The slide-over closes and this panel appears elsewhere on the page. With
    // no live region a screen-reader user is told nothing, including the ID
    // itself, which is the one thing this flow exists to hand over.
    dataActionMock.mockResolvedValue({
      message: 'Patient registered successfully',
      patient: { id: 'p-1', healthclouda_id: 'HCL-5WO6SE', first_name: 'Ada', last_name: 'Bello' },
    });
    await openRegister();
    await registerAda();

    expect(await screen.findByRole('status')).toHaveTextContent('HCL-5WO6SE');
  });
});

describe('D4 — portal invite and contact edit', () => {
  const found = {
    count: 1,
    next: null,
    previous: null,
    results: [{
      id: 'p-1', healthclouda_id: 'HCL-05CS2Q', first_name: 'Chidi', last_name: 'Nwosu',
      masked_phone: '080****1234', has_visited_org: true,
      has_pending_access_request: false, has_approved_access: true,
    }],
  };
  // has_portal_account is on PatientDetail ONLY — this is why opening the
  // panel costs a second fetch.
  const detail = {
    id: 'p-1', healthclouda_id: 'HCL-05CS2Q', first_name: 'Chidi', last_name: 'Nwosu',
    email: 'chidi@example.test', phone: '08031231234', has_portal_account: false,
  };

  async function openPanel() {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.PATIENT('p-1'))) return Promise.resolve(detail);
      if (path.startsWith(ENDPOINTS.REC_PATIENT_SEARCH)) return Promise.resolve(found);
      return Promise.resolve(emptyPage);
    });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
    fireEvent.change(await screen.findByLabelText(/Search patients/), { target: { value: 'Chidi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /Portal & contact/ }));
    await screen.findByText('No portal account yet.');
  }

  it('sends the invite to the receptionist-scoped path', async () => {
    dataActionMock.mockResolvedValue({});
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Send portal invite' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    expect(dataActionMock.mock.calls[0][0]).toBe(ENDPOINTS.REC_SEND_PORTAL_INVITE('p-1'));
    expect(dataActionMock.mock.calls[0][1]).toBe('POST');
  });

  async function openPanelFor(overrides: Record<string, unknown>) {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.PATIENT('p-1'))) return Promise.resolve({ ...detail, ...overrides });
      if (path.startsWith(ENDPOINTS.REC_PATIENT_SEARCH)) return Promise.resolve(found);
      return Promise.resolve(emptyPage);
    });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
    fireEvent.change(await screen.findByLabelText(/Search patients/), { target: { value: 'Chidi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /Portal & contact/ }));
    await screen.findByText('Patient portal');
  }

  it('says what to do, and offers no invite, once the patient has set a password', async () => {
    await openPanelFor({ has_portal_account: true, portal_password_set: true });
    expect(screen.getByText('This patient has set a password.')).toBeInTheDocument();
    expect(screen.getByText(/ask them to use .Forgot password. on the sign-in page/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /portal invite/ })).not.toBeInTheDocument();
  });

  // `undefined`: a server that does not send the field yet.
  it.each([false, undefined])('still resends an invite the patient has not used (%s)', async (portal_password_set) => {
    await openPanelFor({ has_portal_account: true, portal_password_set });
    expect(screen.getByRole('button', { name: 'Resend portal invite' })).toBeEnabled();
  });

  it('PATCHes contact info only — the one thing a receptionist may edit', async () => {
    dataActionMock.mockResolvedValue({});
    await openPanel();
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'new@example.test' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save email' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, method, body] = dataActionMock.mock.calls[0];
    expect(path).toBe(ENDPOINTS.PATIENT('p-1'));
    expect(method).toBe('PATCH');
    // The schema says RECEPTIONIST may update "contact info only" — sending
    // anything else earns a 403 the receptionist cannot act on.
    expect(body).toEqual({ email: 'new@example.test' });
  });

  it('will not offer an invite with no email to send it to', async () => {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.PATIENT('p-1'))) return Promise.resolve({ ...detail, email: null });
      if (path.startsWith(ENDPOINTS.REC_PATIENT_SEARCH)) return Promise.resolve(found);
      return Promise.resolve(emptyPage);
    });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
    fireEvent.change(await screen.findByLabelText(/Search patients/), { target: { value: 'Chidi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /Portal & contact/ }));
    expect(await screen.findByRole('button', { name: 'Send portal invite' })).toBeDisabled();
  });
});

/**
 * Completing an emergency-created record (backend FLAG-602/603, #221).
 *
 * PATCH /patients/{id}/ as RECEPTIONIST → PatientContactUpdateSerializer +
 * RecordCompletionMixin: `registration_incomplete` is clear-only,
 * `capture_consent: true` writes the DATA_ACCESS consent row, and clearing
 * the flag re-arms the phone-when-no-email rule (400 `details.phone`).
 * Read from backend `develop` 2026-09-26.
 */
describe('FLAG-602 — reception completes a record created during an emergency admission', () => {
  const found = {
    count: 1, next: null, previous: null,
    results: [{
      id: 'p-em', healthclouda_id: 'HCL-EM0001', first_name: 'man, ~40, brought in by police', last_name: '',
      masked_phone: '', has_visited_org: true, has_pending_access_request: false, has_approved_access: true,
    }],
  };
  // What emergency_admit() leaves behind: the description as the name, no
  // contact details, no consent, the flag set.
  const incomplete = {
    id: 'p-em', healthclouda_id: 'HCL-EM0001', first_name: 'man, ~40, brought in by police', last_name: '',
    email: null, phone: '', has_portal_account: false,
    registration_incomplete: true, consent_given: false, stated_hcl_id: 'HCL-ABC123',
  };

  async function openIncomplete(detail: Record<string, unknown> = incomplete) {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.PATIENT('p-em'))) return Promise.resolve(detail);
      if (path.startsWith(ENDPOINTS.REC_PATIENT_SEARCH)) return Promise.resolve(found);
      return Promise.resolve(emptyPage);
    });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
    fireEvent.change(await screen.findByLabelText(/Search patients/), { target: { value: 'police' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /Portal & contact/ }));
    await screen.findByText('No portal account yet.');
  }

  // FLAG-052: completing needs a real first and last name.
  function fillName(first = 'Chinedu', last = 'Eze') {
    fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: first } });
    fireEvent.change(screen.getByLabelText(/^Last name/), { target: { value: last } });
  }

  it('offers completion only on an incomplete record', async () => {
    await openIncomplete({ ...incomplete, registration_incomplete: false, consent_given: true, phone: '08031231234' });
    expect(screen.queryByRole('button', { name: 'Complete record' })).not.toBeInTheDocument();
  });

  it('says the name can be set now and only by an admin later, and that a stated HCL-ID links nothing', async () => {
    await openIncomplete();
    expect(screen.getByText(/only an\s+organisation administrator can change the name, date of birth or sex/)).toBeInTheDocument();
    expect(screen.getByText('HCL-ABC123')).toBeInTheDocument();
    expect(screen.getByText(/not linked to any record/)).toBeInTheDocument();
  });

  // FLAG-048 — backend #236: reception may set identity while the record is
  // still incomplete, including in the PATCH that completes it.
  it('does not prefill the name with the nurse\'s description', async () => {
    await openIncomplete();
    expect(screen.getByLabelText(/^First name/)).toHaveValue('');
    expect(screen.getByLabelText(/^Last name/)).toHaveValue('');
  });

  it('sends the real name, date of birth and sex in the completing PATCH', async () => {
    dataActionMock.mockResolvedValue({});
    await openIncomplete();
    fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: ' Chinedu ' } });
    fireEvent.change(screen.getByLabelText(/^Last name/), { target: { value: 'Eze' } });
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1985-03-02' } });
    fireEvent.change(screen.getByLabelText('Gender'), { target: { value: 'M' } });
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '08031234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Complete record' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    expect(dataActionMock.mock.calls[0][2]).toEqual({
      registration_incomplete: false,
      first_name: 'Chinedu',
      last_name: 'Eze',
      date_of_birth: '1985-03-02',
      gender: 'M',
      phone: '08031234567',
    });
  });

  it('will not offer a date of birth in the future', async () => {
    await openIncomplete();
    const max = screen.getByLabelText('Date of birth').getAttribute('max');
    expect(max).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${max}T00:00:00`).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('will not complete with neither phone nor email — the rule completion re-arms', async () => {
    await openIncomplete();
    fillName();
    expect(screen.getByRole('button', { name: 'Complete record' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '08031234567' } });
    expect(screen.getByRole('button', { name: 'Complete record' })).not.toBeDisabled();
  });

  it('clears the flag and captures consent in ONE PATCH — only when the box is ticked', async () => {
    dataActionMock.mockResolvedValue({});
    await openIncomplete();
    fillName();
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '08031234567' } });
    fireEvent.change(screen.getByLabelText('Emergency contact name'), { target: { value: 'Aisha Bello' } });
    // Unticked by default: consent is attested, never implied by saving.
    const box = screen.getByRole('checkbox', { name: /has consented/ });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Complete record' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, method, body] = dataActionMock.mock.calls[0];
    expect(path).toBe(ENDPOINTS.PATIENT('p-em'));
    expect(method).toBe('PATCH');
    expect(body).toEqual({
      registration_incomplete: false,
      first_name: 'Chinedu',
      last_name: 'Eze',
      phone: '08031234567',
      emergency_contact_name: 'Aisha Bello',
      capture_consent: true,
    });
  });

  it('completing without ticking consent sends no capture_consent at all', async () => {
    dataActionMock.mockResolvedValue({});
    await openIncomplete();
    fillName();
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '08031234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Complete record' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    expect(dataActionMock.mock.calls[0][2]).toEqual({
      registration_incomplete: false, first_name: 'Chinedu', last_name: 'Eze', phone: '08031234567',
    });
  });

  // FLAG-052 (owner decision 2026-09-27, @Qeeyat's #164 review): saving and
  // completing are separate, and completing needs a real name.
  it('saves contact details and consent WITHOUT completing the record', async () => {
    dataActionMock.mockResolvedValue({});
    await openIncomplete();
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '08031234567' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /has consented/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const body = dataActionMock.mock.calls[0][2] as Record<string, unknown>;
    // No registration_incomplete at all: sending it is what completes the record.
    expect(body).toEqual({ phone: '08031234567', capture_consent: true });
    expect('registration_incomplete' in body).toBe(false);
  });

  it('will not complete without the patient\'s first and last name, and says why', async () => {
    await openIncomplete();
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '08031234567' } });
    expect(screen.getByRole('button', { name: 'Complete record' })).toBeDisabled();
    expect(screen.getByText(/To complete the record: the patient.s first and last name\./)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: 'Chinedu' } });
    expect(screen.getByRole('button', { name: 'Complete record' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Last name/), { target: { value: 'Eze' } });
    expect(screen.getByRole('button', { name: 'Complete record' })).not.toBeDisabled();
  });

  it('prefills a name reception already saved, never the nurse\'s description', async () => {
    await openIncomplete({ ...incomplete, first_name: 'Chinedu', last_name: 'Eze' });
    expect(screen.getByLabelText(/^First name/)).toHaveValue('Chinedu');
    expect(screen.getByLabelText(/^Last name/)).toHaveValue('Eze');
  });

  // Review of #167 (@Qeeyat): the prefill rule "a saved last name means a
  // real name was saved" only holds if a name is saved as a PAIR. A
  // surname-only save left the nurse's description as first_name, and the
  // next visit prefilled it and enabled Complete record — one click locked
  // the description in as the name.
  it('will not save half a name: a surname alone sends nothing and says why', async () => {
    dataActionMock.mockResolvedValue({});
    await openIncomplete();
    fireEvent.change(screen.getByLabelText(/^Last name/), { target: { value: 'Okafor' } });
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '08031234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }));

    expect(await screen.findByText('Enter both names to save a name, or leave both blank.')).toBeInTheDocument();
    expect(dataActionMock).not.toHaveBeenCalled();
  });

  it('will not save a first name alone either', async () => {
    dataActionMock.mockResolvedValue({});
    await openIncomplete();
    fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: 'Chinedu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
    expect(await screen.findByText('Enter both names to save a name, or leave both blank.')).toBeInTheDocument();
    expect(dataActionMock).not.toHaveBeenCalled();
  });

  it('saves both names together and leaves the record open', async () => {
    dataActionMock.mockResolvedValue({});
    await openIncomplete();
    fillName('Chinedu', 'Okafor');
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    expect(dataActionMock.mock.calls[0][2]).toEqual({ first_name: 'Chinedu', last_name: 'Okafor' });
  });

  it('Save details is disabled while there is nothing to save', async () => {
    await openIncomplete();
    expect(screen.getByRole('button', { name: 'Save details' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '08031234567' } });
    expect(screen.getByRole('button', { name: 'Save details' })).not.toBeDisabled();
  });

  it('shows the backend\'s field error when it refuses', async () => {
    dataActionMock.mockRejectedValue(
      new ClientApiError(
        400,
        { error: 'phone: Phone number must be at least 10 digits.', code: 'BAD_REQUEST', details: { phone: ['Phone number must be at least 10 digits.'] } },
        'phone: Phone number must be at least 10 digits.',
      ),
    );
    await openIncomplete();
    fillName();
    fireEvent.change(screen.getByLabelText('Patient phone'), { target: { value: '0803' } });
    fireEvent.click(screen.getByRole('button', { name: 'Complete record' }));
    expect(await screen.findByText('Phone number must be at least 10 digits.')).toBeInTheDocument();
  });
});

/**
 * FLAG-049 — records to complete. `GET /patients/?registration_incomplete=true`
 * became a real filter in backend #236; before it the param was ignored and
 * reception could only reach these records by searching.
 */
describe('FLAG-049 — reception sees which emergency records are waiting', () => {
  const waiting = {
    id: 'p-em', healthclouda_id: 'HCL-EM0001', first_name: 'man, ~40, brought in by police', last_name: '',
    email: '', phone: '', date_of_birth: null, age: null, gender: '', blood_type: null, city: '', state: '',
    is_active: true, registration_incomplete: true,
  };
  const detail = {
    id: 'p-em', healthclouda_id: 'HCL-EM0001', first_name: 'man, ~40, brought in by police', last_name: '',
    email: null, phone: '', has_portal_account: false,
    registration_incomplete: true, consent_given: false, stated_hcl_id: '',
  };
  const isQueue = (path: string) => path.startsWith(`${ENDPOINTS.PATIENTS}?registration_incomplete=true`);

  function serve(queue: unknown[]) {
    dataGetMock.mockImplementation((path: string) => {
      if (isQueue(path)) return Promise.resolve({ count: queue.length, next: null, previous: null, results: queue });
      if (path.startsWith(ENDPOINTS.PATIENT('p-em'))) return Promise.resolve(detail);
      return Promise.resolve(emptyPage);
    });
  }

  async function openSearch() {
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
  }

  it('asks the server for incomplete records only — never pages the whole patient list', async () => {
    serve([waiting]);
    await openSearch();
    expect(await screen.findByText('Records to complete (1)')).toBeInTheDocument();
    const listCalls = dataGetMock.mock.calls.map(([p]) => String(p)).filter((p) => p.startsWith(ENDPOINTS.PATIENTS + '?'));
    expect(listCalls.length).toBeGreaterThan(0);
    for (const p of listCalls) expect(p).toContain('registration_incomplete=true');
  });

  it('shows nothing when no record is waiting', async () => {
    serve([]);
    await openSearch();
    await waitFor(() => expect(dataGetMock.mock.calls.some(([p]) => isQueue(String(p)))).toBe(true));
    expect(screen.queryByText(/Records to complete/)).not.toBeInTheDocument();
  });

  it('shows nothing if the server ignored the filter and sent complete records', async () => {
    serve([waiting, { ...waiting, id: 'p-2', first_name: 'Ada', last_name: 'Obi', registration_incomplete: false }]);
    await openSearch();
    await waitFor(() => expect(dataGetMock.mock.calls.some(([p]) => isQueue(String(p)))).toBe(true));
    // Let the list settle before asserting absence.
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(/Records to complete/)).not.toBeInTheDocument();
    expect(screen.queryByText('Ada Obi')).not.toBeInTheDocument();
  });

  it('opens the record from the list, and re-reads the list once it is completed', async () => {
    serve([waiting]);
    dataActionMock.mockResolvedValue({});
    await openSearch();
    fireEvent.click(await screen.findByRole('button', { name: /Complete the record for man, ~40/ }));
    fireEvent.change(await screen.findByLabelText('Patient phone'), { target: { value: '08031234567' } });
    fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: 'Chinedu' } });
    fireEvent.change(screen.getByLabelText(/^Last name/), { target: { value: 'Eze' } });

    serve([]);
    const before = dataGetMock.mock.calls.filter(([p]) => isQueue(String(p))).length;
    fireEvent.click(screen.getByRole('button', { name: 'Complete record' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(dataGetMock.mock.calls.filter(([p]) => isQueue(String(p))).length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByText(/Records to complete/)).not.toBeInTheDocument());
  });
});

// ─── Check-in write path — FLAG gap: REC_CHECK_INS had no POST/PATCH call
// site anywhere in src/ before this PR. Contract read from backend SOURCE
// (apps/patients/receptionist_views.py + receptionist_serializers.py), not
// the schema — both views are hand-rolled APIViews with no typed request/
// response documented.
describe('checking a patient in — POST /receptionist/check-ins/', () => {
  const found = {
    count: 1,
    next: null,
    previous: null,
    results: [{
      id: 'p-1', healthclouda_id: 'HCL-05CS2Q', first_name: 'Chidi', last_name: 'Nwosu',
      masked_phone: '080****1234', has_visited_org: true,
      has_pending_access_request: false, has_approved_access: true,
    }],
  };
  const detail = {
    id: 'p-1', healthclouda_id: 'HCL-05CS2Q', first_name: 'Chidi', last_name: 'Nwosu',
    email: 'chidi@example.test', phone: '08031231234', has_portal_account: false,
  };
  const onDuty = {
    count: 1, next: null, previous: null,
    results: [{ id: 'd-1', first_name: 'Ada', last_name: 'Obi', email: 'ada@example.test', is_on_duty: true, duty_toggled_at: null }],
  };

  async function openPanel() {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.PATIENT('p-1'))) return Promise.resolve(detail);
      if (path.startsWith(ENDPOINTS.REC_PATIENT_SEARCH)) return Promise.resolve(found);
      if (path.startsWith(ENDPOINTS.REC_DOCTORS_ON_DUTY)) return Promise.resolve(onDuty);
      return Promise.resolve(emptyPage);
    });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
    fireEvent.change(await screen.findByLabelText(/Search patients/), { target: { value: 'Chidi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /Portal & contact/ }));
    await screen.findByText('No portal account yet.');
  }

  it('POSTs the patient already known from the row, the chosen doctor and the reason', async () => {
    dataActionMock.mockResolvedValue({ message: 'Patient checked in. Queue number: 4', check_in: { id: 'ci-9' } });
    await openPanel();

    fireEvent.change(await screen.findByLabelText(/Reason for visit/i), { target: { value: 'Fever' } });
    fireEvent.change(screen.getByLabelText(/Assign doctor/i), { target: { value: 'd-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check in patient' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, method, body] = dataActionMock.mock.calls[0];
    expect(path).toBe(ENDPOINTS.REC_CHECK_INS);
    expect(method).toBe('POST');
    // Patient comes from the row already selected — no client-side patient
    // picker (FLAG-214: a paged search only ever sees page 1).
    expect(body).toEqual({ patient: 'p-1', reason_for_visit: 'Fever', assigned_doctor: 'd-1' });

    // 201 envelope is { message, check_in } — surface the server's own
    // message (it carries the queue number), not an invented one.
    expect(await screen.findByText(/Queue number: 4/)).toBeInTheDocument();
  });

  it('omits assigned_doctor AND reason_for_visit when neither is filled in — never sends an empty string', async () => {
    dataActionMock.mockResolvedValue({ message: 'Patient checked in. Queue number: 1', check_in: { id: 'ci-9' } });
    await openPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Check in patient' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [, , body] = dataActionMock.mock.calls[0];
    // `reason_for_visit = CharField(required=False, default='')` with
    // `allow_blank=False` (DRF's default) — sending '' explicitly is a
    // validation error, not a use of the default. Must be omitted, same as
    // assigned_doctor above.
    expect(body).toEqual({ patient: 'p-1' });
  });

  it('surfaces the backend\'s own rejection reason for FLAG-236/238, not a generic error', async () => {
    // Real envelope from apps.core.exceptions.custom_exception_handler —
    // NOT DRF's default {"patient": [...]}. Field errors live under `details`.
    dataActionMock.mockRejectedValue(
      new ClientApiError(
        400,
        {
          error: 'patient: Patient already has an active check-in at your organization.',
          code: 'BAD_REQUEST',
          details: { patient: ['Patient already has an active check-in at your organization.'] },
        },
        'patient: Patient already has an active check-in at your organization.',
      ),
    );
    await openPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Check in patient' }));

    expect(await screen.findByText(/already has an active check-in/i)).toBeInTheDocument();
    expect(screen.queryByText(/Request failed/i)).not.toBeInTheDocument();
  });

  it('surfaces a rejection on ANY field — not just `patient` — e.g. a blank reason', async () => {
    dataActionMock.mockRejectedValue(
      new ClientApiError(
        400,
        {
          error: 'reason_for_visit: This field may not be blank.',
          code: 'BAD_REQUEST',
          details: { reason_for_visit: ['This field may not be blank.'] },
        },
        'reason_for_visit: This field may not be blank.',
      ),
    );
    await openPanel();

    fireEvent.change(await screen.findByLabelText(/Reason for visit/i), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check in patient' }));

    expect(await screen.findByText(/may not be blank/i)).toBeInTheDocument();
    expect(screen.queryByText(/Request failed/i)).not.toBeInTheDocument();
  });

  // FLAG-067 — backend #275 refuses a check-in for a patient recorded as dead,
  // under `details.patient`, AFTER its org-access check so it discloses nothing
  // to a hospital without access. The desk must see that sentence, and the
  // screen must not add words of its own: reception may be standing in front
  // of the family (backend FLAG-578).
  it('FLAG-067 — shows the refusal for a patient recorded as dead, in the backend\'s own words', async () => {
    const refusal = 'This patient cannot be checked in at this time. Please escalate to an administrator.';
    dataActionMock.mockRejectedValue(
      new ClientApiError(
        400,
        { error: `patient: ${refusal}`, code: 'BAD_REQUEST', details: { patient: [refusal] } },
        `patient: ${refusal}`,
      ),
    );
    await openPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Check in patient' }));

    // Inline under the button (no toaster is rendered here, so this is the
    // panel's own line), not only in a toast that disappears.
    expect(await screen.findByText(refusal)).toBeInTheDocument();
    expect(useToastStore.getState().toasts.some((t) => t.type === 'error')).toBe(true);
    expect(screen.queryByText(/Queue number/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/deceased|died|dead|death/i)).not.toBeInTheDocument();
  });
});

describe('working the queue — PATCH /receptionist/check-ins/<id>/', () => {
  const queue = {
    count: 1,
    next: null,
    previous: null,
    results: [{
      id: 'ci-1',
      queue_number: 1,
      patient: { id: 'p-1', first_name: 'Chidi', last_name: 'Nwosu', healthclouda_id: 'HCL-05CS2Q' },
      checked_in_at: new Date().toISOString(),
      assigned_doctor: null,
      reason_for_visit: 'Headache',
      status: 'WAITING',
    }],
  };

  async function openCheckIns() {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.REC_CHECK_INS)) return Promise.resolve(queue);
      return Promise.resolve(emptyPage);
    });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check-ins' }));
    await waitFor(() => expect(screen.getByText('Chidi Nwosu')).toBeInTheDocument());
  }

  it('calling a waiting patient in PATCHes status=IN_PROGRESS (not "CALLED" — the backend has no such status)', async () => {
    dataActionMock.mockResolvedValue({ message: 'Check-in updated.', check_in: { ...queue.results[0], status: 'IN_PROGRESS' } });
    await openCheckIns();

    fireEvent.click(screen.getByRole('button', { name: /call in/i }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    expect(dataActionMock).toHaveBeenCalledWith(ENDPOINTS.REC_CHECK_IN('ci-1'), 'PATCH', { status: 'IN_PROGRESS' });
  });

  it('completing an in-progress patient PATCHes status=COMPLETED', async () => {
    const inProgressQueue = { ...queue, results: [{ ...queue.results[0], status: 'IN_PROGRESS' }] };
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.REC_CHECK_INS)) return Promise.resolve(inProgressQueue);
      return Promise.resolve(emptyPage);
    });
    dataActionMock.mockResolvedValue({ message: 'Check-in updated.', check_in: { ...inProgressQueue.results[0], status: 'COMPLETED' } });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Check-ins' }));
    await waitFor(() => expect(screen.getByText('Chidi Nwosu')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /complete/i }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    expect(dataActionMock).toHaveBeenCalledWith(ENDPOINTS.REC_CHECK_IN('ci-1'), 'PATCH', { status: 'COMPLETED' });
  });
});

/**
 * Build 2 PR B (backend FLAG-373) — reception flags a duplicate.
 *
 * Reception raises it; an ORG_ADMIN decides. There is deliberately no
 * "merge it now" here even for a receptionist who is certain: the two-person
 * rule is the feature.
 */
describe('FLAG-373 — reception flags two records as the same person', () => {
  const found = {
    count: 1,
    next: null,
    previous: null,
    results: [{
      id: 'p-1', healthclouda_id: 'HCL-05CS2Q', first_name: 'Chidi', last_name: 'Nwosu',
      masked_phone: '080****1234', has_visited_org: true,
      has_pending_access_request: false, has_approved_access: true,
    }],
  };
  const detail = {
    id: 'p-1', healthclouda_id: 'HCL-05CS2Q', first_name: 'Chidi', last_name: 'Nwosu',
    email: 'chidi@example.test', phone: '08031231234', has_portal_account: false,
  };
  // GET /patients/search/ — the ORG-scoped search, PatientListSerializer.
  const orgSearch = {
    count: 2,
    next: null,
    previous: null,
    results: [
      { id: 'p-2', healthclouda_id: 'HCL-TW1N', first_name: 'Chidi', last_name: 'Nwoso', email: '', phone: '08031231234', date_of_birth: '1990-04-02', age: 36, gender: 'M', blood_type: null, city: 'Lagos', state: 'Lagos', is_active: true },
      // The record the panel is already open on — must never be offered as a
      // duplicate of itself.
      { id: 'p-1', healthclouda_id: 'HCL-05CS2Q', first_name: 'Chidi', last_name: 'Nwosu', email: '', phone: '08031231234', date_of_birth: '1990-04-02', age: 36, gender: 'M', blood_type: null, city: 'Lagos', state: 'Lagos', is_active: true },
    ],
  };

  async function openPanelAndFind() {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.PATIENTS_SEARCH)) return Promise.resolve(orgSearch);
      if (path.startsWith(ENDPOINTS.PATIENT('p-1'))) return Promise.resolve(detail);
      if (path.startsWith(ENDPOINTS.REC_PATIENT_SEARCH)) return Promise.resolve(found);
      return Promise.resolve(emptyPage);
    });
    render(<ReceptionistDashboard user={user} initialStats={stats} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Patient Search' }));
    fireEvent.change(await screen.findByLabelText(/Search patients/), { target: { value: 'Chidi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /Portal & contact/ }));
    await screen.findByText('No portal account yet.');

    fireEvent.change(screen.getByLabelText('Find the other record'), { target: { value: 'Chidi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    return await screen.findByRole('button', { name: /HCL-TW1N/ });
  }

  it('searches the ORG-scoped patient list, not reception’s global one', async () => {
    await openPanelAndFind();
    // A merge needs BOTH records reachable by this hospital. Offering a
    // globally-visible patient would earn a deliberately non-disclosing
    // "Patient not found." (backend FLAG-593) that reception cannot tell from
    // a typo.
    const searched = dataGetMock.mock.calls.map(c => String(c[0]));
    expect(searched.some(p => p.startsWith(ENDPOINTS.PATIENTS_SEARCH))).toBe(true);
  });

  it('never offers the open record as a duplicate of itself', async () => {
    await openPanelAndFind();
    expect(screen.queryByRole('button', { name: /HCL-05CS2Q/ })).not.toBeInTheDocument();
  });

  it('will not submit until it has been told which record to keep', async () => {
    fireEvent.click(await openPanelAndFind());
    fireEvent.change(screen.getByLabelText(/Why do you believe these are the same person/), {
      target: { value: 'Same phone and date of birth' },
    });
    // Reason alone is not enough: the direction decides which record is hidden.
    expect(screen.getByRole('button', { name: 'Flag as duplicate' })).toBeDisabled();
  });

  // 🔴 The one that matters. Getting the direction backwards hides the wrong
  // person, and two names side by side do not say which is which.
  it('keeps the record the receptionist chose — the OTHER one is the duplicate', async () => {
    fireEvent.click(await openPanelAndFind());
    fireEvent.click(screen.getByRole('radio', { name: /Keep Chidi Nwosu/ }));
    fireEvent.change(screen.getByLabelText(/Why do you believe these are the same person/), {
      target: { value: 'Same phone and date of birth' },
    });
    dataActionMock.mockResolvedValueOnce({ id: 'mr-1', status: 'FLAGGED' });
    fireEvent.click(screen.getByRole('button', { name: 'Flag as duplicate' }));

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith(
        ENDPOINTS.PATIENT_MERGE_REQUESTS,
        'POST',
        { duplicate_id: 'p-2', survivor_id: 'p-1', reason: 'Same phone and date of birth' },
      );
    });
  });

  it('swaps duplicate and survivor when the OTHER record is the one to keep', async () => {
    fireEvent.click(await openPanelAndFind());
    fireEvent.click(screen.getByRole('radio', { name: /Keep Chidi Nwoso/ }));
    fireEvent.change(screen.getByLabelText(/Why do you believe these are the same person/), {
      target: { value: 'Older record has the full history' },
    });
    dataActionMock.mockResolvedValueOnce({ id: 'mr-2', status: 'FLAGGED' });
    fireEvent.click(screen.getByRole('button', { name: 'Flag as duplicate' }));

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith(
        ENDPOINTS.PATIENT_MERGE_REQUESTS,
        'POST',
        { duplicate_id: 'p-1', survivor_id: 'p-2', reason: 'Older record has the full history' },
      );
    });
  });

  it('says plainly that nothing has been merged yet — reception cannot merge', async () => {
    fireEvent.click(await openPanelAndFind());
    fireEvent.click(screen.getByRole('radio', { name: /Keep Chidi Nwosu/ }));
    fireEvent.change(screen.getByLabelText(/Why do you believe these are the same person/), {
      target: { value: 'Same phone and date of birth' },
    });
    dataActionMock.mockResolvedValueOnce({ id: 'mr-1', status: 'FLAGGED' });
    fireEvent.click(screen.getByRole('button', { name: 'Flag as duplicate' }));

    expect(await screen.findByText(/nothing has been merged yet/i)).toBeInTheDocument();
    // No merge affordance anywhere on this surface.
    expect(screen.queryByRole('button', { name: /Merge records/ })).not.toBeInTheDocument();
  });

  it('surfaces the backend’s refusal when the record is already queued', async () => {
    fireEvent.click(await openPanelAndFind());
    fireEvent.click(screen.getByRole('radio', { name: /Keep Chidi Nwosu/ }));
    fireEvent.change(screen.getByLabelText(/Why do you believe these are the same person/), {
      target: { value: 'Same phone and date of birth' },
    });
    dataActionMock.mockRejectedValueOnce(
      new ClientApiError(
        400,
        { error: 'This record is already queued for a merge.' },
        'This record is already queued for a merge.',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Flag as duplicate' }));

    expect(await screen.findByText(/already queued for a merge/)).toBeInTheDocument();
  });
});

describe('the Referrals page', () => {
  it('opens with a referral on it, and says which hospital sent it', async () => {
    // Shape of `ReferralListSerializer`: the doctor and the hospitals are records, not names.
    const referral = {
      id: 'r-1',
      patient: { id: 'p-1', healthclouda_id: 'HCL-AAA111', first_name: 'Chidi', last_name: 'Eze' },
      from_organization: { id: 'o-2', name: 'Lagoon Clinic' },
      to_organization: { id: 'o-1', name: 'Acme Hospital' },
      referring_doctor: { id: 'd-9', first_name: 'Emeka', last_name: 'Obi', full_name: 'Emeka Obi' },
      reason: 'Cardiology review',
      status: 'PENDING',
      created_at: '2026-12-29T10:00:00Z',
    };
    dataGetMock.mockImplementation((path: string) => Promise.resolve(
      path.startsWith(ENDPOINTS.REC_REFERRALS)
        ? { count: 1, next: null, previous: null, results: [referral] }
        : { count: 0, next: null, previous: null, results: [] },
    ));
    render(<ReceptionistDashboard user={user} initialStats={null} slug="acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Referrals' }));

    expect(await screen.findByText('Lagoon Clinic')).toBeInTheDocument();
    expect(screen.getByText('Chidi Eze')).toBeInTheDocument();
  });
});
