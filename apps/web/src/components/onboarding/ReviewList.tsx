'use client';

import { useTranslations } from 'next-intl';

export interface ReviewRow {
  label: string;
  value: string | undefined;
  /** Wizard step that edits this row. */
  step: number;
}

export function ReviewList({
  intro,
  rows,
  missing,
  onEdit,
}: {
  intro: string;
  rows: ReviewRow[];
  missing: string[];
  onEdit: (step: number) => void;
}) {
  const t = useTranslations('onboarding');
  return (
    <div className="review">
      <p>{intro}</p>
      {missing.length > 0 ? (
        <div className="notice notice-info">
          <div>
            <p className="font-bold">{t('review.missing')}</p>
            <ul className="missing-list">
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <p className="notice notice-info">{t('review.ready')}</p>
      )}
      <dl className="review-list">
        {rows.map((row) => (
          <div key={row.label} className="review-row">
            <dt>{row.label}</dt>
            <dd>{row.value ?? <span className="muted">{t('notAnswered')}</span>}</dd>
            <dd className="review-edit">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onEdit(row.step)}
                aria-label={`${t('change')}: ${row.label}`}
              >
                {t('change')}
              </button>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
