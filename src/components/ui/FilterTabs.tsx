'use client';

/**
 * Segmented filter control, shared by Episodes and Referrals — both previously
 * carried their own copy of this markup.
 *
 * ⚠️ The active pill is `bg-primary-dark`, NOT `bg-primary`. Measured
 * 2026-08-23: white on `primary` is **4.21:1 and fails WCAG AA** (FLAG-014),
 * white on `primary-dark` is **5.98:1 and passes**. The `bg-blue-600` this
 * replaces was 5.17:1 — also passing — so migrating to `bg-primary` "for
 * consistency" would have been a silent accessibility regression on a control
 * that was previously fine. Tokens are not automatically the accessible choice.
 */
export function FilterTabs<T extends string>({
  value, options, onChange, label,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="flex rounded-lg border border-border overflow-hidden text-xs font-medium" role="group" aria-label={label}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`px-3 py-1.5 transition-colors ${
            value === o.value ? 'bg-primary-dark text-white' : 'text-text-mid hover:bg-page'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
