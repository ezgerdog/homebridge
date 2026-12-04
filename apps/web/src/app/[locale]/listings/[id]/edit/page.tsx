import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { ListingWizard } from '@/components/listings/ListingWizard';
import type { OwnerListing } from '@/components/listings/types';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser, getProfileSummary, serverGet } from '@/lib/api-server';
import { isDemo } from '@/lib/demo';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function EditListingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { locale, id } = await params;
  const { step } = await searchParams;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (user.role !== 'HOST' || !UUID.test(id)) notFound();
  const res = await serverGet<OwnerListing>(`/listings/${id}`);
  if (!res.data || !('status' in res.data)) notFound();
  const listing = res.data;
  const requested = Number(step);
  const index =
    Number.isInteger(requested) && requested >= 1 && requested <= 5
      ? requested - 1
      : Math.min(listing.formStep, 4);
  const profile = await getProfileSummary();
  return (
    <ListingWizard
      key={listing.id}
      initial={listing}
      initialIndex={index}
      hostReady={Boolean(profile?.onboardingCompletedAt)}
      demo={isDemo()}
    />
  );
}
