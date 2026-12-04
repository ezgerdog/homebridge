'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api-client';

type State = 'pending' | 'success' | 'failed' | 'missing';

export function VerifyEmail() {
  const t = useTranslations('verify');
  const token = useSearchParams().get('token');
  const [state, setState] = useState<State>(token ? 'pending' : 'missing');
  const started = useRef(false);

  useEffect(() => {
    // Tokens are single-use: guard against React strict mode running the effect twice.
    if (!token || started.current) return;
    started.current = true;
    void api('/auth/verify-email', { body: { token } }).then((res) =>
      setState(res.ok ? 'success' : 'failed'),
    );
  }, [token]);

  return (
    <div className="card form-card" role="status" aria-live="polite">
      {state === 'pending' && <h1 className="page-title">{t('title')}</h1>}
      {state === 'success' && (
        <>
          <h1 className="page-title">{t('success')}</h1>
          <p>{t('successBody')}</p>
          <div>
            <Link href="/login" className="btn btn-primary">
              {t('goLogin')}
            </Link>
          </div>
        </>
      )}
      {state === 'failed' && (
        <>
          <h1 className="page-title">{t('failed')}</h1>
          <p>{t('failedBody')}</p>
          <div>
            <Link href="/login" className="btn btn-secondary">
              {t('goLogin')}
            </Link>
          </div>
        </>
      )}
      {state === 'missing' && <h1 className="page-title">{t('missing')}</h1>}
    </div>
  );
}
