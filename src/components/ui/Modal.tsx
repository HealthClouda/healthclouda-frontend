'use client';

import { createPortal } from 'react-dom';
import { useEffect, useId, useRef } from 'react';
import { clearErrorToasts } from '@/store/toast';

type IconColor = 'primary' | 'success' | 'warning' | 'danger' | 'purple';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  icon?: React.ReactNode;
  iconColor?: IconColor;
  children?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  footer?: React.ReactNode;
}

const SIZE = {
  sm: 'max-w-[380px]',
  md: 'max-w-[420px]',
  lg: 'max-w-[460px]',
};

const ICON_COLOR: Record<IconColor, string> = {
  primary: 'bg-chip text-primary',
  success: 'bg-success-bg text-success',
  // warning-strong: plain warning on its pale chip is ~2.9:1, under the 3:1 icons need.
  warning: 'bg-warning-bg text-warning-strong',
  danger: 'bg-danger-bg text-danger',
  purple: 'bg-purple-bg text-purple',
};

export function Modal({ open, onClose, title, description, icon, iconColor = 'primary', children, size = 'md', footer }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  // Per dialog: two open at once must not share aria ids (FLAG-201).
  const titleId = useId();
  const descriptionId = useId();

  // Close on Escape. Capture phase + stopPropagation: a dialog opened over a
  // SlidePanel must take the Escape for itself, or one press closes both
  // (review of #225).
  useEffect(() => {
    if (!open) return;
    function handler(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    }
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [open, onClose]);

  useEffect(() => {
    if (open) clearErrorToasts();
  }, [open]);

  // FLAG-201: on open, the cursor goes to the first text box (else the dialog),
  // the page behind stops scrolling, and Tab stays inside; on close, focus goes
  // back to whatever opened it.
  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const field = panel?.querySelector<HTMLElement>('textarea, input:not([type="hidden"]), select');
    (field ?? panel)?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function trap(e: KeyboardEvent) {
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    }
    panel?.addEventListener('keydown', trap);
    return () => {
      panel?.removeEventListener('keydown', trap);
      document.body.style.overflow = overflow;
      if (trigger && document.contains(trigger)) trigger.focus();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  // Rendered onto <body>: inside a page wrapper such as `space-y-4` the overlay
  // took a 16px bottom margin and stopped short of the window bottom (w5-b6).
  return createPortal(
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-[rgba(0,8,37,0.35)] backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden
      />

      {/* Panel — the outer box does NOT scroll, so the close button (positioned
          against it) can't scroll away with tall content. Only the inner body
          scrolls. */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`hc-modal-in relative w-full ${SIZE[size]} bg-white rounded-card shadow-modal max-h-[90vh] flex flex-col focus:outline-none`}
      >
        {/* Always present — a form body with no footer must still have a
            discoverable dismiss affordance beyond Escape/backdrop-tap. */}
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 z-10 text-text-soft hover:text-danger hover:bg-danger-bg rounded-md p-1 transition-colors"
        >
          <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <div className="overflow-y-auto p-7">
          {icon && (
            <div className={`w-[52px] h-[52px] rounded-full flex items-center justify-center mx-auto mb-3.5 [&>svg]:w-6 [&>svg]:h-6 ${ICON_COLOR[iconColor]}`}>
              {icon}
            </div>
          )}
          <h2 id={titleId} className="font-body font-black text-base text-ink text-center">{title}</h2>
          {description && (
            <p id={descriptionId} className="text-[12.5px] text-text-soft text-center mt-1.5">{description}</p>
          )}

          {children && <div className="mt-[18px]">{children}</div>}

          {footer && (
            <div className="flex gap-2.5 mt-5">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
