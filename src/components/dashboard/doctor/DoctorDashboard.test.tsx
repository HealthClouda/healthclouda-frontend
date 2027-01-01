import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DoctorDashboard } from './DoctorDashboard';
import { ENDPOINTS } from '@/lib/config';
import { formatDateTime } from '@/lib/utils';
import { useToastStore } from '@/store/toast';
import type { User } from '@/types/auth';
import type { DoctorAdmission } from '@/types/dashboard';

/**
 * RED-first tests for D5, covering FLAG-004 (E1) and the doctor half of
 * FLAG-213. Every fixture below is the shape the API actually returns, not a
 * hand-written guess — that distinction is the whole point. On `develop` the
 * D2 tables passed 108 green tests while rendering blank rows, because the
 * fixtures encoded the invented shape rather than the real one.
 *
 * Contract verified against the live schema at
 * https://api-dev.healthclouda.com/api/v1/schema/ on 2026-08-22:
 *
 *  - EpisodeListStatusEnum = ["ACTIVE","COMPLETED"]. There is no "OPEN", so
 *    `?status=OPEN` can never match a row (FLAG-004).
 *  - Neither /doctor/episodes/ nor /doctor/appointments/ documents ANY query
 *    parameter — not even `page`. On this backend that is NOT evidence of
 *    non-support (see the correction inside FLAG-205), so absence justifies
 *    verifying, never concluding. What it does mean is that we cannot claim
 *    `?today=` is honoured, and an unhonoured filter returns ALL appointments
 *    while the heading still says "Today". So today-ness is filtered
 *    client-side here, which is correct whether or not the server supports it.
 *  - Appointment payload fields (captured live 2026-08-19, FLAG-213):
 *    scheduled_at, duration_minutes, doctor{}, patient{}, booked_by{}, reason,
 *    notes, cancelled_at, cancellation_reason, created_at.
 *    `appointment_date`, `appointment_time` and `doctor_name` DO NOT EXIST.
 */

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/demo-clinic/doctor',
}));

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
  id: 'd1',
  email: 'doctor@demo.test',
  first_name: 'Emeka',
  last_name: 'Okafor',
  role: 'DOCTOR',
  organization_slug: 'demo-clinic',
  is_on_duty: true,
} as unknown as User;

// CAPTURED LIVE 2026-08-29 (FLAG-222) — GET /doctor/dashboard/stats/.
// The previous fixture used `appointments_today` and `active_prescriptions`,
// neither of which this endpoint sends, so two stat tiles were permanently '–'
// on real data while these tests stayed green. Values below are the real
// payload's field names; only the numbers are adjusted for readability.
const stats = {
  active_episodes: 4,
  todays_appointments: 2,
  pending_referrals: 1,
  patients_in_queue: 0,
  admissions_under_care: 3,
  completed_episodes_this_week: 0,
  // FLAG-051: added by backend #197 for issue #158.
  active_prescriptions: 7,
};

// Real appointment shape — FLAG-213, captured live 2026-08-19.
// NOTE: no appointment_date, no appointment_time, no doctor_name.
function appointmentAt(iso: string, id = 'appt-1') {
  return {
    id,
    scheduled_at: iso,
    duration_minutes: 30,
    patient: { id: 'p1', first_name: 'Chidi', last_name: 'Nwosu' },
    doctor: { id: 'd1', first_name: 'Emeka', last_name: 'Okafor' },
    booked_by: { id: 'r1', first_name: 'Ada', last_name: 'Obi' },
    reason: 'Follow-up consultation',
    notes: 'Bring previous scan results',
    cancelled_at: null,
    cancellation_reason: null,
    status: 'SCHEDULED',
    created_at: '2026-08-10T09:00:00Z',
  };
}

// Real episode shape — status enum is ACTIVE | COMPLETED.
// Deliberately a DIFFERENT patient from the appointment fixtures: the overview
// renders appointments and episodes side by side, so a shared name makes every
// name assertion ambiguous rather than wrong — it fails as "found multiple
// elements", which reads like a component bug and isn't one.
// CAPTURED LIVE 2026-08-29 (FLAG-222). The date field is `episode_start` —
// there is no `created_at` on this endpoint, which is why the "Opened" column
// rendered '–' for every row on the real dashboard while this fixture (which
// used `created_at`) kept the tests green.
const episode = {
  id: 'ep-1',
  patient: { id: 'p9', first_name: 'Ifeoma', last_name: 'Nwachukwu' },
  episode_type: 'INPATIENT',
  episode_type_display: 'Inpatient',
  chief_complaint: 'High blood pressure follow-up',
  diagnosis: 'Provisional diagnosis pending investigations.',
  status: 'ACTIVE',
  episode_start: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
  episode_end: null,
  has_admission: false,
};

/** Local midday today, so the client-side "today" filter is timezone-stable. */
function todayAtNoonIso() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

function daysFromNowIso(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

let appointments: ReturnType<typeof appointmentAt>[] = [];

function mockBackend() {
  dataGetMock.mockImplementation((path: string) => {
    if (path.startsWith(ENDPOINTS.DOC_APPOINTMENTS)) {
      return Promise.resolve({ count: appointments.length, results: appointments });
    }
    if (path.startsWith(ENDPOINTS.DOC_EPISODES)) {
      return Promise.resolve({ count: 1, results: [episode] });
    }
    return Promise.resolve({ count: 0, results: [] });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  appointments = [appointmentAt(todayAtNoonIso())];
  mockBackend();
});

function urlsFor(prefix: string) {
  return dataGetMock.mock.calls.map(c => String(c[0])).filter(u => u.startsWith(prefix));
}

// FLAG-051 — the Prescriptions tile is back, reading `active_prescriptions`
// from the stats payload (backend #197), never by fetching prescriptions.
describe('FLAG-051 — the Active Prescriptions tile', () => {
  it('shows the count from the stats payload and opens the Prescriptions page', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);

    const tile = await screen.findByRole('button', { name: /Active Prescriptions/ });
    expect(tile.textContent).toContain('7');
    // The count comes from the stats payload: the overview must not pull
    // prescription records (PHI) just to count them.
    expect(urlsFor(ENDPOINTS.DOC_PRESCRIPTIONS)).toHaveLength(0);

    fireEvent.click(tile);
    expect((await screen.findAllByRole('heading', { name: 'Prescriptions' })).length).toBeGreaterThan(0);
    await waitFor(() => expect(urlsFor(ENDPOINTS.DOC_PRESCRIPTIONS).length).toBeGreaterThan(0));
  });
});

describe('FLAG-004 / E1 — the doctor overview stops sending params the backend ignores', () => {
  it('never requests ?status=OPEN — the enum is ACTIVE | COMPLETED, so OPEN matches nothing', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);

    await waitFor(() => expect(urlsFor(ENDPOINTS.DOC_EPISODES).length).toBeGreaterThan(0));
    const episodeUrls = urlsFor(ENDPOINTS.DOC_EPISODES);

    expect(episodeUrls.filter(u => /[?&]status=OPEN\b/.test(u))).toHaveLength(0);
    expect(episodeUrls.some(u => /[?&]status=ACTIVE\b/.test(u))).toBe(true);
  });

  it('never requests the invented ?today= param on appointments', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);

    await waitFor(() => expect(urlsFor(ENDPOINTS.DOC_APPOINTMENTS).length).toBeGreaterThan(0));
    expect(urlsFor(ENDPOINTS.DOC_APPOINTMENTS).filter(u => /[?&]today=/.test(u))).toHaveLength(0);
  });

  it('shows only today\'s appointments under a heading that says Today', async () => {
    // One today, two not — each with a distinct patient so presence and absence
    // are both assertable. The old code asked the server with ?today=true and
    // rendered whatever came back, so an ignored filter listed all three under
    // a heading that says "Today's Appointments".
    const today = appointmentAt(todayAtNoonIso(), 'today-1');
    const future = { ...appointmentAt(daysFromNowIso(3), 'future-1'), patient: { id: 'p2', first_name: 'Amaka', last_name: 'Eze' } };
    const past = { ...appointmentAt(daysFromNowIso(-2), 'past-1'), patient: { id: 'p3', first_name: 'Tunde', last_name: 'Bello' } };
    appointments = [today, future, past];
    mockBackend();

    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);

    // Today's patient shows on the overview card…
    expect(await screen.findByText('Chidi Nwosu')).toBeInTheDocument();
    // …and the other two do not.
    expect(screen.queryByText('Amaka Eze')).not.toBeInTheDocument();
    expect(screen.queryByText('Tunde Bello')).not.toBeInTheDocument();
  });
});

