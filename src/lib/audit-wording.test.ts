import { describe, it, expect } from 'vitest';
import { describeAudit } from './audit-wording';
import type { AuditLogEntry } from '@/types/dashboard';

// Entries shaped like the ones on dev, 27 Dec 2026 (names made up).
const ID = '129edcba-c087-4a15-9306-32b14139e545';
const entry = (over: Partial<AuditLogEntry>): AuditLogEntry => ({
  id: 'l', user_email: 'a@demo.test', user_role: 'SUPERADMIN', action: 'UPDATE', resource_type: 'Organization',
  resource_id: ID, resource_repr: 'ZZ Test Hospital (HCL-NG-ZZ-TEST-AB12)', reason: '', ip_address: null,
  created_at: '2026-12-27T10:00:00Z', ...over,
});
const request = (method: string, path: string, type: string, status = 200, over: Partial<AuditLogEntry> = {}) =>
  entry({ action: method as AuditLogEntry['action'], resource_type: type, resource_repr: `${method} ${path}`,
    resource_id: path.includes(ID) ? ID : 'bulk', metadata: { status_code: status }, ...over });
const was = (field: string, before: string | null, after: string | null) => ({ [field]: { old: before, new: after } });

describe('describeAudit: changes to a record', () => {
  it.each([
    ['Suspended ZZ Test Hospital', was('is_active', 'True', 'False')],
    ['Activated ZZ Test Hospital', was('is_active', 'False', 'True')],
    ['Verified ZZ Test Hospital', was('is_verified', 'False', 'True')],
  ])('%s', (title, changes) => {
    expect(describeAudit(entry({ changes }))).toEqual({ title, detail: 'Organisation' });
  });

  it('a user: named by email, without the role code', () => {
    const user = { resource_type: 'User', resource_repr: 'ada@demo.test (DOCTOR)' };
    expect(describeAudit(entry({ ...user, changes: { ...was('is_active', 'True', 'False'), ...was('deleted_at', null, '2026-12-27') } })).title).toBe('Suspended ada@demo.test');
    expect(describeAudit(entry({ ...user, changes: was('failed_login_attempts', '0', '1') })).title).toBe('Wrong password for ada@demo.test');
    expect(describeAudit(entry({ ...user, changes: was('failed_login_attempts', '1', '0') })).title).toBe('Updated ada@demo.test');
  });

  it('says which details changed, with the id that tells two people of one name apart', () => {
    expect(describeAudit(entry({
      resource_type: 'Patient', resource_repr: `Ada Obi (${ID})`,
      changes: { ...was('phone', '1', '2'), ...was('date_of_birth', 'a', 'b'), allergies: { changed: true } },
    }))).toEqual({ title: 'Updated Ada Obi', detail: `Patient ${ID}: phone, date of birth, allergies` });
  });

  // Review of #251: only a user is suspended by deleted_at.
  it('a merged patient and a deleted hospital are not called suspended', () => {
    const patient = { resource_type: 'Patient', resource_repr: `Ada Obi (${ID})` };
    expect(describeAudit(entry({ ...patient, changes: { ...was('deleted_at', null, '2026-12-27'), ...was('merged_into', null, 'x') } })).title).toBe('Merged Ada Obi into another record');
    expect(describeAudit(entry({ ...patient, changes: { ...was('deleted_at', '2026-12-27', null), ...was('merged_into', 'x', null) } })).title).toBe('Restored Ada Obi');
    expect(describeAudit(entry({ changes: was('deleted_at', null, '2026-12-27') })).title).toBe('Deleted ZZ Test Hospital');
  });

  it.each([['APPROVED', 'approved'], ['DENIED', 'denied'], ['REMOVED', 'removed']])('an access request says it was %s', (code, word) => {
    const { title } = describeAudit(entry({
      resource_type: 'OrgAccessRequest', resource_repr: `AccessRequest: Ada Obi <- ZZ Test Hospital (${code})`, changes: was('status', 'PENDING', code),
    }));
    expect(title).toBe(`Access request ${word}: Ada Obi, ZZ Test Hospital`);
  });

  it('a new record keeps its status', () => {
    expect(describeAudit(entry({ action: 'CREATE', resource_type: 'OrgAccessRequest', resource_repr: 'AccessRequest: Ada Obi <- ZZ Test Hospital (PENDING)' })))
      .toEqual({ title: 'Created access request: Ada Obi, ZZ Test Hospital', detail: `Access request ${ID}: pending` });
  });

  it('keeps a bulk entry\'s own sentence', () => {
    expect(describeAudit(entry({ resource_type: 'User', resource_id: 'bulk', resource_repr: 'Deactivated 3 staff of org ZZ Test Hospital' })))
      .toEqual({ title: 'Deactivated 3 staff of org ZZ Test Hospital', detail: 'User' });
  });
});

