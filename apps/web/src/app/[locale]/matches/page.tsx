import { setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/api-server';

/** Kept for old links: students' matches are the search page, hosts manage their listings. */
export default async function MatchesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  return redirect({ href: user.role === 'HOST' ? '/listings/mine' : '/search', locale });
}
