'use client';

import { MEETING_FORMATS, MeetingProposalSchema } from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { Field, FormAlert } from '@/components/Field';
import { meetingTime } from '@/components/listings/format';
import { Choice, Group } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';
import type { Meeting } from './types';

/** `datetime-local` value for a moment, in the browser's own time zone. */
function localInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function MeetingPanel({
  applicationId,
  meeting,
  pastMeetings,
  canInvite,
  canProposeNew,
}: {
  applicationId: string;
  meeting: Meeting | null;
  pastMeetings: Meeting[];
  canInvite: boolean;
  canProposeNew: boolean;
}) {
  const t = useTranslations('meeting');
  const te = useTranslations('errors');
  const ta = useTranslations('applications');
  const locale = useLocale();
  const router = useRouter();
  const [proposing, setProposing] = useState(false);
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setHours(15, 0, 0, 0);
  const [when, setWhen] = useState(localInput(tomorrow));
  const [format, setFormat] = useState<(typeof MEETING_FORMATS)[number]>('IN_PERSON');
  const [where, setWhere] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  const fail = (errs: FieldErrors, message: string) => {
    setErrors(errs);
    setAlert(message);
    setAttempt((n) => n + 1);
  };

  async function propose(e: React.FormEvent) {
    e.preventDefault();
    const date = new Date(when);
    const parsed = MeetingProposalSchema.safeParse({
      startsAt: Number.isNaN(date.getTime()) ? '' : date.toISOString(),
      format,
      ...(where.trim() ? { locationText: where.trim() } : {}),
    });
    if (!parsed.success) return fail(fromZod(parsed.error), te('summary'));
    setBusy(true);
    const res = await api(`/applications/${applicationId}/meetings`, {
      method: 'POST',
      body: parsed.data,
    });
    setBusy(false);
    if (!res.ok) return fail(fromProblem(res.problem), messageFor(res.problem.code, te));
    setProposing(false);
    setErrors({});
    setAlert(undefined);
    router.refresh();
  }

  async function act(path: string, body: object = {}) {
    if (!meeting) return;
    setBusy(true);
    const res = await api(`/meetings/${meeting.id}/${path}`, { method: 'POST', body });
    setBusy(false);
    if (!res.ok) return fail({}, messageFor(res.problem.code, te));
    setAlert(undefined);
    router.refresh();
  }

  const started = meeting ? new Date(meeting.startsAt).getTime() <= Date.now() : false;
  const showForm = proposing || (canInvite && !meeting);

  return (
    <section className="card panel meeting-panel" aria-labelledby="m-title">
      <h2 id="m-title">{t('title')}</h2>
      {alert && <FormAlert key={attempt} message={alert} />}

      {meeting && (
        <div className="meeting-card" data-status={meeting.status}>
          <p className="meeting-when">{meetingTime(meeting.startsAt, locale)}</p>
          <p>
            {t(`formats.${meeting.format}`)}
            {meeting.locationText && ` · ${meeting.locationText}`}
          </p>
          <p className="muted">{t(`status.${meeting.status}`)}</p>

          {meeting.status === 'PROPOSED' && (
            <>
              <p>{meeting.proposedByMe ? t('proposedByMe') : t('proposedByOther')}</p>
              <div className="row-wrap">
                {!meeting.proposedByMe && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => void act('confirm')}
                    >
                      {t('confirm')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() => void act('decline')}
                    >
                      {t('decline')}
                    </button>
                  </>
                )}
                {meeting.proposedByMe && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => void act('cancel')}
                  >
                    {t('cancelMeeting')}
                  </button>
                )}
              </div>
            </>
          )}

          {meeting.status === 'CONFIRMED' && started && (
            <>
              <p className="font-bold">{t('heldQuestion')}</p>
              {meeting.myHeldAnswer === true ? (
                <p className="muted">{t('heldWaiting')}</p>
              ) : (
                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => void act('held', { held: true })}
                  >
                    {t('heldYes')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void act('held', { held: false })}
                  >
                    {t('heldNo')}
                  </button>
                </div>
              )}
            </>
          )}
          {meeting.status === 'CONFIRMED' && !started && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => void act('cancel')}
            >
              {t('cancelMeeting')}
            </button>
          )}
        </div>
      )}

      {!meeting && !canInvite && pastMeetings.length === 0 && <p className="muted">{t('none')}</p>}
      {canInvite && !meeting && <p>{t('inviteLead')}</p>}

      {showForm && (
        <form method="post" noValidate className="stack-form" onSubmit={(e) => void propose(e)}>
          <Field
            name="startsAt"
            type="datetime-local"
            label={t('when')}
            hint={t('whenHint')}
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            errorKey={errors['startsAt']}
            required
          />
          <Group id="format" legend={t('format')} className="group choices-grid">
            {MEETING_FORMATS.map((f) => (
              <Choice
                key={f}
                name="format"
                value={f}
                checked={format === f}
                onChange={() => setFormat(f)}
                title={t(`formats.${f}`)}
              />
            ))}
          </Group>
          {format === 'IN_PERSON' && (
            <Field
              name="locationText"
              label={t('where')}
              hint={t('whereHint')}
              maxLength={300}
              value={where}
              onChange={(e) => setWhere(e.target.value)}
              errorKey={errors['locationText']}
            />
          )}
          <p className="muted">{t('safety')}</p>
          <div className="row-wrap">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t('sending') : t('send')}
            </button>
            {proposing && (
              <button type="button" className="btn btn-ghost" onClick={() => setProposing(false)}>
                {ta('cancel')}
              </button>
            )}
          </div>
        </form>
      )}

      {!showForm && canProposeNew && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setProposing(true)}
        >
          {meeting ? t('proposeNew') : t('propose')}
        </button>
      )}

      {pastMeetings.length > 0 && (
        <details className="past-meetings">
          <summary>{t('past')}</summary>
          <ul>
            {pastMeetings.map((m) => (
              <li key={m.id}>
                {meetingTime(m.startsAt, locale)} · {t(`formats.${m.format}`)} ·{' '}
                {t(`status.${m.status}`)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
