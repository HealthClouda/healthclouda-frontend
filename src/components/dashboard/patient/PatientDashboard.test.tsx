import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PatientDashboard } from './PatientDashboard';
import { ENDPOINTS } from '@/lib/config';
import { EMPTY_VALUE } from '@/lib/utils';
import type { User } from '@/types/auth';

/**
 * Pre-fix tests for CONTRACT-AUDIT PR 5 slice (PATIENT-1), written RED
 * against the buggy code per the pre-fix/post-fix discipline:
 *
 *  - PATIENT-1: `GET /patients/me/appointments/` shipped 2026-07-09
 *    (backend PR #65, verified live same day). The real contract:
 *    DRF envelope; filters `?status=` (case-insensitive) + `?date=YYYY-MM-DD`;
 *    item shape {id, organization: {name, slug}, doctor_name, scheduled_at,
 *    duration_minutes, status, reason, cancelled_at, cancellation_reason,
 *    created_at}. The dashboard still sends the invented `?upcoming=true`
 *    (silently ignored — GLOBAL-2) and renders pre-contract field names
 *    (`appointment_date` / `appointment_time` / `notes`) that don't exist
 *    → every row shows "–" for its date and drops org/reason entirely.
 */

// Sidebar/Header use next/navigation for logout — not under test here.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/demo-clinic/patient',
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

import { dataGet } from '@/lib/client-api';
const dataGetMock = vi.mocked(dataGet);

const user = {
  id: 'p1',
  email: 'patient@demo.test',
  first_name: 'Chidi',
  last_name: 'Nwosu',
  role: 'PATIENT',
  organization_slug: 'demo-clinic',
} as unknown as User;

// FLAG-231 / FLAG-232 — this fixture is the PUBLISHED `PatientDashboard`
// component (backend #161), not our old interface.
//
// 🔴 It used to read `{upcoming_appointments, active_episodes,
// pending_access_requests, unread_notifications}` — two of which this endpoint
// has never sent. That is FLAG-221 in miniature: the fixture was typed from the
// same wrong assumption as the component, so the suite agreed with the bug and
// stayed green while two tiles were guaranteed to render an em dash.
//
// ⚠️ `tsc` could not catch it either. The extra keys live on a named const
// rather than an inline object literal, so excess-property checking never
// applies, and the two fields the interface *does* require are present.
const stats = {
  active_episodes: 1,
  unread_notifications: 2,
  total_episodes: 4,
  completed_episodes: 3,
  last_visit_date: '2026-08-27',
  last_visit_organization: 'Demo Clinic',
};

const emptyPage = { count: 0, next: null, previous: null, results: [] };

// Real item shape — verified live 2026-07-09 against the seeded Docker backend.
const appointment = {
  id: '1d89df5a-4aec-4158-87f2-18c2cd815487',
  organization: { name: 'Demo Clinic', slug: 'demo-clinic' },
  doctor_name: 'Emeka Okafor',
  scheduled_at: '2026-07-02T10:30:00Z',
  duration_minutes: 30,
  status: 'COMPLETED',
  reason: 'Malaria symptoms',
  cancelled_at: null,
  cancellation_reason: '',
  created_at: '2026-07-09T22:02:21Z',
};

function mockAppointments(results: unknown[]) {
  dataGetMock.mockImplementation((path: string) =>
    path.startsWith(ENDPOINTS.PATIENT_APPOINTMENTS)
      ? Promise.resolve({ count: results.length, next: null, previous: null, results })
      : Promise.resolve(emptyPage),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  dataGetMock.mockResolvedValue(emptyPage);
});

describe('PATIENT-1 — overview upcoming-appointments query uses real filters', () => {
  it('requests ?status=scheduled (NOT the invented ?upcoming=, which DRF ignores)', async () => {
    render(<PatientDashboard user={user} initialStats={stats} />);

    await waitFor(() => {
      expect(dataGetMock).toHaveBeenCalledWith(
        expect.stringMatching(/patients\/me\/appointments\/.*[?&]status=scheduled/),
      );
    });
    // ?upcoming= is not implemented backend-side — sending it means the
    // "Upcoming" panel actually shows ALL appointments (GLOBAL-2 pattern).
    const upcomingCalls = dataGetMock.mock.calls.filter((c) => /[?&]upcoming=/.test(String(c[0])));
    expect(upcomingCalls).toHaveLength(0);
  });
});

