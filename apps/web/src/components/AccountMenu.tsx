'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';

/**
 * Disclosure menu for the signed-in user: a compact button with the person's initial and
 * name that reveals Dashboard, My profile and Sign out. Plain links and a button (not an
 * ARIA menu), closes on Escape, outside click and navigation.
 */
export function AccountMenu({
  name,
  photoUrl,
  matchesHref,
  counts,
  labels,
}: {
  name: string;
  photoUrl: string | null;
  /** Students: their matches (search); hosts: their listings. */
  matchesHref: '/search' | '/listings/mine';
  /** Things waiting for this person: unread messages, new applications, meeting answers. */
  counts: { messages: number; applications: number };
  labels: {
    applications: string;
    messages: string;
    /** "{count} unread", already formatted with the count. */
    pending: string;
    account: string;
    dashboard: string;
    profile: string;
    matches: string;
    settings: string;
    logout: string;
  };
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const initial = name.trim().charAt(0).toLocaleUpperCase() || '?';

  return (
    <div className="account" ref={root}>
      <button
        ref={button}
        type="button"
        className="account-button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="account-avatar" aria-hidden="true">
          {photoUrl ? <img src={photoUrl} alt="" width={32} height={32} /> : initial}
        </span>
        <span className="account-name">
          <span className="visually-hidden">{labels.account}: </span>
          {name}
        </span>
        {counts.messages + counts.applications > 0 && (
          <span className="account-badge">
            {counts.messages + counts.applications}
            <span className="visually-hidden"> {labels.pending}</span>
          </span>
        )}
        <svg
          className="account-chevron"
          viewBox="0 0 12 8"
          width="12"
          height="8"
          aria-hidden="true"
        >
          <path
            d="M1 1.5 6 6.5 11 1.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <div id={panelId} className="account-panel" hidden={!open}>
        <Link href="/dashboard" className="account-item">
          {labels.dashboard}
        </Link>
        <Link href="/onboarding" className="account-item">
          {labels.profile}
        </Link>
        <Link href={matchesHref} className="account-item">
          {labels.matches}
        </Link>
        <Link href="/applications" className="account-item">
          {labels.applications}
          {counts.applications > 0 && <span className="item-count">{counts.applications}</span>}
        </Link>
        <Link href="/messages" className="account-item">
          {labels.messages}
          {counts.messages > 0 && <span className="item-count">{counts.messages}</span>}
        </Link>
        <Link href="/settings" className="account-item">
          {labels.settings}
        </Link>
        <hr />
        <button
          type="button"
          className="account-item"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await api('/auth/logout', { method: 'POST' });
            router.push('/login');
            router.refresh();
          }}
        >
          {labels.logout}
        </button>
      </div>
    </div>
  );
}
