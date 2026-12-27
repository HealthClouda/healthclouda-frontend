import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ForgotPasswordForm } from './ForgotPasswordForm';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe('ForgotPasswordForm', () => {
  // Shown to everybody, so it says nothing about who has an account.
  it.each([undefined, 'demo-clinic'])('points somebody new to their invitation (hospital: %s)', (orgSlug) => {
    render(<ForgotPasswordForm orgSlug={orgSlug} />);
    expect(screen.getByText('New here? Use the link in your invitation email.')).toBeInTheDocument();
  });
});
