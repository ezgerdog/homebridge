'use client';

import { CHECK_IN_ANSWERS, type CheckInAnswer } from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { FormAlert } from '@/components/Field';
import { longDate } from '@/components/listings/format';
import { Choice, Group, TextArea } from '@/components/onboarding/controls';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api-client';

export interface DueCheckIn {
  id: string;
  milestone: string;
  dueOn: string;
  moveInDate: string;
  listingTitle: string;
  otherName: string;
}

/** "How is it going?" on the dashboard (RESEARCH_HOMESHARE D6). One tap, an optional note. */
export function CheckInCard({ checkIn }: { checkIn: DueCheckIn }) {
  const t = useTranslations('checkIn');
  const te = useTranslations('errors');
  const locale = useLocale();
  const [answer, setAnswer] = useState<CheckInAnswer>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState<CheckInAnswer>();
  const titleId = `check-in-${checkIn.id}`;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!answer) return;
    setBusy(true);
    const res = await api(`/check-ins/${checkIn.id}`, {
      method: 'POST',
      body: { answer, ...(note.trim() ? { note: note.trim() } : {}) },
    });
    setBusy(false);
    if (!res.ok) {
      setAlert(messageFor(res.problem.code, te));
      setAttempt((n) => n + 1);
      return;
    }
    setDone(answer);
  }

  if (done) {
    return (
      <section className="card panel check-in" aria-labelledby={titleId} role="status">
        <h2 id={titleId}>{t('title')}</h2>
        <p>{done === 'PROBLEM' ? t('thanksProblem') : t('thanks')}</p>
        {done === 'PROBLEM' && (
          <div>
            <Link href="/reports" className="btn btn-secondary">
              {t('myReports')}
            </Link>
          </div>
        )}
      </section>
    );
  }

  return (
    <form
      method="post"
      noValidate
      className="card panel check-in stack-form"
      aria-labelledby={titleId}
      onSubmit={(e) => void send(e)}
    >
      <h2 id={titleId}>{t('title')}</h2>
      <p className="text-lg">
        {t('lead', {
          milestone: t(`milestone.${checkIn.milestone}` as 'milestone.WEEK_1'),
          name: checkIn.otherName,
        })}
      </p>
      <p className="muted">
        {t('place', {
          listing: checkIn.listingTitle,
          date: longDate(checkIn.moveInDate, locale),
        })}
      </p>
      {alert && <FormAlert key={attempt} message={alert} />}
      <Group id={`answer-${checkIn.id}`} legend={t('title')} className="group-plain" hideLegend>
        {CHECK_IN_ANSWERS.map((a) => (
          <Choice
            key={a}
            name={`answer-${checkIn.id}`}
            value={a}
            checked={answer === a}
            onChange={() => setAnswer(a)}
            title={t(`answer.${a}`)}
          />
        ))}
      </Group>
      {answer && (
        <TextArea
          name={`note-${checkIn.id}`}
          label={answer === 'PROBLEM' ? t('noteLabel') : t('noteOptional')}
          {...(answer === 'PROBLEM' ? { hint: t('noteHint') } : {})}
          optional
          maxLength={1000}
          rows={3}
          value={note}
          onChange={setNote}
        />
      )}
      <div>
        <button type="submit" className="btn btn-primary" disabled={!answer || busy}>
          {busy ? t('sending') : t('send')}
        </button>
      </div>
    </form>
  );
}
