'use client';

import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { useState } from 'react';

export function LogoutButton({ label }: { label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api('/auth/logout', { method: 'POST' });
        router.push('/login');
        router.refresh();
      }}
    >
      {label}
    </button>
  );
}