describe('PATIENT-1 — appointments page renders the real contract fields', () => {
  it('shows doctor, org name, scheduled date/time and reason from the live shape', async () => {
    mockAppointments([appointment]);

    render(<PatientDashboard user={user} initialStats={stats} />);
    fireEvent.click(screen.getByRole('button', { name: 'Appointments' }));

    expect(await screen.findByText('Emeka Okafor')).toBeInTheDocument();
    // Date must come from `scheduled_at` (ISO datetime) — the old
    // `appointment_date` field doesn't exist and renders "–".
    expect(screen.getByText(/02 Jul 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Demo Clinic/)).toBeInTheDocument();
    expect(screen.getByText(/Malaria symptoms/)).toBeInTheDocument();
  });

  it('shows the cancellation reason on cancelled appointments', async () => {
    mockAppointments([{
      ...appointment,
      id: 'cx-1',
      status: 'CANCELLED',
      cancelled_at: '2026-07-01T09:00:00Z',
      cancellation_reason: 'Doctor unavailable',
    }]);

    render(<PatientDashboard user={user} initialStats={stats} />);
    fireEvent.click(screen.getByRole('button', { name: 'Appointments' }));

    expect(await screen.findByText(/Doctor unavailable/)).toBeInTheDocument();
  });

  it('filters by status via ?status= and resets to page 1', async () => {
    mockAppointments([appointment]);

    render(<PatientDashboard user={user} initialStats={stats} />);
    fireEvent.click(screen.getByRole('button', { name: 'Appointments' }));
    await screen.findByText('Emeka Okafor');

    fireEvent.click(screen.getByRole('button', { name: /^cancelled$/i }));

    await waitFor(() => {
      expect(dataGetMock).toHaveBeenCalledWith(
        expect.stringMatching(/patients\/me\/appointments\/.*[?&]status=cancelled/),
      );
    });
    // Filter switches must land on page 1 (usePaginatedList convention).
    const pagedFilterCalls = dataGetMock.mock.calls.filter((c) =>
      /status=cancelled.*[?&]page=/.test(String(c[0])),
    );
    expect(pagedFilterCalls).toHaveLength(0);
  });
});

/**
 * FLAG-231 / FLAG-232 — the stat-tile contract, asserted against the PUBLISHED
 * payload shape rather than against our own interface.
 *
 * 🔴 **This is the test that was missing.** `StatCard` renders `{value ?? '–'}`,
 * so a tile bound to a field the API never sends is an em dash, not an error —
 * and every other layer agreed with the bug: the old fixture carried the same
 * two phantom keys as the component (FLAG-221), and `tsc` cannot help because
 * excess-property checking does not apply to a named const.
 *
 * ⚠️ It must fail against the pre-fix component. It does: with `stats` shaped
 * like the real payload, "Upcoming Appts" read `stats.upcoming_appointments`,
 * got `undefined`, and rendered '–'. That is the RED this repo requires before
 * a fix counts (CLAUDE.md §5, and the discipline FLAG-221 exists to enforce).
 */
describe('FLAG-231 — overview stat tiles read fields the endpoint actually publishes', () => {
  // span(label) -> div.flex -> the StatCard root, which holds p.tabular-nums.
  //
  // `getAllByText` + a tag/class filter, not `getByText`: "Notifications" is BOTH
  // a tile label and the <h2> of the panel below it, so a bare lookup matches two
  // elements and throws. Only the tile label is an uppercase <span>.
  function tileValue(label: string): string {
    const span = screen
      .getAllByText(label)
      .find((el) => el.tagName === 'SPAN' && el.className.includes('uppercase'));
    if (!span) throw new Error(`no stat tile labelled "${label}"`);
    // The tile and its number, not a tag path (StatCard's markup changed in group 3c).
    const tile = span.closest('.rounded-card')!;
    return tile.querySelector('.tabular-nums')?.textContent?.trim() ?? '';
  }

  it('renders a real number in every tile — no em dash, no NaN', async () => {
    mockAppointments([appointment, { ...appointment, id: 'a2' }, { ...appointment, id: 'a3' }]);
    render(<PatientDashboard user={user} initialStats={stats} />);

    // "Upcoming Appts" is the envelope count of the list this page already
    // fetches and displays, not a stats field — so it settles asynchronously.
    await waitFor(() => expect(tileValue('Upcoming Appts')).toBe('3'));

    expect(tileValue('Active Episodes')).toBe('1');
    expect(tileValue('Notifications')).toBe('2');

    for (const label of ['Upcoming Appts', 'Active Episodes', 'Notifications']) {
      expect(tileValue(label), `tile "${label}" is bound to a field the API does not send`)
        .not.toMatch(new RegExp(`^(${EMPTY_VALUE}|—|NaN|undefined)$`));
    }
  });

  it('does not render the two tiles whose fields this endpoint never published', () => {
    render(<PatientDashboard user={user} initialStats={stats} />);
    // `pending_access_requests` has no published equivalent and was not
    // repointed at a plausible neighbour (the FLAG-222 rule). Access & Referrals
    // stays reachable from the sidebar nav, which is why removing the tile costs
    // the patient nothing.
    expect(screen.queryByText('Access Requests')).toBeNull();
  });

  it('reads no field that the published PatientDashboard component lacks', () => {
    // Guards the regression directly: if someone re-adds a phantom key to the
    // fixture to make a tile "work", this fails and says why.
    const published = new Set([
      'total_episodes', 'active_episodes', 'completed_episodes', 'last_visit_date',
      'last_visit_organization', 'current_admission', 'active_prescriptions',
      'active_instructions', 'organizations_visited', 'unread_notifications',
    ]);
    for (const key of Object.keys(stats)) {
      expect(published.has(key), `fixture key "${key}" is not in the published component`).toBe(true);
    }
  });
});

