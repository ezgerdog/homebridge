'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { FormAlert } from '@/components/Field';

export interface WizardShellProps {
  steps: string[];
  index: number;
  busy: boolean;
  alert: string | undefined;
  /** Remounts the alert so a repeated message is announced again. */
  attempt: number;
  isLast: boolean;
  onBack: () => void;
  onSubmit: (mode: 'next' | 'later') => void;
  children: ReactNode;
  /** Overrides the last-step and "later" button texts (e.g. the listing form). */
  labels?: { finish: string; finishing: string; later: string };
  /** Content above the step heading, e.g. a page-level title. */
  eyebrow?: string;
}

/**
 * Frame shared by both wizards: progress, one heading per step that receives focus when the
 * step changes, and the Back / Save and continue / Save and finish later actions.
 */
export function WizardShell({
  steps,
  index,
  busy,
  alert,
  attempt,
  isLast,
  onBack,
  onSubmit,
  children,
  labels,
  eyebrow,
}: WizardShellProps) {
  const t = useTranslations('onboarding');
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  useEffect(() => {
    // Keep focus where it is on first load; move it to the new step afterwards.
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
    window.scrollTo({ top: 0 });
  }, [index]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    onSubmit(submitter?.value === 'later' ? 'later' : 'next');
  };

  return (
    <div className="shell narrow wizard">
      <form
        method="post"
        className="card form-card"
        onSubmit={submit}
        noValidate
        aria-labelledby="step-title"
      >
        {eyebrow && <p className="wizard-eyebrow muted">{eyebrow}</p>}
        <div className="stepper">
          <p className="step-label">
            <span className="muted">
              {t('stepOf', { current: index + 1, total: steps.length })}
            </span>
          </p>
          <div className="stepper-track" aria-hidden="true">
            {steps.map((s, i) => (
              <span key={s} data-state={i < index ? 'done' : i === index ? 'current' : undefined} />
            ))}
          </div>
        </div>
        <h1 className="page-title" id="step-title" tabIndex={-1} ref={heading}>
          {steps[index]}
        </h1>
        <FormAlert key={attempt} message={alert} />
        {children}
        <div className="wizard-actions">
          <button type="submit" value="next" className="btn btn-primary" disabled={busy}>
            {busy
              ? isLast
                ? (labels?.finishing ?? t('finishing'))
                : t('saving')
              : isLast
                ? (labels?.finish ?? t('finish'))
                : t('continue')}
          </button>
          {index > 0 && (
            <button type="button" className="btn btn-secondary" onClick={onBack} disabled={busy}>
              {t('back')}
            </button>
          )}
          {!isLast && (
            <button type="submit" value="later" className="btn btn-ghost" disabled={busy}>
              {labels?.later ?? t('later')}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