describe('describeAudit: requests', () => {
  it.each([
    ['READ', '/api/v1/org/', 'Org', 'Viewed organisations', ''],
    ['READ', `/api/v1/patients/${ID}/`, 'Patients', 'Viewed patients', `Record ${ID}`],
    // Which part was opened is what an investigation asks.
    ['READ', `/api/v1/patients/${ID}/episodes/`, 'Patients', 'Viewed episodes', `Patients, record ${ID}`],
    ['READ', `/api/v1/superadmin/organizations/${ID}/credentials/${ID}/file/`, 'Superadmin', 'Viewed credentials file', `Superadmin console, record ${ID}`],
    ['READ', '/api/v1/patients/me/appointments/', 'Patients', 'Viewed own appointments', 'Patients'],
    ['READ', '/api/v1/patients/me/', 'Patients', 'Viewed own profile', 'Patients'],
    // DELETE suspends a user and takes a patient off a hospital's list: nothing is deleted.
    ['DELETE', `/api/v1/auth/users/${ID}/`, 'Auth', 'Removed in users', `Accounts, record ${ID}`],
    ['CREATE', '/api/v1/auth/users/', 'Auth', 'Created in users', 'Accounts'],
    ['UPDATE', `/api/v1/org-admin/staff/${ID}/status/`, 'Org-admin', 'Updated status', `Hospital admin, record ${ID}`],
    ['CREATE', `/api/v1/auth/users/${ID}/resend-setup-email/`, 'Auth', 'Request: resend setup email', `Accounts, record ${ID}`],
  ])('%s %s', (method, path, type, title, detail) => {
    expect(describeAudit(request(method, path, type))).toEqual({ title, detail });
  });

  it.each([
    [400, 'Refused: verify'], [404, 'Not found: verify'], [500, 'Failed: verify'], [200, 'Request: verify'],
  ])('a step answered %i', (status, title) => {
    expect(describeAudit(request('CREATE', `/api/v1/superadmin/organizations/${ID}/verify/`, 'Superadmin', status)).title).toBe(title);
  });

  it('a page that broke or was missing is not called refused', () => {
    expect(describeAudit(request('READ', `/api/v1/patients/${ID}/`, 'Patients', 500)).title).toBe('Failed: view patients');
    expect(describeAudit(request('READ', `/api/v1/patients/${ID}/`, 'Patients', 404)).title).toBe('Not found: view patients');
  });

  it('a blocked request says what was tried', () => {
    expect(describeAudit(request('PERMISSION_DENIED', `/api/v1/superadmin/organizations/${ID}/suspend/`, 'Superadmin', 403)))
      .toEqual({ title: 'Access denied: suspend', detail: `Superadmin console, record ${ID}` });
    expect(describeAudit(request('UNAUTHENTICATED', '/api/v1/doctor/dashboard/', 'Doctor', 401)))
      .toEqual({ title: 'Not signed in: dashboard', detail: 'Doctor pages' });
    expect(describeAudit(request('LOGIN_FAILURE', '/api/v1/auth/login/admin/', 'Auth', 401)).title).toBe('Failed sign-in');
  });
});

it('never shows a raw code, even for an action or type added later', () => {
  const later = describeAudit(entry({ action: 'SOMETHING_NEW' as AuditLogEntry['action'], resource_type: 'LabResult', resource_repr: 'SOMETHING_NEW LabResult' }));
  expect(later).toEqual({ title: 'Something new', detail: 'Lab result' });
});
