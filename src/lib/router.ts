import { ROLES, RESERVED_PATHS } from './config';
import type { Role } from './config';

export function roleDashboardPath(role: Role, orgSlug?: string): string {
  switch (role) {
    case ROLES.SUPERADMIN:
      return '/superadmin';
    case ROLES.ORG_ADMIN:
      return `/${orgSlug}/org-admin`;
    case ROLES.DOCTOR:
      return `/${orgSlug}/doctor`;
    case ROLES.NURSE:
      return `/${orgSlug}/nurse`;
    case ROLES.RECEPTIONIST:
      return `/${orgSlug}/receptionist`;
    case ROLES.PATIENT:
      // FLAG-210: a patient belongs to NO organisation — `/auth/me/` returns
      // `organization: null`, and that is correct, because records move with the
      // patient between facilities (CLAUDE.md §1). This deliberately ignores
      // `orgSlug` even when one is known: honouring it would rebuild
      // `/undefined/patient` for everyone whose portal happens not to know one.
      return '/patient';
    default:
      return '/signin';
  }
}

/**
 * FLAG-611 — the one page a user flagged `force_password_change` can reach
 * (backend 403 `FORCE_PASSWORD_CHANGE` everywhere else). Top-level and
 * slug-less: staff, patients and the superadmin all use it.
 */
export function changePasswordPath(): string {
  return '/change-password';
}

export function signinPath(orgSlug?: string, role?: Role): string {
  if (role === ROLES.SUPERADMIN) return '/superadmin/signin';
  if (orgSlug) return `/${orgSlug}/signin`;
  return '/signin';
}

/** The sign-in page of the portal a dashboard URL belongs to. */
export function signinPathFor(pathname: string): string {
  const superadmin = pathname.split('/')[1] === 'superadmin';
  return signinPath(getOrgSlugFromPathname(pathname) ?? undefined, superadmin ? ROLES.SUPERADMIN : undefined);
}

export function isReservedPath(segment: string): boolean {
  return RESERVED_PATHS.has(segment.toLowerCase());
}

export function getOrgSlugFromPathname(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  const first = parts[0];
  if (isReservedPath(first)) return null;
  return first;
}

export function passwordFlowPath(
  step: 'forgot-password' | 'check-email' | 'reset-password' | 'password-success',
  orgSlug?: string,
): string {
  return orgSlug ? `/${orgSlug}/${step}` : `/${step}`;
}