describe('FLAG-004 — the Episodes PAGE had the same bug as the overview panel', () => {
  it('defaults to ?status=ACTIVE, never ?status=OPEN', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));

    await waitFor(() => expect(urlsFor(ENDPOINTS.DOC_EPISODES).length).toBeGreaterThan(0));
    const urls = urlsFor(ENDPOINTS.DOC_EPISODES);
    expect(urls.filter(u => /[?&]status=(OPEN|CLOSED)\b/.test(u))).toHaveLength(0);
    expect(urls.some(u => /[?&]status=ACTIVE\b/.test(u))).toBe(true);
  });

  it('offers Completed as a filter, not the non-existent Closed', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));

    expect(await screen.findByRole('button', { name: 'Completed' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Closed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
  });

  it('renders the Complete action on an ACTIVE episode — it never rendered before', async () => {
    // The row action was gated on `ep.status === 'OPEN'`. No episode is ever
    // OPEN (the enum is ACTIVE | COMPLETED), so complete-episode — one of the
    // few write workflows that exist at all — was unreachable in the UI.
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));

    expect(await screen.findByRole('button', { name: /Complete/i })).toBeInTheDocument();
  });
});

describe('D5 — the shared filter control is announceable', () => {
  it('groups the episode filters and marks the active one with aria-pressed', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));

    const group = await screen.findByRole('group', { name: /filter episodes by status/i });
    expect(group).toBeInTheDocument();

    // Active is the default, so it is the pressed one — a screen reader user
    // otherwise has no way to tell which filter is applied, because the only
    // signal is the pill's background colour.
    expect(screen.getByRole('button', { name: 'Active' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Completed' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Completed' }));
    expect(screen.getByRole('button', { name: 'Completed' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('FLAG-213 (doctor half) — appointments render the real payload', () => {
  it('renders a real date from scheduled_at rather than a blank appointment_date', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Appointments' }));

    // Old code called formatDate(a.appointment_date) — undefined — so the
    // cell rendered blank/invalid against real data while the row still drew.
    const cell = await screen.findByTestId('appt-when-appt-1');
    expect(cell.textContent?.trim()).not.toBe('');
    expect(cell.textContent).not.toMatch(/invalid|undefined|NaN/i);
  });

  it('renders the doctor from the nested doctor object, not doctor_name', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Appointments' }));

    const cell = await screen.findByTestId('appt-doctor-appt-1');
    expect(cell.textContent).toMatch(/Emeka Okafor/);
  });

  it('renders the patient name from the nested patient object', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Appointments' }));

    expect(await screen.findByText(/Chidi Nwosu/)).toBeInTheDocument();
  });
});

/**
 * D5 write workflows. Every contract fact here was read from the live schema on
 * 2026-08-24 before the feature was built:
 *
 *  - POST /episodes/ is fully specified and its description says "Create
 *    episode (doctor/nurse)". POST /doctor/episodes/ documents NO request body
 *    (FLAG-218), so the generic viewset is the one we can build against.
 *  - `patient` is the only required field; `episode_type` is a real enum.
 *  - The 201 returns no `id` (FLAG-219), so this refetches rather than
 *    navigating to the episode it just created.
 */
// ─── /doctor/my-patients/ fixtures (FLAG-059) ─────────────────────────────
// Shape read from the live schema 2026-09-30: MyPatientsPaginatedResponse →
// results: MyPatientEpisode[] { id (EPISODE id), patient: DoctorPatientMinimal,
// episode_type, chief_complaint, status, episode_start, ... }. There is no
// phone or email on this endpoint.
const chidi = {
  id: 'pat-1', healthclouda_id: 'HCL-CHIDI1', first_name: 'Chidi', last_name: 'Nwosu',
  gender: 'M', date_of_birth: '1990-04-02', age: 36,
};
const ngozi = {
  id: 'pat-2', healthclouda_id: 'HCL-NGOZI2', first_name: 'Ngozi', last_name: 'Eze',
  gender: 'F', date_of_birth: null, age: null,
};
function myPatientEpisode(id: string, patient: typeof chidi | typeof ngozi, over: Record<string, unknown> = {}) {
  return {
    id, patient, episode_type: 'OUTPATIENT', episode_type_display: 'Outpatient',
    chief_complaint: 'Headache', diagnosis: '', status: 'ACTIVE',
    episode_start: '2026-07-01T10:00:00Z', episode_end: null, latest_vitals: null, admission: null,
    ...over,
  };
}

describe('FLAG-059 — My Patients reads the episode-shaped list', () => {
  function show(results: unknown[]) {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.DOC_MY_PATIENTS)) {
        return Promise.resolve({ count: results.length, next: null, previous: null, results });
      }
      return Promise.resolve({ count: 0, next: null, previous: null, results: [] });
    });
    render(<DoctorDashboard user={user} initialStats={null} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'My Patients' }));
  }

  it('shows each patient\'s name and HealthClouda ID from the nested patient', async () => {
    show([myPatientEpisode('ep-1', chidi)]);
    expect(await screen.findByText('Chidi Nwosu')).toBeInTheDocument();
    expect(screen.getByText('HCL-CHIDI1')).toBeInTheDocument();
  });

  it('lists a patient with two cases once, not once per case', async () => {
    show([
      myPatientEpisode('ep-1', chidi),
      myPatientEpisode('ep-2', chidi, { chief_complaint: 'Follow-up', episode_start: '2026-08-01T10:00:00Z' }),
      myPatientEpisode('ep-3', ngozi),
    ]);
    expect(await screen.findByText('Chidi Nwosu')).toBeInTheDocument();
    expect(screen.getAllByText('Chidi Nwosu')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'New episode' })).toHaveLength(2);
  });

  it('opens New episode with the patient\'s name, never "undefined"', async () => {
    show([myPatientEpisode('ep-1', chidi)]);
    fireEvent.click(await screen.findByRole('button', { name: 'New episode' }));
    await screen.findByLabelText(/Episode type/);
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Chidi Nwosu/).length).toBeGreaterThan(1);
  });
});

