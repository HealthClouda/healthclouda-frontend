// ─── Stats ────────────────────────────────────────────────────

// GET /superadmin/dashboard/ — CAPTURED LIVE 2026-08-29 (FLAG-222), not inferred:
//   {"total_users":17,"total_orgs":3,"monthly_revenue":0,"active_records":18,
//    "users_trend":null,"users_trend_up":null,"orgs_trend":null,"orgs_trend_up":null,
//    "revenue_trend":null,"revenue_trend_up":null,"records_trend":null,"records_trend_up":null}
//
// The previous version declared total_organizations / active_organizations /
// total_patients / new_orgs_this_month / total_staff — the endpoint sends NONE
// of those, so three of the four stat tiles rendered a permanent '–' while the
// table directly beneath one of them listed three organisations.
//
// ⚠️ `active_records` is NOT a patient count. Measured the same day:
// active_records = 18 while GET /patients/ reports count = 30. Mapping it to the
// "Total Patients" tile by name-similarity would have replaced a visible gap
// with an invisible wrong number.
//
// The schema is no help here — /superadmin/dashboard/ documents "200: No
// response body" and only *claims* in prose to "match the frontend contract".
export interface SuperadminStats {
  total_users: number;
  total_orgs: number;
  // FLAG-051: added by the backend for issue #158 — organisations with
  // is_active=True, and a count of patients (not episodes — `active_records`
  // is an episode count). Verified in apps/superadmin/views.py on `develop`.
  active_organizations: number;
  total_patients: number;
  monthly_revenue?: number;
  active_records?: number;
  // Trend fields are all null on api-dev today; typed so nobody re-invents them.
  // ⚠️ The backend builds these as a formatted string (`f"{change:+.1f}%"`),
  // never a number — verified in apps/superadmin/views.py and the live schema
  // ("users_trend  string  nullable"). Typed as `number` here would be the same
  // bug this file exists to fix, just not yet triggered because nothing renders
  // these fields today.
  users_trend?: string | null;
  users_trend_up?: boolean | null;
  orgs_trend?: string | null;
  orgs_trend_up?: boolean | null;
}

// GET /superadmin/health/ — backend #294. Answers 503 with
// this same body when any service errors, so read it from ClientApiError.data too.
export interface ServiceCheck {
  status: 'ok' | 'error' | 'not_configured';
  error?: string;
}

export interface SystemHealth {
  status: 'healthy' | 'unhealthy';
  timestamp: string;
  services: { database: ServiceCheck; cache: ServiceCheck; worker: ServiceCheck; storage: ServiceCheck };
  system?: { python_version: string; django_version: string };
}

// A superadmin's reply, sent by email from inside the app (backend #326).
// email_sent_at stays null until the provider accepted it.
export interface ContactReply {
  id: string;
  body: string;
  sent_by_name: string | null;
  created_at: string;
  email_sent_at: string | null;
}

// GET /contact/contact-list/ (SUPERADMIN, paginated, newest first): a website
// contact-form submission. created_at since backend #295; handled state and
// replies since backend #326 (group 4c). `?handled=true|false` filters.
export interface ContactMessage {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  message: string;
  created_at: string;
  handled_at: string | null;
  handled_by_name: string | null;
  replies: ContactReply[];
}

