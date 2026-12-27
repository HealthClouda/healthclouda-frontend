'use client';

import { Fragment, useState, useEffect, useCallback, useId, useMemo, useRef } from 'react';
import { useDashboardPage, useDashboardDetail } from '@/hooks/use-dashboard-page';
import { useWideViewport } from '@/hooks/use-wide-viewport';
import { DashboardShell, useDashboardCrumb, type NavItem } from '@/components/layout/DashboardShell';
import { StatCard } from '@/components/dashboard/StatCard';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { SlidePanel } from '@/components/ui/SlidePanel';
import { useApi, apiAction, usePaginatedList, type ApiState } from '@/hooks/use-api';
import { LiveUpdatesContext } from '@/hooks/use-live-updates';
import { dataGet, ClientApiError } from '@/lib/client-api';
import { ErrorState } from '@/components/ui/ErrorState';
import { useToast } from '@/store/toast';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { OrgLicences } from './OrgLicences';
import { RecordsPage } from './RecordsPage';
import { formInputClass, formFilterClass } from '@/components/ui/FormField';
import { formatDate, formatDateTime, timeAgo, truncate, roleLabel, canonicalRole } from '@/lib/utils';
import { ENDPOINTS } from '@/lib/config';
import type { User } from '@/types/auth';
import type {
  SuperadminStats, OrgSummary, OrganizationDetail, OrganizationInput, StaffMember,
  StaffMemberDetail, UserCreateInput, AuditLogEntry, AuditAction, Paginated, ServiceCheck, SystemHealth, ContactMessage,
  StaffNotificationItem,
} from '@/types/dashboard';

// ─── Icons ───────────────────────────────────────────────────────

function GridIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>;
}
function BuildingIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11" /></svg>;
}
function UsersIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
}
function ClipboardIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>;
}
function RecordsIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14,2 14,8 20,8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>;
}
function BillingIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" /><line x1="1" y1="10" x2="23" y2="10" /></svg>;
}
function MessagesIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>;
}
function SettingsIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>;
}
function PlusIcon() {
  return <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>;
}
function SendIcon() {
  return <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>;
}
function SearchIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>;
}

// ─── Nav ─────────────────────────────────────────────────────────
// Billing/Settings are "Soon": no backend surface yet
// (design_handoff_dashboards/README.md roadmap items).

const NAV: NavItem[] = [
  { id: 'overview', label: 'Dashboard', icon: <GridIcon />, section: 'Main' },
  { id: 'organizations', label: 'Organisations', icon: <BuildingIcon /> },
  { id: 'users', label: 'Users', icon: <UsersIcon /> },
  { id: 'audit', label: 'Audit Logs', icon: <ClipboardIcon /> },
  { id: 'records', label: 'Records', icon: <RecordsIcon />, section: 'Platform' },
  { id: 'billing', label: 'Billing', icon: <BillingIcon />, soon: true },
  { id: 'messages', label: 'Messages', icon: <MessagesIcon /> },
  { id: 'settings', label: 'Settings', icon: <SettingsIcon />, section: 'System', soon: true },
];

// ─── Shared form field styling ──────────────────────────────────

function Field({ label, id, error, children }: { label: string; id?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-text-mid">{label}</span>
        {children}
      </label>
      {error && <p id={`${id}-error`} className="mt-1 text-[11.5px] text-danger">{error}</p>}
    </div>
  );
}
/** Spread on the control inside a Field that has an error, so both are tied together. */
const control = (id: string, error?: string) => ({ id, 'aria-invalid': !!error, 'aria-describedby': error ? `${id}-error` : undefined });

/** The message for each required field that is empty; spaces count as empty. */
function emptyFields<K extends string>(form: Partial<Record<K, string | null>>, messages: Partial<Record<K, string>>): Partial<Record<K, string>> {
  return Object.fromEntries(Object.entries(messages).filter(([k]) => !form[k as K]?.trim())) as Partial<Record<K, string>>;
}
// In the order they appear on screen: a refused save goes to the first one.
const ORG_REQUIRED = {
  name: 'Enter the organisation name.', org_type: 'Choose a type.', email: 'Enter an email address.',
  address: 'Enter the address.', city: 'Enter the city.', state: 'Enter the state.', country_name: 'Enter the country.',
};
const PERSON_REQUIRED = { first_name: 'Enter a first name.', last_name: 'Enter a last name.', email: 'Enter an email address.' };
const STAFF_REQUIRED = { organization: 'Choose an organisation.', role: 'Choose a role.', ...PERSON_REQUIRED };

// A headed group of fields in a panel (w5-b6 group 4b). Required is the normal case,
// so only optional fields are marked, "(optional)", never an asterisk.
function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mb-2">
      <legend className="text-[11px] font-bold text-text-soft uppercase tracking-wider mb-2.5">{title}</legend>
      {children}
    </fieldset>
  );
}
// Sizes come from the shared classes; see FormField.tsx for why a size is never
// appended to inputClass (w5-b6).
const inputClass = formInputClass;

/** The reason box in both Suspend dialogs, user and organisation. */
function SuspendReason({ value, onChange, error }: { value: string; onChange: (v: string) => void; error: string }) {
  return (
    <div>
      <label htmlFor="suspend-reason" className="block text-xs font-medium text-text-soft mb-1">Reason (required)</label>
      <textarea id="suspend-reason" rows={2} maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} className={`${formInputClass} h-auto py-2`} />
      <p className="text-[11px] text-text-soft mt-1">Recorded in the audit log.</p>
      {error && <p role="alert" className="text-xs font-semibold text-danger mt-1">{error}</p>}
    </div>
  );
}

/** The server's message when it refused the reason itself, else undefined. */
function refusedReason(e: unknown): string | undefined {
  if (!(e instanceof ClientApiError) || e.status !== 400) return undefined;
  return (e.data as { details?: { reason?: string[] } } | undefined)?.details?.reason?.[0];
}
const filterClass = formFilterClass;

// ─── Search input (debounced) ───────────────────────────────────

