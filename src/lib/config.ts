/**
 * HealthClouda — Global Configuration
 * ─────────────────────────────────────────────────────────────
 * RULES:
 *  1. This is the ONLY file where URLs and constants live.
 *  2. Never hardcode API URLs or endpoint strings outside this file.
 *  3. To switch environments, set NEXT_PUBLIC_API_URL in .env.local
 *     (or in the Vercel dashboard per environment).
 * ─────────────────────────────────────────────────────────────
 */

// ── API base URL ───────────────────────────────────────────────
// Set NEXT_PUBLIC_API_URL in .env.local for local dev.
// Set it in the Vercel dashboard PER ENVIRONMENT — one deployment cannot serve
// more than one backend tier, because this value is baked in at build time.
//
// A4: a missing value must FAIL THE BUILD, not fall back. A deployed build that
// silently pointed at localhost would render fine and then fail every request,
// presenting as "the backend is down" rather than as the config error it is.
/**
 * Resolves the API base URL, throwing when it is missing outside development.
 *
 * Takes plain arguments rather than reading `process.env` itself: Next inlines
 * `process.env.NEXT_PUBLIC_*` only where it appears as a literal in the source,
 * so the literal read has to stay at module scope below. Passing the env object
 * into a function would break the client bundle silently.
 */
export function resolveApiBaseUrl(
  configured: string | undefined,
  nodeEnv: string | undefined,
): string {
  if (configured) return configured;
  if (nodeEnv !== 'development' && nodeEnv !== 'test') {
    throw new Error(
      'NEXT_PUBLIC_API_URL is not set. Every deployed environment must set it ' +
        'explicitly — dev → https://api-dev.healthclouda.com/api/v1, ' +
        'beta → https://api-beta.healthclouda.com/api/v1. There is no fallback ' +
        'outside local development: one build serves exactly one backend tier.',
    );
  }
  return 'http://localhost:8000/api/v1';
}

export const API_BASE_URL = resolveApiBaseUrl(
  process.env.NEXT_PUBLIC_API_URL,
  process.env.NODE_ENV,
);

// ── Token / cookie keys ────────────────────────────────────────
// NOTE: Phase 1 (auth migration) will move these to httpOnly cookies.
// These keys are kept for reference during migration.
export const TOKEN_KEYS = {
  ACCESS: 'hc_access_token',
  REFRESH: 'hc_refresh_token',
  USER: 'hc_user',
} as const;

// ── API endpoints ──────────────────────────────────────────────
/**
 * FLAG-073 / backend FLAG-625: request header marking a request the page made
 * on its own (live-update polling), not a person. The backend does not count
 * it as activity. Set by `client-api.ts`, forwarded by `/api/data` and
 * `/api/auth/refresh`; see `dataGet`'s `background` option.
 */
export const BACKGROUND_HEADER = 'X-HC-Background';