describe('D5 — starting an episode', () => {
  const patientsPage = {
    count: 1,
    next: null,
    previous: null,
    // FLAG-059: /doctor/my-patients/ is one row PER EPISODE with the patient
    // nested (MyPatientsPaginatedResponse). The row id is the EPISODE's.
    results: [myPatientEpisode('ep-1', chidi)],
  };

  async function openPanel() {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.DOC_MY_PATIENTS)) return Promise.resolve(patientsPage);
      return Promise.resolve({ count: 0, next: null, previous: null, results: [] });
    });
    render(<DoctorDashboard user={user} initialStats={null} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'My Patients' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New episode' }));
    await screen.findByLabelText(/Episode type/);
  }

  it('posts to the DOCUMENTED episodes endpoint, not the doctor-scoped one', async () => {
    dataActionMock.mockResolvedValue({});
    await openPanel();
    fireEvent.change(screen.getByLabelText(/Chief complaint/), { target: { value: 'Chest pain' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start episode' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, method, body] = dataActionMock.mock.calls[0];
    expect(path).toBe(ENDPOINTS.EPISODES);
    expect(path).not.toBe(ENDPOINTS.DOC_EPISODES);
    expect(method).toBe('POST');
    expect(body).toMatchObject({ patient: 'pat-1', episode_type: 'OUTPATIENT', chief_complaint: 'Chest pain' });
  });

  it('sends the patient id and omits every field left blank', async () => {
    dataActionMock.mockResolvedValue({});
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Start episode' }));
    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const body = dataActionMock.mock.calls[0][2] as Record<string, unknown>;
    // `patient` is the only REQUIRED field in the schema; empty optionals must
    // be absent rather than '' — the serializer treats the two differently.
    expect(body.patient).toBe('pat-1');
    expect(Object.keys(body)).not.toContain('diagnosis');
    expect(Object.keys(body)).not.toContain('clinical_notes');
  });

  it('offers only the four episode types the enum actually allows', async () => {
    await openPanel();
    const select = screen.getByLabelText(/Episode type/) as HTMLSelectElement;
    const values = Array.from(select.options).map(o => o.value);
    // Free text or an invented value here is a 400. Enum read from the live
    // schema 2026-08-24.
    expect(values).toEqual(['OUTPATIENT', 'INPATIENT', 'EMERGENCY', 'CONSULTATION']);
  });
});

/**
 * The doctor "create referral" UI — the wedge feature had no create path at
 * all before this. Contract read from `apps/referrals/serializers.py`
 * (`ReferralCreateSerializer`) and `apps/referrals/views.py`
 * (`ReferralViewSet.create`), cross-checked against the live schema
 * 2026-09-08 (they agree). External (cross-org) referrals only — internal
 * doctor-to-doctor referral creation is still out of scope (no endpoint
 * lists colleague doctors yet).
 *
 * The organization picker (`GET /referrals/target-organizations/`, FLAG-566,
 * backend PR #181) and the `letter_generated`/`warnings` create-response
 * fields (D9/FLAG-565, backend PR #180) are both read from backend source,
 * same date.
 */
describe('doctor referral creation', () => {
  const patientsPage = {
    count: 1,
    next: null,
    previous: null,
    // FLAG-059: /doctor/my-patients/ is one row PER EPISODE with the patient
    // nested (MyPatientsPaginatedResponse). The row id is the EPISODE's.
    results: [myPatientEpisode('ep-1', chidi)],
  };

  const luth = {
    id: 'org-uuid-1', org_id: 'HCL-NG-LUTH-A1X2', name: 'LUTH', org_type: 'HOSPITAL',
    city: 'Lagos', state: 'Lagos',
  };
  const generalKano = {
    id: 'org-uuid-2', org_id: 'HCL-NG-GH-K9Y1', name: 'General Hospital', org_type: 'HOSPITAL',
    city: 'Kano', state: 'Kano',
  };

  async function openReferralPanel(orgResults: unknown[] = [luth]) {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.DOC_MY_PATIENTS)) return Promise.resolve(patientsPage);
      if (path.startsWith(ENDPOINTS.REFERRAL_TARGET_ORGANIZATIONS)) {
        return Promise.resolve({ count: orgResults.length, next: null, previous: null, results: orgResults });
      }
      return Promise.resolve({ count: 0, next: null, previous: null, results: [] });
    });
    render(<DoctorDashboard user={user} initialStats={null} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'My Patients' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Refer' }));
    await screen.findByLabelText(/Receiving organization/);
  }

  async function pickOrganization(name = 'LUTH') {
    fireEvent.change(screen.getByLabelText(/Receiving organization/), { target: { value: 'lu' } });
    fireEvent.click(await screen.findByText(name));
  }

  async function fillRequiredFields() {
    await pickOrganization();
    fireEvent.change(screen.getByLabelText(/Reason for referral/), {
      target: { value: 'Needs cardiology review' },
    });
    fireEvent.change(screen.getByLabelText(/Clinical findings/), {
      target: { value: 'BP 160/100, irregular rhythm' },
    });
    fireEvent.change(screen.getByLabelText(/Provisional diagnosis/), {
      target: { value: 'Suspected arrhythmia' },
    });
    fireEvent.click(screen.getByText(/obtained this patient's verbal consent/));
    fireEvent.click(screen.getByText(/told the patient which organization/));
  }

  it('posts to the canonical /referrals/ endpoint, not the doctor-namespaced twin', async () => {
    dataActionMock.mockResolvedValue({ letter_generated: true, referral: { id: 'r-1', has_letter: true } });
    await openReferralPanel();
    await fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: 'Send referral' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [path, method, body] = dataActionMock.mock.calls[0];
    expect(path).toBe(ENDPOINTS.REFERRAL_CREATE);
    expect(path).toBe('/referrals/');
    expect(path).not.toBe(ENDPOINTS.DOC_REFERRALS);
    expect(method).toBe('POST');
    expect(body).toMatchObject({
      patient: 'pat-1',
      to_organization: 'org-uuid-1',
      reason: 'Needs cardiology review',
      clinical_findings: 'BP 160/100, irregular rhythm',
      provisional_diagnosis: 'Suspected arrhythmia',
      urgency: 'ROUTINE',
      patient_consent_obtained: true,
      consent_destination_disclosed: true,
    });
    // Optional fields left blank must be omitted, not sent as ''.
    expect(Object.keys(body as Record<string, unknown>)).not.toContain('relevant_history');
  });

  /**
   * The P1 from review: `NewReferralPanel` is mounted permanently by
   * `MyPatientsPage` (`SlidePanel` only controls visibility), so without a
   * reset, one patient's clinical text and FLAG-272 consent attestations
   * survive into a referral submitted for a DIFFERENT patient. Reproduced
   * against the pre-fix code (a reset effect that only cleared 2 of 6 pieces
   * of state): refer patient A, fill everything in, close without
   * submitting, refer patient B — "Send referral" was immediately enabled
   * off patient A's leftovers, zero new input required.
   */
  it('resets completely between patients — no leftover clinical text, no leftover consent (P1)', async () => {
    const twoPatients = {
      count: 2,
      next: null,
      previous: null,
      results: [myPatientEpisode('ep-1', chidi), myPatientEpisode('ep-2', ngozi)],
    };
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.DOC_MY_PATIENTS)) return Promise.resolve(twoPatients);
      if (path.startsWith(ENDPOINTS.REFERRAL_TARGET_ORGANIZATIONS)) {
        return Promise.resolve({ count: 1, next: null, previous: null, results: [luth] });
      }
      return Promise.resolve({ count: 0, next: null, previous: null, results: [] });
    });
    render(<DoctorDashboard user={user} initialStats={null} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'My Patients' }));

    // Refer patient A (Chidi): fill everything, tick both attestations.
    fireEvent.click((await screen.findAllByRole('button', { name: 'Refer' }))[0]);
    await screen.findByLabelText(/Receiving organization/);
    await pickOrganization();
    fireEvent.change(screen.getByLabelText(/Reason for referral/), { target: { value: 'CHIDI-ONLY reason' } });
    fireEvent.change(screen.getByLabelText(/Clinical findings/), { target: { value: 'CHIDI-ONLY findings' } });
    fireEvent.change(screen.getByLabelText(/Provisional diagnosis/), { target: { value: 'CHIDI-ONLY dx' } });
    fireEvent.click(screen.getByText(/obtained this patient's verbal consent/));
    fireEvent.click(screen.getByText(/told the patient which organization/));
    expect(screen.getByRole('button', { name: 'Send referral' })).not.toBeDisabled();

    // Close WITHOUT submitting — the exact reproduction shape from review.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Refer patient B (Ngozi) — nothing typed for them yet.
    fireEvent.click((await screen.findAllByRole('button', { name: 'Refer' }))[1]);
    await screen.findByLabelText(/Receiving organization/);

    expect(screen.queryByText('CHIDI-ONLY findings')).not.toBeInTheDocument();
    expect((screen.getByLabelText(/Reason for referral/) as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText(/Clinical findings/) as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText(/Provisional diagnosis/) as HTMLInputElement).value).toBe('');
    for (const checkbox of screen.getAllByRole('checkbox') as HTMLInputElement[]) {
      expect(checkbox.checked).toBe(false);
    }
    // The actual bug, in one assertion: zero new input, and it must NOT be submittable.
    expect(screen.getByRole('button', { name: 'Send referral' })).toBeDisabled();
  });

  it('searches organizations by name/city and submits the selected row\'s id, not typed text', async () => {
    await openReferralPanel([generalKano]);
    fireEvent.change(screen.getByLabelText(/Receiving organization/), { target: { value: 'kano' } });
    // Disambiguation matters here — two "General Hospital"s is the normal
    // case, not an edge case, so the city has to be visible in the option.
    expect(await screen.findByText('Kano, Kano')).toBeInTheDocument();
    fireEvent.click(screen.getByText('General Hospital'));

    // Selecting shows the resolved org, not the raw query the doctor typed.
    expect(screen.getByText('General Hospital (Kano, Kano)')).toBeInTheDocument();
  });

  it('does not fetch anything on mount, and does not search below 2 characters', async () => {
    await openReferralPanel();
    // "No fetch on mount" — asserted directly, not by clearing the mock and
    // hoping nothing slips through before the next assertion.
    const orgCallsAtMount = dataGetMock.mock.calls.filter(
      ([path]) => typeof path === 'string' && path.startsWith(ENDPOINTS.REFERRAL_TARGET_ORGANIZATIONS),
    );
    expect(orgCallsAtMount).toHaveLength(0);

    dataGetMock.mockClear();
    fireEvent.change(screen.getByLabelText(/Receiving organization/), { target: { value: 'l' } });
    await screen.findByText(/at least 2 characters/i);

    // ⚠️ That hint renders synchronously off the raw (non-debounced) query
    // state, so waiting for it proves nothing about the debounced fetch —
    // a reviewer weakened the length guard from `< 2` to `< 0` and this test
    // still passed, because the assertion below used to run before the
    // 350ms debounce could possibly have fired either way. Wait past it in
    // real time, THEN assert, so a broken guard has actually had the chance
    // to fetch before we check that it didn't.
    await new Promise(resolve => setTimeout(resolve, 500));
    const orgCallsAfterOneChar = dataGetMock.mock.calls.filter(
      ([path]) => typeof path === 'string' && path.startsWith(ENDPOINTS.REFERRAL_TARGET_ORGANIZATIONS),
    );
    expect(orgCallsAfterOneChar).toHaveLength(0);
  });

  it('tells "no organisations match" apart from "not searched yet"', async () => {
    await openReferralPanel([]);
    // Nothing typed yet — no empty-result claim before a search has run.
    expect(screen.queryByText(/no organisations match/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Receiving organization/), { target: { value: 'zz' } });
    expect(await screen.findByText(/no organisations match “zz”/i)).toBeInTheDocument();
  });

  it('tells the doctor when a search is truncated at the endpoint\'s 20-per-page cap', async () => {
    // The endpoint paginates at 20 and Nigerian hospital names "collide
    // heavily" (its own docstring) — a search matching 47 "General
    // Hospital"s showing 20 with no signal that more exist is the same
    // failure mode this whole feature was built to fix, one layer down.
    const twentyResults = Array.from({ length: 20 }, (_, i) => ({
      id: `org-${i}`, org_id: `HCL-NG-GH-${i}`, name: 'General Hospital', org_type: 'HOSPITAL',
      city: `City ${i}`, state: 'Lagos',
    }));
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.DOC_MY_PATIENTS)) return Promise.resolve(patientsPage);
      if (path.startsWith(ENDPOINTS.REFERRAL_TARGET_ORGANIZATIONS)) {
        return Promise.resolve({ count: 47, next: 'a-next-page-url', previous: null, results: twentyResults });
      }
      return Promise.resolve({ count: 0, next: null, previous: null, results: [] });
    });
    render(<DoctorDashboard user={user} initialStats={null} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'My Patients' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Refer' }));
    fireEvent.change(await screen.findByLabelText(/Receiving organization/), { target: { value: 'general' } });

    expect(await screen.findByText(/showing first 20 of 47/i)).toBeInTheDocument();
  });

  it('shows no truncation notice when every match already fits on one page', async () => {
    await openReferralPanel([luth]); // count defaults to results.length in this helper
    fireEvent.change(screen.getByLabelText(/Receiving organization/), { target: { value: 'lu' } });
    await screen.findByText('LUTH');
    expect(screen.queryByText(/showing first/i)).not.toBeInTheDocument();
  });

  it('will not submit until both doctor-attestation checkboxes are ticked', async () => {
    await openReferralPanel();
    await pickOrganization();
    fireEvent.change(screen.getByLabelText(/Reason for referral/), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText(/Clinical findings/), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText(/Provisional diagnosis/), { target: { value: 'x' } });

    // Neither attestation checked yet — the FLAG-272 doctor-attested consent
    // the backend hard-requires (`extra_kwargs: required=True` on both).
    expect(screen.getByRole('button', { name: 'Send referral' })).toBeDisabled();

    fireEvent.click(screen.getByText(/obtained this patient's verbal consent/));
    expect(screen.getByRole('button', { name: 'Send referral' })).toBeDisabled();

    fireEvent.click(screen.getByText(/told the patient which organization/));
    expect(screen.getByRole('button', { name: 'Send referral' })).not.toBeDisabled();
  });

  it('offers exactly the five urgency levels from the medical sign-off, defaulting to ROUTINE', async () => {
    await openReferralPanel();
    const select = screen.getByLabelText(/Urgency/) as HTMLSelectElement;
    const values = Array.from(select.options).map(o => o.value);
    expect(values).toEqual(['EMERGENCY', 'URGENT', 'SEMI_URGENT', 'ROUTINE', 'ELECTIVE']);
    expect(select.value).toBe('ROUTINE');
  });

  it('does not claim the letter was sent when the backend reports it failed, and offers a retry (D9)', async () => {
    // D9/FLAG-565: `create` can 201 while `letter_generated: false` — the
    // explicit field to read now that it exists, rather than inferring
    // anything from the status code.
    useToastStore.setState({ toasts: [] });
    dataActionMock.mockResolvedValue({
      letter_generated: false,
      warnings: ['The referral letter (PDF) could not be generated.'],
      referral: { id: 'r-1', has_letter: false },
    });
    await openReferralPanel();
    await fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: 'Send referral' }));

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    await waitFor(() => expect(useToastStore.getState().toasts.length).toBeGreaterThan(0));
    const messages = useToastStore.getState().toasts.map(t => t.message).join(' ');
    expect(messages).toMatch(/created/i);
    expect(messages).not.toMatch(/letter (has been |was )?sent/i);

    // The panel stays open on the retry offer rather than closing on the 201.
    const retryButton = await screen.findByRole('button', { name: /retry generating letter/i });

    dataActionMock.mockClear();
    dataActionMock.mockResolvedValue({ letter_generated: true, referral: { id: 'r-1', has_letter: true } });
    fireEvent.click(retryButton);

    await waitFor(() => expect(dataActionMock).toHaveBeenCalled());
    const [retryPath, retryMethod] = dataActionMock.mock.calls[0];
    expect(retryPath).toBe(ENDPOINTS.REFERRAL_REGENERATE_LETTER('r-1'));
    expect(retryMethod).toBe('POST');
  });
});

