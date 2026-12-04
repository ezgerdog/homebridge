'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, type InputHTMLAttributes } from 'react';

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'name'> {
  name: string;
  label: string;
  hint?: string;
  /** A key in the `fieldErrors` messages, e.g. PASSWORD_TOO_SHORT. */
  errorKey?: string | undefined;
}

/** Label above, hint before the input, error linked with aria-describedby (design system rules). */
export function Field({ name, label, hint, errorKey, ...input }: FieldProps) {
  const t = useTranslations('fieldErrors');
  const id = `f-${name}`;
  const describedBy = [hint ? `${id}-hint` : '', errorKey ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      <input
        {...input}
        id={id}
        name={name}
        className="input"
        aria-invalid={errorKey ? true : undefined}
        aria-describedby={describedBy || undefined}
      />
      {errorKey && (
        <p className="error" id={`${id}-error`}>
          {t(errorKey)}
        </p>
      )}
    </div>
  );
}

/** Announces form-level errors and moves focus to them so keyboard and screen-reader users notice. */
export function FormAlert({
  message,
  id = 'form-alert',
}: {
  message: string | undefined;
  id?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Focus after commit; callers clear the message before each submit so repeats refocus.
  useEffect(() => {
    if (message) ref.current?.focus();
  }, [message]);
  if (!message) return null;
  return (
    <div ref={ref} className="notice notice-danger" role="alert" id={id} tabIndex={-1}>
      <span aria-hidden="true">!</span>
      <p>{message}</p>
    </div>
  );
}
