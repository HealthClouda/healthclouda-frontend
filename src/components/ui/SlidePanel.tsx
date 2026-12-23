'use client';

import { createPortal } from 'react-dom';
import { useEffect } from 'react';
import { clearErrorToasts, useToastStore } from '@/store/toast';

interface SlidePanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

// FLAG-062 — how many panels are open right now. While any is, <body> carries
// `data-panel-open` and the toaster moves clear of the panel (globals.css):
// toasts sit bottom-right, where a panel's footer buttons are, and warning /
// error toasts stay until dismissed, so one covered "Record outcome" on dev.
let openPanels = 0;

export function SlidePanel({ open, onClose, title, subtitle, children, footer }: SlidePanelProps) {
  useEffect(() => {
    if (!open) return;
    clearErrorToasts();
    openPanels += 1;
    document.body.setAttribute('data-panel-open', '');
    // Errors raised while this panel is open are about its form; once it
    // closes they are stale, and they never time out (w5-b6, review of #225).
    const openedAt = useToastStore.getState().seq;
    return () => {
      openPanels = Math.max(0, openPanels - 1);
      if (openPanels === 0) document.body.removeAttribute('data-panel-open');
      useToastStore.getState().clearErrorsSince(openedAt);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handler(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  // Rendered onto <body>: inside a page wrapper such as `space-y-4` the overlay
  // took a 16px bottom margin and stopped short of the window bottom (w5-b6).
  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-30 bg-[rgba(0,8,37,0.35)] backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden
      />

      {/* Panel */}
      <div
        role="dialog"
        aria-modal
        aria-label={title}
        className="hc-panel-in fixed right-0 top-0 bottom-0 z-30 w-full max-w-[440px] bg-white shadow-panel flex flex-col"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-border flex-shrink-0">
          <div>
            <h2 className="text-[15px] font-bold text-ink">{title}</h2>
            {subtitle && <p className="text-xs text-text-soft mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="text-text-soft hover:text-danger hover:bg-danger-bg rounded-md p-1 transition-colors"
            aria-label="Close panel"
          >
            <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">{children}</div>

        {/* Footer */}
        {footer && (
          <div className="flex gap-2.5 px-6 py-[18px] border-t border-border flex-shrink-0">
            {footer}
          </div>
        )}
      </div>
    </>,
    document.body,
  );
}
