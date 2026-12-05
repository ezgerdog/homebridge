import { setRequestLocale } from 'next-intl/server';
import { HostWizard } from '@/components/onboarding/HostWizard';
import { StudentWizard } from '@/components/onboarding/StudentWizard';
import type { HostProfile, StudentProfile, University } from '@/components/onboarding/types';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

export default async function OnboardingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });

  const profile = (await serverGet<StudentProfile | HostProfile>('/profiles/me')).data;
  if (!profile) return redirect({ href: '/dashboard', locale });

  const total = profile.role === 'STUDENT' ? 6 : 3;
  const requested = Number((await searchParams).step);
  const fromUrl = Number.isInteger(requested) ? requested - 1 : profile.onboardingStep;
  const initialIndex = Math.min(Math.max(fromUrl, 0), total - 1);

  if (profile.role === 'HOST') {
    if (user.actingFor && !user.actingFor.permissions.includes('EDIT'))
      return redirect({ href: '/dashboard', locale });
    return (
      <HostWizard initial={profile} initialIndex={initialIndex} canEditPhoto={!user.actingFor} />
    );
  }
  const universities = (await serverGet<University[]>('/universities')).data ?? [];
  return (
    <StudentWizard initial={profile} universities={universities} initialIndex={initialIndex} />
  );
}
