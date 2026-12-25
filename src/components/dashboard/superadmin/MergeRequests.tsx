'use client';

import { useEffect, useRef, useState } from 'react';
import { useDashboardDetail } from '@/hooks/use-dashboard-page';
import { useDashboardCrumb } from '@/components/layout/DashboardShell';
import { useApi, apiAction, usePaginatedList } from '@/hooks/use-api';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { Button } from '@/components/ui/Button';
import { formInputClass, formFilterClass } from '@/components/ui/FormField';
import { useToast } from '@/store/toast';
import { formatDate, truncate } from '@/lib/utils';
import { ENDPOINTS } from '@/lib/config';
import type {
  PatientMergeRequest, PatientMergeRequestDetail, PatientMergeStatus, MergeRecord,
} from '@/types/dashboard';

// The badge's colour key and words for each state, as a superadmin reads it.
const STATUS: Record<PatientMergeStatus, { badge: string; label: string }> = {
  ESCALATED: { badge: 'PENDING', label: 'Needs your decision' },
  FLAGGED: { badge: 'SCHEDULED', label: 'With the hospital' },
  MERGED: { badge: 'COMPLETED', label: 'Merged' },
  REJECTED: { badge: 'CLOSED', label: 'Not a duplicate' },
  UNDONE: { badge: 'CLOSED', label: 'Merge undone' },
};
// Waiting work first: it is what the page is for.
const FILTERS: PatientMergeStatus[] = ['ESCALATED', 'FLAGGED', 'MERGED', 'REJECTED', 'UNDONE'];

function MergeStatusBadge({ status }: { status: PatientMergeStatus }) {
  return <StatusBadge status={STATUS[status]?.badge ?? status} label={STATUS[status]?.label} />;
}

const GENDER: Record<string, string> = { M: 'Male', F: 'Female', O: 'Other' };

/** 0803…, +234803… and 00234803… are one number. */
const localPhone = (phone: string) => phone.replace(/\D/g, '').replace(/^(00)?234|^0/, '');

// `compare`: what decides whether the two records disagree, when it isn't the text shown.
const FACTS: { label: string; value: (r: MergeRecord) => string; compare?: (r: MergeRecord) => string[] }[] = [
  // Part by part: an emergency record has no surname, which is missing, not different.
  { label: 'Name', value: (r) => `${r.first_name} ${r.last_name}`.trim(), compare: (r) => [r.first_name, r.last_name] },
  { label: 'Date of birth', value: (r) => (r.date_of_birth ? formatDate(r.date_of_birth) : '') },
  { label: 'Gender', value: (r) => GENDER[r.gender ?? ''] ?? '' },
  { label: 'Phone', value: (r) => r.phone, compare: (r) => [localPhone(r.phone)] },
  { label: 'Email', value: (r) => r.email ?? '' },
];

/** Both filled in and not the same. A blank is missing, not a disagreement. */
function differs(a: string, b: string) {
  return !!a && !!b && a.trim().toLowerCase() !== b.trim().toLowerCase();
}

function disagree({ value, compare = (r) => [value(r)] }: (typeof FACTS)[number], a: MergeRecord, b: MergeRecord) {
  const other = compare(b);
  return compare(a).some((part, i) => differs(part, other[i]));
}

function Hospitals({ record }: { record: MergeRecord }) {
  if (record.hospitals.length === 0) return <>–</>;
  return (
    <ul className="space-y-1">
      {record.hospitals.map((h) => {
        const now = [h.admitted && 'admitted now', h.open_episode && 'open episode'].filter(Boolean).join(', ');
        return <li key={h.name}>{h.name}{now && <span className="text-text-soft"> ({now})</span>}</li>;
      })}
    </ul>
  );
}

/** Column headings that stay true: nothing is hidden unless the merge stands. */
function headings(status: PatientMergeStatus): [string, string] {
  if (status === 'MERGED') return ['Record that stays', 'Record that is hidden'];
  if (status === 'ESCALATED' || status === 'FLAGGED') return ['Record that stays', 'Record that would be hidden'];
  return ['First record', 'Second record'];
}