/**
 * FLAG-247 — the My Health table read the Doctor's episode shape.
 *
 * `GET /episodes/` is `EpisodeList` in the live schema (api-dev, 2026-09-26):
 * the complaint arrives as `chief_complaint_summary` and the close date as
 * `episode_end`. The page read `chief_complaint` and `closed_at`, which exist
 * only on `/doctor/episodes/`'s shape (and `closed_at` not even there), so both
 * columns rendered '–' for every patient. That looks like empty data, which is
 * why only the rendered baseline gave it away.
 */
describe('FLAG-247 — My Health renders the published EpisodeList shape', () => {
  // Published `EpisodeList` item: every field, and only those fields.
  const episode = {
    id: 'b0456b0d-1111-4c1c-9d1a-2f6c1b7e0a01',
    patient: { id: 'p1', healthclouda_id: 'HCL-0001', first_name: 'Chidi', last_name: 'Nwosu' },
    organization: { id: 'o1', name: 'Demo Clinic', org_id: 'ORG-1' },
    episode_type: 'OUTPATIENT',
    chief_complaint_summary: 'Recurring headaches',
    diagnosis_summary: '',
    status: 'COMPLETED',
    episode_start: '2026-08-27T09:00:00Z',
    episode_end: '2026-08-29T15:00:00Z',
  };

  it('shows the complaint from chief_complaint_summary and the close date from episode_end', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path.startsWith(ENDPOINTS.EPISODES)
        ? Promise.resolve({ count: 1, next: null, previous: null, results: [episode] })
        : Promise.resolve(emptyPage),
    );

    render(<PatientDashboard user={user} initialStats={stats} />);
    fireEvent.click(screen.getByRole('button', { name: 'My Health' }));

    expect(await screen.findByText('Recurring headaches')).toBeInTheDocument();
    expect(screen.getByText(/27 Aug 2026/)).toBeInTheDocument();
    expect(screen.getByText(/29 Aug 2026/)).toBeInTheDocument();
  });
});

/** Items as `/patients/me/access-requests/` and `/referrals/my-referrals/` send them, 2026-12-28. */
describe('Access & Referrals shows who asked and who referred', () => {
  function mockAccess() {
    dataGetMock.mockImplementation((path: string) => {
      const page = (item: unknown) => Promise.resolve({ count: 1, next: null, previous: null, results: [item] });
      if (path.startsWith(ENDPOINTS.PATIENT_ACCESS_REQUESTS)) {
        return page({ id: 'ar-1', organization_name: 'Other Clinic', reason: 'First visit', status: 'PENDING', created_at: '2026-08-27T21:16:03Z' });
      }
      if (path.startsWith(ENDPOINTS.PATIENT_REFERRALS)) {
        return page({
          id: 'r-1', letter_number: 'REF-DEM-2026-0001', status: 'ACCEPTED', reason: 'Specialist review', created_at: '2026-08-27T21:16:03Z',
          patient: { id: 'p1', healthclouda_id: 'HCL-0001', first_name: 'Chidi', last_name: 'Nwosu' },
          from_organization: { id: 'o1', name: 'Demo Clinic' },
          to_organization: { id: 'o2', name: 'Other Clinic' },
          referring_doctor: { id: 'd1', first_name: 'Emeka', last_name: 'Okafor', full_name: 'Emeka Okafor' },
        });
      }
      return Promise.resolve(emptyPage);
    });
  }

  it('names the hospital that asked for the records', async () => {
    mockAccess();
    render(<PatientDashboard user={user} initialStats={stats} />);
    fireEvent.click(screen.getByRole('button', { name: 'Access & Referrals' }));

    // data-label is what a phone shows beside each value, where the header row is hidden.
    expect(await screen.findByText('Other Clinic')).toHaveAttribute('data-label', 'Requested by');
  });

  it('opens the Referrals tab and names the doctor and the hospital', async () => {
    mockAccess();
    render(<PatientDashboard user={user} initialStats={stats} />);
    fireEvent.click(screen.getByRole('button', { name: 'Access & Referrals' }));
    fireEvent.click(screen.getByRole('button', { name: 'Referrals' }));

    expect(await screen.findByText('Emeka Okafor')).toHaveAttribute('data-label', 'Referred by');
    expect(screen.getByText('Other Clinic')).toHaveAttribute('data-label', 'Referred to');
  });
});

