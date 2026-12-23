'use client';

import { useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formInputClass } from '@/components/ui/FormField';
import { useApi } from '@/hooks/use-api';
import { dataUpload, dataDownload, ClientApiError } from '@/lib/client-api';
import { useToast } from '@/store/toast';
import { formatDate } from '@/lib/utils';
import { ENDPOINTS } from '@/lib/config';
import type { CredentialKind, OrgCredential } from '@/types/dashboard';

const KIND_LABEL: Record<CredentialKind, string> = {
  FACILITY_REGISTRATION: 'Facility registration',
  FACILITY_LICENCE: 'Facility licence',
  HEAD_OF_FACILITY_LICENCE: 'Head of facility licence',
  MD_MBBS_CERTIFICATE: 'MD / MBBS certificate',
  OTHER: 'Other',
};
// shortcut: 4 MB because uploads pass through a Vercel function (4.5 MB body limit); upgrade by uploading straight to storage if larger scans are needed.
const MAX_BYTES = 4 * 1024 * 1024;
const FIELDS = ['kind', 'issuing_body', 'number', 'expires_on', 'file'] as const;
type Field = (typeof FIELDS)[number];
type Errors = Partial<Record<Field | 'form', string>>;

/** DRF field errors → one sentence per field; anything else goes in `form`. */
function serverErrors(e: unknown): Errors {
  if (!(e instanceof ClientApiError)) return { form: e instanceof Error ? e.message : 'Could not upload the licence' };
  const data = (e.data as { details?: Record<string, unknown> } | null)?.details ?? {};
  const out: Errors = {};
  for (const f of FIELDS) {
    const v = data[f];
    if (v) out[f] = Array.isArray(v) ? v.join(' ') : String(v);
  }
  if (Object.keys(out).length === 0) out.form = e.message;
  return out;
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <label htmlFor={id} className="block text-xs font-semibold text-text-mid mb-1.5">{label}</label>
      {children}
      {error && <p id={`${id}-error`} className="mt-1 text-[11.5px] text-danger">{error}</p>}
    </div>
  );
}