function Comparison({ kept, absorbed, status }: { kept: MergeRecord; absorbed: MergeRecord; status: PatientMergeStatus }) {
  const [keptTitle, absorbedTitle] = headings(status);
  const cell = 'px-5 py-2.5 align-top text-ink break-words';
  const rows: { label: string; kept: React.ReactNode; absorbed: React.ReactNode; different?: boolean }[] = [
    ...FACTS.map((f) => ({
      label: f.label, kept: f.value(kept) || '–', absorbed: f.value(absorbed) || '–',
      different: disagree(f, kept, absorbed),
    })),
    { label: 'Hospitals', kept: <Hospitals record={kept} />, absorbed: <Hospitals record={absorbed} /> },
    { label: 'Portal sign-in', kept: kept.has_portal_login ? 'Yes' : 'No', absorbed: absorbed.has_portal_login ? 'Yes' : 'No' },
    { label: 'Registered', kept: formatDate(kept.created_at), absorbed: formatDate(absorbed.created_at) },
  ];
  return (
    <div className="bg-white rounded-card border border-border overflow-x-auto">
      <table className="w-full table-fixed text-left text-[13px]">
        <caption className="sr-only">The two patient records side by side</caption>
        <thead>
          <tr className="border-b border-border align-top">
            <td className="w-40 px-5 py-3" />
            {[{ title: keptTitle, r: kept }, { title: absorbedTitle, r: absorbed }].map(({ title, r }) => (
              <th key={title} scope="col" className="px-5 py-3 font-bold text-ink">
                {title}
                <span className="block font-mono text-[12px] font-normal text-text-soft">{r.healthclouda_id}</span>
                {r.registration_incomplete && (
                  <span className="block text-[11px] font-normal text-text-soft">Registration not finished</span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-row-hairline">
          {rows.map((row) => (
            <tr key={row.label} className={row.different ? 'bg-warning-bg' : undefined}>
              <th scope="row" className="px-5 py-2.5 align-top font-normal text-text-soft">
                {row.label}
                {/* In words too, so the difference does not rest on colour. */}
                {row.different && <span className="block text-[11px] font-semibold text-warning-strong">Different</span>}
              </th>
              <td className={cell}>{row.kept}</td>
              <td className={cell}>{row.absorbed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type MergeAction = 'confirm' | 'reject' | 'undo';

const ACTIONS: Record<MergeAction, {
  title: string; label: string; done: string; variant: 'primary' | 'warning';
  path: (id: string) => string; describe: (kept: string, hidden: string) => string;
}> = {
  confirm: {
    title: 'Merge these records', label: 'Merge records', done: 'Records merged', variant: 'warning',
    path: ENDPOINTS.PATIENT_MERGE_CONFIRM,
    describe: (kept, hidden) => `Everything on ${hidden} moves to ${kept}, at every hospital that holds it, and ${hidden} is hidden. Nothing is deleted, and you can undo it.`,
  },
  reject: {
    title: 'Not a duplicate', label: 'Close request', done: 'Closed as two different people', variant: 'primary',
    path: ENDPOINTS.PATIENT_MERGE_REJECT,
    describe: () => 'Both records stay as they are and the request closes.',
  },
  undo: {
    title: 'Undo this merge', label: 'Undo merge', done: 'Merge undone', variant: 'warning',
    path: ENDPOINTS.PATIENT_MERGE_UNDO,
    describe: (kept, hidden) => `What the merge moved goes back to ${hidden}, which becomes visible again. Anything added to ${kept} since then stays there.`,
  },
};

function MergeRequestView({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const detail = useApi<PatientMergeRequestDetail>(ENDPOINTS.PATIENT_MERGE_REQUEST(id));
  // useApi keeps the last request's data while the next one loads.
  const request = detail.data?.id === id ? detail.data : null;
  const { toast } = useToast();
  const [action, setAction] = useState<MergeAction | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const title = request ? `${request.duplicate_healthclouda_id} into ${request.survivor_healthclouda_id}` : null;
  useDashboardCrumb(title, onBack);
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = !!request;
  useEffect(() => { if (loaded) heading.current?.focus(); }, [loaded]);

  function open(next: MergeAction) {
    setNote('');
    setError(null);
    setAction(next);
  }

  async function run() {
    if (!action) return;
    setWorking(true);
    setError(null);
    try {
      await apiAction(ACTIONS[action].path(id), 'POST', action === 'reject' ? { resolution_note: note.trim() } : undefined);
      toast.success(ACTIONS[action].done);
      setAction(null);
    } catch (e) {
      // Kept in the dialog: a refusal says what has to be closed first.
      setError(e instanceof Error ? e.message : 'Could not complete that');
    } finally {
      setWorking(false);
      // After a refusal too: someone else may have settled it.
      detail.refetch();
      onChanged();
    }
  }

  const back = (
    <button type="button" onClick={onBack} className="text-[13px] font-semibold text-primary hover:underline">
      ← Back to records
    </button>
  );
  // Even with the request on screen: after an action, old data would offer it again.
  if (detail.error) {
    return <div className="space-y-4">{back}<ErrorState title="Couldn't load this request" message={detail.error} onRetry={detail.refetch} /></div>;
  }
  if (!request) {
    return <div className="space-y-4">{back}<div className="py-14 text-center text-[13px] text-text-soft" role="status">Loading request…</div></div>;
  }

  const { survivor_record: kept, duplicate_record: absorbed } = request;
  const waiting = request.status === 'ESCALATED';
  return (
    <div className="space-y-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 ref={heading} tabIndex={-1} className="font-body font-black text-[22px] text-ink outline-none">
            {waiting ? 'Are these the same person?' : 'Merge request'}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-text-soft">
            <MergeStatusBadge status={request.status} />
            <span>
              Raised by {request.flagged_by_name ? `${request.flagged_by_name}, ` : ''}{request.organization_name} on {formatDate(request.created_at)}
            </span>
          </div>
        </div>
        <div className="flex gap-2">
          {waiting && <Button variant="secondary" onClick={() => open('reject')}>Not a duplicate</Button>}
          {waiting && <Button onClick={() => open('confirm')}>Merge records</Button>}
          {request.status === 'MERGED' && <Button variant="secondary" onClick={() => open('undo')}>Undo merge</Button>}
        </div>
      </div>

      <div className="bg-white rounded-card border border-border p-5 text-[13px]">
        <h3 className="font-bold text-ink">Why it was raised</h3>
        <p className="mt-1 text-text-mid whitespace-pre-wrap break-words">{request.reason}</p>
        {request.status === 'REJECTED' && request.resolution_note && (
          <>
            <h3 className="mt-3 font-bold text-ink">Why it was closed</h3>
            <p className="mt-1 text-text-mid whitespace-pre-wrap break-words">{request.resolution_note}</p>
          </>
        )}
        {request.status === 'FLAGGED' && (
          <p className="mt-3 text-text-soft">The hospital has not decided yet. It comes to you if another hospital also holds one of these records.</p>
        )}
      </div>

      {waiting && absorbed.has_portal_login && (
        <p className="rounded-lg bg-warning-bg px-3 py-2.5 text-[12.5px] text-warning-strong">
          The patient signs in to the portal with {absorbed.healthclouda_id}. That sign-in stops working after a merge.
        </p>
      )}

      <Comparison kept={kept} absorbed={absorbed} status={request.status} />

      <ConfirmDialog
        open={!!action}
        onClose={() => { if (!working) setAction(null); }}
        onConfirm={run}
        loading={working}
        title={action ? ACTIONS[action].title : ''}
        description={action ? ACTIONS[action].describe(kept.healthclouda_id, absorbed.healthclouda_id) : ''}
        confirmLabel={action ? ACTIONS[action].label : ''}
        confirmVariant={action ? ACTIONS[action].variant : 'primary'}
        confirmDisabled={action === 'reject' && !note.trim()}
      >
        {action && (
          <div>
            {action === 'reject' && (
              <>
                <label htmlFor="merge-reject-note" className="block text-xs font-medium text-text-soft mb-1">Why are they different people?</label>
                <textarea id="merge-reject-note" aria-describedby="merge-reject-hint" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={`${formInputClass} h-auto py-2`} />
                <p id="merge-reject-hint" className="mt-1 text-[11.5px] text-text-soft">{request.organization_name} can read this, so don&apos;t name another hospital.</p>
              </>
            )}
            {error && <p role="alert" className="text-xs font-semibold text-danger mt-1">{error}</p>}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}

/** Records, first part: merges a single hospital may not decide alone. */
export function RecordsPage() {
  const [filter, setFilter] = useState<PatientMergeStatus | ''>('ESCALATED');
  const { items, count, page, setPage, totalPages, loading, error, refetch } = usePaginatedList<PatientMergeRequest>(
    ENDPOINTS.PATIENT_MERGE_REQUESTS + (filter ? `?status=${filter}` : ''),
  );
  const [viewingId, setViewingId] = useDashboardDetail('records');
  // Any return to the list lands on its heading, as on Organisations.
  const listHeading = useRef<HTMLHeadingElement>(null);
  const wasViewing = useRef(viewingId);
  useEffect(() => {
    const returned = wasViewing.current !== null && viewingId === null;
    wasViewing.current = viewingId;
    if (returned) listHeading.current?.focus();
  }, [viewingId]);

  if (viewingId) {
    return <MergeRequestView key={viewingId} id={viewingId} onBack={() => setViewingId(null)} onChanged={refetch} />;
  }

  const columns: DataTableColumn<PatientMergeRequest>[] = [
    { key: 'patient', header: 'Patient', render: (m) => (
      <div>
        <div className="text-[13px] font-semibold text-ink">{m.survivor_name || '–'}</div>
        <div className="text-[11px] text-text-soft">
          <span className="font-mono whitespace-nowrap">{m.duplicate_healthclouda_id}</span> into <span className="font-mono whitespace-nowrap">{m.survivor_healthclouda_id}</span>
        </div>
      </div>
    ) },
    { key: 'hospital', header: 'Raised by', render: (m) => m.organization_name },
    { key: 'reason', header: 'Why', className: 'max-w-xs', render: (m) => <span className="text-xs text-text-soft">{truncate(m.reason || '–', 60)}</span> },
    { key: 'status', header: 'Status', className: 'whitespace-nowrap', render: (m) => <MergeStatusBadge status={m.status} /> },
    { key: 'raised', header: 'Raised', className: 'whitespace-nowrap', render: (m) => <span className="text-xs text-text-soft">{formatDate(m.created_at)}</span> },
    { key: 'actions', header: 'Actions', render: (m) => (
      <button
        onClick={() => setViewingId(m.id)}
        aria-label={`View ${m.duplicate_healthclouda_id} into ${m.survivor_healthclouda_id}`}
        className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-primary hover:bg-chip transition-colors"
      >
        View
      </button>
    ) },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h2 ref={listHeading} tabIndex={-1} className="font-body font-black text-[22px] text-ink outline-none">Records</h2>
        <p className="text-[13px] text-text-soft mt-0.5">
          Merge requests: two records that may be the same patient, where another hospital also holds one of them.
        </p>
      </div>
      <DataTable
        columns={columns}
        data={items}
        getRowKey={(m) => m.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        toolbar={
          <select
            aria-label="Show"
            className={`${formFilterClass} w-auto`}
            value={filter}
            onChange={(e) => setFilter(e.target.value as PatientMergeStatus | '')}
          >
            {FILTERS.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
            <option value="">All requests</option>
          </select>
        }
        emptyTitle={filter === 'ESCALATED' ? 'Nothing needs your decision' : 'No requests here'}
        emptyDescription={filter === 'ESCALATED'
          ? 'When a hospital cannot merge two records on its own, the request appears here.'
          : 'Choose "All requests" to see every one.'}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        totalCount={count}
        pageSize={20}
      />
    </div>
  );
}
