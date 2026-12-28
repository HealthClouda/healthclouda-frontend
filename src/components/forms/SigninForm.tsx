'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { PasswordInput } from './PasswordInput';
import { TextField } from './TextField';
import { AuthCard } from './AuthCard';
import { MailIcon } from './AuthIcons';
import { authPrimaryBtn } from './authStyles';
import { useHydrated } from '@/hooks/use-hydrated';
import { useLeaving } from '@/hooks/use-leaving';
import { roleDashboardPath, passwordFlowPath } from '@/lib/router';
import { formatApiError } from '@/lib/api';
import { sessionExpiryMessageFor } from '@/lib/session-expiry-code';
import type { User } from '@/types/auth';

const schema = z.object({
  email: z.email({ message: 'Enter a valid email address' }),
  password: z.string().min(1, 'Password is required'),
});

type FormData = z.infer<typeof schema>;

interface SigninFormProps {
  loginType: 'general' | 'org' | 'admin';
  orgSlug?: string;
  orgName?: string;
  orgLogo?: string;
}

function SigninFormInner({ loginType, orgSlug, orgName, orgLogo }: SigninFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [serverError, setServerError] = useState('');
  // Busy until the next page shows (w5-b6); see use-leaving.ts.
  const [leaving, leave] = useLeaving();
  const [redirectMsg, setRedirectMsg] = useState('');
  // The staff-redirect countdown; cleared if the user leaves first, so it can
  // never fire a router.push from a page that is gone.
  const countdown = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (countdown.current) clearInterval(countdown.current); }, []);
  // Build 5 / FLAG-044 — landed here after `middleware.ts` or `client-api.ts`
  // ended a lapsed session (idle > 15 min, or the 12h cap). `reason` is the
  // plain param (`idle` | `max_age`), never the raw backend code.
  const expiryReason = searchParams.get('reason');
  const expiryMessage = sessionExpiryMessageFor(expiryReason);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });
  // FLAG-057: no native (pre-hydration) submit — see use-hydrated.ts.
  const hydrated = useHydrated();

  async function onSubmit(data: FormData) {
    setServerError('');
    setRedirectMsg('');

    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, loginType, orgSlug }),
    });

    const json = await res.json().catch(() => ({}));

    if (res.status === 429) {
      setServerError(json.detail ?? 'Too many attempts. Please wait and try again.');
      return;
    }

    if (res.status === 400 && json.org_slug) {
      // Staff account hitting the general portal — redirect with countdown
      let secs = 5;
      const msg = (n: number) =>
        `Staff accounts must sign in via their organisation portal. Redirecting in ${n}s…`;
      setRedirectMsg(msg(secs));
      // Busy for the countdown: a second click used to start a second countdown
      // and a second redirect (review of #226).
      leave();
      if (countdown.current) clearInterval(countdown.current);
      countdown.current = setInterval(() => {
        secs--;
        if (secs <= 0) {
          if (countdown.current) clearInterval(countdown.current);
          countdown.current = null;
          router.push(`/${json.org_slug}/signin`);
        } else {
          setRedirectMsg(msg(secs));
        }
      }, 1000);
      return;
    }

    if (!res.ok) {
      setServerError(formatApiError(json, 'Invalid email or password.'));
      return;
    }

    const user = json.user as User;
    // Fall back to the portal's own slug — the backend login response may not
    // carry org info (enriched best-effort in the login route).
    const slug = user.organization_slug ?? orgSlug;
    // SUPERADMIN sits above organisations and PATIENT sits outside them, so
    // neither needs a slug (FLAG-210). Requiring one for patients is what made
    // this branch refuse a successful login: the backend returned 200, and we
    // showed "please use your organization portal" — advice a patient cannot
    // follow, because the general portal IS the patient portal.
    const isSlugless = user.role === 'SUPERADMIN' || user.role === 'PATIENT';
    if (!slug && !isSlugless) {
      setServerError('Signed in, but your organization could not be determined. Please use your organization portal.');
      return;
    }
    leave();
    // replace, not push: the sign-in page leaves history, so browser Back from
    // the dashboard can't show a signed-in user the form from cache (w5-b6 group 3c).
    router.replace(roleDashboardPath(user.role, slug));
  }

  const isOrg = loginType === 'org';
  const isAdmin = loginType === 'admin';
  const forgotPath = passwordFlowPath('forgot-password', orgSlug);

  // Heading — general/org/admin variants (design_handoff_prelogin screens 1–2).
  const title = isAdmin ? (
    'Superadmin sign in'
  ) : isOrg ? (
    <>
      Sign in to <span className="text-primary">{orgName}</span> HealthClouda
    </>
  ) : (
    'Login to HealthClouda'
  );
  const subtitle = isAdmin ? 'Administrator access only' : 'Access your healthcare dashboard';
  // Org identifier is email-only: the backend login accepts { email, password }
  // (no HealthClouda-ID identifier). The design's "Email / HealthClouda ID" label
  // is a known deviation until/unless a backend api-request adds HCL-ID login.
  const emailLabel = 'Email address';

  return (
    <AuthCard
      title={title}
      subtitle={subtitle}
      titleClassName={isOrg ? 'text-[36px]' : 'text-[40px]'}
      orgName={isOrg ? orgName : undefined}
      orgLogo={isOrg ? orgLogo : undefined}
      backHref={isOrg && orgSlug ? `/${orgSlug}` : '/'}
    >
      <form method="post" onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-[18px]">
        <TextField
          label={emailLabel}
          icon={<MailIcon />}
          type="email"
          autoComplete="email"
          placeholder="Enter your email"
          error={errors.email?.message}
          {...register('email')}
        />

        <div>
          <PasswordInput
            label="Password"
            autoComplete="current-password"
            placeholder="Enter your password"
            error={errors.password?.message}
            {...register('password')}
          />
        </div>

        {!isAdmin && (
          <div className="flex items-center justify-between pt-1">
            {/* Remember me is UI-only for now — session length is set by the
                httpOnly cookie lifetime; persistent sessions are a later change. */}
            <label className="-my-3 flex cursor-pointer items-center gap-[7px] py-3 text-sm text-[#374151]">
              <input type="checkbox" className="h-4 w-4 accent-primary" />
              <span>Remember me</span>
            </label>
            <Link href={forgotPath} className="-my-3 inline-block py-3 font-heading text-sm font-bold text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
        )}

        {expiryMessage && !serverError && (
          <div
            role="status"
            className="rounded-[10px] border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700"
          >
            {expiryMessage}
          </div>
        )}
        {serverError && (
          <div className="rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {serverError}
          </div>
        )}
        {redirectMsg && (
          <div className="rounded-[10px] border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
            {redirectMsg}
          </div>
        )}

        <button type="submit" disabled={!hydrated || isSubmitting || leaving} className={`${authPrimaryBtn} !mt-6`}>
          {isSubmitting || leaving ? 'Signing in…' : 'Sign In'}
        </button>
      </form>

      {!isAdmin && (
        <div className="mt-5">
          <p className="mb-[14px] text-center text-[13px] text-[#6b7280]">Don&apos;t have an account?</p>
          <div className="rounded-[10px] border border-[rgba(0,117,255,0.15)] bg-chip px-4 py-[14px]">
            <p className="text-center text-[12.5px] leading-[1.55] text-[#1a4b8c]">
              <strong>Notice:</strong> HealthClouda accounts cannot be created online. Please visit the
              reception desk at {isOrg ? 'your organisation clinic' : 'any registered clinic'}, where staff
              will create your login.
            </p>
          </div>
        </div>
      )}
    </AuthCard>
  );
}

export function SigninForm(props: SigninFormProps) {
  return (
    <Suspense>
      <SigninFormInner {...props} />
    </Suspense>
  );
}
