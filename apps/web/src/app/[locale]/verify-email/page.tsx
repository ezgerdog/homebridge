import { setRequestLocale } from 'next-intl/server';
import { Suspense } from 'react';
import { VerifyEmail } from '@/components/auth/VerifyEmail';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="shell narrow auth-page">
      <Suspense>
        <VerifyEmail />
      </Suspense>
    </div>
  );
}