/**
 * FLAG-280 (backend): accepting or declining a referral is now the RECEIVING
 * organisation's ORGANIZATION_ADMIN, and "a doctor can no longer self-accept" —
 * stated verbatim in the live schema on both /referrals/{id}/accept/ and the
 * doctor-namespaced path. The sprint plan flagged this change as due ~20 Aug
 * and told us to re-read Swagger before building; this test is that re-read,
 * pinned so nobody adds the buttons back later.
 */
describe('D5 — referral accept/decline is NOT the doctor’s to make', () => {
  it('renders referrals read-only, with no accept or decline action', async () => {
    dataGetMock.mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 'ref-1',
        status: 'PENDING',
        reason: 'Cardiology opinion',
        created_at: '2026-08-20T09:00:00Z',
        patient: { id: 'pat-1', first_name: 'Chidi', last_name: 'Nwosu' },
      }],
    });
    render(<DoctorDashboard user={user} initialStats={null} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Referrals' }));
    await screen.findByText('Cardiology opinion');

    // A button here would 403 every time — an affordance the doctor cannot use
    // and cannot understand.
    expect(screen.queryByRole('button', { name: /accept/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /decline/i })).not.toBeInTheDocument();
  });
});

describe('FLAG-222 — stat tiles must read the fields the API actually sends', () => {
  it('renders Appointments Today from `todays_appointments`, not `appointments_today`', async () => {
    // Same two words, other order. The tile was permanently '–' on real data
    // and every test here passed, because the fixture agreed with our type.
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);

    expect(await screen.findByText('Appointments Today')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();  // todays_appointments
    expect(screen.getByText('4')).toBeInTheDocument();  // active_episodes
    expect(screen.getByText('3')).toBeInTheDocument();  // admissions_under_care

    expect(screen.queryByText('–')).not.toBeInTheDocument();
  });
});

