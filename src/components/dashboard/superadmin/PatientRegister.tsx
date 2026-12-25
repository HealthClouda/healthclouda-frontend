'use client';

import { useEffect, useRef, useState } from 'react';
import { useDashboardCrumb } from '@/components/layout/DashboardShell';
import { useApi, apiAction, type ApiState } from '@/hooks/use-api';
import { ClientApiError } from '@/lib/client-api';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { SlidePanel } from '@/components/ui/SlidePanel';
import { ErrorState } from '@/components/ui/ErrorState';
import { Button } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/SearchInput';
import { FormField, formInputClass } from '@/components/ui/FormField';
import { useToast } from '@/store/toast';
import { formatDate } from '@/lib/utils';
import { ENDPOINTS } from '@/lib/config';
import type { MergeRecord, PatientSearchResult, RegisterPatient } from '@/types/dashboard';

export const GENDER: Record<string, string> = { M: 'Male', F: 'Female', O: 'Other' };

const fullName = (p: MergeRecord) => `${p.first_name} ${p.last_name}`.trim();

/** Every hospital with history for this patient, and what is open there now. */
export function Hospitals({ record }: { record: MergeRecord }) {
  if (record.hospitals.length === 0) return <>–</>;
  return (
    <ul className="space-y-1">
      {record.hospitals.map((h) => {
        const now = [h.admitted && 'admitted now', h.open_episode && 'open episode', h.removed && 'removed this patient']
          .filter(Boolean).join(', ');
        return <li key={h.name}>{h.name}{now && <span className="text-text-soft"> ({now})</span>}</li>;
      })}
    </ul>
  );
}

// ─── Search ───────────────────────────────────────────────────────

/**
 * Searches on submit, not on each key: every patient shown is logged as viewed.
 * The result lives in RecordsPage, so coming back from a patient neither loses
 * the list nor logs it again.
 */
export function PatientSearch({ query, search, onSearch, onView }: {
  query: string;
  search: ApiState<PatientSearchResult>;
  onSearch: (query: string) => void;
  onView: (id: string) => void;
}) {
  const [text, setText] = useState(query);
  const trimmed = text.trim();
  const found = query ? search.data : null;

  const columns: DataTableColumn<RegisterPatient>[] = [
    { key: 'patient', header: 'Patient', className: 'align-top', render: (p) => (
      <div>
        <div className="text-[13px] font-semibold text-ink">{fullName(p) || '–'}</div>
        <div className="font-mono whitespace-nowrap text-[11px] text-text-soft">{p.healthclouda_id}</div>
      </div>
    ) },
    { key: 'dob', header: 'Date of birth', className: 'align-top whitespace-nowrap', render: (p) => (p.date_of_birth ? formatDate(p.date_of_birth) : '–') },
    { key: 'gender', header: 'Gender', className: 'align-top', render: (p) => GENDER[p.gender ?? ''] ?? '–' },
    { key: 'phone', header: 'Phone', className: 'align-top whitespace-nowrap', render: (p) => p.phone || '–' },
    { key: 'hospitals', header: 'Hospitals', className: 'align-top', render: (p) => <Hospitals record={p} /> },
    { key: 'actions', header: 'Actions', className: 'align-top', render: (p) => (
      <button
        onClick={() => onView(p.id)}
        aria-label={`View ${p.healthclouda_id}`}
        className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-primary hover:bg-chip transition-colors"
      >
        View
      </button>
    ) },
  ];

  return (
    <DataTable
      columns={columns}
      data={found?.results ?? []}
      getRowKey={(p) => p.id}
      loading={!!query && search.loading}
      error={query ? search.error : null}
      onRetry={search.refetch}
      toolbar={
        <div className="flex flex-wrap items-center gap-2.5">
          <form
            role="search"
            className="flex items-center gap-2.5"
            onSubmit={(e) => { e.preventDefault(); if (trimmed.length >= 3) onSearch(trimmed); }}
          >
            <SearchInput value={text} onChange={setText} label="HCL-ID, name or phone" placeholder="HCL-ID, name or phone" />
            <Button type="submit" size="sm" disabled={trimmed.length < 3}>Search</Button>
          </form>
          {found && found.count > 0 && (
            <p role="status" className="text-[12.5px] text-text-soft">
              {found.truncated
                ? `Showing ${found.returned} of ${found.count}. Add more of the name, or use the HCL-ID.`
                : `${found.count} ${found.count === 1 ? 'patient' : 'patients'}`}
            </p>
          )}
        </div>
      }
      emptyTitle={query ? 'No patient found' : 'Search for a patient'}
      emptyDescription={query
        ? 'Check the spelling, or try the phone number or HCL-ID.'
        : 'Type at least 3 characters. Every patient shown is logged as viewed by you.'}
    />
  );
}

// ─── One patient ──────────────────────────────────────────────────

interface IdentityForm { first_name: string; last_name: string; date_of_birth: string; gender: string }

const toForm = (p: RegisterPatient): IdentityForm => ({
  first_name: p.first_name.trim(), last_name: p.last_name.trim(),
  date_of_birth: p.date_of_birth ?? '', gender: p.gender ?? '',
});

/** The server's own sentences: one per field it refused, else its message. */
function refusal(e: unknown): string {
  const details = e instanceof ClientApiError ? (e.data as { details?: Record<string, unknown> } | null)?.details : null;
  const sentences = Object.values(details ?? {}).flat().filter((v): v is string => typeof v === 'string');
  return sentences.join(' ') || (e instanceof Error ? e.message : 'Could not save the correction');
}

