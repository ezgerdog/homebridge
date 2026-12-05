'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode, TextareaHTMLAttributes } from 'react';

/** Error paragraph linked to a control through aria-describedby. */
function FieldError({ id, errorKey }: { id: string; errorKey: string | undefined }) {
  const t = useTranslations('fieldErrors');
  if (!errorKey) return null;
  return (
    <p className="error" id={`${id}-error`}>
      {t(errorKey)}
    </p>
  );
}

function describedBy(id: string, hint: unknown, errorKey: unknown): string | undefined {
  return (
    [hint ? `${id}-hint` : '', errorKey ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined
  );
}

export function LabelText({ label, optional }: { label: string; optional?: boolean }) {
  const t = useTranslations('onboarding');
  return (
    <>
      {label}
      {optional && <span className="optional"> ({t('optional')})</span>}
    </>
  );
}

interface TextAreaProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'id' | 'name' | 'onChange' | 'value'
> {
  name: string;
  label: string;
  hint?: string;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
  errorKey?: string | undefined;
}

export function TextArea({
  name,
  label,
  hint,
  optional,
  value,
  onChange,
  errorKey,
  ...rest
}: TextAreaProps) {
  const id = `f-${name}`;
  return (
    <div className="field">
      <label htmlFor={id}>
        <LabelText label={label} {...(optional ? { optional } : {})} />
      </label>
      {hint && (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      <textarea
        {...rest}
        id={id}
        name={name}
        className="input textarea"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={errorKey ? true : undefined}
        aria-describedby={describedBy(id, hint, errorKey)}
      />
      <FieldError id={id} errorKey={errorKey} />
    </div>
  );
}

export function SelectField({
  name,
  label,
  value,
  onChange,
  placeholder,
  options,
  errorKey,
  hint,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Adds an empty first option; leave out when a value is always chosen. */
  placeholder?: string;
  options: { value: string; label: string }[];
  errorKey?: string | undefined;
  hint?: string;
}) {
  const id = `f-${name}`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      <select
        id={id}
        name={name}
        className="select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={errorKey ? true : undefined}
        aria-describedby={describedBy(id, hint, errorKey)}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <FieldError id={id} errorKey={errorKey} />
    </div>
  );
}

/** Fieldset wrapper with legend, hint and a group-level error. */
export function Group({
  id,
  legend,
  hint,
  errorKey,
  children,
  className = 'group',
  hideLegend = false,
}: {
  id: string;
  legend: ReactNode;
  hint?: string;
  errorKey?: string | undefined;
  children: ReactNode;
  className?: string;
  /** Keep the legend for screen readers when the step heading already says the same. */
  hideLegend?: boolean;
}) {
  const gid = `g-${id}`;
  return (
    <fieldset
      className={className}
      id={gid}
      aria-describedby={describedBy(gid, hint, errorKey)}
      aria-invalid={errorKey ? true : undefined}
    >
      <legend className={hideLegend ? 'visually-hidden' : undefined}>{legend}</legend>
      {hint && (
        <p className="hint" id={`${gid}-hint`}>
          {hint}
        </p>
      )}
      <FieldError id={gid} errorKey={errorKey} />
      {children}
    </fieldset>
  );
}

/** A 1–5 scale as a radio group with labelled ends. Selecting the current value again clears it. */
export function Likert({
  name,
  question,
  low,
  high,
  value,
  onChange,
}: {
  name: string;
  question: string;
  low: string;
  high: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  const t = useTranslations('onboarding.likert');
  return (
    <fieldset className="likert">
      <legend>{question}</legend>
      <div className="likert-scale">
        <span className="likert-end" aria-hidden="true">
          {low}
        </span>
        <div className="likert-points">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="likert-point">
              <input
                type="radio"
                name={name}
                value={n}
                checked={value === n}
                onChange={() => onChange(n)}
                aria-label={`${t('point', { value: n })}${n === 1 ? `: ${low}` : n === 5 ? `: ${high}` : ''}`}
              />
              <span aria-hidden="true">{n}</span>
            </label>
          ))}
        </div>
        <span className="likert-end" aria-hidden="true">
          {high}
        </span>
      </div>
    </fieldset>
  );
}

export function Check({
  name,
  checked,
  onChange,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

export function Choice({
  name,
  value,
  checked,
  onChange,
  title,
  desc,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  desc?: string;
}) {
  return (
    <label className="choice">
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} />
      <span className="choice-body">
        <span className="choice-title">{title}</span>
        {desc && <span className="choice-desc">{desc}</span>}
      </span>
    </label>
  );
}
