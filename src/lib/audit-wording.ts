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

export function describeAudit(log: AuditLogEntry): { title: string; detail: string } {
  const action = ACTION_LABELS[log.action] ?? words(log.action);
  const address = REQUEST.exec(log.resource_repr)?.[1];
  return address ? describeRequest(log, action, address) : describeChange(log, action);
}

function describeRequest(log: AuditLogEntry, action: string, address: string) {
  const area = AREAS[log.resource_type] ?? words(log.resource_type);
  const record = UUID.test(log.resource_id) ? log.resource_id : '';
  const inArea = record ? `${area}, record ${record}` : area;
  const write = ['CREATE', 'UPDATE', 'DELETE'].includes(log.action);
  if (!write && log.action !== 'READ') return { title: action, detail: inArea };

  const refused = Number(log.metadata?.status_code) >= 400;
  // The last part of the address, when it is a step ("verify") and not a record or a list.
  const parts = address.split('/').filter(Boolean).slice(3);
  const last = parts.at(-1);
  if (write && last && !UUID.test(last)) return { title: `${refused ? 'Refused' : 'Request'}: ${lower(words(last))}`, detail: inArea };
  const verb = log.action === 'READ' ? 'Viewed' : `${action} in`;
  return { title: `${refused ? 'Refused: ' : ''}${refused ? lower(verb) : verb} ${lower(area)}`, detail: record && `Record ${record}` };
}

function describeChange(log: AuditLogEntry, action: string) {
  const type = TYPES[log.resource_type] ?? words(log.resource_type);
  const changes = log.changes ?? {};
  const became = (field: string) => changes[field]?.new;
  // "Name (id or role)": the bracket is for machines.
  const name = log.resource_repr.replace(/ \((HCL-NG-[^)]*|[A-Z_]+|[0-9a-f-]{36})\)$/, '');
  if (log.resource_id === 'bulk') return { title: name, detail: type };
  // log_action's default text repeats the codes: there is no name to show.
  if (!name || name === `${log.action} ${log.resource_type}`) {
    return ['CREATE', 'READ', 'UPDATE', 'DELETE'].includes(log.action) ? { title: `${action} ${lower(type)}`, detail: '' } : { title: action, detail: type };
  }
  if (log.action !== 'UPDATE') return { title: `${action} ${name}`, detail: type };

  if (became('is_active') === 'False' || became('deleted_at')) return { title: `Suspended ${name}`, detail: type };
  if (became('is_active') === 'True') return { title: `Activated ${name}`, detail: type };
  if (became('is_verified') === 'True') return { title: `Verified ${name}`, detail: type };
  if (Number(became('failed_login_attempts')) > 0) return { title: `Wrong password for ${name}`, detail: type };
  const fields = Object.keys(changes).map((f) => lower(words(f))).join(', ');
  return { title: `Updated ${name}`, detail: fields ? `${type}: ${fields}` : type };
}
