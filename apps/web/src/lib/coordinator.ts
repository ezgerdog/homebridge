import 'server-only';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser, isCoordinator } from './api-server';

/** Coordinator pages: everyone else goes to sign-in or their dashboard. */
export async function requireCoordinator(locale: string) {
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (!isCoordinator(user)) return redirect({ href: '/dashboard', locale });
  return user;
}

export interface Overview {
  openReports: { URGENT: number; HIGH: number; NORMAL: number };
  unassignedReports: number;
  myReports: number;
  checkIns: { problems: number; overdue: number; upcoming: number };
  activeStays: number;
  assistedHosts: number;
}