describe('FLAG-222 — the episode "Opened" column reads `episode_start`', () => {
  it('renders a relative date, not the empty placeholder', async () => {
    // /doctor/episodes/ sends `episode_start`; the column read `created_at`,
    // which the endpoint has never sent, so timeAgo(undefined) rendered '–' for
    // every episode. Found by looking at the dashboard, not by a test — the
    // fixture used to carry `created_at` and so agreed with the bug.
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);

    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));
    expect(await screen.findByText('Ifeoma Nwachukwu')).toBeInTheDocument();
    // `timeAgo` renders "2d ago" — and crucially NOT the em dash it produced
    // for every row while the column read a field the endpoint never sends.
    expect(screen.getByText("2d ago")).toBeInTheDocument();
  });
});

/**
 * Part 2 — a doctor orders an admission. Added to the contract 2026-09-12
 * after this PR was already underway (owner: "build the WHOLE admission
 * workflow UI... the owner intends to walk the entire admission workflow
 * himself, through the screens").
 *
 * ⚠️ UNVERIFIED AGAINST BACKEND SOURCE — POST /ward/admission-requests/ does
 * not exist anywhere in the healthclouda-backend checkout as of this write
 * (confirmed with `git status`: only the emergency-path ward files are
 * touched, on the parallel branch). Built from the contract's plain-English
 * spec, not from a serializer.
 */
describe('WARD-PART2 — a doctor requests an admission from an active episode', () => {
  it('offers "Request admission" only for an ACTIVE episode with no admission yet', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));

    expect(await screen.findByRole('button', { name: 'Request admission' })).toBeInTheDocument();
  });

  it('hides "Request admission" once the episode already has one (has_admission: true)', async () => {
    dataGetMock.mockImplementation((path: string) => {
      if (path.startsWith(ENDPOINTS.DOC_EPISODES)) {
        return Promise.resolve({ count: 1, results: [{ ...episode, has_admission: true }] });
      }
      return Promise.resolve({ count: 0, results: [] });
    });
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));

    await screen.findByText('Ifeoma Nwachukwu');
    expect(screen.queryByRole('button', { name: 'Request admission' })).not.toBeInTheDocument();
  });

  it('sends the FIVE medically signed-off urgency levels, never an invented sixth', async () => {
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Request admission' }));

    const urgencySelect = await screen.findByLabelText('Urgency') as HTMLSelectElement;
    const values = Array.from(urgencySelect.options).map(o => o.value);
    expect(values).toEqual(['EMERGENCY', 'URGENT', 'SEMI_URGENT', 'ROUTINE', 'ELECTIVE']);
  });

  it('requires a non-blank clinical reason and posts patient/episode/level_of_care/urgency/clinical_reason — no requested_ward', async () => {
    dataActionMock.mockResolvedValue({ message: 'ok' });
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Request admission' }));

    const send = screen.getByRole('button', { name: 'Send request' });
    expect(send).toBeDisabled();

    fireEvent.change(await screen.findByLabelText('Level of care'), { target: { value: 'ICU' } });
    fireEvent.change(screen.getByLabelText('Urgency'), { target: { value: 'URGENT' } });
    fireEvent.change(screen.getByLabelText('Clinical reason'), { target: { value: 'Deteriorating oxygen saturation' } });
    expect(send).not.toBeDisabled();
    fireEvent.click(send);

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith(
        ENDPOINTS.ADMISSION_REQUESTS,
        'POST',
        {
          patient: episode.patient!.id,
          episode: episode.id,
          level_of_care: 'ICU',
          urgency: 'URGENT',
          clinical_reason: 'Deteriorating oxygen saturation',
        },
      );
    });
  });
});

/**
 * The doctor admissions page (FLAG-040 UI half / FLAG-042).
 *
 * GET /ward/admissions/?mine=true&status=ACTIVE — AdmissionListSerializer,
 * apps/ward/serializers.py. Shape verified against backend source, not the
 * schema: `patient` is the same 4-field nested object every other ward
 * endpoint uses (id, healthclouda_id, first_name, last_name — no age/gender,
 * unlike /nurse/my-patients/'s DIFFERENT patient shape), `bed` nests
 * `ward`/`room`, and `attending_doctor_name`/`needs_attending_doctor` are
 * declared directly on the serializer.
 */