function useDebouncedValue(value: string, delayMs: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

// `label` is required, not optional: a placeholder is not an accessible name
// and disappears the moment the user types, so a screen reader would announce
// a bare text box. Making it required means a new call site cannot omit it.
function SearchInput({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <div className="relative w-[260px]">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-placeholder [&>svg]:w-[14px] [&>svg]:h-[14px]">
        <SearchIcon />
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-9 w-full bg-white border-[1.5px] border-border rounded-lg pl-8 pr-3 text-[12.5px] text-ink outline-none focus:border-primary"
      />
    </div>
  );
}

// ─── Overview page ────────────────────────────────────────────────

function OverviewPage({
  stats, onNavigate,
}: { stats: SuperadminStats | null; onNavigate: (p: string) => void }) {
  // FLAG-061: "Recent Activity" is the newest page of the audit log.
  // /superadmin/activity/ answers {period, limit, activity: {recent_users, …}}
  // (undocumented — the schema says "No response body"), which is neither a
  // list nor {results}, so this box could only ever say "No recent activity".
  const { data: activity, loading: actLoading, error: actError, refetch: actRefetch } =
    useApi<Paginated<AuditLogEntry>>(ENDPOINTS.SA_AUDIT);
  // No `?page_size=5`: the server ignores the param and returns its own page of
  // 20 regardless (measured against api-dev 2026-08-17 — FLAG-013), so the cap
  // has to be applied here, the same way activityList does it below.
  const { data: orgsData, loading: orgsLoading, error: orgsError, refetch: orgsRefetch } =
    useApi<Paginated<OrgSummary>>(ENDPOINTS.SA_ORGS);

  const activityList = (activity?.results ?? []).slice(0, 8);
  const recentOrgs = (orgsData?.results ?? []).slice(0, 5);

  const activityColumns = auditColumns({ compact: true });

  return (
    <div className="space-y-4">
      {/* Five tiles, so five columns at lg: at 3 or 4 the last row would carry an
          empty cell, which reads as a tile that failed to load (FLAG-222).
          FLAG-051: "Active Orgs" and "Total Patients" are back now that the
          backend sends `active_organizations` and `total_patients` (issue
          #158). They had been removed rather than shown blank; `active_records`
          stays separate, because it counts episodes, not patients. */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard loading={!stats} label="Total Users" value={stats?.total_users} icon={<UsersIcon />} color="purple" />
        <StatCard loading={!stats} label="Organisations" value={stats?.total_orgs} icon={<BuildingIcon />} color="blue" />
        <StatCard loading={!stats} label="Active Organisations" value={stats?.active_organizations} icon={<BuildingIcon />} color="blue" />
        <StatCard loading={!stats} label="Total Patients" value={stats?.total_patients} icon={<UsersIcon />} color="purple" />
        <StatCard loading={!stats} label="Active Records" value={stats?.active_records} icon={<ChartCheckIcon />} color="green" />
      </div>

      <SystemHealthCard />

      {/* The title sits in the table's own header row: one card, not a card in a card (w5-b6 group 3c). */}
      <DataTable
          toolbar={<TableHeading title="Recent Organisations" action="View all" onAction={() => onNavigate('organizations')} />}
          columns={[
            { key: 'name', header: 'Organisation', render: (o: OrgSummary) => (
              <div>
                <div className="text-[13px] font-semibold text-ink">{o.name}</div>
                <div className="text-[11px] text-text-soft font-mono">{o.slug}</div>
              </div>
            ) },
            { key: 'status', header: 'Status', render: (o: OrgSummary) => <StatusBadge status={o.is_active ? 'ACTIVE' : 'SUSPENDED'} /> },
            { key: 'created', header: 'Created', className: 'whitespace-nowrap', render: (o: OrgSummary) => <span className="text-xs text-text-soft">{formatDate(o.created_at)}</span> },
          ]}
          data={recentOrgs}
          getRowKey={(o) => o.id}
          loading={orgsLoading}
          error={orgsError}
          onRetry={orgsRefetch}
          emptyTitle="No organisations"
          emptyDescription="None registered yet."
        />

      <DataTable
          toolbar={<TableHeading title="Recent Activity" action="View audit logs" onAction={() => onNavigate('audit')} />}
          columns={activityColumns}
          data={activityList}
          getRowKey={(r) => r.id}
          loading={actLoading}
          error={actError}
          onRetry={actRefetch}
          emptyTitle="No recent activity"
          emptyDescription="System activity will appear here."
        />
    </div>
  );
}

/** A table's title (and optional link) in DataTable's own header row. */
function TableHeading({ title, level = 2, action, onAction }: {
  title: string; level?: 2 | 3; action?: string; onAction?: () => void;
}) {
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <div className="flex flex-1 items-center justify-between gap-3">
      <H className="text-[13.5px] font-bold text-ink">{title}</H>
      {action && <button onClick={onAction} className="text-[11.5px] font-semibold text-primary hover:underline">{action}</button>}
    </div>
  );
}

const SERVICE_ROWS = [
  ['database', 'Database'],
  ['cache', 'Cache (Redis)'],
  ['worker', 'Background worker'],
  ['storage', 'File storage'],
] as const;

const SERVICE_BADGE: Record<ServiceCheck['status'], { status: string; label: string }> = {
  ok: { status: 'ACTIVE', label: 'OK' },
  error: { status: 'INACTIVE', label: 'Error' },
  not_configured: { status: 'CLOSED', label: 'Not configured' },
};

// A status outside the three above (an older shape, or a new one like 'degraded')
// must not reach StatusBadge as undefined: that throws during render and takes the
// whole overview down, which is what the card exists to avoid.
const UNKNOWN_BADGE = { status: 'UNKNOWN', label: 'Unknown' };
function badgeFor(status: string) {
  return (SERVICE_BADGE as Record<string, { status: string; label: string }>)[status] ?? UNKNOWN_BADGE;
}

// Not useApi: it keeps only the error message, and a 503 here carries the
// per-service report the card exists to show (backend #294).
function SystemHealthCard() {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [loading, setLoading] = useState(true);

  const check = useCallback(async () => {
    setLoading(true);
    let report: SystemHealth | null = null;
    try {
      report = await dataGet<SystemHealth>(ENDPOINTS.SA_SYSTEM_HEALTH);
    } catch (e) {
      report = e instanceof ClientApiError && e.status === 503 ? (e.data as SystemHealth | null) : null;
    } finally {
      // Trust only a reply that carries a report: an older backend (pre-#294) or
      // an unexpected body must not crash the overview page.
      const valid = report?.services ? report : null;
      setHealth(valid);
      setUnreachable(!valid);
      setLoading(false);
    }
  }, []);

  useEffect(() => { void check(); }, [check]);

  return (
    <section aria-labelledby="system-health-title" className="rounded-card border border-border bg-white shadow-dash-card p-5">
      <div className="flex items-center justify-between mb-3.5">
        <div className="flex items-center gap-2.5">
          <h2 id="system-health-title" className="text-[13.5px] font-bold text-ink">System Health</h2>
          {health && !loading && (
            <StatusBadge status={health.status === 'healthy' ? 'ACTIVE' : 'INACTIVE'} label={health.status === 'healthy' ? 'Healthy' : 'Unhealthy'} />
          )}
        </div>
        <button onClick={() => void check()} disabled={loading} className="text-[11.5px] font-semibold text-primary hover:underline disabled:opacity-50">
          {loading ? 'Checking…' : 'Check again'}
        </button>
      </div>
      {unreachable && !loading ? (
        <ErrorState title="Could not get a health report" message="The server didn't answer, or answered without a report, so no service could be checked." onRetry={() => void check()} />
      ) : (
        <>
          <ul className="divide-y divide-border">
            {SERVICE_ROWS.map(([key, label]) => {
              const service = health?.services[key];
              return (
                <li key={key} className="flex items-center justify-between py-2">
                  <span className="text-[13px] font-semibold text-ink">{label}</span>
                  <span className="flex items-center gap-2">
                    {service?.error && <span className="text-xs text-danger">{service.error}</span>}
                    {service
                      ? <StatusBadge {...badgeFor(service.status)} />
                      : <span className="text-xs text-text-soft">{health ? 'Not reported' : '…'}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {health && (
            <p className="mt-3 text-[11px] text-text-soft">
              Checked {formatDateTime(health.timestamp)}
              {health.system && ` · Django ${health.system.django_version} · Python ${health.system.python_version}`}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function ChartCheckIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></svg>;
}

// ─── Organisations page ───────────────────────────────────────────

const ORG_TYPE_LABEL: Record<string, string> = {
  HOSPITAL: 'Hospital', CLINIC: 'Clinic', SCHOOL_CLINIC: 'School Clinic',
};

const EMPTY_ORG_FORM: OrganizationInput = {
  name: '', org_type: '', license_number: '', email: '', phone: '', address: '', city: '', state: '', country_code: 'NG', country_name: 'Nigeria',
};

// ─── Organisation detail view (stand-up w2-k1) ───────────────────

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="bg-white rounded-card border border-border p-5">
      <h3 id={id} className="text-[13px] font-bold text-ink mb-3">{title}</h3>
      {children}
    </section>
  );
}

/**
 * What a superadmin needs to know about one organisation. Reads GET /org/<id>/
 * (backend #293 added staff_by_role, org_admins and verified_by, captured live
 * 2026-10-24) and the org's staff from /auth/users/?organization=<id>.
 * Edits and status actions stay in OrgsPage, which owns the panel and dialog.
 */
function OrgDetailView({
  orgId, detail, staffVersion, onBack, onEdit, onAction,
}: {
  /** The org being viewed. useApi keeps the previous org's data while the next one loads. */
  orgId: string;
  detail: ApiState<OrganizationDetail>;
  /** Goes up after a status action, so the Staff table re-reads (suspending an org deactivates its staff). */
  staffVersion: number;
  onBack: () => void;
  onEdit: (org: OrganizationDetail) => void;
  onAction: (org: OrganizationDetail, action: 'suspend' | 'activate' | 'verify') => void;
}) {
  // Only this org's data counts as loaded (review of #205): showing the previous
  // org while the next loads put its Suspend button on screen under no warning.
  const org = detail.data?.id === orgId ? detail.data : null;
  useDashboardCrumb(org?.name ?? null, onBack);
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = !!org;
  // Move focus to the new view, so keyboard and screen-reader users are not
  // left on a "View" button that no longer exists.
  useEffect(() => { if (loaded) heading.current?.focus(); }, [loaded]);

  const staff = usePaginatedList<StaffMember>(org ? `${ENDPOINTS.SA_USERS}?organization=${encodeURIComponent(org.id)}` : null);
  const { refetch: refetchStaff } = staff;
  const seenStaffVersion = useRef(staffVersion);
  useEffect(() => {
    if (staffVersion === seenStaffVersion.current) return;
    seenStaffVersion.current = staffVersion;
    refetchStaff();
  }, [staffVersion, refetchStaff]);

  const back = (
    <button type="button" onClick={onBack} className="text-[13px] font-semibold text-primary hover:underline">
      ← Back to organisations
    </button>
  );

  if (detail.error) {
    return <div className="space-y-4">{back}<ErrorState title="Couldn't load this organisation" message={detail.error} onRetry={detail.refetch} /></div>;
  }
  if (!org) {
    return <div className="space-y-4">{back}<div className="py-14 text-center text-[13px] text-text-soft" role="status">Loading organisation…</div></div>;
  }

  // `?? {}` / `?? []`: backends before #293 (staging today) don't send these.
  const roles = Object.entries(org.staff_by_role ?? {}).sort(([, a], [, b]) => b - a);
  const orgAdmins = org.org_admins ?? [];
  const staffColumns: DataTableColumn<StaffMember>[] = [
    { key: 'user', header: 'Name', render: (u) => (
      <div>
        <div className="text-[13px] font-semibold text-ink">{u.first_name} {u.last_name}</div>
        <div className="text-[11px] text-text-soft">{u.email}</div>
      </div>
    ) },
    { key: 'role', header: 'Role', render: (u) => roleLabel(u.role) },
    { key: 'status', header: 'Status', render: (u) => <UserStatusBadge user={u} /> },
    { key: 'last', header: 'Last sign-in', className: 'whitespace-nowrap', render: (u) => <span className="text-xs text-text-soft">{u.last_login ? timeAgo(u.last_login) : 'Never'}</span> },
  ];

  return (
    <div className="space-y-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 ref={heading} tabIndex={-1} className="font-body font-black text-[22px] text-ink outline-none">{org.name}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-text-soft">
            <span className="font-mono">{org.org_id}</span>
            <StatusBadge status={org.org_type} label={ORG_TYPE_LABEL[org.org_type] ?? org.org_type} />
            <StatusBadge status={org.is_active ? 'ACTIVE' : 'SUSPENDED'} />
            <StatusBadge status={org.is_verified ? 'VERIFIED' : 'PENDING'} label={org.is_verified ? '✓ Verified' : 'Not verified'} />
          </div>
        </div>
        <div className="flex gap-2">
          {/* One blue button: the next sensible action (Verify, Activate, else
              Edit). Suspend is outlined; solid red waits for the confirm (w5-b6). */}
          <Button variant={org.is_verified && org.is_active ? 'primary' : 'secondary'} onClick={() => onEdit(org)}>Edit</Button>
          {!org.is_verified && <Button onClick={() => onAction(org, 'verify')}>Verify</Button>}
          {org.is_active
            ? <Button variant="dangerOutline" onClick={() => onAction(org, 'suspend')}>Suspend</Button>
            : <Button variant={org.is_verified ? 'primary' : 'secondary'} onClick={() => onAction(org, 'activate')}>Activate</Button>}
        </div>
        {!org.is_verified && (
          <p className="basis-full text-[12px] text-text-soft sm:text-right">Verifying needs a facility registration licence on file.</p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Active staff" value={org.total_staff} icon={<UsersIcon />} color="blue" />
        <StatCard label="Patients" value={org.total_patients} icon={<UsersIcon />} color="purple" />
        <StatCard label="Episodes" value={org.total_episodes} icon={<RecordsIcon />} color="green" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <DetailSection title="Details">
          <dl className="divide-y divide-row-hairline text-[13px]">
            <Fact label="Email">{org.email}</Fact>
            <Fact label="Phone">{org.phone || '–'}</Fact>
            <Fact label="Address">{org.address}</Fact>
            <Fact label="City / State">{org.city}, {org.state}</Fact>
            <Fact label="Country">{org.country_name}</Fact>
            <Fact label="Licence number">{org.license_number || '–'}</Fact>
            <Fact label="On HealthClouda since">{formatDate(org.created_at)}</Fact>
          </dl>
        </DetailSection>

        <div className="space-y-4">
          <DetailSection title="Verification">
            {org.is_verified ? (
              <p className="text-[13px] text-ink">
                Verified on {formatDate(org.verified_at)}
                {org.verified_by
                  ? <> by <b>{org.verified_by.full_name}</b></>
                  // Orgs verified before backend #293 recorded who did it.
                  : <span className="text-text-soft"> · verifier not recorded</span>}
              </p>
            ) : (
              <p className="text-[13px] text-text-soft">Not verified yet.</p>
            )}
          </DetailSection>

          <DetailSection title="Organisation admins">
            {!org.is_active ? (
              // Only ACTIVE admins are listed, and suspending deactivated them all:
              // they come back on Activate, so this is not "no admin".
              <p className="text-[13px] text-text-soft">
                Suspended: its admins are deactivated with the rest of the staff and return when you activate it.
              </p>
            ) : orgAdmins.length === 0 ? (
              <p className="rounded-lg bg-warning-bg px-3 py-2.5 text-[12.5px] text-warning-strong">
                No organisation admin. Nobody at this organisation can invite or manage its staff. Invite one from Users.
              </p>
            ) : (
              <ul className="space-y-2">
                {orgAdmins.map((a) => (
                  <li key={a.id} className="text-[13px]">
                    <span className="font-semibold text-ink">{a.full_name}</span>
                    <span className="block text-[11px] text-text-soft">{a.email}</span>
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>

          <DetailSection title="Staff by role">
            {roles.length === 0 ? (
              <p className="text-[13px] text-text-soft">No active staff.</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {roles.map(([role, n]) => (
                  <li key={role} className="inline-flex items-center gap-1.5 rounded-full bg-chip px-3 py-1 text-[12px] font-semibold text-primary">
                    {roleLabel(role)}<span className="tabular-nums text-ink">{n}</span>
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>
        </div>
      </div>

      {/* Verifying marks the licence reviewed, so re-read it after any action here. */}
      <OrgLicences key={staffVersion} orgId={org.id} />

      {/* A labelled region (as DetailSection was), without a second card around the table. */}
      <section aria-label="Staff">
      <DataTable
          toolbar={<TableHeading title="Staff" level={3} />}
          columns={staffColumns}
          data={staff.items}
          getRowKey={(u) => u.id}
          loading={staff.loading}
          error={staff.error}
          onRetry={staff.refetch}
          emptyTitle="No staff yet"
          emptyDescription="Invite staff into this organisation from Users."
          page={staff.page}
          totalPages={staff.totalPages}
          onPageChange={staff.setPage}
          totalCount={staff.count}
          pageSize={20}
        />
      </section>
    </div>
  );
}

function OrgsPage({ onInviteAdmin }: { onInviteAdmin: (org: { id: string; name: string }) => void }) {
  const [justCreated, setJustCreated] = useState<{ id: string; name: string } | null>(null);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);
  const endpoint = ENDPOINTS.SA_ORGS + (debouncedSearch ? `?search=${encodeURIComponent(debouncedSearch)}` : '');
  const { items: orgs, count, page, setPage, totalPages, loading, error, refetch } =
    usePaginatedList<OrgSummary>(endpoint);
  useEffect(() => { setPage(1); }, [debouncedSearch, setPage]);

  const { toast } = useToast();
  const [confirm, setConfirm] = useState<{ org: OrgSummary; action: 'suspend' | 'activate' | 'verify' } | null>(null);
  // Suspend needs a reason; cleared whenever the dialog opens or closes, as on Users.
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  useEffect(() => { setReason(''); setReasonError(''); }, [confirm]);
  const [working, setWorking] = useState(false);
  const [formPanel, setFormPanel] = useState<{ mode: 'add' } | { mode: 'edit'; org: OrgSummary } | null>(null);
  const [form, setForm] = useState<OrganizationInput>(EMPTY_ORG_FORM);
  // Empty required fields are pointed out only after a refused save.
  const [tried, setTried] = useState(false);
  const empty = emptyFields(form, ORG_REQUIRED);
  const errors = tried ? empty : {};
  // Baseline the edit form was prefilled from, so submit can send only what
  // actually changed. Null while the detail fetch is in flight or has failed.
  const [original, setOriginal] = useState<OrganizationInput | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // w2-k1: "View" opens the detail view in place of the table. Kept in the
  // address (#organizations/<id>) so browser Back closes it (group 5).
  const [viewingId, setViewingId] = useDashboardDetail('organizations');
  const orgDetail = useApi<OrganizationDetail>(viewingId ? ENDPOINTS.SA_ORG(viewingId) : null);
  // Going back removes the button just pressed (breadcrumb or ← Back), so focus
  // lands on the list's heading instead of <body> (review of #233).
  const listHeading = useRef<HTMLHeadingElement>(null);
  // Any return to the list (breadcrumb, ← Back, or the browser's Back) moves focus.
  const wasViewing = useRef(viewingId);
  useEffect(() => {
    const returned = wasViewing.current !== null && viewingId === null;
    wasViewing.current = viewingId;
    if (returned) listHeading.current?.focus();
  }, [viewingId]);
  const closeDetail = () => setViewingId(null);
  const [staffVersion, setStaffVersion] = useState(0);

  function openAdd() {
    setTried(false);
    setForm(EMPTY_ORG_FORM);
    setOriginal(null);
    setDetailError(null);
    setFormPanel({ mode: 'add' });
  }

  /**
   * Prefill from `GET /org/<id>/`, never from the list row: `OrganizationList`
   * carries neither `address` nor `country_code` (verified live 2026-08-17), so
   * a row-based prefill shows a blank required Address and saves the admin's
   * guess over the stored one. `OrganizationOrgAdmin` has both.
   */
  async function openEdit(org: OrgSummary) {
    setTried(false);
    setFormPanel({ mode: 'edit', org });
    setForm(EMPTY_ORG_FORM);
    setOriginal(null);
    setDetailError(null);
    await loadDetail(org);
  }

  async function loadDetail(org: OrgSummary) {
    setLoadingDetail(true);
    setDetailError(null);
    try {
      const detail = await dataGet<OrganizationDetail>(ENDPOINTS.SA_ORG(org.id));
      const prefilled: OrganizationInput = {
        name: detail.name, org_type: detail.org_type, email: detail.email,
        phone: detail.phone ?? '', address: detail.address, city: detail.city,
        state: detail.state, country_code: detail.country_code, country_name: detail.country_name,
        license_number: detail.license_number ?? '',
      };
      setForm(prefilled);
      setOriginal(prefilled);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : 'Could not load this organisation');
    } finally {
      setLoadingDetail(false);
    }
  }

  async function submitForm() {
    const [firstEmpty] = Object.keys(empty);
    if (firstEmpty) {
      setTried(true);
      document.getElementById(`org-${firstEmpty}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      if (formPanel?.mode === 'edit') {
        // PATCH, not PUT: PUT is a full replace, so any write-serializer field
        // the form doesn't render would be overwritten with whatever the form
        // happens to hold. `PatchedOrganizationOrgAdminRequest` requires nothing.
        const changed: Partial<OrganizationInput> = {};
        for (const key of Object.keys(form) as (keyof OrganizationInput)[]) {
          if (!original || form[key] !== original[key]) changed[key] = form[key];
        }
        if (Object.keys(changed).length === 0) {
          toast.success('No changes to save');
          setFormPanel(null);
          return;
        }
        await apiAction(ENDPOINTS.SA_ORG(formPanel.org.id), 'PATCH', changed);
        toast.success('Organisation updated');
      } else {
        const res = (await apiAction(ENDPOINTS.SA_ORGS, 'POST', form)) as { organization?: { id: string; name: string } } | null;
        toast.success('Organisation created');
        // Nobody can run a new organisation until someone is invited to (group 4b).
        if (res?.organization) setJustCreated(res.organization);
      }
      setFormPanel(null);
      refetch();
      if (viewingId) orgDetail.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save organisation');
    } finally {
      setSaving(false);
    }
  }

  async function runAction() {
    if (!confirm) return;
    setWorking(true);
    let keepOpen = false;
    try {
      const path =
        confirm.action === 'suspend' ? ENDPOINTS.SA_ORG_SUSPEND(confirm.org.id)
        : confirm.action === 'activate' ? ENDPOINTS.SA_ORG_ACTIVATE(confirm.org.id)
        : ENDPOINTS.SA_ORG_VERIFY(confirm.org.id);
      await apiAction(path, 'POST', confirm.action === 'suspend' ? { reason: reason.trim() } : undefined);
      // Spelled out: `${action}d` read "suspendd" and "verifyd".
      const done = { suspend: 'suspended', activate: 'activated', verify: 'verified' }[confirm.action];
      toast.success(`Organisation ${done} successfully`);
      refetch();
      if (viewingId) {
        orgDetail.refetch();
        setStaffVersion((v) => v + 1);
      }
    } catch (e) {
      const fieldError = refusedReason(e);
      if (confirm.action === 'suspend' && fieldError) {
        setReasonError(fieldError);
        keepOpen = true; // dialog stays open, text intact
      } else {
        toast.error(e instanceof Error ? e.message : 'Action failed');
      }
    } finally {
      setWorking(false);
      if (!keepOpen) setConfirm(null);
    }
  }

  const columns: DataTableColumn<OrgSummary>[] = [
    { key: 'name', header: 'Organisation', render: (org) => (
      <div className="flex items-center gap-2.5">
        <Avatar firstName={org.name} lastName="" size="sm" />
        <div>
          <div className="text-[13px] font-semibold text-ink">{org.name}</div>
          <div className="text-[11px] text-text-soft font-mono">{org.slug}</div>
        </div>
      </div>
    ) },
    { key: 'type', header: 'Type', render: (org) => <StatusBadge status={org.org_type} label={ORG_TYPE_LABEL[org.org_type] ?? org.org_type} /> },
    { key: 'status', header: 'Status', render: (org) => <StatusBadge status={org.is_active ? 'ACTIVE' : 'SUSPENDED'} /> },
    { key: 'verified', header: 'Verified', render: (org) => <StatusBadge status={org.is_verified ? 'VERIFIED' : 'PENDING'} label={org.is_verified ? '✓ Verified' : 'Pending'} /> },
    { key: 'staff', header: 'Staff', className: 'tabular-nums', render: (org) => org.total_staff ?? '–' },
    { key: 'created', header: 'Date Added', className: 'whitespace-nowrap', render: (org) => <span className="text-xs text-text-soft">{formatDate(org.created_at)}</span> },
    { key: 'actions', header: 'Actions', render: (org) => (
      <div className="flex items-center gap-1.5">
        <button onClick={() => setViewingId(org.id)} className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-text-mid hover:border-primary hover:text-primary hover:bg-chip transition-colors">View</button>
        {!org.is_verified && (
          <button onClick={() => setConfirm({ org, action: 'verify' })} className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-primary hover:bg-chip transition-colors">Verify</button>
        )}
        {org.is_active
          ? <button onClick={() => setConfirm({ org, action: 'suspend' })} className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-text-mid transition-colors hover:border-danger/40 hover:text-danger hover:bg-danger-bg focus-visible:border-danger/40 focus-visible:text-danger focus-visible:bg-danger-bg">Suspend</button>
          : <button onClick={() => setConfirm({ org, action: 'activate' })} className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-text-mid transition-colors hover:border-success/40 hover:text-success hover:bg-success-bg focus-visible:border-success/40 focus-visible:text-success focus-visible:bg-success-bg">Activate</button>}
      </div>
    ) },
  ];

  return (
    <div className="space-y-4">
      {viewingId ? (
        <OrgDetailView
          orgId={viewingId}
          detail={orgDetail}
          staffVersion={staffVersion}
          onBack={closeDetail}
          onEdit={(org) => void openEdit(org)}
          onAction={(org, action) => setConfirm({ org, action })}
        />
      ) : (
      <>
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 ref={listHeading} tabIndex={-1} className="font-body font-black text-[22px] text-ink outline-none">Organisations</h2>
          <p className="text-[13px] text-text-soft mt-0.5">Manage all hospitals, clinics and facilities on HealthClouda</p>
        </div>
        <Button onClick={openAdd} className="gap-1.5">
          <PlusIcon />
          Add Organisation
        </Button>
      </div>

      {justCreated && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 bg-success-bg border border-success/20 rounded-lg px-4 py-3">
          <p className="text-[13px] text-ink">
            <b>{justCreated.name}</b> was added. Nobody can run it until someone is invited as its admin.
          </p>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => { onInviteAdmin(justCreated); setJustCreated(null); }}>Invite its first admin</Button>
            <Button size="sm" variant="secondary" onClick={() => setJustCreated(null)}>Later</Button>
          </div>
        </div>
      )}

      <DataTable
        columns={columns}
        data={orgs}
        getRowKey={(o) => o.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        emptyTitle="No organisations found"
        emptyDescription={search ? 'Try adjusting your search.' : 'No organisations have been registered yet.'}
        emptyAction={search && <Button variant="secondary" size="sm" onClick={() => setSearch('')}>Clear search</Button>}
        toolbar={<SearchInput value={search} onChange={setSearch} placeholder="Search by name or slug…" label="Search organisations" />}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        totalCount={count}
        pageSize={20}
      />
      </>
      )}

      <SlidePanel
        open={!!formPanel}
        onClose={() => setFormPanel(null)}
        title={formPanel?.mode === 'edit' ? 'Edit Organisation' : 'Add Organisation'}
        subtitle={formPanel?.mode === 'edit' ? formPanel.org.name : 'Register a new facility on HealthClouda'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormPanel(null)} disabled={saving}>Cancel</Button>
            <Button className="flex-1" onClick={submitForm} loading={saving} disabled={loadingDetail || !!detailError}>{formPanel?.mode === 'edit' ? 'Save Changes' : 'Add Organisation'}</Button>
          </>
        }
      >
        {detailError ? (
          <ErrorState
            title="Couldn't load this organisation"
            message={detailError}
            onRetry={() => { if (formPanel?.mode === 'edit') void loadDetail(formPanel.org); }}
          />
        ) : loadingDetail ? (
          // Never render the form half-populated: an empty Address field here
          // reads as "this org has no address" rather than "not loaded yet".
          <div className="py-14 text-center text-[13px] text-text-soft" role="status">Loading organisation details…</div>
        ) : (
        <>
        <FormSection title="Facility">
          <Field label="Organisation name" id="org-name" error={errors.name}>
            <input {...control('org-name', errors.name)} className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Type" id="org-org_type" error={errors.org_type}>
            {/* No default: a silent "Clinic" saved hospitals as clinics (group 4b). */}
            <select {...control('org-org_type', errors.org_type)} className={inputClass} value={form.org_type} onChange={(e) => setForm({ ...form, org_type: e.target.value })}>
              <option value="">Select type…</option>
              <option value="HOSPITAL">Hospital</option>
              <option value="CLINIC">Clinic</option>
              <option value="SCHOOL_CLINIC">School Clinic</option>
            </select>
          </Field>
          <Field label="Licence number (optional)">
            <input className={inputClass} value={form.license_number ?? ''} onChange={(e) => setForm({ ...form, license_number: e.target.value })} />
          </Field>
        </FormSection>
        <FormSection title="Contact">
          <Field label="Email" id="org-email" error={errors.email}>
            <input {...control('org-email', errors.email)} type="email" className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Phone (optional)">
            <input className={inputClass} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
        </FormSection>
        <FormSection title="Location">
          <Field label="Address" id="org-address" error={errors.address}>
            <input {...control('org-address', errors.address)} className={inputClass} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="City" id="org-city" error={errors.city}>
              <input {...control('org-city', errors.city)} className={inputClass} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </Field>
            <Field label="State" id="org-state" error={errors.state}>
              <input {...control('org-state', errors.state)} className={inputClass} value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            </Field>
          </div>
          <Field label="Country" id="org-country_name" error={errors.country_name}>
            <input {...control('org-country_name', errors.country_name)} className={inputClass} value={form.country_name} onChange={(e) => setForm({ ...form, country_name: e.target.value })} />
          </Field>
        </FormSection>
        </>
        )}
      </SlidePanel>

      <ConfirmDialog
        open={!!confirm}
        onClose={() => { if (!working) setConfirm(null); }} // in flight: a refused reason must land in an open dialog
        onConfirm={runAction}
        loading={working}
        title={`${confirm?.action === 'verify' ? 'Verify' : confirm?.action === 'suspend' ? 'Suspend' : 'Activate'} Organisation`}
        description={confirm?.action === 'suspend'
          ? `Are you sure you want to suspend "${confirm.org.name}"? Every staff member at this organisation will be deactivated and can't sign in until it is activated again.`
          : confirm?.action === 'activate'
            ? `The staff accounts switched off when "${confirm.org.name}" was suspended will be switched back on and able to sign in. Anyone switched off individually, by you or by the organisation, stays off.`
            : `Are you sure you want to verify "${confirm?.org.name}"? It needs a facility registration licence that has not expired, uploaded in the Licences section of its page.`}
        confirmLabel={confirm?.action === 'suspend' ? 'Suspend' : confirm?.action === 'activate' ? 'Activate' : 'Verify'}
        confirmVariant={confirm?.action === 'suspend' ? 'danger' : 'primary'}
        confirmDisabled={confirm?.action === 'suspend' && !reason.trim()}
      >
        {confirm?.action === 'suspend' && (
          <SuspendReason value={reason} onChange={setReason} error={reasonError} />
        )}
      </ConfirmDialog>
    </div>
  );
}

// ─── Users page ───────────────────────────────────────────────────

const EMPTY_USER_FORM: UserCreateInput = { email: '', first_name: '', last_name: '', role: '', phone: '', organization: '' };

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    // A fixed label column with the value beside it: on a wide card, label left /
    // value right put them ~600px apart (w5-b6 group 3c).
    <div className="grid grid-cols-[minmax(0,10rem)_1fr] gap-4 py-2.5">
      <dt className="text-text-soft">{label}</dt>
      <dd className="font-medium text-ink break-words">{children}</dd>
    </div>
  );
}

// Roles offered by the filter. Matches RoleEnum in the live schema; PATIENT is
// included because /auth/users/ lists patients too, not just staff.
// w5-b2 / backend FLAG-647: one status badge for both user lists (Users and an
// organisation's staff), so the two screens cannot label one person differently.
// Order matters: suspended before inactive before "Invite pending". Every suspended
// user on dev had never signed in, and a switched-off user (an org admin can
// deactivate one without suspending them) may never have either; "Invite pending"
// on either would suggest the invite still works.
function UserStatusBadge({ user }: { user: StaffMember }) {
  if (user.is_suspended) return <StatusBadge status="SUSPENDED" label="Suspended" />;
  if (!user.is_active) return <StatusBadge status="INACTIVE" />;
  if (user.last_login == null) return <StatusBadge status="PENDING" label="Invite pending" />;
  return <StatusBadge status="ACTIVE" />;
}

const ROLE_FILTERS = [
  { value: 'SUPERADMIN', label: 'Super Admin' },
  { value: 'ORGANIZATION_ADMIN', label: 'Org Admin' },
  { value: 'DOCTOR', label: 'Doctor' },
  { value: 'NURSE', label: 'Nurse' },
  { value: 'RECEPTIONIST', label: 'Receptionist' },
  { value: 'PATIENT', label: 'Patient' },
] as const;

// w5-b6: every role was the same blue pill in raw capitals ("ORGANIZATION
// ADMIN"). Readable names, and the roles an admin scans for get their own hue.
const ROLE_BADGE_NEUTRAL = 'bg-row-hairline text-text-mid';
const ROLE_BADGE: Record<string, string> = {
  SUPERADMIN: 'bg-ink text-white',
  ORGANIZATION_ADMIN: 'bg-purple-bg text-purple',
  DOCTOR: 'bg-info-bg text-info',
  NURSE: 'bg-teal-bg text-teal',
};

// The user confirm dialog's wording, one entry per action (a missing one is a type error).
const USER_ACTIONS: Record<'suspend' | 'activate' | 'reset', {
  title: string; label: string; variant: 'danger' | 'warning' | 'primary'; describe: (name: string, email: string) => string;
}> = {
  suspend: { title: 'Suspend User', label: 'Suspend', variant: 'danger',
    // Says what happens, not "are you sure" (w5-b6 group 4a).
    describe: (n) => `${n} will be signed out straight away and can't sign in until you activate them again. Their records are kept.` },
  activate: { title: 'Activate User', label: 'Activate', variant: 'primary',
    describe: (n) => `Are you sure you want to activate ${n}?` },
  // Not destructive, so no red (w5-b6), but it signs the user out on every
  // device: amber warning icon, blue button (owner, 23 Nov). It names the
  // address so a wrong or stale email is caught before the link is sent.
  reset: { title: 'Reset Password', label: 'Send reset link', variant: 'warning',
    describe: (n, email) => `${n} will be signed out on every device and their current password will stop working. We'll email a link to ${email} so they can set a new one.` },
};

function UsersPage({ currentUserId, inviteOrg = null, onInviteOpened }: {
  currentUserId: string; inviteOrg?: { id: string; name: string } | null; onInviteOpened?: () => void;
}) {
  // The org "Invite its first admin" came from. The dropdown lists only the first page
  // of GET /org/, so a new org may be missing from it: add it, or the select would read
  // "Select organisation…" while one is chosen (review of #236).
  const [presetOrg, setPresetOrg] = useState<{ id: string; name: string } | null>(null);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState<'' | 'true' | 'false'>('');
  const [orgFilter, setOrgFilter] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);

  // FLAG-205 correction: `?role=` IS honoured, despite being absent from the
  // schema at the time — measured against api-dev 2026-08-19. It was dropped
  // during D1 on the assumption that schema absence meant non-support; on this
  // backend it did not. Verify, don't infer.
  // w2-k2: backend #293 published all four filters, and `?is_active=` and
  // `?organization=` were measured honoured on api-dev 2026-10-24 against a
  // nonsense-param control (is_active=false → 0 of 10, organization=<id> → 1).
  const params = new URLSearchParams();
  if (debouncedSearch) params.set('search', debouncedSearch);
  if (role) params.set('role', role);
  // w5-b2 / backend FLAG-647: "All" means everyone, suspended users included.
  // Opt-in, because the backend default (also used by an organisation's staff
  // list) keeps hiding them.
  if (status) {
    params.set('is_active', status);
  } else {
    params.set('include_suspended', 'true');
  }
  if (orgFilter) params.set('organization', orgFilter);
  const filtered = !!(role || status || orgFilter);
  const query = params.toString();
  const endpoint = ENDPOINTS.SA_USERS + (query ? `?${query}` : '');

  const { items: users, count, page, setPage, totalPages, loading, error, refetch } =
    usePaginatedList<StaffMember>(endpoint);
  // No page-reset effect: usePaginatedList resets during render when the
  // endpoint changes (#78). The effect that used to be here fired AFTER the
  // render that had already requested the stale page.

  const { toast } = useToast();
  const [confirm, setConfirm] = useState<{ user: StaffMember; action: keyof typeof USER_ACTIONS } | null>(null);
  const [working, setWorking] = useState(false);
  // Suspend needs a reason (backend #325); cleared whenever the dialog opens or closes.
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  useEffect(() => { setReason(''); setReasonError(''); }, [confirm]);
  const [invitePanel, setInvitePanel] = useState(false);
  const [form, setForm] = useState<UserCreateInput>(EMPTY_USER_FORM);
  const [tried, setTried] = useState(false); // as on Organisations
  const empty: Partial<Record<keyof typeof STAFF_REQUIRED, string>> = emptyFields(form, form.role === 'SUPERADMIN' ? PERSON_REQUIRED : STAFF_REQUIRED);
  const errors = tried ? empty : {};
  const [saving, setSaving] = useState(false);
  const [justResent, setJustResent] = useState<Set<string>>(new Set());
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = useApi<StaffMemberDetail>(detailId ? ENDPOINTS.SA_USER(detailId) : null);

  // FLAG-013: `?page_size=100` was a no-op — the server ignores it and returns
  // 20. Both org dropdowns (the filter and the invite form) are therefore capped
  // at the first 20 organisations. Harmless at 3 orgs; it needs real paging (or
  // a searchable picker) before the org count reaches 20.
  const { data: orgOptions } = useApi<Paginated<OrgSummary>>(ENDPOINTS.SA_ORGS);

  function openInvite() {
    setTried(false);
    setForm(EMPTY_USER_FORM);
    setInvitePanel(true);
  }

  useEffect(() => {
    if (!inviteOrg) return;
    setPresetOrg(inviteOrg);
    setTried(false);
    setForm({ ...EMPTY_USER_FORM, organization: inviteOrg.id, role: 'ORGANIZATION_ADMIN' });
    setInvitePanel(true);
    onInviteOpened?.();
  }, [inviteOrg, onInviteOpened]);

  async function submitInvite() {
    const [firstEmpty] = Object.keys(empty);
    if (firstEmpty) {
      setTried(true);
      document.getElementById(`invite-${firstEmpty}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const body: UserCreateInput = { ...form };
      if (form.role === 'SUPERADMIN') delete body.organization;
      await apiAction(ENDPOINTS.SA_USERS, 'POST', body);
      toast.success('Invitation sent');
      setInvitePanel(false);
      refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send invitation');
    } finally {
      setSaving(false);
    }
  }

  async function runAction() {
    if (!confirm) return;
    setWorking(true);
    let keepOpen = false;
    try {
      if (confirm.action === 'suspend') {
        await apiAction(ENDPOINTS.SA_USER_SUSPEND(confirm.user.id), 'POST', { reason: reason.trim() });
        toast.success('User suspended');
      } else if (confirm.action === 'reset') {
        // A 429 lands in the catch below; no retry (backend #319).
        await apiAction(ENDPOINTS.SA_USER_SEND_RESET(confirm.user.id), 'POST');
        toast.success('Password reset link sent');
      } else {
        await apiAction(ENDPOINTS.SA_USER_ACTIVATE(confirm.user.id), 'POST');
        toast.success('User activated');
      }
      // A reset changes nothing the list shows; the detail reload below
      // picks up "must change password".
      if (confirm.action !== 'reset') refetch();
      if (detailId === confirm.user.id) detail.refetch();
    } catch (e) {
      const fieldError = refusedReason(e);
      if (confirm.action === 'suspend' && fieldError) {
        setReasonError(fieldError);
        keepOpen = true; // dialog stays open, text intact
      } else {
        toast.error(e instanceof Error ? e.message : 'Action failed');
      }
    } finally {
      setWorking(false);
      if (!keepOpen) setConfirm(null);
    }
  }

  async function resend(u: StaffMember) {
    try {
      await apiAction(ENDPOINTS.SA_USER_RESEND_SETUP(u.id), 'POST');
      toast.success('Setup email resent');
      setJustResent((s) => new Set(s).add(u.id));
      setTimeout(() => setJustResent((s) => { const n = new Set(s); n.delete(u.id); return n; }), 6000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not resend');
    }
  }

  const columns: DataTableColumn<StaffMember>[] = [
    { key: 'user', header: 'User', render: (u) => (
      <div className="flex items-center gap-2.5">
        <Avatar firstName={u.first_name} lastName={u.last_name} size="sm" />
        <div>
          <button
            type="button"
            onClick={() => setDetailId(u.id)}
            aria-label={`View details for ${u.first_name} ${u.last_name}`}
            className="text-[13px] font-semibold text-ink hover:underline text-left rounded focus-visible:outline-2 focus-visible:outline-primary"
          >
            {u.first_name} {u.last_name}
          </button>
          <div className="text-[11px] text-text-soft">{u.email}</div>
        </div>
      </div>
    ) },
    { key: 'role', header: 'Role', render: (u) => (
      <span className={`inline-flex items-center px-[11px] py-[3px] rounded-full text-[11px] font-bold whitespace-nowrap ${ROLE_BADGE[canonicalRole(u.role)] ?? ROLE_BADGE_NEUTRAL}`}>
        {roleLabel(u.role)}
      </span>
    ) },
    { key: 'org', header: 'Organisation', render: (u) => u.organization?.name ?? '–' },
    { key: 'status', header: 'Status', render: (u) => <UserStatusBadge user={u} /> },
    { key: 'joined', header: 'Joined', className: 'whitespace-nowrap', render: (u) => <span className="text-xs text-text-soft">{u.date_joined ? formatDate(u.date_joined) : '–'}</span> },
    { key: 'actions', header: 'Actions', render: (u) => (
      <div className="flex items-center gap-1.5">
        {u.is_active && u.last_login == null && (
          <button onClick={() => resend(u)} className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-primary hover:bg-chip transition-colors whitespace-nowrap">
            {justResent.has(u.id) ? 'Invite sent ✓' : 'Resend'}
          </button>
        )}
        {/* Not on your own account: the backend refuses it, so it was a dead end. */}
        {u.is_active
          ? u.id !== currentUserId && <button onClick={() => setConfirm({ user: u, action: 'suspend' })} className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-text-mid transition-colors hover:border-danger/40 hover:text-danger hover:bg-danger-bg focus-visible:border-danger/40 focus-visible:text-danger focus-visible:bg-danger-bg">Suspend</button>
          : <button onClick={() => setConfirm({ user: u, action: 'activate' })} className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-text-mid transition-colors hover:border-success/40 hover:text-success hover:bg-success-bg focus-visible:border-success/40 focus-visible:text-success focus-visible:bg-success-bg">Activate</button>}
      </div>
    ) },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-body font-black text-[22px] text-ink">Users</h2>
          <p className="text-[13px] text-text-soft mt-0.5">All registered staff and patients across HealthClouda</p>
        </div>
        <Button onClick={openInvite} className="gap-1.5">
          <PlusIcon />
          Invite User
        </Button>
      </div>

      <DataTable
        columns={columns}
        data={users}
        getRowKey={(u) => u.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        emptyTitle="No users found"
        emptyDescription={search || filtered ? 'Try adjusting your search or filters.' : 'No users registered yet.'}
        emptyAction={(search || filtered) && (
          <Button variant="secondary" size="sm" onClick={() => { setSearch(''); setRole(''); setStatus(''); setOrgFilter(''); }}>Clear filters</Button>
        )}
        toolbar={
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput value={search} onChange={setSearch} placeholder="Search by name or email…" label="Search users" />
            <select
              aria-label="Filter by role"
              className={`${filterClass} w-auto`}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="">All roles</option>
              {ROLE_FILTERS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <select
              aria-label="Filter by organisation"
              className={`${filterClass} w-auto max-w-[220px]`}
              value={orgFilter}
              onChange={(e) => setOrgFilter(e.target.value)}
            >
              <option value="">All organisations</option>
              {orgOptions?.results.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            {/* is_active=false returns suspended AND switched-off users, so the
                option says both. "All" opts in to suspended users too. "Invite
                pending" is shown from last_login and counts as Active here. */}
            <select
              aria-label="Filter by status"
              className={`${filterClass} w-auto`}
              value={status}
              onChange={(e) => setStatus(e.target.value as '' | 'true' | 'false')}
            >
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Suspended or inactive</option>
            </select>
          </div>
        }
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        totalCount={count}
        pageSize={20}
      />

      {/* w2-k2: read-only account facts. w5-b1 / FLAG-252: Reset password
          emails the user a one-time link. Only for users who have signed in
          and are active, and never on your own account (it would sign you
          out with a dead password). Pending invites use Resend in the row. */}
      <SlidePanel
        open={!!detailId}
        onClose={() => setDetailId(null)}
        title="User details"
        subtitle={detail.data ? `${detail.data.first_name} ${detail.data.last_name}` : undefined}
        // Your own active account has no buttons: pass no footer, not an empty bar.
        footer={detail.data && (!detail.data.is_active || detail.data.id !== currentUserId) ? (
          <>
            {detail.data.is_active && detail.data.last_login != null && (
              <Button variant="secondary" className="flex-1" onClick={() => setConfirm({ user: detail.data!, action: 'reset' })}>Reset password</Button>
            )}
            {detail.data.is_active
              ? <Button variant="dangerOutline" className="flex-1" onClick={() => setConfirm({ user: detail.data!, action: 'suspend' })}>Suspend</Button>
              : <Button className="flex-1" onClick={() => setConfirm({ user: detail.data!, action: 'activate' })}>Activate</Button>}
          </>
        ) : undefined}
      >
        {detail.error ? (
          <ErrorState title="Couldn't load this user" message={detail.error} onRetry={detail.refetch} />
        ) : detail.loading || !detail.data ? (
          <div className="py-14 text-center text-[13px] text-text-soft" role="status">Loading user details…</div>
        ) : (
          <dl className="divide-y divide-row-hairline text-[13px]">
            <Fact label="Email">{detail.data.email}</Fact>
            <Fact label="Phone">{detail.data.phone || '–'}</Fact>
            <Fact label="Role">{roleLabel(detail.data.role)}</Fact>
            <Fact label="Organisation">
              {detail.data.organization ? (
                <>
                  {detail.data.organization.name}
                  <span className="block text-[11px] text-text-soft">{detail.data.organization.org_id}</span>
                </>
              ) : 'None (platform account)'}
            </Fact>
            <Fact label="Status">
              <UserStatusBadge user={detail.data} />
            </Fact>
            <Fact label="Joined">{formatDate(detail.data.date_joined)}</Fact>
            <Fact label="Last sign-in">{detail.data.last_login ? formatDateTime(detail.data.last_login) : 'Never'}</Fact>
            <Fact label="Password last changed">{detail.data.password_changed_at ? formatDateTime(detail.data.password_changed_at) : 'Never'}</Fact>
            <Fact label="Must change password at next sign-in">{detail.data.force_password_change ? 'Yes' : 'No'}</Fact>
          </dl>
        )}
      </SlidePanel>

      <SlidePanel
        open={invitePanel}
        onClose={() => setInvitePanel(false)}
        title="Invite User"
        subtitle="Invite someone to HealthClouda"
        footer={
          <>
            <Button variant="secondary" onClick={() => setInvitePanel(false)} disabled={saving}>Cancel</Button>
            <Button className="flex-1 gap-1.5" onClick={submitInvite} loading={saving}>
              <SendIcon />
              Send Invitation
            </Button>
          </>
        }
      >
        <div className="flex gap-2.5 items-start bg-chip border-[1.5px] border-primary/30 rounded-lg p-3.5 mb-5">
          <p className="text-xs text-primary leading-relaxed">
            No password needed: they will receive an email with a secure link to set their own password.
          </p>
        </div>
        {/* Who for, first: a super admin reaches every hospital, so it is never one
            slip away in the same list as Doctor (group 4b). */}
        <FormSection title="Invite for">
          {/* The fieldset + legend already name this group for screen readers. */}
          <div className="flex flex-col gap-2 mb-4">
            {([['staff', 'Staff at an organisation'], ['platform', 'Platform super admin']] as const).map(([who, label]) => (
              <label key={who} className="flex items-center gap-2 text-[13px] text-ink cursor-pointer">
                <input
                  type="radio"
                  name="invite-for"
                  checked={(form.role === 'SUPERADMIN') === (who === 'platform')}
                  onChange={() => setForm({ ...form, role: who === 'platform' ? 'SUPERADMIN' : '', organization: '' })}
                />
                {label}
              </label>
            ))}
          </div>
        </FormSection>
        {form.role !== 'SUPERADMIN' && (
          <>
            <Field label="Organisation" id="invite-organization" error={errors.organization}>
              <select {...control('invite-organization', errors.organization)} className={inputClass} value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })}>
                <option value="">Select organisation…</option>
                {presetOrg && !orgOptions?.results.some((o) => o.id === presetOrg.id) && (
                  <option value={presetOrg.id}>{presetOrg.name}</option>
                )}
                {orgOptions?.results.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
            <Field label="Role" id="invite-role" error={errors.role}>
              <select {...control('invite-role', errors.role)} className={inputClass} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option value="">Select role…</option>
                <option value="ORGANIZATION_ADMIN">Org Admin</option>
                <option value="DOCTOR">Doctor</option>
                <option value="NURSE">Nurse</option>
                <option value="RECEPTIONIST">Receptionist</option>
              </select>
            </Field>
          </>
        )}
        {form.role === 'SUPERADMIN' && (
          <div className="flex gap-2.5 items-start bg-danger-bg border-[1.5px] border-danger/30 rounded-lg p-3.5 mb-4">
            <p className="text-xs text-danger leading-relaxed">
              <b>Full platform access.</b> A Super Admin can manage every organisation, user and setting on HealthClouda. This invitation is recorded in the audit log.
            </p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" id="invite-first_name" error={errors.first_name}>
            <input {...control('invite-first_name', errors.first_name)} className={inputClass} value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
          </Field>
          <Field label="Last name" id="invite-last_name" error={errors.last_name}>
            <input {...control('invite-last_name', errors.last_name)} className={inputClass} value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
          </Field>
        </div>
        <Field label="Email" id="invite-email" error={errors.email}>
          <input {...control('invite-email', errors.email)} type="email" className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Phone (optional)">
          <input className={inputClass} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
      </SlidePanel>

      <ConfirmDialog
        open={!!confirm}
        onClose={() => { if (!working) setConfirm(null); }} // in flight: a refused reason must land in an open dialog
        onConfirm={runAction}
        loading={working}
        title={confirm ? USER_ACTIONS[confirm.action].title : ''}
        description={confirm ? USER_ACTIONS[confirm.action].describe(`${confirm.user.first_name} ${confirm.user.last_name}`, confirm.user.email) : ''}
        confirmLabel={confirm ? USER_ACTIONS[confirm.action].label : ''}
        confirmVariant={confirm ? USER_ACTIONS[confirm.action].variant : 'primary'}
        confirmDisabled={confirm?.action === 'suspend' && !reason.trim()}
      >
        {confirm?.action === 'suspend' && (
          <SuspendReason value={reason} onChange={setReason} error={reasonError} />
        )}
      </ConfirmDialog>
    </div>
  );
}

// ─── Messages page (w2-b4, group 4c) ─────────────────────────────
// No delete: that waits on a retention policy (backend issue 285).
// Open until a superadmin marks it handled or a reply has gone out (backend #326).

type HandledFilter = '' | 'false' | 'true';

function ReplyHistory({ replies }: { replies: ContactMessage['replies'] }) {
  if (!replies.length) return null;
  return (
    <ul className="mt-2.5 space-y-2 border-l-2 border-border pl-3">
      {replies.map((r) => (
        <li key={r.id}>
          <p className="text-[11px] text-text-soft">
            Reply from {r.sent_by_name ?? 'a superadmin'}, {formatDateTime(r.created_at)}
            {r.email_sent_at ? '' : ' · Sending… (not sent yet)'}
          </p>
          <p className="text-[13px] text-text-mid whitespace-pre-wrap break-words max-w-xl">{r.body}</p>
        </li>
      ))}
    </ul>
  );
}

function MessagesPage({ onChanged }: { onChanged: () => void }) {
  const { toast } = useToast();
  const [filter, setFilter] = useState<HandledFilter>('');
  const endpoint = filter ? `${ENDPOINTS.SA_CONTACT_LIST}?handled=${filter}` : ENDPOINTS.SA_CONTACT_LIST;
  const { items: messages, count, page, setPage, totalPages, loading, error, refetch } =
    usePaginatedList<ContactMessage>(endpoint);
  const filterRef = useRef<HTMLSelectElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ContactMessage | null>(null);
  const [body, setBody] = useState('');
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // A page that stops existing after an action is handled by usePaginatedList.
  function changed() {
    refetch();
    onChanged();
  }

  async function toggleHandled(m: ContactMessage) {
    setBusyId(m.id);
    try {
      await apiAction(ENDPOINTS.SA_CONTACT_HANDLED(m.id), m.handled_at ? 'DELETE' : 'POST');
      toast.success(m.handled_at ? 'Message reopened' : 'Marked as handled');
      changed();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  }

  function openReply(m: ContactMessage) {
    setBody('');
    setBodyError(null);
    setReplyTo(m);
  }

  async function sendReply() {
    if (!replyTo) return;
    setSending(true);
    setBodyError(null);
    try {
      await apiAction(ENDPOINTS.SA_CONTACT_REPLY(replyTo.id), 'POST', { body: body.trim() });
      toast.success(`Reply on its way to ${replyTo.email}`);
      setReplyTo(null);
      changed();
    } catch (e) {
      // Any failure keeps the dialog and the text (a 429, a 5xx, a dropped
      // connection too): closing it threw a typed reply away (review of #238).
      const fieldError = (e as { data?: { details?: { body?: string[] } } }).data?.details?.body?.[0];
      setBodyError(fieldError ?? (e instanceof Error ? e.message : 'Could not send the reply'));
    } finally {
      setSending(false);
    }
  }

  const columns: DataTableColumn<ContactMessage>[] = [
    { key: 'received', header: 'Received', className: 'whitespace-nowrap align-top', render: (m) => (
      <span className="text-xs text-text-soft">{formatDateTime(m.created_at)}</span>
    ) },
    { key: 'from', header: 'From', className: 'align-top', render: (m) => (
      <div>
        <div className="text-[13px] font-semibold text-ink">{m.first_name} {m.last_name}</div>
        {/* Encoded (review of #203): the address comes from the public form, and
            an unencoded `?`/`&`/`=` would add fields such as a hidden Bcc. */}
        <a href={`mailto:${encodeURIComponent(m.email).replace(/%40/g, '@')}`} className="block text-xs text-primary hover:underline break-words">
          {/* Break after @ or a dot, not mid-word (group 5). */}
          {/* No lookbehind: Safari before 16.4 cannot parse one. */}
          {m.email.replace(/([@.])/g, '$1\n').split('\n').map((part, i, all) => (
            <Fragment key={i}>{part}{i < all.length - 1 && <wbr />}</Fragment>
          ))}
        </a>
        <div className="text-xs text-text-soft">{m.phone_number}</div>
      </div>
    ) },
    { key: 'message', header: 'Message', className: 'align-top', render: (m) => (
      <div>
        <p className="text-[13px] text-text-mid whitespace-pre-wrap break-words max-w-xl">{m.message}</p>
        <ReplyHistory replies={m.replies ?? []} />
      </div>
    ) },
    { key: 'status', header: 'Status', className: 'align-top whitespace-nowrap', render: (m) => (
      m.handled_at ? (
        <div>
          <StatusBadge status="CLOSED" label="Handled" />
          {m.handled_by_name && <p className="text-[11px] text-text-soft mt-1">by {m.handled_by_name}</p>}
        </div>
      ) : <StatusBadge status="PENDING" label="Open" />
    ) },
    { key: 'actions', header: 'Actions', className: 'align-top', render: (m) => (
      <div className="flex items-center gap-1.5">
        <button onClick={() => openReply(m)} className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-primary hover:bg-chip transition-colors whitespace-nowrap">
          Reply
        </button>
        <button
          onClick={() => toggleHandled(m)}
          disabled={busyId === m.id}
          className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-text-mid hover:bg-chip transition-colors whitespace-nowrap disabled:opacity-50"
        >
          {m.handled_at ? 'Reopen' : 'Mark handled'}
        </button>
      </div>
    ) },
  ];

  const summary = filter === 'false'
    ? (count ? `${count} open` : 'No open messages')
    : filter === 'true'
      ? (count ? `${count} handled` : 'No handled messages')
      : `${count} from the website contact form, newest first`;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-body font-black text-[22px] text-ink">Messages</h2>
        <p className="text-[13px] text-text-soft mt-0.5">
          {count > 0 || filter ? summary : 'Website contact-form submissions'}
        </p>
      </div>
      <DataTable
        columns={columns}
        data={messages}
        getRowKey={(m) => m.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        toolbar={
          <select
            ref={filterRef}
            aria-label="Show"
            className={filterClass}
            value={filter}
            onChange={(e) => setFilter(e.target.value as HandledFilter)}
          >
            <option value="">All messages</option>
            <option value="false">Open</option>
            <option value="true">Handled</option>
          </select>
        }
        emptyTitle={filter ? 'No messages match' : 'No messages yet'}
        emptyDescription={filter ? 'Nothing here with this filter.' : "Messages sent through the website's contact form will appear here."}
        emptyAction={filter ? (
          <Button variant="secondary" size="sm" onClick={() => { setFilter(''); filterRef.current?.focus(); }}>Show all messages</Button>
        ) : undefined}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        totalCount={count}
        pageSize={20}
      />

      <ConfirmDialog
        open={!!replyTo}
        onClose={() => { if (!sending) setReplyTo(null); }} // in flight: a refused reply must land in an open dialog
        onConfirm={sendReply}
        loading={sending}
        title={replyTo ? `Reply to ${replyTo.first_name} ${replyTo.last_name}` : ''}
        description={replyTo ? `Sent by email to ${replyTo.email}. Their answer comes back to the team inbox.` : ''}
        confirmLabel="Send reply"
        confirmVariant="primary"
        confirmDisabled={!body.trim()}
      >
        <div>
          <label htmlFor="contact-reply-body" className="block text-xs font-medium text-text-soft mb-1">Your reply</label>
          <textarea id="contact-reply-body" rows={5} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} className={`${formInputClass} h-auto py-2`} />
          {bodyError && <p role="alert" className="text-xs font-semibold text-danger mt-1">{bodyError}</p>}
        </div>
      </ConfirmDialog>
    </div>
  );
}

// ─── Audit Logs page (FLAG-061) ───────────────────────────────────

const ACTION_LABELS: Record<AuditAction, string> = {
  CREATE: 'Created', READ: 'Viewed', UPDATE: 'Updated', DELETE: 'Deleted',
  LOGIN: 'Signed in', LOGIN_FAILURE: 'Failed sign-in', LOGOUT: 'Signed out',
  PERMISSION_DENIED: 'Access denied', PRINT: 'Printed', RATE_LIMITED: 'Rate-limited',
  EXPORT: 'Exported', SHARE: 'Shared',
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action as AuditAction] ?? action;
}

/** Who did it. `user_email` is '' only for entries with no signed-in user. */
function Performer({ log }: { log: AuditLogEntry }) {
  if (!log.user_email) return <span className="text-xs text-text-soft">System</span>;
  return (
    <div>
      <div className="text-[12.5px] text-ink">{log.user_email}</div>
      {log.user_role && <div className="text-[11px] text-text-soft">{roleLabel(log.user_role)}</div>}
    </div>
  );
}

/** Columns shared by the Audit Logs page and the Overview's Recent Activity. */
function auditColumns({ compact = false } = {}): DataTableColumn<AuditLogEntry>[] {
  const when: DataTableColumn<AuditLogEntry> = {
    key: 'time', header: 'When', className: 'whitespace-nowrap',
    render: (log) => <span className="text-xs text-text-soft" title={formatDateTime(log.created_at)}>{timeAgo(log.created_at)}</span>,
  };
  const by: DataTableColumn<AuditLogEntry> = { key: 'by', header: 'Performed By', render: (log) => <Performer log={log} /> };
  const what: DataTableColumn<AuditLogEntry> = {
    key: 'what', header: compact ? 'Event' : 'Action', className: 'max-w-sm',
    render: (log) => (
      <div>
        <div className="text-[12.5px] font-semibold text-ink">{actionLabel(log.action)}{log.resource_type ? ` · ${log.resource_type}` : ''}</div>
        {log.resource_repr && <div className="text-[11.5px] text-text-soft">{truncate(log.resource_repr, compact ? 60 : 90)}</div>}
      </div>
    ),
  };
  if (compact) return [what, by, when];
  const why: DataTableColumn<AuditLogEntry> = {
    key: 'reason', header: 'Reason', className: 'max-w-xs',
    render: (log) => <span className="text-[12.5px] text-text-mid">{log.reason ? truncate(log.reason, 120) : '–'}</span>,
  };
  return [when, by, what, why];
}

// Review of #172: GET /audit/logs/ declares its filters as filterset_fields,
// so every one is an EXACT match. A free-text box that sends partial text
// gets "No matching entries" while entries exist — on an audit screen, a
// false "it didn't happen". So: record type is a list of the exact values
// the backend writes, and email / patient ID are sent only when whole.
//
// The 28 values come from the backend's three writers of
// AuditLog.resource_type (read on backend develop, 4 Oct):
//  - the save signals + coverage table: one value per audited MODEL;
//  - AuditMiddleware: the URL prefix, capitalised, for EVERY request to a
//    sensitive endpoint, reads included — the bulk of the log;
//  - log_action callers, whose default is 'Action' (overrides use it).
// So `Episode` (a saved change) and `Episodes` (API requests, including who
// READ it) are different rows, and the groups say so.
// ⚠️ FLAG-064: this is a hand-kept mirror of backend code. It will drift when
// a model joins the coverage table or a prefix joins SENSITIVE_ENDPOINTS,
// and nothing fails when it does. The lasting fix is backend-side.
const AUDIT_RESOURCE_GROUPS: { label: string; values: readonly string[] }[] = [
  {
    label: 'Record changes',
    values: [
      'Admission', 'AdmissionRequest', 'Appointment', 'Bed', 'BillingRecord', 'Episode', 'OrgAccessRequest',
      'Organization', 'Patient', 'PatientCheckIn', 'PatientConsent', 'Prescription', 'Referral', 'User', 'VitalsRecord',
    ],
  },
  {
    label: 'API requests (including reads)',
    values: ['Auth', 'Doctor', 'Episodes', 'Nurse', 'Organizations', 'Patients', 'Receptionist', 'Referrals', 'Superadmin', 'Ward'],
  },
  // 'Duty': backend FLAG-622 (on/off duty, with the cause), written by log_action.
  { label: 'Other actions', values: ['Action', 'Duty', 'PatientMerge', 'PatientMergeUndo'] },
];
const FULL_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FULL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function AuditPage() {
  const [action, setAction] = useState('');
  const [email, setEmail] = useState('');
  const [resourceType, setResourceType] = useState('');
  const [patient, setPatient] = useState('');
  const debouncedEmail = useDebouncedValue(email.trim(), 350);
  const debouncedPatient = useDebouncedValue(patient.trim(), 350);
  const emailIncomplete = email.trim() !== '' && !FULL_EMAIL.test(email.trim());
  const patientIncomplete = patient.trim() !== '' && !FULL_UUID.test(patient.trim());

  // Every filter here is a documented query param of GET /audit/logs/ (live
  // schema 2026-09-30) — an invented one would be silently ignored by DRF.
  const params = new URLSearchParams();
  if (action) params.set('action', action);
  if (FULL_EMAIL.test(debouncedEmail)) params.set('user_email', debouncedEmail);
  if (resourceType) params.set('resource_type', resourceType);
  if (FULL_UUID.test(debouncedPatient)) params.set('patient', debouncedPatient);
  const qs = params.toString();
  const endpoint = ENDPOINTS.SA_AUDIT + (qs ? `?${qs}` : '');

  const { items: logs, count, page, setPage, totalPages, loading, error, refetch } =
    usePaginatedList<AuditLogEntry>(endpoint);
  const filtered = qs !== '';
  // Anything typed counts, even a half-typed email that is not sent yet, so the
  // empty state, its message and Clear filters agree (review of #234).
  const anyFilter = !!(action || email.trim() || resourceType || patient.trim());

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-body font-black text-[22px] text-ink">Audit Logs</h2>
        <p className="text-[13px] text-text-soft mt-0.5">{count > 0 ? `${count} entries${filtered ? ' match' : ''}` : 'System activity log'}</p>
      </div>
      <DataTable
        columns={auditColumns()}
        data={logs}
        getRowKey={(log) => log.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        emptyTitle={anyFilter ? 'No matching entries' : 'No audit logs'}
        emptyAction={anyFilter && (
          <Button variant="secondary" size="sm" onClick={() => { setAction(''); setEmail(''); setResourceType(''); setPatient(''); }}>Clear filters</Button>
        )}
        emptyDescription={anyFilter ? 'Try removing a filter.' : 'System activity will be logged here.'}
        toolbar={
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Action"
              className={`${filterClass} w-auto`}
              value={action}
              onChange={(e) => setAction(e.target.value)}
            >
              <option value="">All actions</option>
              {(Object.keys(ACTION_LABELS) as AuditAction[]).map((a) => <option key={a} value={a}>{ACTION_LABELS[a]}</option>)}
            </select>
            <input
              type="email"
              aria-label="Full email address"
              placeholder="Performed by: full email address"
              aria-describedby={emailIncomplete ? 'audit-email-hint' : undefined}
              className={`${filterClass} w-56`}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <select
              aria-label="Record type"
              className={`${filterClass} w-auto`}
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value)}
            >
              <option value="">All record types</option>
              {AUDIT_RESOURCE_GROUPS.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.values.map((t) => <option key={t} value={t}>{t}</option>)}
                </optgroup>
              ))}
            </select>
            <input
              aria-label="Patient record ID"
              placeholder="Patient record ID (full)"
              aria-describedby={patientIncomplete ? 'audit-patient-hint' : undefined}
              className={`${filterClass} w-72 font-mono`}
              value={patient}
              onChange={(e) => setPatient(e.target.value)}
            />
            {(emailIncomplete || patientIncomplete) && (
              <div aria-live="polite" className="w-full text-[11.5px] text-text-soft space-y-0.5">
                {emailIncomplete && <p id="audit-email-hint">Enter the full email address, exactly as registered (capitals matter)</p>}
                {patientIncomplete && <p id="audit-patient-hint">Enter the full record ID</p>}
              </div>
            )}
          </div>
        }
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        totalCount={count}
        pageSize={20}
      />
    </div>
  );
}

// ─── Main export ──────────────────────────────────────────────────

const PAGE_TITLES: Record<string, string> = {
  overview: 'Dashboard',
  organizations: 'Organisations',
  users: 'Users',
  audit: 'Audit Logs',
  records: 'Records',
  messages: 'Messages',
};

/** The screen each kind of notice opens. */
const NOTICE_PAGES: Record<string, string> = {
  CONTACT_ENQUIRY: 'messages',
  PATIENT_MERGE_ESCALATED: 'records',
};

interface Props {
  user: User;
  initialStats: SuperadminStats | null;
}

export function SuperadminDashboard({ user, initialStats }: Props) {
  const [page, setPage] = useDashboardPage(NAV);
  // "Invite its first admin" on Organisations opens Invite User for that org (group 4b).
  const [inviteOrg, setInviteOrg] = useState<{ id: string; name: string } | null>(null);
  const clearInviteOrg = useCallback(() => setInviteOrg(null), []);
  // AUTH-6: server render can't refresh an expired session — fall back to a
  // client-side stats fetch instead of shimmering forever.
  const { data: fetchedStats } = useApi<SuperadminStats>(initialStats ? null : ENDPOINTS.SA_STATS);
  const stats = initialStats ?? fetchedStats;
  // Not on a narrow screen: the small-screen gate promises such a device fetches nothing (FLAG-203).
  const wide = useWideViewport() === 'wide';
  // Group 4c: the Messages badge counts open (not handled) enquiries.
  const unread = useApi<{ count: number; changed_at?: string | null }>(wide ? ENDPOINTS.SA_CONTACT_UNREAD : null, { poll: true });
  // Moves on any new, handled or answered enquiry; `count` alone misses one in, one out.
  const enquiriesChanged = Date.parse(unread.data?.changed_at ?? '') || (unread.data?.count ?? 0);
  const unreadNotices = useApi<{ count: number }>(wide ? ENDPOINTS.STAFF_UNREAD : null, { poll: true });
  // The bell: a new enquiry arrives as an in-app notice (backend #326).
  const notifs = useApi<Paginated<StaffNotificationItem>>(wide ? ENDPOINTS.SA_NOTIFS : null, {
    signal: enquiriesChanged + (unreadNotices.data?.count ?? 0),
  });
  const { toast } = useToast();
  const navItems = useMemo(
    () => NAV.map((item) => (item.id === 'messages' ? { ...item, badge: unread.data?.count ?? 0 } : item)),
    [unread.data],
  );
  const notifList = notifs.data?.results ?? [];
  const unreadNotifs = notifList.filter((n) => !n.is_read);

  // Remounts Records, so a notice opened while already there shows the waiting requests afresh.
  const [noticesOpened, setNoticesOpened] = useState(0);

  // A notice opens the screen it is about; opening it counts as reading it (group 5).
  async function openNotice(n: StaffNotificationItem, target: string) {
    setPage(target);
    setNoticesOpened((c) => c + 1);
    if (n.is_read) return;
    try {
      await apiAction(ENDPOINTS.STAFF_NOTIF_READ(n.id), 'PATCH');
      notifs.refetch();
    } catch {
      // Not worth a toast: the notice just stays unread.
    }
  }

  // shortcut: marks the loaded page only (20), one request each; add a read-all route if a superadmin ever has more.
  async function markAllRead() {
    try {
      await Promise.all(unreadNotifs.map((n) => apiAction(ENDPOINTS.STAFF_NOTIF_READ(n.id), 'PATCH')));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not mark notifications read');
    }
    notifs.refetch();
  }

  return (
    <DashboardShell
      navItems={navItems}
      activePage={page}
      onPageChange={setPage}
      user={user}
      pageTitle={PAGE_TITLES[page]}
      notificationCount={unreadNotifs.length}
      notifications={notifList.map((n) => ({
        id: n.id, message: n.message, read: n.is_read, created_at: n.created_at,
        onOpen: NOTICE_PAGES[n.notification_type] ? () => openNotice(n, NOTICE_PAGES[n.notification_type]) : undefined,
      }))}
      onMarkAllRead={markAllRead}
      smallScreenGateFor="Super Admin"
    >
      {page === 'overview'      && <OverviewPage stats={stats} onNavigate={setPage} />}
      {page === 'organizations' && <OrgsPage onInviteAdmin={(org) => { setInviteOrg(org); setPage('users'); }} />}
      {page === 'users'         && <UsersPage currentUserId={user.id} inviteOrg={inviteOrg} onInviteOpened={clearInviteOrg} />}
      {page === 'audit'         && <AuditPage />}
      {page === 'records'       && <RecordsPage key={noticesOpened} />}
      {page === 'messages'      && (
        // The open list refetches quietly when any enquiry changes.
        <LiveUpdatesContext.Provider value={{ tick: enquiriesChanged, counts: {}, unreadNotifications: 0 }}>
          <MessagesPage onChanged={unread.refetch} />
        </LiveUpdatesContext.Provider>
      )}
    </DashboardShell>
  );
}
