import { setRequestLocale } from 'next-intl/server';
import { Suspense } from 'react';
import { isDemo } from '@/lib/demo';
import { ForgotPasswordForm } from '@/components/auth/PasswordResetForms';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="shell narrow auth-page">
      <Suspense>
        <ForgotPasswordForm demo={isDemo()} />
      </Suspense>
    </div>
  );
}