// GET /auth/me/notifications/ (any staff role, paginated, newest first).
export interface StaffNotificationItem {
  id: string;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

// GET /org-admin/dashboard/stats/ — CAPTURED LIVE 2026-08-19, not inferred:
//   {"total_staff":4,"active_patients":14,"todays_appointments":0,
//    "bed_occupancy":"2/7","pending_access_requests":2,"critical_alerts":0}
//
// The previous version of this interface had `total_patients` and
// `active_episodes`, which the endpoint does not return — both stat cards
// rendered a permanent '–' against real data. The design README named these
// fields correctly all along; they were changed on the assumption that the
// existing names already worked. Nobody had run the dashboard.
//
// `bed_occupancy` is a STRING ("2/7"), not a number — do not do arithmetic.
export interface OrgAdminStats {
  total_staff: number;
  active_patients: number;
  todays_appointments: number;
  bed_occupancy: string;
  pending_access_requests: number;
  critical_alerts: number;
}

// Shape verified live 2026-07-05 (GLOBAL-6) — GET /receptionist/dashboard/stats/
export interface ReceptionistStats {
  todays_patients: number;
  pending_referrals: number;
  bed_occupancy_rate: number;
  emergency_occupancy_rate: number;
  total_beds: number;
  occupied_beds: number;
  emergency_total: number;
  emergency_occupied: number;
  awaiting_assignment: number;
  todays_checkins: number;
  waiting_queue: number;
  active_episodes: number;
  on_duty_doctors: number;
}

// Shape verified live 2026-07-11 (NURSE-1) — GET /nurse/dashboard/stats/
// is ward/admission aggregates; there is NO vitals_pending / critical_patients.
export interface NurseStats {
  total_wards: number;
  total_beds: number;
  available_beds: number;
  occupied_beds: number;
  maintenance_beds: number;
  reserved_beds: number;
  occupancy_rate: number;
  active_admissions: number;
  todays_admissions: number;
  todays_discharges: number;
  patients_in_queue: number;
}

// GET /doctor/dashboard/stats/ — CAPTURED LIVE 2026-08-29 (FLAG-222):
//   {"todays_appointments":1,"active_episodes":14,"patients_in_queue":0,
//    "pending_referrals":0,"admissions_under_care":2,"completed_episodes_this_week":0}
//
// It was declared with `appointments_today` (the endpoint sends
// `todays_appointments` — same words, other order) and `active_prescriptions`,
// which does not exist at all. Two of the four tiles were permanently '–'.
//
// FLAG-051: `active_prescriptions` now exists (backend #197, for issue #158):
// this doctor's ACTIVE prescriptions at this org, as a count — so the tile no
// longer needs `/doctor/prescriptions/` (and its PHI) to render one integer.
export interface DoctorStats {
  active_episodes: number;
  todays_appointments: number;
  pending_referrals: number;
  active_prescriptions: number;
  patients_in_queue?: number;
  admissions_under_care?: number;
  completed_episodes_this_week?: number;
}

// GET /patients/me/dashboard/ — typed from the PUBLISHED `PatientDashboard`
// component (backend #161, 2026-09-03), verified against the live schema
// 2026-09-05. See FLAG-231 and the full audit in FLAG-232.
//
// It previously declared `upcoming_appointments` and `pending_access_requests`.
// The endpoint publishes NEITHER, and nothing appointment-shaped or
// access-request-shaped either — so two of the four stat tiles were guaranteed
// to render '–' the moment any patient signed in.
//
// ⚠️ This is the ONE stats interface not confirmed against a live capture,
// because no patient credentials exist and DASH-6 has still never been rendered
// by anyone. Presence comes from the schema; per backend FLAG-554 a published
// *type* in this batch can still be wrong. **Capture and re-check the first time
// a patient token exists** — that is FLAG-231's open "Done when".
//
// Everything below `unread_notifications` is published and currently unrendered.
// Typed rather than omitted so the next person can see what is available instead
// of re-inventing names: `current_admission` and `active_prescriptions` in
// particular are real clinical information the portal throws away today.
export interface PatientDashboardData {
  active_episodes: number;
  unread_notifications?: number;
  total_episodes?: number;
  completed_episodes?: number;
  last_visit_date?: string | null;
  last_visit_organization?: string | null;
  // Shapes deliberately left loose: published as object/array, never captured.
  current_admission?: unknown;
  active_prescriptions?: unknown[];
  active_instructions?: unknown[];
  organizations_visited?: unknown[];
}

// GET /patients/me/ — the patient's own profile (`PatientMeView` →
// `PatientDetailSerializer`, backend `apps/patients/serializers.py:56`).
//
// ⚠️ Typed NARROW on purpose: only the fields the portal actually renders.
// The real payload is the full detail record (contact, allergies, consent…);
// declaring fields nobody reads is how FLAG-221 happened, so they are added
// here only when a screen uses them. Verified against backend SOURCE on
// 2026-09-27, not the live schema (unreachable from that session) — re-check
// against a live patient capture alongside FLAG-231.
export interface PatientMeProfile {
  id: string;
  healthclouda_id: string;
  first_name: string;
  last_name: string;
}

// ─── Entities ────────────────────────────────────────────────

// GET /org/ list item — shape verified live 2026-08-14 against OrganizationList
// in the live schema. org_type enum: HOSPITAL | CLINIC | SCHOOL_CLINIC.
export interface OrgSummary {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  org_type: string;
  email: string;
  phone?: string;
  city: string;
  state: string;
  country_name: string;
  is_active: boolean;
  is_verified?: boolean;
  total_staff?: number;
  total_patients?: number;
  created_at: string;
}

// GET /org/<id>/ — the fuller detail shape (OrganizationOrgAdmin in the
// schema). is_active/is_verified/license_number/verified_at are read-only
// via this endpoint — suspend/activate/verify are separate action endpoints.
export interface OrganizationDetail extends OrgSummary {
  address: string;
  country_code: string;
  license_number: string;
  verified_at: string | null;
  total_episodes: number;
  updated_at: string;
  // Backend #293 (w2-e4), CAPTURED LIVE 2026-10-24 on all three dev orgs.
  // Detail-only: the list does not carry them (each costs a query per org).
  /** Always present; null when unverified, AND on orgs verified before #293
   *  started recording it (all three dev orgs: verified_at set, verified_by null). */
  verified_by: OrgStaffMinimal | null;
  /** Active staff per UPPERCASE role, patients excluded. Sums to total_staff. */
  staff_by_role: Record<string, number>;
  org_admins: OrgStaffMinimal[];
}

// OrgStaffMinimal in the live schema (backend #293).
export interface OrgStaffMinimal {
  id: string;
  email: string;
  full_name: string;
  role: string;
}

// POST /org/ and PUT /org/<id>/ body — verified against OrganizationOrgAdminRequest
// live 2026-08-14. All fields required except phone.
export interface OrganizationInput {
  name: string;
  org_type: string;
  email: string;
  phone?: string;
  address: string;
  city: string;
  state: string;
  country_code: string;
  country_name: string;
  license_number?: string;
}

// GET /auth/users/ item — shape verified live 2026-08-14 against UserList.
// last_login is the only signal for "invite still pending" — the backend has
// no dedicated pending-invite field or filter (FLAG-205).
// GET /org-admin/staff/ — CAPTURED LIVE 2026-08-19. Note this is a BARE ARRAY,
// not a DRF envelope, so there is no pagination on this list at all:
//   [{"id":"…","full_name":"Ada Administrator","role":"org_admin",
//     "email":"…","phone":null,"is_active":true}]
//
// Deliberately NOT `StaffMember`: that type describes `/auth/users/`, which the
// Superadmin dashboard consumes and which really does return first_name /
// last_name. Org Admin was typed as `StaffMember` and so rendered a blank name
// and a '?' avatar for every row. Two endpoints, two shapes, two types.
//
// `role` is LOWERCASE here ("org_admin", "doctor") while /auth/users/ returns
// uppercase ("ORGANIZATION_ADMIN") — a real inconsistency in the API, not a typo.
export interface OrgStaffMember {
  id: string;
  full_name: string;
  role: string;
  email: string;
  phone: string | null;
  is_active: boolean;
}

// GET /org-admin/patients/ — CAPTURED LIVE 2026-08-19 (DRF envelope):
//   {"id":"…","full_name":"Abubakar Nwosu","healthclouda_id":"HCL-CCBV02",
//    "gender":"Male","phone":"08096197808","last_visit":"2026-08-13",
//    "status":"ACTIVE"}
//
// Shares only `id` with `PatientSummary`, which describes /doctor/patients/.
// Typing this list as `PatientSummary` meant every column read a field that
// does not exist: 14 rows rendered with blank names and '–' everywhere, while
// the HCL-ID the search box advertises was returned and never displayed.
export interface OrgPatientSummary {
  id: string;
  full_name: string;
  healthclouda_id: string;
  gender?: string;
  phone?: string | null;
  last_visit?: string | null;
  status?: string;
}

// GET /patients/{id}/ as ORG_ADMIN — only the identity fields the FLAG-058
// edit panel reads (verified on api-dev 2026-09-30; gender is '' when unset).
export interface PatientIdentity {
  id: string;
  healthclouda_id: string;
  first_name: string;
  last_name: string;
  date_of_birth: string | null;
  gender: 'M' | 'F' | 'O' | '';
}

export interface StaffMember {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
  phone?: string;
  is_active: boolean;
  is_on_duty?: boolean;
  date_joined?: string;
  last_login?: string | null;
  /** Suspended (soft-deleted), not merely inactive. Backend FLAG-647: on the list and the detail. */
  is_suspended?: boolean;
  /** True until they set their own password. */
  force_password_change?: boolean;
  organization?: { id: string; name: string; org_id: string } | null;
}

// GET /auth/users/<id>/ — UserDetail in the live schema (verified 2026-10-24):
// the list fields plus when the password was last changed.
export interface StaffMemberDetail extends StaffMember {
  force_password_change: boolean;
  password_changed_at: string | null;
}

// POST /auth/users/ body — verified against UserCreateRequest live 2026-08-14.
// password is deliberately omitted (invite flow — backend emails a
// setup-password link when it's absent); organization omitted for SUPERADMIN.
export interface UserCreateInput {
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  phone?: string;
  organization?: string;
}

// POST /org-admin/staff/ body — the live schema documents no request shape
// for this endpoint (verified 2026-08-17), so this is carried forward from
// the 2026-07-11 empirical verification (HANDOFF-Bastoh.md): `full_name`
// (not first/last, unlike /auth/users/) and a LOWERCASE role — a real
// casing inconsistency with the rest of the API, not a typo here.
export interface StaffInviteInput {
  full_name: string;
  email: string;
  role: 'doctor' | 'nurse' | 'receptionist';
  phone?: string;
}

export interface PatientSummary {
  id: string;
  first_name: string;
  last_name: string;
  email?: string;
  phone_number?: string;
  date_of_birth?: string;
  created_at?: string;
}

// ─── GET /doctor/my-patients/ (FLAG-059) ─────────────────────────────────
// Verified against the live schema 2026-09-30 (MyPatientsPaginatedResponse).
// This endpoint is NOT a patient list: it returns one row PER EPISODE that has
// this doctor on it, with the patient nested. The row `id` is the EPISODE's.
// It was typed as `PatientSummary` (a flat shape this endpoint never sends),
// so every column read `undefined` and "New episode" posted the episode id as
// the patient. Only the fields the page reads are declared; the required ones
// (per the schema's `required`) are non-optional.
export interface DoctorPatientMinimal {
  id: string;
  healthclouda_id: string;
  first_name: string;
  last_name: string;
  /** `GenderEnum` (M/F/O) or blank. */
  gender?: 'M' | 'F' | 'O' | '';
  date_of_birth?: string | null;
  age: number | null;
}

export interface MyPatientEpisode {
  /** The EPISODE id — never pass this where a patient id is expected. */
  id: string;
  patient: DoctorPatientMinimal;
  episode_type?: string;
  episode_type_display?: string;
  chief_complaint?: string;
  status?: 'ACTIVE' | 'COMPLETED';
  episode_start?: string;
}

// Minimised receptionist search result (REC-2) — GET /receptionist/patients/search/?query=
// Deliberately has NO email/DOB/blood_type; full detail requires granted access.
export interface PatientSearchResult {
  id: string;
  healthclouda_id: string;
  first_name: string;
  last_name: string;
  masked_phone: string;
  has_visited_org: boolean;
  has_pending_access_request: boolean;
  has_approved_access: boolean;
}

// GET /patients/search/?query= — apps/patients/serializers.py
// PatientListSerializer, via PatientViewSet.search. ALL staff can call this
// (CanManagePatients — a NURSE passes), unlike PatientSearchResult below
// (receptionist-only, global). Response is a hand-built {count, results}
// with no next/previous — NOT `Paginated<T>`.
//
// ⚠️ ORG-SCOPED, and that scoping matters for emergency admission:
// PatientViewSet.get_queryset() filters to patient_visible_to_org_q(org) —
// an approved OrgAccessRequest OR an existing (non-deleted) episode at this
// org. A patient who has genuinely never been seen at this organisation and
// has no access grant will NOT appear here, even searched by their exact
// HealthClouda ID — and the same gate makes POST /episodes/ 400 for them
// separately (EpisodeCreateSerializer.validate, apps/patients/serializers.py
// FLAG-212). Flagged to the orchestrator rather than worked around: a
// true first-ever walk-in cannot complete this flow yet. See PR #139.
export interface OrgVisiblePatient {
  id: string;
  healthclouda_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  date_of_birth: string | null;
  age: number | null;
  gender: string;
  blood_type: string | null;
  city: string;
  state: string;
  is_active: boolean;
  /** Created by an emergency admission and not yet completed by reception.
   *  Filterable: `GET /patients/?registration_incomplete=true` (backend #236). */
  registration_incomplete?: boolean;
}

// GET /ward/attending-doctors/ — apps/ward/serializers.py
// AttendingDoctorSerializer, via AttendingDoctorListView (A-2b). Bare array
// (not paginated), DOCTORs in the caller's org, on-duty first then name.
// NURSE-accessible (CanManageAdmissions allows GET). No PHI.
export interface AttendingDoctor {
  id: string;
  full_name: string;
  staff_id: string;
  is_on_duty: boolean;
}

// GET /receptionist/doctors/on-duty/ — DRF envelope of these (REC-3)
export interface OnDutyDoctor {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  is_on_duty: boolean;
  duty_toggled_at: string | null;
}

// GET /doctor/episodes/ item — CAPTURED LIVE 2026-08-29 (FLAG-222):
//   {id, patient{}, episode_type, episode_type_display, chief_complaint,
//    diagnosis, status, episode_start, episode_end, has_admission}
//
// ⚠️ There is no `created_at` and no `closed_at`. Both were declared here and
// `created_at` was declared REQUIRED, so the "Opened" column called
// `timeAgo(undefined)` and rendered '–' for every episode on the doctor
// dashboard — found by looking at it, not by any test.
//
// `created_at` survives only as the doctor dashboard's `episode_start ??`
// fallback, which this endpoint never feeds. The patient dashboard it was kept
// for reads `/episodes/` and uses `EpisodeListItem` below (FLAG-247).
export interface Episode {
  id: string;
  patient?: { id: string; first_name: string; last_name: string };
  patient_name?: string;
  status: string;
  chief_complaint?: string;
  diagnosis?: string;
  episode_type?: string;
  episode_type_display?: string;
  episode_start?: string;
  episode_end?: string | null;
  has_admission?: boolean;
  /** @deprecated Not sent by /doctor/episodes/ — see the note above. */
  created_at?: string;
  /** @deprecated Not sent by /doctor/episodes/ — the field is `episode_end`. */
  closed_at?: string | null;
  // ── Build 4 (FLAG-045) — GET /doctor/episodes/{id}/ only (the detail
  // action, EpisodeCompleteView's sibling retrieve). NOT sent by the LIST
  // action (/doctor/episodes/), so both are optional here rather than
  // forking a second type — every existing list-page read above is
  // unaffected. `discharge_summary` is the whole-CASE summary a doctor
  // writes when completing the episode (POST .../complete/); the array
  // below is each ward stay's own summary, one per DISCHARGED admission
  // under this episode, ordered by `admitted_at`.
  discharge_summary?: string | null;
  admission_summaries?: EpisodeAdmissionSummary[];
}

// One entry in `Episode.admission_summaries` (build 4, FLAG-045) — verified
// against the fixed contract, section D. Only DISCHARGED stays are listed;
// an admission still ACTIVE under this episode does not appear here yet.
export interface EpisodeAdmissionSummary {
  admission_id: string;
  admitted_at: string;
  discharged_at: string | null;
  discharge_outcome: string;
  discharge_summary: string;
  discharged_by_name: string | null;
  needs_doctor_review: boolean;
}

// GET /patients/me/appointments/ item (PATIENT-1) — shape verified live
// 2026-07-09. Spans all orgs the patient has visited; most recent first.
export interface PatientAppointment {
  id: string;
  organization: { name: string; slug: string };
  doctor_name: string;
  scheduled_at: string;
  duration_minutes: number;
  status: string;
  reason: string;
  cancelled_at: string | null;
  cancellation_reason: string;
  created_at: string;
}

/** A person as embedded in an appointment payload — never a flat `*_name` string. */
export interface AppointmentParty {
  id: string;
  first_name: string;
  last_name: string;
}

/**
 * The staff-facing appointment, as returned by `/doctor/appointments/` and
 * `/receptionist/appointments/`. Captured live 2026-08-19 (FLAG-213).
 *
 * ⚠️ This is NOT the same serializer as `PatientAppointment` below, and the two
 * genuinely disagree: the patient one carries a flat `doctor_name` string, this
 * one nests `doctor`. Only `PatientAppointment` is documented in the schema
 * (verified 2026-08-22) — this shape comes from a live capture, so treat the
 * capture as the source of truth for it and re-capture rather than infer.
 *
 * The previous version of this type invented `appointment_date`,
 * `appointment_time` and `doctor_name`. None of them exist, so every date and
 * doctor cell rendered blank against real data while the rows still drew.
 */
export interface Appointment {
  id: string;
  scheduled_at: string;
  duration_minutes?: number;
  patient?: AppointmentParty;
  doctor?: AppointmentParty;
  booked_by?: AppointmentParty;
  reason?: string;
  notes?: string;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  created_at?: string;
  /**
   * ⚠️ Optional deliberately: `status` was NOT in the 2026-08-19 capture and
   * this serializer is undocumented, so its presence is unverified. It is very
   * likely there (`PatientAppointment` has it, and `cancelled_at` implies it),
   * but callers must render a fallback rather than assume. Make it required
   * once someone confirms it with a doctor or receptionist token.
   */
  status?: string;
}

export interface Referral {
  id: string;
  patient?: { first_name: string; last_name: string };
  patient_name?: string;
  referring_doctor?: { first_name: string; last_name: string } | null;
  /** Set when the referral stays inside the hospital. */
  referred_to_doctor?: { first_name: string; last_name: string } | null;
  /** The doctor's lists send the hospital's name; reception's list sends a record. */
  to_organization_name?: string;
  from_organization?: { name: string } | null;
  reason?: string;
  status: string;
  created_at: string;
}

/**
 * GET /receptionist/check-ins/ — captured live 2026-08-19 (FLAG-213).
 *
 * The previous type described `check_in_time`, a string `assigned_doctor` and
 * `chief_complaint`; none of the three exist. The endpoint returns
 * `checked_in_at`, a nested `assigned_doctor` OBJECT and `reason_for_visit`,
 * plus `queue_number` — which is precisely what a queue UI needs and was being
 * returned and thrown away.
 *
 * ⚠️ The schema documents NO response body for this endpoint (it is a
 * hand-rolled APIView), so this shape comes from a live capture and nothing
 * else. Do not "tidy" it against the schema — the schema has nothing to say.
 */
export interface CheckIn {
  id: string;
  queue_number?: number;
  patient?: { id?: string; first_name: string; last_name: string; healthclouda_id?: string };
  checked_in_at: string;
  assigned_doctor?: { id: string; first_name: string; last_name: string } | null;
  checked_in_by?: { id?: string; first_name: string; last_name: string } | null;
  reason_for_visit?: string | null;
  status: string;
  called_at?: string | null;
  completed_at?: string | null;
}

/**
 * GET /patients/{id}/ — `PatientDetail`, read from the live schema 2026-08-24.
 * Only the fields D4 consumes are listed; the serializer returns ~30.
 *
 * `has_portal_account` lives HERE and on no list endpoint — not on
 * `PatientList`, not on `PatientSearchResult` — so deciding whether to offer a
 * portal invite costs one detail fetch per patient. That is a contract fact,
 * not an oversight to optimise away.
 */
export interface PatientDetail {
  id: string;
  healthclouda_id: string;
  first_name: string;
  last_name: string;
  email?: string | null;
  phone?: string;
  date_of_birth?: string | null;
  age?: number;
  gender?: string;
  has_portal_account: boolean;
  /** Absent on a server that predates it. */
  portal_password_set?: boolean;
  is_active?: boolean;
  // Build 2 / FLAG-575 (apps/patients/models.py, apps/patients/serializers.py
  // PatientDetailSerializer). True whenever this record was created by the
  // emergency-admission endpoint with no `patient_id` — a description in
  // `first_name`, no consent, phone-when-no-email waived until reception
  // completes it. Never set by the nurse; only ever shown to her.
  registration_incomplete?: boolean;
  // An HCL-ID the patient/family stated at admission — a note only, per
  // `EmergencyAdmissionSerializer.stated_hcl_id`: it grants nothing and links
  // nothing, so never render it as though it resolved to a real record.
  stated_hcl_id?: string;
  // Derived from the DATA_ACCESS PatientConsent row (sync_patient_consent_flag),
  // never written directly. False on every emergency-created record until
  // someone captures consent — and EpisodeCreateSerializer refuses an ordinary
  // episode for any patient without it (backend FLAG-602).
  consent_given?: boolean;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relationship?: string;
}

/**
 * PATCH /patients/{id}/ as a RECEPTIONIST completing an emergency-created
 * record — PatientContactUpdateSerializer + RecordCompletionMixin (backend
 * #221, FLAG-602/603), read from `develop` 2026-09-26.
 *
 * - `registration_incomplete` is clear-only: send `false`. Clearing it
 *   re-arms the phone-when-no-email rule (`require_contact_key`), which
 *   answers 400 `details.phone` if neither is present.
 * - `capture_consent: true` writes the DATA_ACCESS consent ROW; the backend's
 *   signal derives `consent_given` from it. There is no `false` case —
 *   withdrawal is a different act (FLAG-374).
 * - Name, date of birth and sex are accepted ONLY while the stored record is
 *   still `registration_incomplete` — including in the PATCH that clears it
 *   (backend #236, FLAG-612, closing #226). On a complete record a change is
 *   a 400 under `details.<field>` (FLAG-048).
 */
export interface RecordCompletionUpdate {
  first_name?: string;
  last_name?: string;
  /** YYYY-MM-DD; a future date is refused. */
  date_of_birth?: string;
  gender?: 'M' | 'F' | 'O';
  phone?: string;
  email?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relationship?: string;
  /** Send `false` to COMPLETE the record. Omit it to save without completing
   *  (backend FLAG-615): the record stays incomplete and identity stays writable. */
  registration_incomplete?: false;
  capture_consent?: boolean;
}

/**
 * POST /patients/ request body — `PatientCreateRequest` from the live schema
 * 2026-08-24. **Only `first_name` and `last_name` are required.**
 *
 * ⚠️ The sprint plan records a rule that email is optional but phone becomes
 * REQUIRED when email is omitted. That rule is NOT in the schema — if it
 * exists it is in the serializer's `validate()`, where our form cannot see it,
 * and the receptionist meets it as a 400 after submitting. Asked in backend
 * #137; until answered, the form asks for phone but does not hard-block on it,
 * because inventing a client-side rule the server may not share is how you get
 * a form that refuses valid data.
 */
export interface NewPatient {
  first_name: string;
  last_name: string;
  email?: string;
  phone?: string;
  date_of_birth?: string;
  gender?: string;
  address?: string;
  consent_given?: boolean;
}

/**
 * What `POST /patients/` actually returns — **the identifiers are NESTED.**
 *
 * ```json
 * { "message": "Patient registered successfully",
 *   "patient": { "id": "…", "healthclouda_id": "HCL-…", … } }
 * ```
 *
 * 🪤 **Reading `healthclouda_id` off the top level yields `undefined`, which is
 * indistinguishable from the field not existing** — and that is exactly the
 * mistake FLAG-216 recorded as fact for four days. The live schema documents
 * this 201 as `PatientCreate` (19 fields, no identifiers), because the *request*
 * serializer sits in the response slot. `PatientViewSet.create` re-serialises
 * the saved row with `PatientDetailSerializer`. The schema is wrong; the
 * endpoint is right (backend #137, closed with no code change; issue #101).
 *
 * Every field is optional here on purpose: this is an untrusted response shape
 * that has already been documented wrongly once, so the UI must degrade rather
 * than assume. See `readCreatedPatient()` in `ReceptionistDashboard`.
 */
export interface PatientCreateResponse {
  message?: string;
  patient?: {
    id?: string;
    healthclouda_id?: string;
    first_name?: string;
    last_name?: string;
  };
}

/**
 * GET /referrals/received/ item — CAPTURED LIVE 2026-08-28 (FLAG-220).
 *
 * ⚠️ The schema is wrong twice about this endpoint, so do not "tidy" this type
 * against it: it documents the 200 as a single `ReferralDetail` (28 fields) when
 * the endpoint actually returns a **DRF envelope** whose items carry **14**. The
 * list serializer is a subset — `response_notes`, `responded_by` and the clinical
 * fields are detail-only and are NOT here.
 *
 * `patient`, `from_organization` and `referring_doctor` are nested OBJECTS.
 */
export interface OrgReferral {
  id: string;
  letter_number: string;
  patient: { id: string; healthclouda_id: string; first_name: string; last_name: string; gender?: string };
  patient_age_at_referral?: number;
  from_organization: { id: string; name: string; org_id?: string; city?: string | null; state?: string | null };
  to_organization?: { id: string; name: string };
  referring_doctor?: { id: string; first_name: string; last_name: string; full_name?: string } | null;
  reason?: string;
  urgency?: string;
  urgency_display?: string;
  status: string;
  status_display?: string;
  has_letter?: boolean;
  created_at: string;
}

/**
 * POST /referrals/{id}/accept/ and /decline/ — `ReferralResponseRequest`, read
 * from the live schema 2026-08-28. **`response_notes` is REQUIRED for both.**
 *
 * `create_episode` (accept only, in practice) asks the backend to open an episode
 * in the receiving org. The clinical fields are optional and only meaningful
 * alongside it.
 */
export interface ReferralResponseInput {
  response_notes: string;
  create_episode?: boolean;
  chief_complaint?: string;
  diagnosis?: string;
}

/**
 * POST /referrals/ request body — `ReferralCreateRequest`, read from
 * `apps/referrals/serializers.py` (`ReferralCreateSerializer`) and cross-checked
 * against the live schema 2026-09-08 (they agree here).
 *
 * `reason`, `clinical_findings` and `provisional_diagnosis` are the only
 * clinical fields that are actually required (model fields with no
 * `blank=True`) — `relevant_history` and `recommended_*` are optional.
 * `referring_episode_id` is optional (`null=True, blank=True`), internal
 * tracking only and never shown to the receiving org.
 *
 * `patient_consent_obtained` / `consent_destination_disclosed` are
 * DOCTOR-ATTESTED (FLAG-272 on the backend) — the doctor is confirming they
 * personally obtained verbal consent and told the patient which org they're
 * being referred to, not a checkbox the patient ticks. Both are required by
 * the serializer's `extra_kwargs` and re-validated in `validate()`.
 */
export interface ReferralCreateInput {
  patient: string;
  to_organization: string;
  referring_episode_id?: string;
  reason: string;
  relevant_history?: string;
  clinical_findings: string;
  provisional_diagnosis: string;
  recommended_investigations?: string;
  recommended_treatment?: string;
  urgency: 'EMERGENCY' | 'URGENT' | 'SEMI_URGENT' | 'ROUTINE' | 'ELECTIVE';
  patient_consent_obtained: boolean;
  consent_destination_disclosed: boolean;
}

/**
 * What `POST /referrals/` actually returns on 201 — read from backend
 * `apps/referrals/views.py` (`ReferralViewSet.create`), 2026-09-08 (D9/FLAG-565,
 * backend PR #180).
 *
 * ⚠️ **`letter_generated` is the field to check, NOT the 201 status.** Before
 * #180, `create` swallowed PDF-generation failures and returned 201 regardless
 * — a referral could exist with no letter and nothing said so. It now returns
 * this explicitly: `letter_generated: false` plus a `warnings` array when the
 * PDF failed. The referral itself is still created either way — the letter is
 * recoverable via `POST /referrals/<id>/regenerate-letter/`
 * (`REFERRAL_REGENERATE_LETTER`), which is NOT true of the referral being
 * re-creatable, so tell the doctor the referral was created and offer the
 * retry rather than treating this as a full failure.
 *
 * `referral.has_letter` (from `ReferralDetailSerializer`) still exists and
 * agrees with `letter_generated` on create, but prefer the explicit top-level
 * field here — it's the one this endpoint actually documents the contract on.
 */
export interface ReferralCreateResponse {
  message?: string;
  letter_generated?: boolean;
  warnings?: string[];
  referral?: {
    id: string;
    letter_number?: string;
    has_letter?: boolean;
    status?: string;
  };
}

/**
 * What `POST /referrals/{id}/regenerate-letter/` returns — read from
 * `apps/referrals/views.py` (`ReferralViewSet.regenerate_letter`), 2026-09-08.
 * 200 on success (`letter_generated: true`); **503**, not 200 with a warning,
 * if generation fails again — the caller asked for exactly this one thing, so
 * there's no partial success to report.
 */
export interface RegenerateLetterResponse {
  message?: string;
  letter_generated?: boolean;
  referral?: { id: string; has_letter?: boolean };
}

/**
 * GET /referrals/target-organizations/ item — the organisations a DOCTOR may
 * refer TO. Read from `apps/referrals/serializers.py`
 * (`ReferralTargetOrganizationSerializer`) and `apps/referrals/views.py`
 * (`ReferralViewSet.target_organizations`), 2026-09-08 (FLAG-566, backend PR
 * #181).
 *
 * Deliberately narrow — six fields, no contact/address/licence data. A
 * backend test feeds every row this endpoint returns into the real
 * `validate_to_organization`, so picking any returned row is guaranteed not
 * to 400 on submit (never your own org, active only).
 *
 * Standard DRF pagination (`count`/`next`/`previous`/`results`), 20/page.
 * `?search=` matches `name` OR `city` — city is in the payload (and belongs
 * in the option label, not just the query) because Nigerian hospital names
 * collide heavily and city is what actually disambiguates them.
 */
export interface ReferralTargetOrganization {
  id: string;
  org_id: string;
  name: string;
  org_type: string;
  city: string;
  state: string;
}

export interface Ward {
  id: string;
  name: string;
  total_beds: number;
  occupied_beds: number;
  // Optional: /org-admin/wards/overview/ does NOT return it (captured live
  // 2026-08-19 — it returns total_beds, occupied_beds and a nested `beds[]`).
  // The org-admin ward card rendered an empty string before the word
  // "available". Derive it as total_beds - occupied_beds rather than assuming
  // every wards endpoint supplies it.
  available_beds?: number;
  beds?: { id: string; bed_number: string; status: string }[];
  ward_type?: string;
  // Nurse wards-overview serializer uses `category` (verified 2026-07-11).
  category?: string;
}

// GET /ward/beds/ — CAPTURED LIVE 2026-08-19 as nurse@demo.test (200, 7 beds):
//   {id, bed_number, status, ward, room, current_patient, assigned_at, created_at}
// A nurse can READ this. Whether a nurse may POST to /ward/admissions/ or
// /ward/admissions/<id>/discharge/ is NOT established — see FLAG-211.
// `ward` and `current_patient` are nested OBJECTS, not ids — confirmed on a
// real OCCUPIED bed rather than assumed from the key names. `status` observed:
// OCCUPIED | AVAILABLE (the ward serialisers also mention MAINTENANCE and
// RESERVED, which the seed data does not currently exercise).
export interface WardBed {
  id: string;
  bed_number: string;
  status: string;
  ward: { id: string; name: string; category?: string } | null;
  // FLAG-212: backend `Bed` is in a ward OR a room, never neither (check
  // constraint `bed_in_ward_or_room_not_both`), so `ward: null` means a room
  // bed. `room` is RoomNestedSerializer: {id, name, room_number}.
  room: { id: string; name?: string; room_number?: string } | null;
  current_patient: {
    id: string;
    healthclouda_id: string;
    first_name: string;
    last_name: string;
  } | null;
  assigned_at: string | null;
  created_at?: string;
}

// GET/POST/PATCH/DELETE /ward/shifts/ — the ward rota (build 6, FLAG-046).
// Contract fixed 2026-09-17 ahead of the backend PR (parallel build; not on
// `develop` at time of writing — do not probe api-dev for this shape).
// `ward`/`nurse` are ids; `ward_name`/`nurse_name` are denormalised for
// display. Kept as HISTORY (never deleted by the passage of time) so "who
// was in charge of ward X that night" is answerable months later — only an
// explicit DELETE by an ORG_ADMIN removes a row.
//
// ⚠️ The rota NAMES and ROUTES; it never GATES. Any nurse can still admit,
// discharge or accept a request whether or not she has a current Shift row —
// see the positive-control tests in NurseDashboard.test.tsx that assert this.
export interface Shift {
  id: string;
  ward: string;
  ward_name: string;
  nurse: string;
  nurse_name: string;
  starts_at: string;
  ends_at: string;
  is_in_charge: boolean;
  created_at: string;
}

export interface ShiftInput {
  ward: string;
  nurse: string;
  starts_at: string;
  ends_at: string;
  is_in_charge: boolean;
}

export interface Prescription {
  id: string;
  patient?: { first_name: string; last_name: string };
  patient_name?: string;
  medication: string;
  dosage?: string;
  frequency?: string;
  status: string;
  prescribed_at: string;
}

// GET /audit/logs/ (FLAG-061) — `AuditLog`, verified against the live schema
// 2026-09-30. Replaces `ActivityItem`, whose `performed_by` / `user` /
// `description` / `timestamp` exist on no endpoint, so every row rendered
// "System". `user_email` is '' for entries with no signed-in user.
export type AuditAction =
  | 'CREATE' | 'READ' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'LOGIN_FAILURE' | 'LOGOUT'
  | 'UNAUTHENTICATED' | 'CROSS_ORG_ACCESS' | 'PASSWORD_RESET_BY_ADMIN' | 'SETUP_EMAIL_RESENT'
  | 'PERMISSION_DENIED' | 'PRINT' | 'RATE_LIMITED' | 'EXPORT' | 'SHARE';

export interface AuditLogEntry {
  id: string;
  user_email: string;
  user_role: string;
  action: AuditAction;
  /** Model name, e.g. 'Patient', 'Admission'. */
  resource_type: string;
  resource_id: string;
  resource_repr: string;
  /** Why it was done, e.g. 'Off-duty doctor named as attending on admission'. Often ''. */
  reason: string;
  ip_address: string | null;
  created_at: string;
  /** Superadmin only. `changed` alone for encrypted fields and records of care. */
  changes?: Record<string, { old?: string | null; new?: string | null; changed?: boolean }>;
  metadata?: Record<string, unknown>;
}

// ═══ Duplicate-patient merge queue (build 2 PR B — backend FLAG-373) ═══
//
// apps/patients/merge_views.py PatientMergeRequestSerializer, read from
// backend source on `develop` 2026-09-18 (the live schema documents this
// viewset thinly — see backend FLAG-591 on untyped responses).
//
// 🧭 The owner's model, which the screens have to make legible: reception
// FLAGS a suspected duplicate, an ORG_ADMIN CONFIRMS it, clinical rows move,
// **the audit trail is never rewritten** (the merge is logged as its own
// event instead), it is UNDOABLE, and it is refused and ESCALATED to a
// superadmin when either record has history at another hospital.

export type PatientMergeStatus =
  // Raised by reception, waiting on an admin. The only actionable state.
  | 'FLAGGED'
  // Carried out. Still undoable — `moved` is the ledger undo replays.
  | 'MERGED'
  // Closed without merging: they turned out to be different people.
  | 'REJECTED'
  // A merge that was carried out and then reversed.
  | 'UNDONE'
  // One of the records has history at another hospital, so this is outside a
  // single hospital's authority. A superadmin has been notified. ⚠️ An org
  // admin can no longer act on it — the backend refuses their confirm with a
  // 409 — so the screens must not offer them a button that cannot work.
  | 'ESCALATED';

export interface PatientMergeRequest {
  id: string;
  status: PatientMergeStatus;
  reason: string;
  // Why it was rejected, or why it had to be escalated. On an escalation the
  // backend writes this sentence itself; it is the only explanation the admin
  // gets, so show it rather than a status word alone.
  resolution_note: string;
  // The record to be absorbed and hidden / the record that keeps its identity.
  duplicate: string;
  survivor: string;
  duplicate_name: string;
  survivor_name: string;
  duplicate_healthclouda_id?: string;
  survivor_healthclouda_id?: string;
  // Backend #341.
  organization_name?: string;
  flagged_by_name?: string;
  flagged_by: string | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  undone_by: string | null;
  undone_at: string | null;
  // {"app.Model.field": <count>} — the receipt for what actually moved.
  // Derived server-side from Django's FK graph rather than a hand-written
  // list, which is why a count can appear for a table nobody would have
  // thought to name (the live bed pointer, the hospital's own access grant).
  rows_moved: Record<string, number>;
  created_at: string;
}

/** One of the two records in an opened request (backend #341, live schema 2026-12-25). */
export interface MergeRecord {
  id: string;
  healthclouda_id: string;
  first_name: string;
  last_name: string;
  date_of_birth: string | null;
  gender: string | null;
  phone: string;
  email: string | null;
  registration_incomplete: boolean;
  has_portal_login: boolean;
  hospitals: { name: string; open_episode: boolean; admitted: boolean; removed?: boolean }[];
  created_at: string;
}

/** The patient register (backend #342): the same identity-only row, found by search. */
export type RegisterPatient = MergeRecord;
export interface PatientSearchResult {
  count: number;
  returned: number;
  truncated: boolean;
  results: RegisterPatient[];
}

/** GET /patients/merge-requests/<id>/ as a superadmin. Hospitals don't get the two records. */
export interface PatientMergeRequestDetail extends PatientMergeRequest {
  duplicate_record: MergeRecord;
  survivor_record: MergeRecord;
}

// POST /patients/merge-requests/ — `duplicate_id`/`survivor_id` are
// write-only; both must be patients THIS hospital already has, or the create
// is refused with a plain not-found that is deliberately identical to a typo
// (backend FLAG-593's non-disclosure rule, reused here).
export interface PatientMergeCreateInput {
  duplicate_id: string;
  survivor_id: string;
  reason: string;
}

export interface AccessRequest {
  id: string;
  patient?: { first_name: string; last_name: string };
  patient_name?: string;
  /** The hospital that asked: patient list only (`/patients/me/access-requests/`). */
  organization_name?: string | null;
  /** The staff member who asked: org-admin list only. */
  requested_by_name?: string;
  reason?: string;
  status: string;
  created_at: string;
}

// ─── Nurse vitals (NURSE-1) — shapes verified live 2026-07-11 ───

// GET /nurse/my-patients/ item — an active ADMISSION with nested objects,
// not a flat patient row. Envelope is {count, results} (no next/previous).
export interface NurseAdmission {
  id: string;
  patient: {
    id: string;
    healthclouda_id: string;
    first_name: string;
    last_name: string;
    gender: string;
    blood_type: string | null;
    age: number | null;
    allergies: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
  };
  bed: { id: string; bed_number: string; status: string } | null;
  ward: { id: string; name: string; category: string; gender: string } | null;
  room: { id: string; name?: string } | null;
  episode: {
    id: string;
    episode_type: string;
    status: string;
    chief_complaint: string;
  } | null;
  admitted_at: string;
  admission_reason: string;
  length_of_stay: number;
}

// GET /ward/admissions/?status=ACTIVE item (FLAG-041) — a DIFFERENT nurse-
// readable endpoint from /nurse/my-patients/ above, and the only one that
// carries who is attending. `ActiveAdmissionSerializer` (my-patients) has no
// attending_doctor field at all (source: apps/ward/nurse_serializers.py);
// `AdmissionListSerializer` (this endpoint) does — verified against
// apps/ward/serializers.py and the `CanManageAdmissions` permission class
// (apps/core/permissions.py), which grants NURSE GET here. Only the fields
// this file actually reads are declared; the real row carries the rest of
// NurseAdmission's shape too, keyed on the same admission `id`.
export interface AdmissionAttendingDoctor {
  id: string;
  attending_doctor_name: string | null;
  needs_attending_doctor: boolean;
}

// One vitals reading. PATCH /nurse/patients/<id>/vitals/ APPENDS a new
// reading (partial bodies fine — unsent fields stored as null, so the
// client must omit untouched inputs). Backend bounds (probed live):
// temp 30–45°C, systolic ≥50, diastolic 20–200, pulse 20–250, resp 5–60,
// SpO2 50–100, weight 0.5–500kg, height 20–300cm.
export interface VitalsReading {
  id: string;
  temperature: number | null;
  blood_pressure_systolic: number | null;
  blood_pressure_diastolic: number | null;
  pulse_rate: number | null;
  respiratory_rate: number | null;
  oxygen_saturation: number | null;
  weight: number | null;
  height: number | null;
  notes: string;
  recorded_at: string;
  recorded_by_info: {
    id: string;
    first_name: string;
    last_name: string;
    full_name: string;
    email: string;
  } | null;
}

// GET/PATCH /nurse/patients/<id>/vitals/ response. `vitals` is the LATEST
// reading (null when none recorded yet); 404 = patient not found / no
// active episode at this org.
export interface PatientVitals {
  patient_id: string;
  episode_id: string;
  vitals: VitalsReading | null;
}

export interface Notification {
  id: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

// GET /episodes/ (the generic, non-doctor-namespaced viewset) list item —
// apps/patients/serializers.py: EpisodeListSerializer. Used to find a
// patient's ACTIVE episode to admit against (a NURSE has no access to
// /doctor/episodes/), and by the patient's My Health table (FLAG-247).
// NOT the same shape as `Episode` above (which is /doctor/episodes/'s
// serializer): this one nests `organization`, truncates
// the complaint/diagnosis into `*_summary` fields, and carries no
// `has_admission` — kept as a separate type so the two are never silently
// assumed interchangeable. Read from source (WARD-1); matches the live
// schema's `EpisodeList` field for field, checked on api-dev 2026-09-26.
export interface EpisodeListItem {
  id: string;
  patient: { id: string; healthclouda_id: string; first_name: string; last_name: string };
  organization: { id: string; name: string; org_id?: string };
  episode_type: string;
  chief_complaint_summary: string;
  diagnosis_summary: string;
  status: string;
  episode_start: string;
  episode_end: string | null;
}

// ─── Admissions (WARD-1) — shapes read from BACKEND SOURCE, not the schema ───
// apps/ward/serializers.py: AdmissionListSerializer / AdmissionDetailSerializer.
// `episode` on the detail serializer has no nested serializer declared, so
// DRF's ModelSerializer defaults it to a plain PrimaryKeyRelatedField (an id
// string) — NOT a nested object like `bed`/`patient`/`ward`.
//
// A-1/A-2 (emergency admission, 2026-09-12): admission_source/attending_doctor/
// attending_doctor_name/needs_attending_doctor are on BOTH
// AdmissionListSerializer and AdmissionDetailSerializer, so this type covers
// the create response (POST /ward/admissions/ → {message, admission}).
//
// ⚠️ They are NOT on `NurseAdmission` above, and that is deliberate, not an
// oversight: GET /nurse/my-patients/ is served by a SEPARATE hand-built
// serializer (apps/ward/nurse_serializers.py ActiveAdmissionSerializer),
// which the emergency-admission backend branch does not touch. Its
// `Meta.fields` still stops at `admission_reason`/`length_of_stay`. Adding
// `needs_attending_doctor` to `NurseAdmission` would read as present-but-
// undefined on every row from that endpoint — a wrong "doesn't need a
// doctor" rather than a visible gap (StatCard's `?? '–'` guard doesn't apply
// to a raw boolean read). Reported to the orchestrator rather than wired up:
// surfacing "needs a doctor" on the My Patients / Overview lists needs
// ActiveAdmissionSerializer to carry the same 4 fields first.
export interface AdmissionDetail {
  id: string;
  patient: { id: string; healthclouda_id: string; first_name: string; last_name: string };
  bed: {
    id: string;
    bed_number: string;
    status: string;
    ward: { id: string; name: string; category?: string } | null;
    room: { id: string; name?: string } | null;
  } | null;
  status: string;
  admitted_at: string;
  admitted_by: { id: string; email: string; first_name: string; last_name: string } | null;
  admission_reason: string;
  discharged_at: string | null;
  length_of_stay: number;
  episode: string;
  discharged_by: { id: string; email: string; first_name: string; last_name: string } | null;
  discharge_summary: string;
  discharge_instructions: string;
  created_at: string;
  updated_at: string;
  admission_source: string;
  attending_doctor: string | null;
  attending_doctor_name: string | null;
  needs_attending_doctor: boolean;
  // Build 4 (FLAG-045, backend FLAG-592/574) — gained on BOTH the list and
  // detail actions per the fixed contract, section A. `needs_doctor_review`
  // is true only when a NURSE recorded ABSCONDED or DECEASED; a doctor
  // recording either himself never sets it.
  needs_doctor_review: boolean;
  doctor_reviewed_by_name: string | null;
  doctor_reviewed_at: string | null;
  // FLAG-050: on the list and the detail since backend #215 (FLAG-592) —
  // `AdmissionListSerializer.Meta.fields`, verified on `develop` 2026-09-27.
  // '' while the stay is ACTIVE.
  discharge_outcome: string;
  /** Who recorded the discharge; null while ACTIVE. */
  discharged_by_name: string | null;
  // Backend #233 (FLAG-609): stored since build 4 but write-only until then.
  // Always present; null / '' when the outcome has no such detail.
  /** DECEASED: when the death happened, as recorded (not when it was entered). */
  deceased_at: string | null;
  /** ABSCONDED: when the patient was found to be missing. */
  discovered_at: string | null;
  /** TRANSFERRED_OUT: where the patient went. */
  destination: string;
}

// GET /ward/admissions/?mine=true — the doctor admissions page (FLAG-040/042,
// contract 2026-09-15). Served by `AdmissionListSerializer`
// (apps/ward/serializers.py), NOT `AdmissionDetailSerializer` — a `Pick` of
// `AdmissionDetail` above rather than the full type, because the list action
// does not carry `episode`/`discharged_by`/`discharge_summary`/
// `discharge_instructions`/`created_at`/`updated_at` at all (verified against
// `AdmissionListSerializer.Meta.fields` directly). Typing this as the full
// `AdmissionDetail` would silently claim those six fields are always present
// on a list row, which is exactly the kind of contract mismatch this file
// exists to prevent.
export type DoctorAdmission = Pick<
  AdmissionDetail,
  | 'id' | 'patient' | 'bed' | 'status' | 'admitted_at' | 'admitted_by'
  | 'admission_reason' | 'discharged_at' | 'length_of_stay'
  | 'admission_source' | 'attending_doctor' | 'attending_doctor_name'
  | 'needs_attending_doctor' | 'needs_doctor_review' | 'doctor_reviewed_by_name'
  | 'doctor_reviewed_at' | 'discharge_outcome' | 'discharged_by_name'
  | 'deceased_at' | 'discovered_at' | 'destination'
>;

// POST /episodes/ response — apps/patients/views.py EpisodeViewSet.create:
// {message, episode: EpisodeDetailSerializer}. Unlike the stale warning on
// NewEpisodePanel (DoctorDashboard.tsx) — which is about a DIFFERENT call
// signature and predates this read — `id` IS present here (verified against
// apps/patients/serializers.py EpisodeDetailSerializer.Meta.fields, which
// lists 'id' first, 2026-09-12).
//
// ⚠️ No longer used by the emergency-admission flow — build 2 (FLAG-575/
// FLAG-243) replaced the old chained POST /episodes/ then POST
// /ward/admissions/ with the single POST /ward/emergency-admissions/ below,
// specifically because the two-call version could open an ACTIVE episode
// and then have the admission refuse a deceased patient, leaving the
// episode orphaned. Still used by the doctor-side "start a new episode"
// panel (DoctorDashboard.tsx), which is unaffected.
export interface EpisodeCreateResponse {
  message: string;
  episode: { id: string };
}

// POST /ward/admissions/ response — {message, admission: AdmissionDetailSerializer}.
export interface AdmissionCreateResponse {
  message: string;
  admission: AdmissionDetail;
}

// ─── Emergency admission, ONE call (build 2 — FLAG-575, closes FLAG-243) ──
//
// POST /ward/emergency-admissions/ — apps/ward/views.py EmergencyAdmissionView
// / EmergencyAdmissionSerializer, apps/ward/services.py emergency_admit().
// Finds-or-creates the patient, grants this hospital access, refuses a
// deceased patient BEFORE anything is written, opens the episode, admits —
// all inside one `transaction.atomic()`. Replaces the old two-call
// POST /episodes/ → POST /ward/admissions/ chain: there, the admit's
// deceased guard ran with no equivalent guard on episode creation, so a
// refused admit left an open ACTIVE episode with nobody in a bed behind it
// (FLAG-243). Verified against backend source on `origin/develop`
// (#210), not the schema.
export interface EmergencyAdmissionRequest {
  bed_id: string;
  // Omit for a genuine first-ever walk-in with no record at this hospital —
  // give `description` instead. When given, must be a patient THIS hospital
  // already has (an approved OrgAccessRequest or an existing episode here);
  // any other id is refused with a plain not-found 400
  // (`PatientNotAvailableHere`, deliberately indistinguishable from a typo —
  // see the service's own docstring on why there is no break-glass).
  patient_id?: string;
  // Required when `patient_id` is omitted — who the patient is, in the
  // nurse's own words ("man, ~40, brought in by police"). Goes verbatim into
  // `first_name` so reception's search can still find them; never send a
  // placeholder like "Unknown Unknown", which would collide every unnamed
  // patient together.
  description?: string;
  presenting_complaint?: string;
  attending_doctor_id?: string;
  // A note only — see `PatientDetail.stated_hcl_id`. Never used to resolve
  // or link a record.
  stated_hcl_id?: string;
  // Resend =true to proceed past the ward gender policy warning ONLY.
  override?: boolean;
  // Resend =true to name an off-duty attending doctor anyway. Separate from
  // `override` since backend #221 (FLAG-601) — one answer must not waive the
  // other warning — and audited, like the three sibling routes.
  attending_doctor_override?: boolean;
}

// {message, admission, patient} — `patient` is PatientDetailSerializer, so
// `registration_incomplete`/`stated_hcl_id` ride along whenever this call
// created the record.
export interface EmergencyAdmissionResponse {
  message: string;
  admission: AdmissionDetail;
  patient: PatientDetail;
}

// ═══ PART 2 — the full ordered admission workflow (contract addendum, 2026-09-12) ═══
//
// Verified against backend source 2026-09-14 — Part 2 (ward.AdmissionRequest,
// reassign-doctor, discharge_outcome) is now built (`apps/ward/{models,
// serializers,views}.py` on `develop`). URGENCY_OPTIONS and
// LEVEL_OF_CARE_OPTIONS below match `Admission.LevelOfCare` /
// `apps.referrals.models.URGENCY_CHOICES` value-for-value. The option lists
// and the field lists are each declared exactly once, so reconciling them
// against any future backend change is still a one-place edit.

// The FIVE medically signed-off triage levels, copied VERBATIM from
// apps/referrals/models.py:111-116 URGENCY_CHOICES (FLAG-271, medical
// sign-off 2026-06-02) — the contract requires reusing this vocabulary
// rather than inventing a parallel one for admission requests.
export const URGENCY_OPTIONS = [
  { value: 'EMERGENCY', label: 'Emergency: immediate intervention (life/limb/organ)' },
  { value: 'URGENT', label: 'Urgent: review within hours to a few days' },
  { value: 'SEMI_URGENT', label: 'Semi-Urgent: assessment within days to weeks' },
  { value: 'ROUTINE', label: 'Routine: specialist input, no significant risk from waiting' },
  { value: 'ELECTIVE', label: 'Elective: planned, non-urgent evaluation/procedure' },
] as const;

export const LEVEL_OF_CARE_OPTIONS = [
  { value: 'GENERAL', label: 'General' },
  { value: 'HDU', label: 'HDU' },
  { value: 'ICU', label: 'ICU' },
  { value: 'ISOLATION', label: 'Isolation' },
] as const;

// GET /ward/admission-requests/?status= · POST (doctor orders). Nested-object
// guesses (`patient`, `requested_by`, `requested_ward`) follow the pattern
// every other list serializer in this app uses; `episode` is left a bare id
// to match AdmissionDetailSerializer's own undeclared-PK convention
// (apps/ward/serializers.py — no nested serializer declared for `episode`
// defaults DRF to PrimaryKeyRelatedField). NONE of this is confirmed.
export interface AdmissionRequest {
  id: string;
  patient: { id: string; healthclouda_id: string; first_name: string; last_name: string };
  episode: string;
  requested_by: { id: string; first_name: string; last_name: string } | null;
  requested_ward: { id: string; name: string } | null;
  level_of_care: string;
  urgency: string;
  clinical_reason: string;
  status: string;
  decline_reason: string;
  resulting_admission: string | null;
  created_at: string;
}

// GET /superadmin/organizations/<id>/credentials/ (backend #329): a bare array.
// Never carries a file URL: the file is fetched through its own route.
export type CredentialKind =
  | 'FACILITY_REGISTRATION' | 'FACILITY_LICENCE' | 'HEAD_OF_FACILITY_LICENCE' | 'MD_MBBS_CERTIFICATE' | 'OTHER';

export interface OrgCredential {
  id: string;
  kind: CredentialKind;
  issuing_body: string;
  number: string;
  expires_on: string | null;
  has_file: boolean;
  file_name: string;
  uploaded_by_name: string | null;
  created_at: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string;
}
