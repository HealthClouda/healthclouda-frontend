import { AuthCard } from '@/components/forms/AuthCard';
import { CircleXIcon } from '@/components/forms/AuthIcons';

export default function OrgSigninNotFound() {
  return (
    <AuthCard
      icon={<CircleXIcon size={26} />}
      iconVariant="danger"
      title="Sign-in not available"
      subtitle="We couldn't open this organisation's sign-in page."
    >
      <p className="text-center text-sm leading-relaxed text-[#6b7280]">
        Check the address, or ask your organisation&apos;s admin if its access is switched on.
        If you have just set your password, it has been saved.
      </p>
    </AuthCard>
  );
}