export const ENDPOINTS = {
  // ── Auth ──────────────────────────────────────────────────
  LOGIN: '/auth/login/',
  LOGIN_ADMIN: '/auth/login/admin/',
  LOGIN_ORG: (slug: string) => `/auth/login/${slug}/`,
  LOGOUT: '/auth/logout/',
  REFRESH: '/auth/refresh/',
  ME: '/auth/me/',
  FORGOT_PW: '/auth/forgot-password/',
  VERIFY_OTP: '/auth/verify-otp/',
  RESEND_OTP: '/auth/resend-otp/',
  RESET_PW: '/auth/reset-password/',
  CHANGE_PW: '/auth/change-password/',
  SETUP_PW_VALIDATE: '/auth/setup-password/validate/',
  SETUP_PW: '/auth/setup-password/',
  // Public self-service re-request of an expired invite link (backend #68,
  // #66 follow-up). Anti-enumeration: always a generic 200.
  SETUP_PW_RESEND: '/auth/setup-password/resend/',
  TOGGLE_DUTY: '/auth/me/toggle-duty/',
  // Build 5 (idle sign-out / 12h session cap / duty-as-off-only, FLAG-044).
  // Counts as activity; refused with SESSION_IDLE_EXPIRED /
  // SESSION_MAX_AGE_EXPIRED once the session has already lapsed. Fire ONLY on
  // real interaction (`useHeartbeat`) — never on a timer, or an abandoned ward
  // computer stays signed in forever, which is the exact threat this build
  // exists to close.
  HEARTBEAT: '/auth/me/heartbeat/',

  // ── Public / org ───────────────────────────────────────────
  CONTACT_FORM: '/contact/contact-form/',
  ORG_BY_SLUG: (slug: string) => `/org/by-slug/${slug}/`,
  // ORG_ANNOUNCEMENTS removed 2026-07-13: the route never existed on the
  // backend (verified live vs prod schema) — re-add when backend#69 ships.
  ORG_CONTACT: (slug: string) => `/org/${slug}/contact/`,

  // ── Shared ─────────────────────────────────────────────────
  // ⚠️ Use this for episode CREATE, not DOC_EPISODES. /doctor/episodes/ is
  // the doctor-scoped LIST, and it documents no request body at all; this
  // viewset is fully specified and its description states "Create episode
  // (doctor/nurse)" (live schema, 2026-08-24). See FLAG-218.
  EPISODES: '/episodes/',
  STAFF_NOTIFS: '/auth/me/notifications/',
  STAFF_UNREAD: '/auth/me/notifications/unread-count/',
  // Counts only, no patient details; polled as a background request (FLAG-073).
  STAFF_UPDATES: '/auth/me/updates/',
  STAFF_NOTIF_READ: (id: string) => `/auth/me/notifications/${id}/read/`,

  // ── Patient ────────────────────────────────────────────────
  PATIENT_ME: '/patients/me/',
  PATIENT_DASHBOARD: '/patients/me/dashboard/',
  // Shipped 2026-07-09 (PATIENT-1) — DRF envelope; ?status= (case-insensitive)
  // + ?date=YYYY-MM-DD; spans ALL orgs the patient has visited.
  PATIENT_APPOINTMENTS: '/patients/me/appointments/',
  PATIENT_NOTIFS: '/patients/me/notifications/',
  PATIENT_UNREAD: '/patients/me/notifications/unread-count/',
  PATIENT_READ_ALL: '/patients/me/notifications/read-all/',
  PATIENT_NOTIF_READ: (id: string) => `/patients/me/notifications/${id}/read/`,
  PATIENT_ACCESS_REQUESTS: '/patients/me/access-requests/',
  PATIENT_ACCESS_REQUEST: (id: string) => `/patients/me/access-requests/${id}/`,
  PATIENT_REFERRALS: '/referrals/my-referrals/',
  PATIENT_REFERRAL_DETAIL: (uuid: string) => `/referrals/${uuid}/`,
  PATIENT_REFERRAL_LETTER: (uuid: string) => `/referrals/${uuid}/download-letter/`,

  // ── Receptionist ───────────────────────────────────────────
  REC_STATS: '/receptionist/dashboard/stats/',
  REC_PATIENT_SEARCH: '/receptionist/patients/search/',
  REC_ACCESS_REQUESTS: '/receptionist/access-requests/',
  REC_ACCESS_RESPOND: '/receptionist/access-requests/respond/',
  REC_DOCTORS_ON_DUTY: '/receptionist/doctors/on-duty/',
  REC_ASSIGN_DOCTOR: '/receptionist/assign-doctor/',
  REC_EMERGENCY_BEDS: '/receptionist/emergency-beds/',
  REC_CHECK_INS: '/receptionist/check-ins/',
  REC_CHECK_IN: (id: string) => `/receptionist/check-ins/${id}/`,
  REC_APPOINTMENTS: '/receptionist/appointments/',
  REC_APPOINTMENT: (id: string) => `/receptionist/appointments/${id}/`,
  REC_REFERRALS: '/referrals/received/',
  // FLAG-220: accepting/declining a referral is the RECEIVING org's
  // ORGANIZATION_ADMIN — "a doctor can no longer self-accept", stated verbatim in
  // the live schema. 🪤 The doctor-namespaced twins
  // (/doctor/referrals/<id>/accept/) carry the SAME rule, so scoping work from
  // path names gets this exactly backwards. Use these generic ones.
  ORG_ADMIN_REFERRALS: '/referrals/received/',
  REFERRAL_ACCEPT: (id: string) => `/referrals/${id}/accept/`,
  REFERRAL_DECLINE: (id: string) => `/referrals/${id}/decline/`,
  // POST /referrals/ — `ReferralViewSet.create` (backend `apps/referrals/views.py:107`).
  // Read from source, not the schema (they agree here, but this endpoint's
  // siblings have been wrong before — FLAG-220). Its own docstring says "This
  // path is external-only (cross-org)"; `CanManageReferrals` restricts the
  // action to `role == 'DOCTOR'` (or SUPERADMIN). Deliberately not the
  // doctor-namespaced twin `POST /doctor/referrals/` (`DOC_REFERRALS`,
  // `apps/patients/doctor_views.py:596`), which also supports internal
  // same-org referrals — out of scope here; see FLAG-027 (no directory
  // endpoint existed yet for a doctor to pick a target org OR a colleague —
  // the org half is now closed by FLAG-566/REFERRAL_TARGET_ORGANIZATIONS
  // below; picking a colleague for an internal referral is still open).
  REFERRAL_CREATE: '/referrals/',
  // GET /referrals/target-organizations/?search= — FLAG-566 (backend PR #181,
  // `ReferralViewSet.target_organizations`). The fix for the FLAG-027 gap
  // above: paginated (20/page), `search` matches name OR city, DOCTOR/
  // ORGANIZATION_ADMIN only, never the caller's own org, active only — and a
  // backend test feeds every row this returns into the real
  // `validate_to_organization`, so any row it offers is guaranteed not to
  // 400 on submit.
  REFERRAL_TARGET_ORGANIZATIONS: '/referrals/target-organizations/',
  // POST /referrals/{id}/regenerate-letter/ — D9/FLAG-565 (backend PR #180).
  // Rebuilds a letter whose generation failed on create; sending org only
  // (DOCTOR or ORGANIZATION_ADMIN); 503 if generation fails again.
  REFERRAL_REGENERATE_LETTER: (id: string) => `/referrals/${id}/regenerate-letter/`,
  REC_NOTIFY_DOCTORS: (id: string) => `/receptionist/referrals/${id}/notify-doctors/`,
  // D4. `/patients/` is the shared patient CRUD viewset, NOT a receptionist
  // route — its schema description spells out the role rules verbatim:
  //   CREATE (POST):        SUPERADMIN, RECEPTIONIST only
  //   UPDATE (PUT/PATCH):   RECEPTIONIST -> contact info only
  // (read from the live schema 2026-08-24; see FLAG-217 on where this API
  // hides its permissions and query params).
  PATIENTS: '/patients/',
  PATIENT: (id: string) => `/patients/${id}/`,
  // Generic, ORG-SCOPED patient search — apps/patients/views.py
  // PatientViewSet.search. All staff (incl. NURSE) can call it, unlike the
  // receptionist's GLOBAL /receptionist/patients/search/ below. See the
  // OrgVisiblePatient type for the scoping gap this carries.
  PATIENTS_SEARCH: '/patients/search/',
  REC_SEND_PORTAL_INVITE: (id: string) => `/receptionist/patients/${id}/send-portal-invite/`,
  CREATE_PATIENT: '/patients/',

  // Build 2 PR B (backend FLAG-373) — the duplicate-patient merge queue.
  // apps/patients/merge_views.py PatientMergeRequestViewSet, mounted on its
  // own SimpleRouter BEFORE the empty-prefix patient router.
  //
  // ⚠️ Reception FLAGS, an ORG_ADMIN confirms — the list and create are open
  // to both (IsReceptionistOrOrgAdmin), but confirm/reject/undo are gated to
  // ORGANIZATION_ADMIN and SUPERADMIN inside the view (`_require_admin`).
  // That two-person rule is the point of the feature, not an accident of
  // permissions: the person who spotted the duplicate is not the person who
  // decides it is one.
  PATIENT_MERGE_REQUESTS: '/patients/merge-requests/',
  PATIENT_MERGE_REQUEST: (id: string) => `/patients/merge-requests/${id}/`,
  PATIENT_MERGE_CONFIRM: (id: string) => `/patients/merge-requests/${id}/confirm/`,
  PATIENT_MERGE_REJECT: (id: string) => `/patients/merge-requests/${id}/reject/`,
  PATIENT_MERGE_UNDO: (id: string) => `/patients/merge-requests/${id}/undo/`,

  // ── Nurse ──────────────────────────────────────────────────
  NURSE_STATS: '/nurse/dashboard/stats/',
  NURSE_WARDS_OVERVIEW: '/nurse/wards/overview/',
  NURSE_MY_PATIENTS: '/nurse/my-patients/',
  NURSE_VITALS: (id: string) => `/nurse/patients/${id}/vitals/`,

  // ── Doctor ─────────────────────────────────────────────────
  DOC_STATS: '/doctor/dashboard/stats/',
  DOC_MY_PATIENTS: '/doctor/my-patients/',
  DOC_EPISODES: '/doctor/episodes/',
  DOC_EPISODE: (id: string) => `/doctor/episodes/${id}/`,
  DOC_EPISODE_COMPLETE: (id: string) => `/doctor/episodes/${id}/complete/`,
  DOC_PRESCRIPTIONS: '/doctor/prescriptions/',
  DOC_PRESCRIPTION_CANCEL: (id: string) => `/doctor/prescriptions/${id}/cancel/`,
  DOC_REFERRALS: '/doctor/referrals/',
  DOC_REFERRAL: (id: string) => `/doctor/referrals/${id}/`,
  DOC_REFERRALS_IN: '/doctor/referrals/incoming/',
  DOC_REFERRALS_OUT: '/doctor/referrals/outgoing/',
  DOC_APPOINTMENTS: '/doctor/appointments/',
  DOC_APPOINTMENT: (id: string) => `/doctor/appointments/${id}/`,
  DOC_VITALS: (id: string) => `/doctor/patients/${id}/vitals/`,
  DOC_VITALS_HISTORY: (id: string) => `/doctor/patients/${id}/vitals/history/`,
  // FLAG-060 / backend FLAG-617 (#243): the signed-in doctor's own reception
  // check-ins for a day (?date=, default today; ?status=), `{count, results}`
  // of the same row shape as REC_CHECK_INS. PATCH takes only `status`:
  // IN_PROGRESS | COMPLETED | NO_SHOW. Another doctor's check-in is 404.
  DOC_QUEUE: '/doctor/queue/',
  DOC_QUEUE_ITEM: (id: string) => `/doctor/queue/${id}/`,

  // ── Ward / Bed / Admissions (shared) ───────────────────────
  // Read access verified live for a NURSE token 2026-08-19: GET /ward/beds/
  // → 200 (7 beds with status + current_patient), GET /ward/admissions/ → 200.
  // The WRITE side (POST /ward/admissions/, .../discharge/, .../transfer/) is
  // documented in the schema but its permission for a nurse is unverified —
  // see FLAG-211 before wiring any of it up.
  WARDS: '/ward/',
  WARD: (id: string) => `/ward/${id}/`,
  WARD_BEDS: '/ward/beds/',
  WARD_BED: (id: string) => `/ward/beds/${id}/`,
  WARD_ROOMS: '/ward/rooms/',
  // FLAG-040/042 (doctor admissions page, 2026-09-15 contract): append
  // `?mine=true` for a DOCTOR to restrict this list to admissions where the
  // caller is the attending_doctor OR episode.doctor. `apps/ward/models.py
  // admissions_for_doctor()` is the single definition, shared by
  // `AdmissionViewSet.get_queryset` and the doctor dashboard's "Admissions
  // Under Care" stat tile — the two must never disagree. Backend #207
  // (this contract) merged to `develop` 2026-09-15.
  ADMISSIONS: '/ward/admissions/',
  ADMISSION: (id: string) => `/ward/admissions/${id}/`,
  // Build 2 (FLAG-575) — the emergency admission as ONE call, closing
  // FLAG-243. apps/ward/views.py EmergencyAdmissionView, NURSE + DOCTOR
  // (CanManageAdmissions). Replaces the old chained POST /episodes/ then
  // POST /ward/admissions/ — see EmergencyAdmissionRequest in
  // types/dashboard.ts for the full contract.
  WARD_EMERGENCY_ADMISSIONS: '/ward/emergency-admissions/',
  // A-2b (emergency admission): DOCTORs in the caller's org, for the
  // attending-doctor picker. Bare array, on-duty first — apps/ward/views.py
  // AttendingDoctorListView. NURSE-accessible (CanManageAdmissions).
  WARD_ATTENDING_DOCTORS: '/ward/attending-doctors/',
  // Discharge/reassign — EXISTING resource (POST /ward/admissions/{id}/discharge/
  // already ships), reassign-doctor is the new PART 2 action alongside it.
  ADMISSION_DISCHARGE: (id: string) => `/ward/admissions/${id}/discharge/`,
  ADMISSION_REASSIGN_DOCTOR: (id: string) => `/ward/admissions/${id}/reassign-doctor/`,
  // Build 4 (FLAG-045) — DOCTOR-only, empty body. Clears `needs_doctor_review`
  // on an admission a NURSE discharged as ABSCONDED/DECEASED (backend
  // FLAG-592/574). One endpoint for both "Confirm death" and "Mark reviewed".
  ADMISSION_DOCTOR_REVIEW: (id: string) => `/ward/admissions/${id}/doctor-review/`,
  // ⚠️ PART 2 (2026-09-12 contract addendum) — ward.AdmissionRequest. NOT YET
  // BUILT on the parallel backend branch as of this write (verified: `git
  // status` on healthclouda-backend shows only apps/ward/{models,serializers,
  // urls,views}.py touched, all for the EMERGENCY path). Paths below are read
  // straight off the contract's "API surface" section, not source.
  ADMISSION_REQUESTS: '/ward/admission-requests/',
  ADMISSION_REQUEST: (id: string) => `/ward/admission-requests/${id}/`,
  ADMISSION_REQUEST_ACCEPT: (id: string) => `/ward/admission-requests/${id}/accept/`,
  ADMISSION_REQUEST_DECLINE: (id: string) => `/ward/admission-requests/${id}/decline/`,

  // Ward rota (build 6, FLAG-046) — ward.Shift. Contract fixed 2026-09-17
  // Backend: HealthClouda/healthclouda-backend#216, merged and deployed
  // 2026-09-17. Verified live on the api-dev schema, with typed WardShift /
  // WardShiftHandoverResponse components.
  // GET: any staff of the org, paginated, `?ward_id=`/`?current=true`/`?date=`.
  // POST/PATCH/DELETE: ORG_ADMIN only. hand-over: ORG_ADMIN or the nurse
  // currently in charge on that shift.
  SHIFTS: '/ward/shifts/',
  SHIFT: (id: string) => `/ward/shifts/${id}/`,
  SHIFT_HAND_OVER: (id: string) => `/ward/shifts/${id}/hand-over/`,

  // ── Org Admin ──────────────────────────────────────────────
  ORG_ADMIN_STATS: '/org-admin/dashboard/stats/',
  ORG_ADMIN_ACTIVITY: '/org-admin/activity/',
  ORG_ADMIN_STAFF: '/org-admin/staff/',
  // FLAG-207: ORG_ADMIN_STAFF_MEMBER used to point at `/org-admin/staff/<id>/`,
  // which does not exist in the live schema (verified 2026-08-17) and had zero
  // consumers — removed rather than fixed to a guess. The only staff-detail
  // mutation the schema documents is the status endpoint below.
  ORG_ADMIN_STAFF_STATUS: (id: string) => `/org-admin/staff/${id}/status/`,
  ORG_ADMIN_PATIENTS: '/org-admin/patients/',
  ORG_ADMIN_WARDS_OVERVIEW: '/org-admin/wards/overview/',
  ORG_ADMIN_BEDS: '/org-admin/beds/',
  ORG_ADMIN_ACCESS_REQUESTS: '/org-admin/access-requests/',
  // A6/ORGADMIN-1: `/org-admin/access-requests/<id>/review/` was REMOVED by the
  // backend as a security fix — it let an org admin approve access to a
  // patient's records while bypassing that patient's consent. Do not re-add it.
  // The list above is read-only oversight; approving is the patient's decision,
  // made via the emailed consent link or in-app (DASH-6).
  ORG_ADMIN_SETTINGS: '/org-admin/settings/',

  // ── Superadmin ─────────────────────────────────────────────
  SA_STATS: '/superadmin/dashboard/',
  SA_SYSTEM_HEALTH: '/superadmin/health/',
  SA_ACTIVITY: '/superadmin/activity/',
  SA_ORGS: '/org/',
  SA_ORG: (id: string) => `/org/${id}/`,
  SA_ORG_SUSPEND: (id: string) => `/superadmin/organizations/${id}/suspend/`,
  SA_ORG_ACTIVATE: (id: string) => `/superadmin/organizations/${id}/activate/`,
  SA_ORG_VERIFY: (id: string) => `/superadmin/organizations/${id}/verify/`,
  SA_ORG_CREDENTIALS: (id: string) => `/superadmin/organizations/${id}/credentials/`,
  SA_ORG_CREDENTIAL_FILE: (id: string, cid: string) => `/superadmin/organizations/${id}/credentials/${cid}/file/`,
  SA_PATIENTS: '/superadmin/patients/',
  SA_PATIENT: (id: string) => `/superadmin/patients/${id}/`,
  SA_USERS: '/auth/users/',
  SA_USER: (id: string) => `/auth/users/${id}/`,
  // Body {reason}, required (backend #325).
  SA_USER_SUSPEND: (id: string) => `/auth/users/${id}/suspend/`,
  SA_USER_ACTIVATE: (id: string) => `/auth/users/${id}/activate/`,
  // Emails the user a one-time link (backend #309, FLAG-252).
  SA_USER_SEND_RESET: (id: string) => `/auth/users/${id}/send-password-reset/`,
  SA_USER_RESEND_SETUP: (id: string) => `/auth/users/${id}/resend-setup-email/`,
  SA_AUDIT: '/audit/logs/',
  SA_ACCESS_LOGS: '/audit/access-logs/',
  SA_NOTIFS: '/auth/me/notifications/',
  SA_CONTACT_LIST: '/contact/contact-list/',
  // Group 4c (backend #326): "unread" = not handled yet.
  SA_CONTACT_UNREAD: '/contact/contact-list/unread-count/',
  SA_CONTACT_HANDLED: (id: string) => `/contact/${id}/handled/`,
  SA_CONTACT_REPLY: (id: string) => `/contact/${id}/reply/`,
  SA_ORG_CONTACTS: '/org/contacts/',
} as const;

// ── Roles (must match what the backend returns) ────────────────
export const ROLES = {
  SUPERADMIN: 'SUPERADMIN',
  ORG_ADMIN: 'ORGANIZATION_ADMIN',
  DOCTOR: 'DOCTOR',
  NURSE: 'NURSE',
  RECEPTIONIST: 'RECEPTIONIST',
  PATIENT: 'PATIENT',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

// ── UI constants ───────────────────────────────────────────────
export const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

// ── Reserved URL paths (cannot be org slugs) ──────────────────
// Keep in sync with Next.js app directory structure.
export const RESERVED_PATHS = new Set([
  'signin',
  'superadmin',
  // FLAG-210: the patient portal is slug-less (the apex is marketing + patient
  // login), so an org registering the slug `patient` would shadow it.
  'patient',
  'assets',
  'forgot-password',
  'check-email',
  'reset-password',
  'password-success',
  'set-password',
  // FLAG-611: the forced (and only) password-change page.
  'change-password',
  'access-request',
  '404',
  'api',
  '_next',
]);