import { setRequestLocale } from 'next-intl/server';
import { ListingWizard } from '@/components/listings/ListingWizard';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser, getProfileSummary } from '@/lib/api-server';
import { isDemo } from '@/lib/demo';

export default async function NewListingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (user.role !== 'HOST') return redirect({ href: '/dashboard', locale });
  const profile = await getProfileSummary();
  return (
    <ListingWizard
      initial={null}
      initialIndex={0}
      hostReady={Boolean(profile?.onboardingCompletedAt)}
      demo={isDemo()}
    />
  );
}
