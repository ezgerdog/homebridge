import { setRequestLocale } from 'next-intl/server';
import { Suspense } from 'react';
import { isDemo } from '@/lib/demo';
import { RegisterForm } from '@/components/auth/RegisterForm';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="shell narrow auth-page">
      <Suspense>
        <RegisterForm demo={isDemo()} />
      </Suspense>
    </div>
  );
}
