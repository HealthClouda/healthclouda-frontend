import type { AuditAction, AuditLogEntry } from '@/types/dashboard';

// Audit entries as sentences. The backend records codes and page addresses
// ("UPDATE", "READ /api/v1/org/"); this only words them, for display.

export const ACTION_LABELS: Record<AuditAction, string> = {
  CREATE: 'Created', READ: 'Viewed', UPDATE: 'Updated', DELETE: 'Deleted',
  LOGIN: 'Signed in', LOGIN_FAILURE: 'Failed sign-in', LOGOUT: 'Signed out', UNAUTHENTICATED: 'Not signed in',
  PERMISSION_DENIED: 'Access denied', RATE_LIMITED: 'Too many tries', CROSS_ORG_ACCESS: 'Opened another hospital',
  PASSWORD_RESET_BY_ADMIN: 'Password reset by an admin', SETUP_EMAIL_RESENT: 'Invite sent again',
  PRINT: 'Printed', EXPORT: 'Exported', SHARE: 'Shared',
};

/** The part of the system a request went to (first part of its address). */
const AREAS: Record<string, string> = {
  Org: 'Organisations', Organizations: 'Organisations', Auth: 'Accounts', Superadmin: 'Superadmin console',
  'Org-admin': 'Hospital admin', Contact: 'Messages', Audit: 'Audit log',
  Doctor: 'Doctor pages', Nurse: 'Nurse pages', Receptionist: 'Reception pages',
};
const TYPES: Record<string, string> = {
  Auth: 'Account', Organization: 'Organisation', OrganizationCredential: 'Licence', OrgAccessRequest: 'Access request',
  PatientMerge: 'Patient merge', PatientMergeUndo: 'Patient merge (undone)',
};

/** "SOMETHING_NEW", "LabResult", "resend-setup-email" → "Something new", "Lab result", "Resend setup email". */
function words(code: string): string {
  const s = code.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const REQUEST = /^[A-Z_]+ (\/api\/\S*)$/;

/** Address endings that are a step taken, not a list or a page. */
const STEPS = new Set([
  'suspend', 'activate', 'verify', 'handled', 'reply', 'confirm', 'reject', 'undo', 'logout', 'accept', 'decline',
  'respond', 'cancel', 'complete', 'discharge', 'transfer', 'read', 'refresh', 'toggle-duty', 'change-password',
  'resend-setup-email', 'send-password-reset', 'send-portal-invite',
]);
/** What happened, and what was only tried. */
const VERBS: Partial<Record<AuditAction, [did: string, tried: string]>> = {
  READ: ['Viewed', 'view'], CREATE: ['Created in', 'create in'], UPDATE: ['Updated', 'update'],
  // Suspends a user, takes a patient off a hospital's list: nothing is deleted.
  DELETE: ['Removed in', 'remove in'],
};
/** Only a real refusal is called one: a crash or a dead link did not block anybody. */
function setback(status: number): string {
  if (status >= 500) return 'Failed: ';
  if (status === 404) return 'Not found: ';
  return status >= 400 ? 'Refused: ' : '';
}

export function describeAudit(log: AuditLogEntry): { title: string; detail: string } {
  const action = ACTION_LABELS[log.action] ?? words(log.action);
  const address = REQUEST.exec(log.resource_repr)?.[1];
  return address ? describeRequest(log, action, address) : describeChange(log, action);
}

function describeRequest(log: AuditLogEntry, action: string, address: string) {
  const area = AREAS[log.resource_type] ?? words(log.resource_type);
  const parts = address.split('/').filter(Boolean).slice(3); // after /api/v1/<area>/
  const firstId = parts.findIndex((p) => UUID.test(p));
  // What was opened on the record; without a record, the page.
  const part = parts.slice(firstId + 1).filter((p) => !UUID.test(p)).join(' ') || (firstId > 0 ? parts.slice(0, firstId).join(' ') : '');
  const record = firstId >= 0 ? parts[firstId] : '';
  const detail = !part ? record && `Record ${record}` : record ? `${area}, record ${record}` : area;
  // `me/…` is the signed-in person's own page.
  const what = lower(part ? words(part) : area).replace(/^me$/, 'own profile').replace(/^me /, 'own ');

  const verbs = VERBS[log.action];
  if (log.action === 'LOGIN_FAILURE') return { title: action, detail: area };
  if (!verbs) return { title: `${action}: ${what}`, detail };
  const stopped = setback(Number(log.metadata?.status_code));
  if (log.action !== 'READ' && STEPS.has(parts.at(-1) ?? '')) {
    return { title: `${stopped || 'Request: '}${log.action === 'DELETE' ? 'undo ' : ''}${what}`, detail };
  }
  return { title: stopped ? `${stopped}${verbs[1]} ${what}` : `${verbs[0]} ${what}`, detail };
}

function describeChange(log: AuditLogEntry, action: string) {
  const type = TYPES[log.resource_type] ?? words(log.resource_type);
  const changes = log.changes ?? {};
  const became = (field: string) => changes[field]?.new;
  const isUser = log.resource_type === 'User';
  if (log.resource_id === 'bulk') return { title: log.resource_repr, detail: type };
  // log_action's default text repeats the codes: there is no name to show.
  if (!log.resource_repr || log.resource_repr === `${log.action} ${log.resource_type}`) {
    return VERBS[log.action] ? { title: `${action} ${lower(type)}`, detail: '' } : { title: action, detail: type };
  }

  // "Name (id)", "email (ROLE)", "Kind: name <- hospital (STATUS)".
  const status = isUser ? undefined : / \(([A-Z_]+)\)$/.exec(log.resource_repr)?.[1];
  const bare = log.resource_repr.replace(/ \((HCL-NG-[^)]*|[A-Z_]+|[0-9a-f-]{36})\)$/, '');
  const kind = /^[A-Z][A-Za-z]+: /.exec(bare)?.[0] ?? '';
  const name = bare.slice(kind.length).replace(' <- ', ', ');
  // An email and a hospital's name are unique; two patients can share one.
  const which = !isUser && log.resource_type !== 'Organization' && UUID.test(log.resource_id) ? `${type} ${log.resource_id}` : type;
  const did = (verb: string) => (kind ? `${verb} ${lower(type)}: ${name}` : `${verb} ${name}`);

  if (log.action !== 'UPDATE') return { title: did(action), detail: status ? `${which}: ${lower(words(status))}` : which };
  if (became('merged_into')) return { title: `Merged ${name} into another record`, detail: which };
  if (became('deleted_at')) return { title: did(isUser ? 'Suspended' : 'Deleted'), detail: which };
  if (became('is_active') === 'False') return { title: `Suspended ${name}`, detail: which };
  if (became('is_active') === 'True') return { title: `Activated ${name}`, detail: which };
  if (became('is_verified') === 'True') return { title: `Verified ${name}`, detail: which };
  if (changes.deleted_at) return { title: did('Restored'), detail: which };
  if (Number(became('failed_login_attempts')) > 0) return { title: `Wrong password for ${name}`, detail: which };
  if (changes.status && status) return { title: `${type} ${lower(words(status))}: ${name}`, detail: which };
  const fields = Object.keys(changes).map((f) => lower(words(f))).join(', ');
  return { title: did('Updated'), detail: fields ? `${which}: ${fields}` : which };
}