function CorrectionPanel({ patient, onClose, onSaved }: {
  patient: RegisterPatient;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  // Frozen when the panel opens: a fresher record underneath must not be overwritten with old values.
  const [original] = useState(() => toForm(patient));
  const [form, setForm] = useState(original);
  const [reason, setReason] = useState('');
  const [consented, setConsented] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const now = new Date(); // local date, not UTC: a birth today is not in the future
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const next: IdentityForm = { ...form, first_name: form.first_name.trim(), last_name: form.last_name.trim() };
  const changes: Record<string, string | null> = {};
  for (const key of Object.keys(next) as (keyof IdentityForm)[]) {
    if (next[key] !== original[key]) changes[key] = key === 'date_of_birth' ? next[key] || null : next[key];
  }
  // An emergency record has no surname yet: a name may stay blank, not become blank.
  const valid = (!!next.first_name || !original.first_name) && (!!next.last_name || !original.last_name)
    && (!next.date_of_birth || next.date_of_birth <= today);
  const canSave = valid && consented && !!reason.trim() && Object.keys(changes).length > 0 && !saving;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      await apiAction(ENDPOINTS.PATIENT(patient.id), 'PATCH', { ...changes, reason: reason.trim() });
      toast.success(`Details corrected for ${patient.healthclouda_id}`);
      onSaved();
      onClose();
    } catch (e) {
      setError(refusal(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SlidePanel
      open
      onClose={() => { if (!saving) onClose(); }}
      title="Correct details"
      subtitle={`${fullName(patient) || 'No name'} · ${patient.healthclouda_id}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button className="flex-1" onClick={save} loading={saving} disabled={!canSave}>Save correction</Button>
        </>
      }
    >
      <div className="bg-warning-bg border-[1.5px] border-warning/30 rounded-lg p-3.5 mb-5">
        <p className="text-xs text-warning-strong leading-relaxed">
          These details follow the patient: a correction here applies at every hospital that holds them.
        </p>
      </div>
      <FormField label="First name">
        <input className={formInputClass} maxLength={100} value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
      </FormField>
      <FormField label="Last name">
        <input className={formInputClass} maxLength={100} value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
      </FormField>
      <FormField label="Date of birth">
        <input type="date" max={today} className={formInputClass} value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
      </FormField>
      <FormField label="Gender">
        <select className={formInputClass} value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
          {/* A recorded gender can be corrected, not blanked. */}
          {!original.gender && <option value="">Not recorded</option>}
          {Object.entries(GENDER).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </FormField>
      <FormField label="Why is this being corrected?">
        <textarea rows={3} maxLength={500} aria-describedby="correction-reason-hint" className={`${formInputClass} h-auto py-2`} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      <p id="correction-reason-hint" className="-mt-2.5 mb-4 text-[11.5px] text-text-soft">Kept in the audit log. Do not include medical details.</p>
      <label className="flex items-start gap-2 pt-1">
        <input
          type="checkbox"
          checked={consented}
          onChange={(e) => setConsented(e.target.checked)}
          className="mt-0.5 rounded border-border text-primary focus:ring-primary/30"
        />
        <span className="text-xs text-text-soft">The patient (or their guardian) has agreed to this correction.</span>
      </label>
      {error && <p role="alert" className="mt-3 text-xs font-semibold text-danger">{error}</p>}
    </SlidePanel>
  );
}

export function PatientView({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const detail = useApi<RegisterPatient>(ENDPOINTS.SA_PATIENT(id));
  const patient = detail.data?.id === id ? detail.data : null;
  const [correcting, setCorrecting] = useState(false);
  useDashboardCrumb(patient ? patient.healthclouda_id : null, onBack);
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = !!patient;
  useEffect(() => { if (loaded) heading.current?.focus(); }, [loaded]);

  const back = (
    <button type="button" onClick={onBack} className="text-[13px] font-semibold text-primary hover:underline">
      ← Back to records
    </button>
  );
  if (detail.error) {
    return <div className="space-y-4">{back}<ErrorState title="Couldn't load this patient" message={detail.error} onRetry={detail.refetch} /></div>;
  }
  if (!patient) {
    return <div className="space-y-4">{back}<div className="py-14 text-center text-[13px] text-text-soft" role="status">Loading patient…</div></div>;
  }

  const facts: [string, React.ReactNode][] = [
    ['Date of birth', patient.date_of_birth ? formatDate(patient.date_of_birth) : '–'],
    ['Gender', GENDER[patient.gender ?? ''] ?? '–'],
    ['Phone', patient.phone || '–'],
    ['Email', patient.email || '–'],
    ['Portal sign-in', patient.has_portal_login ? 'Yes' : 'No'],
    ['Registered', formatDate(patient.created_at)],
    ['Hospitals', <Hospitals key="hospitals" record={patient} />],
  ];
  return (
    <div className="space-y-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 ref={heading} tabIndex={-1} className="font-body font-black text-[22px] text-ink outline-none">{fullName(patient) || 'No name recorded'}</h2>
          <p className="mt-1 text-[12px] text-text-soft">
            <span className="font-mono">{patient.healthclouda_id}</span>
            {patient.registration_incomplete && <span> · Registration not finished</span>}
          </p>
        </div>
        <Button onClick={() => setCorrecting(true)}>Correct details</Button>
      </div>
      <div className="bg-white rounded-card border border-border px-5 py-2.5">
        <dl className="divide-y divide-row-hairline text-[13px]">
          {facts.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[minmax(0,10rem)_1fr] gap-4 py-2.5">
              <dt className="text-text-soft">{label}</dt>
              <dd className="font-medium text-ink break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="text-[12.5px] text-text-soft">Visits, notes and prescriptions stay with the hospital that wrote them.</p>
      {correcting && (
        <CorrectionPanel
          patient={patient}
          onClose={() => setCorrecting(false)}
          onSaved={() => { detail.refetch(); onChanged(); }}
        />
      )}
    </div>
  );
}
