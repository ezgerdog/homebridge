'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { usePathname, useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';
import type { z } from 'zod';

/** Maps API/Zod paths onto the control that should show the error. */
const PATH_ALIASES: Record<string, string> = {
  budget: 'budgetMax',
  'budget.max': 'budgetMax',
  dates: 'moveIn',
  'dates.moveIn': 'moveIn',
  'dates.desiredMonths': 'desiredMonths',
  assistance: 'hours',
  'assistance.maxWeeklyHours': 'hours',
  'assistance.categories': 'categories',
};

function alias(errors: FieldErrors): FieldErrors {
  const out: FieldErrors = {};
  for (const [path, key] of Object.entries(errors)) out[PATH_ALIASES[path] ?? path] ??= key;
  return out;
}

export function useWizard<Profile>(opts: {
  total: number;
  initialIndex: number;
  endpoint: '/profiles/me/student' | '/profiles/me/host';
  schema: z.ZodType;
  onSaved: (profile: Profile) => void;
}) {
  const te = useTranslations('errors');
  const router = useRouter();
  const pathname = usePathname();
  const [index, setIndex] = useState(opts.initialIndex);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  const go = (next: number) => {
    setErrors({});
    setAlert(undefined);
    setIndex(next);
    router.replace({ pathname, query: { step: String(next + 1) } }, { scroll: false });
  };

  const fail = (fieldErrors: FieldErrors, message?: string) => {
    setAttempt((n) => n + 1);
    setErrors(fieldErrors);
    setAlert(message ?? te('summary'));
  };

  /** Validates with the shared schema, saves, and returns the updated profile. */
  const save = async (patch: Record<string, unknown>): Promise<Profile | undefined> => {
    const parsed = opts.schema.safeParse(patch);
    if (!parsed.success) {
      fail(alias(fromZod(parsed.error)));
      return undefined;
    }
    setBusy(true);
    const res = await api<Profile>(opts.endpoint, { method: 'PATCH', body: parsed.data });
    setBusy(false);
    if (!res.ok) {
      fail(alias(fromProblem(res.problem)), messageFor(res.problem.code, te));
      return undefined;
    }
    opts.onSaved(res.data);
    return res.data;
  };

  const complete = async (): Promise<boolean> => {
    setBusy(true);
    const res = await api('/profiles/me/complete-onboarding', { method: 'POST', body: {} });
    if (!res.ok) {
      setBusy(false);
      fail(
        alias(fromProblem(res.problem)),
        res.problem.code === 'PROFILE_INCOMPLETE'
          ? te('PROFILE_INCOMPLETE')
          : messageFor(res.problem.code, te),
      );
      return false;
    }
    router.push({ pathname: '/dashboard', query: { welcome: '1' } });
    router.refresh();
    return true;
  };

  const later = () => {
    router.push('/dashboard');
    router.refresh();
  };

  return { index, go, errors, alert, attempt, busy, save, complete, later, fail, setErrors };
}