describe('WARD-DOC-ADMISSIONS — the doctor admissions page', () => {
  const doctorAdmission: DoctorAdmission = {
    id: 'adm-doc-1',
    patient: {
      id: 'p-doc-1',
      healthclouda_id: 'HCL-DOC001',
      first_name: 'Ngozi',
      last_name: 'Eze',
    },
    bed: {
      id: 'bed-doc-1',
      bed_number: 'ICU-03',
      status: 'OCCUPIED',
      ward: { id: 'ward-doc-1', name: 'ICU' },
      room: null,
    },
    status: 'ACTIVE',
    admitted_at: '2026-09-10T08:00:00Z',
    admitted_by: { id: 'r-1', email: 'nurse@demo.test', first_name: 'Chika', last_name: 'Obi' },
    admission_reason: 'Post-operative monitoring.',
    discharged_at: null,
    length_of_stay: 5,
    admission_source: 'REFERRAL',
    // Deliberately a DIFFERENT doctor from the signed-in `user` fixture
    // (Emeka Okafor) — the ward round doctor and the case-owning doctor
    // are genuinely different people (`admissions_for_doctor`'s OR), and a
    // shared name would make this assertion ambiguous against the sidebar's
    // own signed-in-user name rather than wrong.
    attending_doctor: 'd2',
    attending_doctor_name: 'Bola Adeyemi',
    needs_attending_doctor: false,
    // Build 4 (FLAG-045) — this fixture is NOT pending review; see the
    // `pendingReview` fixture below for one that is.
    needs_doctor_review: false,
    doctor_reviewed_by_name: null,
    doctor_reviewed_at: null,
    // An ACTIVE stay: no outcome yet, so the discharge details are empty.
    discharge_outcome: '',
    discharged_by_name: null,
    deceased_at: null,
    discovered_at: null,
    destination: '',
  };

  // Build 4 (FLAG-045) — the doctor dashboard now fires TWO admission-list
  // requests off this same page (`?mine=true&status=ACTIVE` for the table,
  // `?mine=true&needs_doctor_review=true` for the pending-reviews section
  // above it), so the mock must tell them apart by query string rather than
  // returning one list for both — otherwise `doctorAdmission` (which is NOT
  // pending review) would also render inside the pending-reviews section,
  // breaking every `getByText('Ngozi Eze')` in this file with a duplicate
  // match. `pending` defaults to none, matching most tests below.
  function mockAdmissionsBackend(admissions = [doctorAdmission], pending: DoctorAdmission[] = []) {
    dataGetMock.mockImplementation((path: string) => {
      // FLAG-607: the page also asks for ?unassigned=true; none here.
      if (/[?&]unassigned=true\b/.test(path)) return Promise.resolve({ count: 0, next: null, previous: null, results: [] });
      if (path.startsWith(ENDPOINTS.ADMISSIONS) && /[?&]needs_doctor_review=true\b/.test(path)) {
        return Promise.resolve({ count: pending.length, results: pending });
      }
      if (path.startsWith(ENDPOINTS.ADMISSIONS)) {
        return Promise.resolve({ count: admissions.length, results: admissions });
      }
      return Promise.resolve({ count: 0, results: [] });
    });
  }

  it('requests ?mine=true&status=ACTIVE — never fetches the org\'s full admission list and filters client-side', async () => {
    mockAdmissionsBackend();
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));

    await waitFor(() => expect(urlsFor(ENDPOINTS.ADMISSIONS).length).toBeGreaterThan(0));
    const urls = urlsFor(ENDPOINTS.ADMISSIONS);
    expect(urls.some(u => /[?&]mine=true\b/.test(u))).toBe(true);
    expect(urls.some(u => /[?&]status=ACTIVE\b/.test(u))).toBe(true);
  });

  it('renders the patient, bed/ward, admission reason and attending doctor from the real payload shape', async () => {
    mockAdmissionsBackend();
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));

    expect(await screen.findByText('Ngozi Eze')).toBeInTheDocument();
    expect(screen.getByText('HCL-DOC001')).toBeInTheDocument();
    expect(screen.getByText(/ICU.*Bed ICU-03/)).toBeInTheDocument();
    expect(screen.getByText('Post-operative monitoring.')).toBeInTheDocument();
    expect(screen.getByText('Bola Adeyemi')).toBeInTheDocument();
  });

  it('shows "Unassigned" rather than a blank when needs_attending_doctor is true — never conflated with a missing lookup', async () => {
    mockAdmissionsBackend([{ ...doctorAdmission, attending_doctor: null, attending_doctor_name: null, needs_attending_doctor: true }]);
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));

    await screen.findByText('Ngozi Eze');
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
  });

  it('the Overview "Admissions Under Care" tile now navigates to the Admissions page (FLAG-040/042 fix — it used to be permanently inert)', async () => {
    mockAdmissionsBackend();
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);

    fireEvent.click(screen.getByText('Admissions Under Care'));
    expect(await screen.findByText('Ngozi Eze')).toBeInTheDocument();
  });

  /**
   * G-A2's handover half — POST /ward/admissions/{id}/reassign-doctor/
   * {attending_doctor, attending_doctor_override} (AdmissionViewSet.
   * reassign_doctor + ReassignDoctorSerializer, backend develop 2026-09-26).
   * DOCTOR-only; the off-duty check is the shared soft two-step, 400 under
   * `details.attending_doctor`.
   */
  describe('hand over from the doctor side', () => {
    // GET /ward/attending-doctors/ — a BARE ARRAY (AttendingDoctorListView),
    // on-duty first. 'd1' is the signed-in doctor; 'd2' already holds this
    // admission.
    const doctors = [
      { id: 'd1', full_name: 'Dr. Emeka Okafor', staff_id: 'DOC-1', is_on_duty: true },
      { id: 'd2', full_name: 'Dr. Bola Adeyemi', staff_id: 'DOC-2', is_on_duty: true },
      { id: 'd3', full_name: 'Dr. Femi Adeyemi', staff_id: 'DOC-3', is_on_duty: false },
    ];
    const offDutyMessage = 'Dr. Femi Adeyemi is not currently on duty. Resend with attending_doctor_override=true to assign them anyway.';

    async function openHandOver(admission: DoctorAdmission = doctorAdmission) {
      dataGetMock.mockImplementation((path: string) => {
        // FLAG-607: the page also asks for ?unassigned=true; none here.
        if (/[?&]unassigned=true\b/.test(path)) return Promise.resolve({ count: 0, next: null, previous: null, results: [] });
        if (path.startsWith(ENDPOINTS.WARD_ATTENDING_DOCTORS)) return Promise.resolve(doctors);
        if (path.startsWith(ENDPOINTS.ADMISSIONS) && /[?&]needs_doctor_review=true\b/.test(path)) {
          return Promise.resolve({ count: 0, results: [] });
        }
        if (path.startsWith(ENDPOINTS.ADMISSIONS)) return Promise.resolve({ count: 1, results: [admission] });
        return Promise.resolve({ count: 0, results: [] });
      });
      render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
      fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));
      await screen.findByText('Ngozi Eze');
    }

    it('hands over to a named doctor — POST .../reassign-doctor/ with no override', async () => {
      dataActionMock.mockResolvedValue({ message: 'Attending doctor reassigned', admission: {} });
      await openHandOver();

      fireEvent.click(screen.getByRole('button', { name: 'Hand over Ngozi Eze' }));
      const picker = await screen.findByLabelText('New attending doctor');
      // The doctor who already holds it is not offered; the signed-in doctor is marked.
      await waitFor(() => expect(screen.getByRole('option', { name: 'Dr. Emeka Okafor (you)' })).toBeInTheDocument());
      expect(screen.queryByRole('option', { name: 'Dr. Bola Adeyemi' })).not.toBeInTheDocument();

      fireEvent.change(picker, { target: { value: 'd1' } });
      fireEvent.click(screen.getAllByRole('button', { name: 'Hand over' }).slice(-1)[0]);

      await waitFor(() => {
        expect(dataActionMock).toHaveBeenCalledWith(
          ENDPOINTS.ADMISSION_REASSIGN_DOCTOR(doctorAdmission.id),
          'POST',
          { attending_doctor: 'd1', attending_doctor_override: false },
        );
      });
    });

    it('offers "Assign doctor" on an unassigned admission', async () => {
      await openHandOver({ ...doctorAdmission, attending_doctor: null, attending_doctor_name: null, needs_attending_doctor: true });
      expect(screen.getByRole('button', { name: 'Assign a doctor for Ngozi Eze' })).toHaveTextContent('Assign doctor');
    });

    it('an off-duty doctor warns first, then resends with attending_doctor_override=true', async () => {
      dataActionMock.mockRejectedValueOnce(
        new ClientApiError(
          400,
          { error: `attending_doctor: ${offDutyMessage}`, code: 'BAD_REQUEST', details: { attending_doctor: [offDutyMessage] } },
          `attending_doctor: ${offDutyMessage}`,
        ),
      );
      await openHandOver();

      fireEvent.click(screen.getByRole('button', { name: 'Hand over Ngozi Eze' }));
      const picker = await screen.findByLabelText('New attending doctor');
      await waitFor(() => expect(screen.getByRole('option', { name: 'Dr. Femi Adeyemi' })).not.toBeDisabled());
      fireEvent.change(picker, { target: { value: 'd3' } });
      fireEvent.click(screen.getAllByRole('button', { name: 'Hand over' }).slice(-1)[0]);

      // The warning, without the API instruction.
      expect(await screen.findByText('Dr. Femi Adeyemi is not currently on duty.')).toBeInTheDocument();
      expect(dataActionMock).toHaveBeenCalledTimes(1);

      dataActionMock.mockResolvedValueOnce({ message: 'Attending doctor reassigned', admission: {} });
      fireEvent.click(screen.getByRole('button', { name: 'Hand over anyway' }));
      await waitFor(() => {
        expect(dataActionMock).toHaveBeenLastCalledWith(
          ENDPOINTS.ADMISSION_REASSIGN_DOCTOR(doctorAdmission.id),
          'POST',
          { attending_doctor: 'd3', attending_doctor_override: true },
        );
      });
    });

    it('shows any other refusal as an error, not as the off-duty two-step', async () => {
      const bad = 'attending_doctor must be a user with role DOCTOR.';
      dataActionMock.mockRejectedValueOnce(
        new ClientApiError(400, { error: `attending_doctor: ${bad}`, code: 'BAD_REQUEST', details: { attending_doctor: [bad] } }, bad),
      );
      await openHandOver();

      fireEvent.click(screen.getByRole('button', { name: 'Hand over Ngozi Eze' }));
      const picker = await screen.findByLabelText('New attending doctor');
      await waitFor(() => expect(screen.getByRole('option', { name: 'Dr. Femi Adeyemi' })).toBeInTheDocument());
      fireEvent.change(picker, { target: { value: 'd3' } });
      fireEvent.click(screen.getAllByRole('button', { name: 'Hand over' }).slice(-1)[0]);

      expect(await screen.findByText(bad)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Hand over anyway' })).not.toBeInTheDocument();
    });
  });

  describe('discharge from the doctor side', () => {
    async function openDischarge() {
      mockAdmissionsBackend();
      render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
      fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));
      await screen.findByText('Ngozi Eze');
      fireEvent.click(screen.getByRole('button', { name: 'Discharge' }));
    }

    it('offers all five outcomes — the doctor is never restricted the way the nurse now is (FLAG-045)', async () => {
      await openDischarge();

      const select = screen.getByLabelText('Outcome') as HTMLSelectElement;
      const values = Array.from(select.options).map(o => o.value);
      expect(values).toEqual(['ROUTINE', 'TRANSFERRED_OUT', 'AGAINST_MEDICAL_ADVICE', 'ABSCONDED', 'DECEASED']);
    });

    it('a routine discharge sends discharge_outcome=ROUTINE with no extra fields', async () => {
      dataActionMock.mockResolvedValue({ message: 'Patient discharged successfully' });
      await openDischarge();

      const submit = screen.getAllByRole('button', { name: 'Discharge' }).slice(-1)[0];
      expect(submit).not.toBeDisabled();
      fireEvent.click(submit);

      await waitFor(() => {
        expect(dataActionMock).toHaveBeenCalledWith(
          ENDPOINTS.ADMISSION_DISCHARGE(doctorAdmission.id),
          'POST',
          { discharge_outcome: 'ROUTINE' },
        );
      });
    });

    it("AGAINST_MEDICAL_ADVICE is submittable from the doctor's own dashboard — the ONE surface in the app where this outcome can complete (FLAG-042) — and sends no witnessed_by/reason field", async () => {
      dataActionMock.mockResolvedValue({ message: 'Patient discharged successfully' });
      await openDischarge();

      fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'AGAINST_MEDICAL_ADVICE' } });

      // No signer field of any kind — the acting user (this doctor) IS the
      // signature (apps/ward/services.py discharge_patient(); FLAG-042 —
      // backend #190 dropped `witnessed_by` outright, no replacement field).
      expect(screen.queryByLabelText('Signed by (doctor)')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Witnessed by')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Reason')).not.toBeInTheDocument();
      expect(await screen.findByLabelText('Reason (optional)')).toBeInTheDocument();

      // Unlike NurseDashboard's DischargePanel, this is NOT blocked — this
      // screen only renders for a signed-in DOCTOR, who IS a valid signer.
      const submit = screen.getAllByRole('button', { name: 'Discharge' }).slice(-1)[0];
      expect(submit).not.toBeDisabled();
      expect(screen.queryByText(/only a doctor can complete/i)).not.toBeInTheDocument();

      fireEvent.click(submit);

      await waitFor(() => {
        const call = dataActionMock.mock.calls.find(c => c[0] === ENDPOINTS.ADMISSION_DISCHARGE(doctorAdmission.id));
        expect(call).toBeDefined();
        const body = call![2] as Record<string, unknown>;
        expect(body.discharge_outcome).toBe('AGAINST_MEDICAL_ADVICE');
        expect(body).not.toHaveProperty('witnessed_by');
        expect(body).not.toHaveProperty('reason');
      });
    });

    it('a flat {error: ...} discharge refusal (no `details` wrapper) renders the backend\'s own message — verified against AdmissionViewSet.discharge, which never wraps a ValueError in `details`', async () => {
      dataActionMock.mockRejectedValue(
        new ClientApiError(400, { error: 'destination is required when discharge_outcome=TRANSFERRED_OUT.' }, 'destination is required when discharge_outcome=TRANSFERRED_OUT.'),
      );
      await openDischarge();

      fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'TRANSFERRED_OUT' } });
      fireEvent.change(screen.getByLabelText('Destination'), { target: { value: 'City General Hospital' } });
      fireEvent.click(screen.getAllByRole('button', { name: 'Discharge' }).slice(-1)[0]);

      expect(await screen.findByText('destination is required when discharge_outcome=TRANSFERRED_OUT.')).toBeInTheDocument();
    });

    it('DECEASED never uses success/celebratory styling on this screen either', async () => {
      dataActionMock.mockResolvedValue({ message: 'Patient discharged successfully' });
      await openDischarge();

      fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'DECEASED' } });
      expect(screen.queryAllByRole('button', { name: 'Discharge' })).toHaveLength(1);
      const recordButton = screen.getByRole('button', { name: 'Record outcome' });
      expect(recordButton.className).not.toMatch(/bg-primary/);
      expect(screen.getByText(/records the patient as deceased/i)).toBeInTheDocument();
    });

    it("a doctor's time of death is sent with a timezone offset, not the raw datetime-local string (FLAG-242 — shared with NurseDashboard's DischargePanel)", async () => {
      dataActionMock.mockResolvedValue({ message: 'Patient discharged successfully' });
      await openDischarge();

      fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'DECEASED' } });
      const recordButton = screen.getByRole('button', { name: 'Record outcome' });
      fireEvent.change(screen.getByLabelText('Time of death'), { target: { value: '2026-09-15T10:00' } });
      fireEvent.click(recordButton);

      // Same instant, expressed with an explicit offset — see the identical
      // assertion on NurseDashboard.test.tsx for why a computed value (not a
      // hardcoded literal) is used here.
      const expectedDeceasedAt = new Date('2026-09-15T10:00').toISOString();
      await waitFor(() => {
        expect(dataActionMock).toHaveBeenCalledWith(
          ENDPOINTS.ADMISSION_DISCHARGE(doctorAdmission.id),
          'POST',
          expect.objectContaining({ discharge_outcome: 'DECEASED', deceased_at: expectedDeceasedAt }),
        );
      });
      const sentPayload = dataActionMock.mock.calls.at(-1)?.[2] as Record<string, string>;
      expect(sentPayload.deceased_at).toMatch(/Z$|[+-]\d{2}:\d{2}$/);
      expect(sentPayload.deceased_at).not.toBe('2026-09-15T10:00');
    });
  });
});

