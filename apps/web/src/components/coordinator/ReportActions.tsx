'use client';

import {
  REPORT_SEVERITIES,
  RESOLUTION_CODES,
  ReportNoteSchema,
  ReportTransitionSchema,
  type ReportSeverity,
} from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { FormAlert } from '@/components/Field';
import { Check, Choice, Group, SelectField, TextArea } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';

type Step = 'UNDER_REVIEW' | 'INFO_REQUESTED' | 'ACTION_TAKEN' | 'RESOLVED' | 'CLOSED';

interface Props {
  reportId: string;
  status: string;
  severity: ReportSeverity;
  assignedToMe: boolean;
  allowed: string[];
}

/** Take, prioritise, move through the state machine and add notes (STATE_MACHINES §7). */
export function ReportActions({ reportId, status, severity, assignedToMe, allowed }: Props) {
  const t = useTranslations('coordinator');
  const tr = useTranslations('coordinator.report');
  const te = useTranslations('errors');
  const trep = useTranslations('reports');
  const router = useRouter();
  const closed = status === 'CLOSED';
  const steps = allowed.filter((s): s is Step => s !== 'ASSIGNED');

  const [busy, setBusy] = useState<string>();
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState<string>();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [level, setLevel] = useState<ReportSeverity>(severity);
  const [picked, setPicked] = useState<Step>();
  // The allowed steps change after each save (props refresh); fall back to the first one.
  const step = picked && steps.includes(picked) ? picked : steps[0];
  const [stepNote, setStepNote] = useState('');
  const [resolution, setResolution] = useState('');
  const [note, setNote] = useState('');
  const [share, setShare] = useState(false);

  const fail = (message: string, errs: FieldErrors = {}) => {
    setErrors(errs);
    setAlert(message);
    setSaved(undefined);
    setAttempt((n) => n + 1);
  };
  async function call(key: string, path: string, method: 'POST' | 'PATCH', body?: object) {
    setBusy(key);
    const res = await api(`/coordinator/reports/${reportId}${path}`, {
      method,
      ...(body ? { body } : {}),
    });
    setBusy(undefined);
    if (!res.ok) {
      fail(messageFor(res.problem.code, te), fromProblem(res.problem));
      return false;
    }
    setErrors({});
    setAlert(undefined);
    setSaved(tr('saved'));
    router.refresh();
    return true;
  }

  async function move(e: React.FormEvent) {
    e.preventDefault();
    if (!step) return;
    const parsed = ReportTransitionSchema.safeParse({
      to: step,
      ...(stepNote.trim() ? { note: stepNote.trim() } : {}),
      ...(step === 'RESOLVED' && resolution ? { resolutionCode: resolution } : {}),
    });
    if (!parsed.success) return fail(te('summary'), fromZod(parsed.error));
    if (await call('move', '/transition', 'POST', parsed.data)) {
      setPicked(undefined);
      setStepNote('');
      setResolution('');
    }
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    const parsed = ReportNoteSchema.safeParse({ body: note, visibleToReporter: share });
    if (!parsed.success) return fail(te('summary'), { noteBody: 'required' });
    if (await call('note', '/notes', 'POST', parsed.data)) {
      setNote('');
      setShare(false);
    }
  }

  const stepLabel = (s: Step) =>
    status === 'RESOLVED' && s === 'UNDER_REVIEW' ? t('reopen') : t(`transition.${s}`);

  return (
    <div className="report-actions">
      {alert && <FormAlert key={attempt} message={alert} />}
      {saved && (
        <p className="notice notice-info" role="status">
          {saved}
        </p>
      )}

      {!closed && !assignedToMe && (
        <section className="card panel" aria-labelledby="take-title">
          <h2 id="take-title">{tr('next')}</h2>
          <p>{tr('notYours')}</p>
          <div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy !== undefined}
              onClick={() => void call('take', '/assign', 'POST')}
            >
              {busy === 'take'
                ? tr('taking')
                : status === 'SUBMITTED'
                  ? tr('take')
                  : tr('takeOver')}
            </button>
          </div>
        </section>
      )}

      {assignedToMe && steps.length > 0 && (
        <form
          method="post"
          noValidate
          className="card panel stack-form"
          aria-labelledby="step-title"
          onSubmit={(e) => void move(e)}
        >
          <h2 id="step-title">{tr('next')}</h2>
          <Group id="step" legend={tr('next')} className="group-plain" hideLegend>
            {steps.map((s) => (
              <Choice
                key={s}
                name="step"
                value={s}
                checked={step === s}
                onChange={() => setPicked(s)}
                title={stepLabel(s)}
              />
            ))}
          </Group>
          {step === 'RESOLVED' && (
            <SelectField
              name="resolutionCode"
              label={tr('resolution')}
              value={resolution}
              onChange={setResolution}
              placeholder=""
              options={RESOLUTION_CODES.map((c) => ({
                value: c,
                label: trep(`resolution.${c}`),
              }))}
              errorKey={errors['resolutionCode']}
            />
          )}
          {step && (
            <TextArea
              name="stepNote"
              label={tr(`noteFor.${step}`)}
              maxLength={2000}
              rows={3}
              value={stepNote}
              onChange={setStepNote}
              errorKey={errors['note']}
            />
          )}
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy !== undefined}>
              {busy === 'move' ? tr('saving') : tr('apply')}
            </button>
          </div>
        </form>
      )}

      {!closed && (
        <section className="card panel stack-form" aria-labelledby="severity-title">
          <h2 id="severity-title">{tr('severity')}</h2>
          <SelectField
            name="severity"
            label={tr('severityLabel')}
            value={level}
            onChange={(v) => setLevel(v as ReportSeverity)}
            options={REPORT_SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`) }))}
          />
          <div>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy !== undefined || level === severity}
              onClick={() => void call('severity', '', 'PATCH', { severity: level })}
            >
              {tr('saveSeverity')}
            </button>
          </div>
        </section>
      )}

      {!closed && (
        <form
          method="post"
          noValidate
          className="card panel stack-form"
          aria-labelledby="note-title"
          onSubmit={(e) => void addNote(e)}
        >
          <h2 id="note-title">{tr('addNote')}</h2>
          <TextArea
            name="noteBody"
            label={tr('noteBody')}
            maxLength={2000}
            rows={3}
            value={note}
            onChange={setNote}
            errorKey={errors['noteBody']}
          />
          <Check name="share" checked={share} onChange={setShare}>
            {tr('share')}
          </Check>
          <div>
            <button type="submit" className="btn btn-secondary" disabled={busy !== undefined}>
              {busy === 'note' ? tr('saving') : tr('addNote')}
            </button>
          </div>
        </form>
      )}
      {closed && <p className="muted">{tr('noMoves')}</p>}
    </div>
  );
}
