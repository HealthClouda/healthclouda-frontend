'use client';

import { useState, useRef, useEffect } from 'react';
import type { User } from '@/types/auth';
import { timeAgo } from '@/lib/utils';

export interface Notification {
  id: string;
  message: string;
  read: boolean;
  created_at: string;
  /** Where the notice leads, if anywhere: it becomes a button (group 5). */
  onOpen?: () => void;
}

interface DashboardHeaderProps {
  user: User;
  pageTitle?: string;
  /** A detail view's label: the title becomes a breadcrumb, pageTitle › label (w5-b6 group 3c). */
  crumb?: { label: string; onBack: () => void } | null;
  notificationCount?: number;
  notifications?: Notification[];
  onMenuClick: () => void;
  onMarkAllRead?: () => void;
  dutyToggle?: React.ReactNode;
}

export function DashboardHeader({
  user,
  pageTitle,
  crumb,
  notificationCount = 0,
  notifications = [],
  onMenuClick,
  onMarkAllRead,
  dutyToggle,
}: DashboardHeaderProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Escape closes the dropdown and hands focus back to the bell (w5-b6 group 4a).
  // Handled on the bell's own wrapper, so an Escape meant for a panel or dialog
  // elsewhere never reaches it; focus leaving the wrapper closes it (review of #234).
  const bellRef = useRef<HTMLButtonElement>(null);
  function onNotifKeyDown(e: React.KeyboardEvent) {
    if (e.key !== 'Escape' || !notifOpen) return;
    setNotifOpen(false);
    bellRef.current?.focus();
  }
  function onNotifBlur(e: React.FocusEvent) {
    if (!notifRef.current?.contains(e.relatedTarget as Node | null)) setNotifOpen(false);
  }

  return (
    <header className="flex h-16 items-center gap-5 px-4 md:px-7 bg-white border-b border-border flex-shrink-0">
      {/* Left: mobile menu + portal title + org context badge */}
      <button
        onClick={onMenuClick}
        className="md:hidden -ml-3 flex h-11 w-11 items-center justify-center text-text-soft hover:text-ink flex-shrink-0"
        aria-label="Open menu"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      {pageTitle && crumb ? (
        <>
        {/* Below 640px the breadcrumb is hidden; keep the page's h1 for screen readers (group 5). */}
        <h1 className="sr-only sm:hidden">{crumb.label}</h1>
        <nav aria-label="Breadcrumb" className="hidden sm:block min-w-0">
          <ol className="flex items-center gap-2 text-[14.5px] font-bold whitespace-nowrap">
            <li>
              <button type="button" onClick={crumb.onBack} className="text-text-soft hover:text-primary hover:underline">{pageTitle}</button>
            </li>
            <li aria-hidden className="text-text-soft font-normal">›</li>
            {/* The current step is the page's level-1 heading (review of #233). */}
            <li aria-current="page" className="min-w-0 truncate"><h1 className="inline text-ink">{crumb.label}</h1></li>
          </ol>
        </nav>
        </>
      ) : pageTitle && (
        // Visually hidden below 640px, not removed: the patient dashboard is a
        // phone screen and this is its only h1 (group 5).
        <h1 className="text-[14.5px] font-bold text-ink whitespace-nowrap max-sm:sr-only">{pageTitle}</h1>
      )}
      {user.organization_name && (
        <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-full bg-chip text-primary text-xs font-semibold truncate max-w-[220px]">
          {user.organization_name}
        </span>
      )}

      {/* Right: duty toggle + notifications */}
      <div className="flex items-center gap-2 ml-auto">
        {dutyToggle}

        {/* Notification bell */}
        <div ref={notifRef} className="relative" onKeyDown={onNotifKeyDown} onBlur={onNotifBlur}>
          <button
            ref={bellRef}
            onClick={() => setNotifOpen((v) => !v)}
            className="relative w-9 h-9 max-md:h-11 max-md:w-11 flex items-center justify-center text-text-soft hover:bg-page rounded-lg transition-colors"
            aria-label={`${notificationCount} unread notifications`}
          >
            <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8}
                d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
            </svg>
            {notificationCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-0.5 bg-danger text-white text-[9px] font-bold rounded-full border-2 border-white flex items-center justify-center">
                {notificationCount > 9 ? '9+' : notificationCount}
              </span>
            )}
          </button>

          {/* Notification dropdown */}
          {notifOpen && (
            <div className="absolute right-0 top-full mt-2.5 w-[350px] bg-white rounded-card border border-border shadow-[0_8px_40px_rgba(0,8,37,0.13)] z-10 overflow-hidden">
              <div className="flex items-center justify-between px-[18px] pt-3.5 pb-2.5 border-b border-border">
                <span className="text-[13.5px] font-bold text-ink">Notifications</span>
                {onMarkAllRead && notificationCount > 0 && (
                  <button
                    onClick={() => { onMarkAllRead(); setNotifOpen(false); }}
                    className="text-[11.5px] font-semibold text-primary hover:underline"
                  >
                    Mark all read
                  </button>
                )}
              </div>

              <div className="max-h-[340px] overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="text-[12.5px] text-text-soft text-center py-8">You&apos;re all caught up</p>
                ) : (
                  notifications.slice(0, 10).map((n) => {
                    const body = (
                      <>
                        <p className={`text-[12.5px] leading-snug ${!n.read ? 'font-semibold text-ink' : 'text-text-mid'}`}>
                          {n.message}
                        </p>
                        <p className="text-[11px] text-text-soft mt-0.5">{timeAgo(n.created_at)}</p>
                      </>
                    );
                    const rowClass = `block w-full text-left px-[18px] py-3 border-t border-row-hairline first:border-t-0 ${!n.read ? 'bg-chip/40' : ''}`;
                    return n.onOpen ? (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => { n.onOpen!(); setNotifOpen(false); }}
                        className={`${rowClass} hover:bg-page focus-visible:bg-page transition-colors`}
                      >
                        {body}
                      </button>
                    ) : (
                      <div key={n.id} className={rowClass}>{body}</div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