/**
 * Pending doctor review (Build 4 — FLAG-045, backend FLAG-592/FLAG-574).
 *
 * GET /ward/admissions/?mine=true&needs_doctor_review=true — same
 * `AdmissionListSerializer` shape as the admissions table above, gaining
 * `needs_doctor_review`/`doctor_reviewed_by_name`/`doctor_reviewed_at` per
 * the fixed contract. These rows are DISCHARGED, not ACTIVE — the sharpest
 * way this could regress is a `status=ACTIVE` creeping onto this query,
 * which would make the section permanently, silently empty.
 */
describe('WARD-DOC-ADMISSIONS — pending doctor review (FLAG-045)', () => {
  const pendingDeceased: DoctorAdmission = {
    id: 'adm-pending-1',
    patient: { id: 'p-pending-1', healthclouda_id: 'HCL-PEND01', first_name: 'Emeka', last_name: 'Nnaji' },
    bed: { id: 'bed-p-1', bed_number: 'W-07', status: 'OCCUPIED', ward: { id: 'ward-p-1', name: 'General' }, room: null },
    status: 'DISCHARGED',
    admitted_at: '2026-09-14T08:00:00Z',
    admitted_by: { id: 'r-2', email: 'nurse2@demo.test', first_name: 'Amaka', last_name: 'Uche' },
    admission_reason: 'Chest pain.',
    discharged_at: '2026-09-16T22:00:00Z',
    length_of_stay: 2,
    admission_source: 'REFERRAL',
    attending_doctor: 'd1',
    attending_doctor_name: 'Emeka Okafor',
    needs_attending_doctor: false,
    needs_doctor_review: true,
    doctor_reviewed_by_name: null,
    doctor_reviewed_at: null,
    discharge_outcome: 'DECEASED',
    discharged_by_name: 'Amaka Uche',
    deceased_at: '2026-09-16T21:40:00Z',
    discovered_at: null,
    destination: '',
  };

  // Derives "still pending" from `dataActionMock`'s own call history rather
  // than a manually-flipped flag — a real backend would stop returning a row
  // the instant its `doctor-review/` POST is recorded, and deriving it this
  // way means the refetch this component fires right after that POST
  // resolves sees the update with no race to hand-time.
  function mockPendingBackend(pending: DoctorAdmission[] = [pendingDeceased]) {
    dataGetMock.mockImplementation((path: string) => {
      // FLAG-607: the page also asks for ?unassigned=true; none here.
      if (/[?&]unassigned=true\b/.test(path)) return Promise.resolve({ count: 0, next: null, previous: null, results: [] });
      if (path.startsWith(ENDPOINTS.ADMISSIONS) && /[?&]needs_doctor_review=true\b/.test(path)) {
        const reviewedIds = new Set(
          dataActionMock.mock.calls
            .map(c => String(c[0]))
            .filter(p => p.endsWith('/doctor-review/'))
            .map(p => p.match(/\/admissions\/([^/]+)\//)?.[1]),
        );
        const remaining = pending.filter(a => !reviewedIds.has(a.id));
        return Promise.resolve({ count: remaining.length, results: remaining });
      }
      if (path.startsWith(ENDPOINTS.ADMISSIONS)) {
        return Promise.resolve({ count: 0, results: [] });
      }
      return Promise.resolve({ count: 0, results: [] });
    });
  }

  it('the pending-reviews query never carries status=ACTIVE — these rows are DISCHARGED', async () => {
    mockPendingBackend();
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));

    await screen.findByText('Emeka Nnaji');
    const urls = urlsFor(ENDPOINTS.ADMISSIONS).filter(u => /[?&]needs_doctor_review=true\b/.test(u));
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.some(u => /[?&]status=ACTIVE\b/.test(u))).toBe(false);
  });

  it('labels the action "Confirm death" for a DECEASED row, POSTs to doctor-review/, and the row leaves the list on success', async () => {
    mockPendingBackend();
    dataActionMock.mockResolvedValue({ message: 'ok', admission: { ...pendingDeceased, needs_doctor_review: false } });
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));

    const button = await screen.findByRole('button', { name: 'Confirm death' });
    fireEvent.click(button);

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith(ENDPOINTS.ADMISSION_DOCTOR_REVIEW(pendingDeceased.id), 'POST', undefined);
    });

    // The row leaves the list once the mocked backend has recorded the
    // review — the section itself disappears rather than reading "reviewed".
    await waitFor(() => expect(screen.queryByText('Emeka Nnaji')).not.toBeInTheDocument());
  });

  // FLAG-050 — the doctor confirming a death sees who recorded it and when
  // it happened, not only when it was entered.
  it('says who recorded the death and the time of death', async () => {
    mockPendingBackend();
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));

    expect(await screen.findByText(/recorded by Amaka Uche/)).toBeInTheDocument();
    expect(screen.getByText(`Time of death: ${formatDateTime('2026-09-16T21:40:00Z')}`)).toBeInTheDocument();
  });

  it('says when an absconded patient was found missing', async () => {
    mockPendingBackend([{
      ...pendingDeceased, id: 'adm-pending-3', discharge_outcome: 'ABSCONDED',
      deceased_at: null, discovered_at: '2026-09-16T06:15:00Z',
    }]);
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));

    expect(await screen.findByText(`Found missing: ${formatDateTime('2026-09-16T06:15:00Z')}`)).toBeInTheDocument();
    expect(screen.queryByText(/Time of death/)).not.toBeInTheDocument();
  });

  it('labels the action "Mark reviewed" for an ABSCONDED row', async () => {
    mockPendingBackend([{ ...pendingDeceased, id: 'adm-pending-2', discharge_outcome: 'ABSCONDED' }]);
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Admissions' }));

    expect(await screen.findByRole('button', { name: 'Mark reviewed' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm death' })).not.toBeInTheDocument();
  });
});

/**
 * Discharge summaries a doctor can actually read (Build 4 — FLAG-045).
 *
 * GET /doctor/episodes/{id}/ gains `admission_summaries` alongside the
 * existing `discharge_summary` (the whole-case summary) — verified against
 * the fixed contract, section D. Neither field is sent by the LIST action.
 */
describe('Episode discharge summaries (FLAG-045)', () => {
  const summarised = {
    ...episode,
    id: 'ep-summary-1',
    discharge_summary: 'Recovered well after two ward stays.',
    admission_summaries: [
      {
        admission_id: 'adm-s-1',
        admitted_at: '2026-09-01T08:00:00Z',
        discharged_at: '2026-09-03T09:00:00Z',
        discharge_outcome: 'ROUTINE',
        discharge_summary: 'First stay — settled after observation.',
        discharged_by_name: 'Dr. Ada Obi',
        needs_doctor_review: false,
      },
      {
        admission_id: 'adm-s-2',
        admitted_at: '2026-09-10T08:00:00Z',
        discharged_at: '2026-09-12T09:00:00Z',
        discharge_outcome: 'ABSCONDED',
        discharge_summary: 'Left before formal discharge.',
        discharged_by_name: 'Nurse Chika Obi',
        needs_doctor_review: true,
      },
    ],
  };

  function mockEpisodeDetail() {
    dataGetMock.mockImplementation((path: string) => {
      if (path === ENDPOINTS.DOC_EPISODE(summarised.id)) {
        return Promise.resolve(summarised);
      }
      if (path.startsWith(ENDPOINTS.DOC_EPISODES)) {
        return Promise.resolve({ count: 1, results: [summarised] });
      }
      return Promise.resolve({ count: 0, results: [] });
    });
  }

  it('renders the whole-case discharge_summary and every admission_summaries entry — nowhere in the app did this before', async () => {
    mockEpisodeDetail();
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));
    await screen.findByText('Ifeoma Nwachukwu');

    fireEvent.click(screen.getByRole('button', { name: 'View' }));

    expect(await screen.findByText('Recovered well after two ward stays.')).toBeInTheDocument();
    expect(await screen.findByText('First stay — settled after observation.')).toBeInTheDocument();
    expect(await screen.findByText('Left before formal discharge.')).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Ada Obi/)).toBeInTheDocument();
    expect(screen.getByText(/Nurse Chika Obi/)).toBeInTheDocument();
  });

  it('sends discharge_summary when completing an episode — the backend already accepted it, nothing sent it', async () => {
    mockEpisodeDetail();
    dataActionMock.mockResolvedValue({ message: 'Episode marked as complete' });
    render(<DoctorDashboard user={user} initialStats={stats} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));
    await screen.findByText('Ifeoma Nwachukwu');

    // An exact-string match, not the regex `/Complete/i` used elsewhere in
    // this file — that regex also matches the "Completed" filter tab, and
    // relying on `findByRole` resolving before the row action mounts is what
    // let it get away with that. Waited for the patient's name above first,
    // so the row action genuinely exists by now.
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.change(await screen.findByLabelText(/Case summary/), {
      target: { value: 'Full case resolved.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Mark Complete' }));

    await waitFor(() => {
      expect(dataActionMock).toHaveBeenCalledWith(
        ENDPOINTS.DOC_EPISODE_COMPLETE(summarised.id),
        'POST',
        { discharge_summary: 'Full case resolved.' },
      );
    });
  });
});

