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

  it('anything else says which details changed, and drops the internal id after a name', () => {
    expect(describeAudit(entry({
      resource_type: 'Patient', resource_repr: `Ada Obi (${ID})`,
      changes: { ...was('phone', '1', '2'), ...was('date_of_birth', 'a', 'b'), allergies: { changed: true } },
    }))).toEqual({ title: 'Updated Ada Obi', detail: 'Patient: phone, date of birth, allergies' });
  });

  it('keeps a bulk entry\'s own sentence', () => {
    expect(describeAudit(entry({ resource_type: 'User', resource_id: 'bulk', resource_repr: 'Deactivated 3 staff of org ZZ Test Hospital' })))
      .toEqual({ title: 'Deactivated 3 staff of org ZZ Test Hospital', detail: 'User' });
  });
});

describe('describeAudit: requests', () => {
  it('says what was looked at, never an address', () => {
    expect(describeAudit(request('READ', '/api/v1/org/', 'Org'))).toEqual({ title: 'Viewed organisations', detail: '' });
    // Which record is what an investigation needs, so its id stays.
    expect(describeAudit(request('READ', `/api/v1/org/${ID}/`, 'Org'))).toEqual({ title: 'Viewed organisations', detail: `Record ${ID}` });
  });

  it('names the step taken, and says when it was refused', () => {
    expect(describeAudit(request('CREATE', `/api/v1/superadmin/organizations/${ID}/verify/`, 'Superadmin', 400)))
      .toEqual({ title: 'Refused: verify', detail: `Superadmin console, record ${ID}` });
    expect(describeAudit(request('CREATE', `/api/v1/auth/users/${ID}/resend-setup-email/`, 'Auth')).title).toBe('Request: resend setup email');
    expect(describeAudit(request('CREATE', '/api/v1/org/', 'Org', 201)).title).toBe('Created in organisations');
  });

  it('a request without a sign-in is not shown as a code', () => {
    expect(describeAudit(request('UNAUTHENTICATED', '/api/v1/doctor/dashboard/', 'Doctor', 401)))
      .toEqual({ title: 'Not signed in', detail: 'Doctor pages' });
  });
});

it('never shows a raw code, even for an action or type added later', () => {
  const later = describeAudit(entry({ action: 'SOMETHING_NEW' as AuditLogEntry['action'], resource_type: 'LabResult', resource_repr: 'SOMETHING_NEW LabResult' }));
  expect(later).toEqual({ title: 'Something new', detail: 'Lab result' });
});
