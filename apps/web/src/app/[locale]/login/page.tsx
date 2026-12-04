import { setRequestLocale } from 'next-intl/server';
import { Suspense } from 'react';
import { LoginForm } from '@/components/auth/LoginForm';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="shell narrow auth-page">
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
