'use client';

import { useEffect, useRef, useState } from 'react';
import { useDashboardDetail } from '@/hooks/use-dashboard-page';
import { useApi } from '@/hooks/use-api';
import { FilterTabs } from '@/components/ui/FilterTabs';
import { ENDPOINTS } from '@/lib/config';
import type { PatientSearchResult } from '@/types/dashboard';
import { MergeRequestList, MergeRequestView, useMergeRequests } from './MergeRequests';
import { PatientSearch, PatientView } from './PatientRegister';

const TABS = [
  { value: 'merges', label: 'Merge requests' },
  { value: 'patients', label: 'Find a patient' },
] as const;
const INTRO = {
  merges: 'Two records that may be the same patient, where another hospital also holds one of them.',
  patients: 'Who a patient is and which hospitals hold them. No visits, notes or prescriptions.',
};
// `#records/<id>` is a merge request, `#records/patient-<id>` a patient.
const PATIENT = 'patient-';

export function RecordsPage() {
  const [viewingId, setViewingId] = useDashboardDetail('records');
  const viewingPatient = viewingId?.startsWith(PATIENT) ? viewingId.slice(PATIENT.length) : null;
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>(viewingPatient ? 'patients' : 'merges');
  const merges = useMergeRequests();
  const [query, setQuery] = useState('');
  const search = useApi<PatientSearchResult>(query ? `${ENDPOINTS.SA_PATIENTS}?query=${encodeURIComponent(query)}` : null);

  // Any return to the list lands on its heading, as on Organisations.
  const listHeading = useRef<HTMLHeadingElement>(null);
  const wasViewing = useRef(viewingId);
  useEffect(() => {
    const returned = wasViewing.current !== null && viewingId === null;
    wasViewing.current = viewingId;
    if (returned) listHeading.current?.focus();
  }, [viewingId]);

  const back = () => setViewingId(null);
  if (viewingPatient) return <PatientView key={viewingPatient} id={viewingPatient} onBack={back} onChanged={search.refetch} />;
  if (viewingId) return <MergeRequestView key={viewingId} id={viewingId} onBack={back} onChanged={merges.refetch} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 ref={listHeading} tabIndex={-1} className="font-body font-black text-[22px] text-ink outline-none">Records</h2>
          <p className="text-[13px] text-text-soft mt-0.5">{INTRO[tab]}</p>
        </div>
        <FilterTabs value={tab} options={TABS} onChange={setTab} label="Records" />
      </div>
      {tab === 'merges'
        ? <MergeRequestList requests={merges} onView={setViewingId} />
        : (
          <PatientSearch
            query={query}
            search={search}
            onSearch={(q) => { if (q === query) search.refetch(); else setQuery(q); }}
            onView={(id) => setViewingId(PATIENT + id)}
          />
        )}
    </div>
  );
}