describe('the Referrals page', () => {
  // Shape of `DoctorReferralListSerializer`: people are records, hospitals are names.
  const referral = {
    id: 'r-1',
    patient: { id: 'p-1', healthclouda_id: 'HCL-AAA111', first_name: 'Chidi', last_name: 'Eze' },
    referring_doctor: { id: 'd-9', first_name: 'Ngozi', last_name: 'Obi', full_name: 'Ngozi Obi' },
    referred_to_doctor: null,
    from_organization_name: 'Lagoon Clinic',
    to_organization_name: 'LUTH',
    is_internal: false,
    reason: 'Cardiology review',
    status: 'PENDING',
    created_at: '2026-12-29T10:00:00Z',
  };
  const colleague = { id: 'd-7', first_name: 'Bola', last_name: 'Ade', full_name: 'Bola Ade' };

  function openReferrals(row: object) {
    dataGetMock.mockImplementation((path: string) => Promise.resolve(
      path.startsWith(ENDPOINTS.DOC_REFERRALS)
        ? { count: 1, next: null, previous: null, results: [row] }
        : { count: 0, next: null, previous: null, results: [] },
    ));
    render(<DoctorDashboard user={user} initialStats={null} slug="demo-clinic" />);
    fireEvent.click(screen.getByRole('button', { name: 'Referrals' }));
  }

  it('names the hospital an outgoing referral went to', async () => {
    openReferrals(referral);
    expect(await screen.findByText('LUTH')).toBeInTheDocument();
  });

  it('names the colleague when it stayed inside the hospital', async () => {
    openReferrals({ ...referral, is_internal: true, referred_to_doctor: colleague });
    expect(await screen.findByText('Bola Ade')).toBeInTheDocument();
  });

  it('opens the incoming tab, and names the doctor who sent it', async () => {
    openReferrals(referral);
    fireEvent.click(await screen.findByText('Incoming'));
    expect(await screen.findByText('Ngozi Obi')).toBeInTheDocument();
  });
});
