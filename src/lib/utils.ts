/**
 * What an empty value shows: an en dash (FLAG-071, no em dashes on screen).
 * Defined once so tests that detect "a tile or cell rendered nothing" match
 * the real placeholder. When they each hard-coded it, moving it from an em
 * dash to an en dash silently stopped four of them from ever failing.
 */
export const EMPTY_VALUE = '–';

// Date / time
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return EMPTY_VALUE;
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return EMPTY_VALUE;
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// FLAG-046 (ward rota, build 6) — the same lesson FLAG-242 already paid for in
// `DischargePanel.tsx`'s `toDischargePayloadValue`: a `datetime-local` input's
// value ("2026-09-17T19:00") carries no timezone. The backend runs
// `TIME_ZONE='UTC'`, `USE_TZ=True`, so sending that raw string lets DRF assume
// the SERVER's zone, not the browser's — a shift typed as 19:00 in Lagos
// (WAT, UTC+1) would be stored as 19:00 UTC, i.e. 20:00 local, and shifts are
// kept as HISTORY, so a wrong instant here never self-corrects.
//
// `new Date(value)` parses a zone-less "YYYY-MM-DDTHH:mm" string as LOCAL
// time (standard JS date-string parsing, not a browser quirk), so
// `.toISOString()` converts it to the correct UTC instant with an explicit
// `Z` offset — exactly what DRF's `DateTimeField` needs to stop guessing.
export function localDateTimeToISOString(value: string): string {
  const asDate = new Date(value);
  return Number.isNaN(asDate.getTime()) ? value : asDate.toISOString();
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return EMPTY_VALUE;
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Names a person embedded in an API payload as a nested object.
 *
 * Staff-facing appointment payloads nest `patient`/`doctor`/`booked_by` objects;
 * the flat `patient_name` / `doctor_name` strings several components used to
 * read never existed, so those cells rendered blank against real data
 * (FLAG-213). Returns the em-dash placeholder rather than an empty string so a
 * missing person looks deliberate instead of looking like a broken cell.
 */
export function personName(
  p?: { first_name?: string; last_name?: string } | null,
): string {
  if (!p) return EMPTY_VALUE;
  const full = `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim();
  return full || EMPTY_VALUE;
}

/**
 * True when an ISO timestamp falls on the viewer's local calendar day.
 *
 * Exists because "today" filters have to be done client-side: `?today=true` was
 * invented and DRF ignores it silently (FLAG-004), so asking the server for
 * today's appointments returned every appointment under a heading that said
 * Today. Compares local date parts, not UTC — a 23:00 WAT appointment is still
 * today for the person looking at the screen.
 */
export function isToday(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return EMPTY_VALUE;
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

// String
export function initials(firstName?: string, lastName?: string): string {
  const f = firstName?.[0]?.toUpperCase() ?? '';
  const l = lastName?.[0]?.toUpperCase() ?? '';
  return `${f}${l}` || '?';
}

export function fullName(firstName?: string, lastName?: string): string {
  return [firstName, lastName].filter(Boolean).join(' ') || 'Unknown';
}

/**
 * Split a single `full_name` into the { firstName, lastName } pair `Avatar`
 * and `initials` expect. Several org-admin endpoints return one combined name
 * rather than the two fields `/auth/users/` gives, so without this the avatar
 * received `undefined` and fell back to '?'.
 *
 * Takes the FIRST TWO whitespace-separated parts and drops the rest, so
 * "Ada Grace Bello" → { firstName: 'Ada', lastName: 'Grace' } and the initials
 * are A + G. Imperfect for multi-part names but stable and never wrong about
 * the first initial, which is what a 28px circle actually shows. Note that
 * `lastName` is therefore a middle name for such people — fine for initials,
 * worth remembering before using it as a display surname anywhere.
 */
export function splitName(name?: string): { firstName?: string; lastName?: string } {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0], lastName: parts[1] };
}

export function truncate(str: string, max: number): string {
  return str.length > max ? `${str.slice(0, max)}…` : str;
}

// Role display

/** Keyed by the UPPERCASE `RoleEnum` that `/auth/users/` and `/auth/me/` return. */
const ROLE_LABELS: Record<string, string> = {
  DOCTOR: 'Doctor',
  NURSE: 'Nurse',
  RECEPTIONIST: 'Receptionist',
  PATIENT: 'Patient',
  ORGANIZATION_ADMIN: 'Org Admin',
  SUPERADMIN: 'Superadmin',
};

/**
 * The two endpoints genuinely disagree about role casing: `/auth/users/`
 * returns the uppercase `RoleEnum`, `/org-admin/staff/` returns lowercase
 * (see `OrgStaffMember` in `types/dashboard.ts`). Both reach this function.
 *
 * Case normalisation alone does NOT work, which is why this table is explicit:
 * `'org_admin'.toUpperCase()` is `ORG_ADMIN`, but the canonical key is
 * `ORGANIZATION_ADMIN` — the spellings differ by more than case, so an
 * uppercased lookup still misses and falls through to the raw value. That was
 * the bug: the Org Admin staff table shipped a Role column reading
 * `org_admin` / `doctor`.
 */
const ROLE_ALIASES: Record<string, string> = {
  doctor: 'DOCTOR',
  nurse: 'NURSE',
  receptionist: 'RECEPTIONIST',
  patient: 'PATIENT',
  org_admin: 'ORGANIZATION_ADMIN',
  organization_admin: 'ORGANIZATION_ADMIN',
  superadmin: 'SUPERADMIN',
};

/** The canonical uppercase role for any spelling the two endpoints use. */
export function canonicalRole(role: string): string {
  return ROLE_ALIASES[role.toLowerCase()] ?? role;
}

export function roleLabel(role: string): string {
  const canonical = canonicalRole(role);
  return ROLE_LABELS[canonical] ?? role;
}

/**
 * Strips the backend's trailing "Resend with <field>=true …" sentence before
 * a warning reaches a clinician. It is an API instruction: they have a
 * button, they are not composing a request by hand, and reading them a
 * parameter name is noise mid-shift.
 *
 * (It was also *wrong* on the emergency route until backend #221 — FLAG-601:
 * the on-duty refusal named `attending_doctor_override`, a field that route
 * did not declare. It declares it now; see EmergencyAdmitForm and
 * HandOverPanel.) Display-only — branch logic reads `details`, never this
 * text.
 */
export function withoutResendInstruction(message: string): string {
  return message.replace(/\s*Resend with \S+=true[^.]*\.\s*$/, '').trim() || message;
}

/** Today as `YYYY-MM-DD` here, not in UTC: in Lagos toISOString() is still yesterday until 01:00. */
export function todayLocal(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * Why a corrected date of birth cannot be saved, or null. A date input reports ''
 * while it is half typed, so a recorded date is never saved as blank, and a
 * two-digit year arrives as the year 0090.
 */
export function birthDateProblem(value: string, recorded: string): string | null {
  if (!value) return recorded ? 'Enter the full date of birth.' : null;
  if (value < '1900-01-01') return 'Enter the year in full, for example 1990.';
  if (value > todayLocal()) return 'The date of birth cannot be in the future.';
  return null;
}