/**
 * DASH-6 spec — the welcome banner carries the patient's HealthClouda ID, on a
 * primary → primary-dark gradient.
 *
 * 🔴 RED against the pre-change component: it rendered a teal gradient and no
 * ID at all, so the lifetime identifier the product exists to give a patient
 * appeared nowhere on their own dashboard. The ID comes from
 * `GET /patients/me/` → `healthclouda_id` (PatientDetailSerializer).
 */
describe('DASH-6 — HealthClouda ID in the welcome banner', () => {
  const profile = { id: 'p1', healthclouda_id: 'HCL-7Q2K9D', first_name: 'Chidi', last_name: 'Nwosu' };

  it('shows the HCL ID from the server-fetched profile without a client request for it', async () => {
    render(<PatientDashboard user={user} initialStats={stats} initialProfile={profile} />);

    expect(screen.getByTestId('patient-hcl-id')).toHaveTextContent('HCL-7Q2K9D');
    expect(screen.getByText('HealthClouda ID')).toBeInTheDocument();
    await waitFor(() => expect(dataGetMock).toHaveBeenCalled());
    const meCalls = dataGetMock.mock.calls.filter((c) => String(c[0]) === ENDPOINTS.PATIENT_ME);
    expect(meCalls).toHaveLength(0);
  });

  it('falls back to a client fetch of /patients/me/ when the server render had no profile', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path === ENDPOINTS.PATIENT_ME ? Promise.resolve(profile) : Promise.resolve(emptyPage),
    );
    render(<PatientDashboard user={user} initialStats={stats} initialProfile={null} />);

    expect(await screen.findByTestId('patient-hcl-id')).toHaveTextContent('HCL-7Q2K9D');
    expect(dataGetMock).toHaveBeenCalledWith(ENDPOINTS.PATIENT_ME);
  });

  it('renders no ID chip, and nothing that could be mistaken for one, when the profile cannot be read', async () => {
    dataGetMock.mockImplementation((path: string) =>
      path === ENDPOINTS.PATIENT_ME ? Promise.reject(new Error('boom')) : Promise.resolve(emptyPage),
    );
    render(<PatientDashboard user={user} initialStats={stats} />);

    await waitFor(() => expect(dataGetMock).toHaveBeenCalledWith(ENDPOINTS.PATIENT_ME));
    await waitFor(() => expect(screen.queryByText('HealthClouda ID')).toBeNull());
    expect(screen.queryByTestId('patient-hcl-id')).toBeNull();
  });

  it('uses the brand primary gradient, not teal', () => {
    render(<PatientDashboard user={user} initialStats={stats} initialProfile={profile} />);
    const banner = screen.getByText('Welcome back,').closest('div.rounded-2xl') as HTMLElement;
    expect(banner.className).toContain('from-primary');
    expect(banner.className).not.toMatch(/teal/);
  });

  // #165 review (@Qeeyat): faded white (/70, /80) and a banner starting at
  // `primary` (#0075ff) measured 2.7–4.2:1 — below WCAG AA. The fix is a
  // darker gradient (>= 5.98:1 for white) and solid white text throughout.
  it('keeps banner text at AA contrast: darker gradient, no faded text, no chip fill', () => {
    render(<PatientDashboard user={user} initialStats={stats} initialProfile={profile} />);
    const banner = screen.getByText('Welcome back,').closest('div.rounded-2xl') as HTMLElement;

    expect(banner.className).toContain('from-primary-dark');
    const textClasses = Array.from(banner.querySelectorAll('p, h2')).map((el) => el.className).join(' ');
    expect(textClasses).not.toMatch(/text-white\/\d+/);
    const chip = screen.getByTestId('patient-hcl-id').parentElement as HTMLElement;
    expect(chip.className).not.toMatch(/bg-white\/\d+/);
  });

  it('keeps the empty-appointments hint readable on the chip background', async () => {
    render(<PatientDashboard user={user} initialStats={stats} initialProfile={profile} />);
    const hint = await screen.findByText('Your next appointment will appear here');
    expect(hint.className).toContain('text-primary-dark');
    expect(hint.className).not.toMatch(/text-primary\/\d+/);
  });
});