function UploadDialog({ orgId, open, onClose, onDone }: { orgId: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const [kind, setKind] = useState<CredentialKind>('FACILITY_REGISTRATION');
  const [body, setBody] = useState('');
  const [number, setNumber] = useState('');
  const [expires, setExpires] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  function showErrors(found: Errors) {
    setErrors(found);
    const first = FIELDS.find((f) => found[f]);
    if (first) document.getElementById(`licence-${first}`)?.focus();
  }
  // A corrected field drops its own error; the rest wait for theirs.
  const clear = (f: Field) => setErrors((prev) => ({ ...prev, [f]: undefined, form: undefined }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found: Errors = {};
    if (kind === 'FACILITY_REGISTRATION') {
      if (!body.trim()) found.issuing_body = 'Enter the issuing body.';
      if (!number.trim()) found.number = 'Enter the licence number.';
    }
    if (!file) found.file = 'Choose a file.';
    else if (file.size > MAX_BYTES) found.file = 'That file is larger than 4 MB.';
    showErrors(found);
    if (Object.keys(found).length > 0 || !file) return;

    const form = new FormData();
    form.append('kind', kind);
    form.append('issuing_body', body.trim());
    form.append('number', number.trim());
    if (expires) form.append('expires_on', expires);
    form.append('file', file);
    setSaving(true);
    try {
      await dataUpload(ENDPOINTS.SA_ORG_CREDENTIALS(orgId), form);
      toast.success('Licence uploaded');
      onDone();
      onClose();
    } catch (err) {
      showErrors(serverErrors(err)); // the form stays as typed
    } finally {
      setSaving(false);
    }
  }

  const described = (f: Field) => (errors[f] ? `licence-${f}-error` : undefined);
  const inputProps = (f: Field) => ({ 'aria-invalid': !!errors[f], 'aria-describedby': described(f) });

  return (
    <Modal open={open} onClose={onClose} title="Upload licence" size="lg"
      description="PDF, PNG or JPEG, up to 4 MB.">
      <form onSubmit={submit} noValidate>
        <Field id="licence-kind" label="Document type" error={errors.kind}>
          <select id="licence-kind" value={kind} onChange={(e) => { setKind(e.target.value as CredentialKind); setErrors({}); }} className={formInputClass} {...inputProps('kind')}>
            {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field id="licence-issuing_body" label="Issuing body" error={errors.issuing_body}>
          <input id="licence-issuing_body" value={body} onChange={(e) => { setBody(e.target.value); clear('issuing_body'); }} className={formInputClass} {...inputProps('issuing_body')} />
        </Field>
        <Field id="licence-number" label="Number" error={errors.number}>
          <input id="licence-number" value={number} onChange={(e) => { setNumber(e.target.value); clear('number'); }} className={formInputClass} {...inputProps('number')} />
        </Field>
        <Field id="licence-expires_on" label="Expiry date (optional)" error={errors.expires_on}>
          <input id="licence-expires_on" type="date" value={expires} onChange={(e) => { setExpires(e.target.value); clear('expires_on'); }} className={formInputClass} {...inputProps('expires_on')} />
        </Field>
        <Field id="licence-file" label="File" error={errors.file}>
          <input id="licence-file" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => { setFile(e.target.files?.[0] ?? null); clear('file'); }}
            className="block w-full text-[13px] text-ink file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-border file:bg-white file:px-3 file:py-2 file:text-[12.5px] file:font-semibold file:text-text-mid hover:file:border-primary hover:file:text-primary" {...inputProps('file')} />
        </Field>
        {errors.form && <p role="alert" className="mb-4 text-[12.5px] text-danger">{errors.form}</p>}
        <div className="flex gap-2.5 mt-5">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" className="flex-1" loading={saving}>Upload</Button>
        </div>
      </form>
    </Modal>
  );
}

/** The last day still counts. UTC, because the backend judges expiry in UTC. */
const isExpired = (day: string | null) => !!day && day < new Date().toISOString().slice(0, 10);

/** Facility licences on file for one organisation (backend #329). */
export function OrgLicences({ orgId }: { orgId: string }) {
  const { toast } = useToast();
  const list = useApi<OrgCredential[]>(ENDPOINTS.SA_ORG_CREDENTIALS(orgId));
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);

  async function download(c: OrgCredential) {
    setDownloading(c.id);
    try {
      const { blob, filename } = await dataDownload(ENDPOINTS.SA_ORG_CREDENTIAL_FILE(orgId, c.id));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename ?? c.file_name ?? 'licence';
      // Safari needs the anchor in the page, and the URL alive past the click.
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not download the file');
    } finally {
      setDownloading(null);
    }
  }

  const columns: DataTableColumn<OrgCredential>[] = [
    { key: 'kind', header: 'Document', render: (c) => <span className="text-[13px] font-semibold text-ink">{KIND_LABEL[c.kind] ?? c.kind}</span> },
    { key: 'body', header: 'Issuing body', render: (c) => c.issuing_body || '–' },
    { key: 'number', header: 'Number', render: (c) => <span className="font-mono text-[12px]">{c.number || '–'}</span> },
    { key: 'expires', header: 'Expires', className: 'whitespace-nowrap', render: (c) => (c.expires_on ? (
      <span className="inline-flex items-center gap-2">
        {formatDate(c.expires_on)}
        {isExpired(c.expires_on) && <StatusBadge status="EXPIRED" />}
      </span>
    ) : '–') },
    { key: 'uploaded', header: 'Uploaded', render: (c) => (
      <div>
        <div className="text-[13px]">{c.uploaded_by_name ?? '–'}</div>
        <div className="text-[11px] text-text-soft">{formatDate(c.created_at)}</div>
      </div>
    ) },
    { key: 'reviewed', header: 'Reviewed', render: (c) => (c.reviewed_at
      ? <span className="text-[12px]">Reviewed{c.reviewed_by_name ? ` by ${c.reviewed_by_name}` : ''}</span>
      : <span className="text-[12px] text-text-soft">Not reviewed</span>) },
    { key: 'actions', header: 'Actions', render: (c) => c.has_file ? (
      <button type="button" onClick={() => void download(c)} disabled={downloading === c.id}
        aria-label={`Download ${KIND_LABEL[c.kind] ?? c.kind}`}
        className="border border-border rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-text-mid hover:border-primary hover:text-primary hover:bg-chip transition-colors disabled:opacity-50">
        {downloading === c.id ? 'Downloading…' : 'Download'}
      </button>
    ) : <span className="text-[11.5px] text-text-soft">No file</span> },
  ];

  return (
    <section aria-label="Licences">
      <DataTable
        toolbar={(
          <div className="flex flex-1 items-center justify-between gap-3">
            <h3 className="text-[13.5px] font-bold text-ink">Licences</h3>
            <Button size="sm" onClick={() => setUploading(true)}>Upload licence</Button>
          </div>
        )}
        columns={columns}
        // `?? []` guards a paginated envelope slipping through; the endpoint answers a bare array.
        data={Array.isArray(list.data) ? list.data : []}
        getRowKey={(c) => c.id}
        loading={list.loading && !list.data}
        error={list.error}
        onRetry={list.refetch}
        emptyTitle="No licences on file"
        emptyDescription="Upload the facility registration licence so this organisation can be verified."
      />
      <UploadDialog key={String(uploading)} orgId={orgId} open={uploading} onClose={() => setUploading(false)} onDone={list.refetch} />
    </section>
  );
}
