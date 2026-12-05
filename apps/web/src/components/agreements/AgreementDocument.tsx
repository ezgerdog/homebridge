import type { AgreementContent } from '@homebridge/shared';
import { getLocale, getTranslations } from 'next-intl/server';
import { longDate, money } from '@/components/listings/format';

/**
 * The agreement text as both people accepted it. Used on screen and in the print view;
 * everything shown comes from the stored version content plus clause texts pinned by
 * `clausesVersion`.
 */
export async function AgreementDocument({
  content,
  changed = [],
  headingLevel = 2,
}: {
  content: AgreementContent;
  changed?: string[];
  headingLevel?: 2 | 3;
}) {
  const t = await getTranslations('agreement');
  const tl = await getTranslations('listing');
  const to = await getTranslations('onboarding');
  const ta = await getTranslations('applications');
  const lang = await getLocale();
  const H = `h${headingLevel}` as const;
  // Form labels say "(TL)"; in the document the amounts already show the currency.
  const label = (key: string) => t(key as 'f.deposit').replace(/\s*\((TL|TRY)\)$/, '');
  const { terms } = content;
  const mark = (path: string) => (changed.includes(path) ? { 'data-changed': '' } : {});
  const total =
    terms.money.monthlyRent +
    terms.money.otherCharges +
    (terms.money.billsIncluded ? 0 : terms.money.monthlyBills);

  return (
    <div className="agreement-doc">
      <section aria-labelledby="ag-parties">
        <H id="ag-parties">{t('sections.parties')}</H>
        <dl className="info-list">
          <div>
            <dt>{t('f.host')}</dt>
            <dd>{content.parties.host}</dd>
          </div>
          <div>
            <dt>{t('f.student')}</dt>
            <dd>{content.parties.student}</dd>
          </div>
          <div>
            <dt>{t('f.home')}</dt>
            <dd>{[content.home.district, content.home.city].filter(Boolean).join(', ')}</dd>
          </div>
          <div>
            <dt>{t('f.room')}</dt>
            <dd>
              {tl(`roomType.${content.home.roomType}` as 'roomType.SINGLE_ROOM')}
              {content.home.privateBathroom
                ? `, ${tl('f.privateBathroom').toLocaleLowerCase(lang)}`
                : ''}
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="ag-dates">
        <H id="ag-dates">{t('sections.dates')}</H>
        <dl className="info-list">
          <div {...mark('dates.moveIn')}>
            <dt>{t('f.moveIn')}</dt>
            <dd>{longDate(terms.dates.moveIn, lang)}</dd>
          </div>
          <div {...mark('dates.months')}>
            <dt>{t('f.plannedEnd')}</dt>
            <dd>
              {longDate(content.plannedEnd, lang)} (
              {ta('monthsValue', { count: terms.dates.months })})
            </dd>
          </div>
          <div {...mark('dates.trialDays')}>
            <dt>{t('f.trialDays')}</dt>
            <dd>{t('f.trialValue', { days: terms.dates.trialDays })}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="ag-money">
        <H id="ag-money">{t('sections.money')}</H>
        <dl className="info-list">
          <div {...mark('money.monthlyRent')}>
            <dt>{label('f.monthlyRent')}</dt>
            <dd>{money(terms.money.monthlyRent, lang)}</dd>
          </div>
          <div {...mark('money.monthlyBills')} {...mark('money.billsIncluded')}>
            <dt>{label('f.monthlyBills')}</dt>
            <dd>
              {terms.money.billsIncluded
                ? t('f.billsIncluded')
                : money(terms.money.monthlyBills, lang)}
            </dd>
          </div>
          {terms.money.otherCharges > 0 && (
            <div {...mark('money.otherCharges')}>
              <dt>{label('f.otherCharges')}</dt>
              <dd>{money(terms.money.otherCharges, lang)}</dd>
            </div>
          )}
          <div>
            <dt>{t('f.total')}</dt>
            <dd>{money(total, lang)}</dd>
          </div>
          <div {...mark('money.deposit')}>
            <dt>{label('f.deposit')}</dt>
            <dd>{money(terms.money.deposit, lang)}</dd>
          </div>
          <div {...mark('money.paymentDay')}>
            <dt>{t('f.paymentDay')}</dt>
            <dd>{t('f.paymentDayValue', { day: terms.money.paymentDay })}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="ag-help">
        <H id="ag-help">{t('sections.help')}</H>
        <dl className="info-list">
          <div {...mark('help.hoursPerWeek')}>
            <dt>{t('f.hoursPerWeek')}</dt>
            <dd>
              {terms.help.hoursPerWeek === 0
                ? t('f.noHelp')
                : t('f.hoursValue', { hours: terms.help.hoursPerWeek })}
            </dd>
          </div>
          {terms.help.categories.length > 0 && (
            <div {...mark('help.categories')}>
              <dt>{t('f.categories')}</dt>
              <dd>
                {terms.help.categories.map((c) => to(`cat.${c}.t` as 'cat.ERRANDS.t')).join(', ')}
              </dd>
            </div>
          )}
          {terms.help.usualTimes && (
            <div {...mark('help.usualTimes')}>
              <dt>{t('f.usualTimes')}</dt>
              <dd>{terms.help.usualTimes}</dd>
            </div>
          )}
        </dl>
      </section>

      <section aria-labelledby="ag-house">
        <H id="ag-house">{t('sections.house')}</H>
        <dl className="info-list">
          <div {...mark('house.rules')}>
            <dt>{t('f.rules')}</dt>
            <dd>
              {terms.house.rules.map((r) => to(`rule.${r}` as 'rule.QUIET_AFTER_22')).join(', ') ||
                t('f.none')}
            </dd>
          </div>
          <div {...mark('house.smoking')}>
            <dt>{t('f.smoking')}</dt>
            <dd>{tl(`smoking.${terms.house.smoking}`)}</dd>
          </div>
          <div {...mark('house.sharedSpaces')}>
            <dt>{t('f.sharedSpaces')}</dt>
            <dd>
              {terms.house.sharedSpaces.map((s) => t(`spaces.${s}`)).join(', ') || t('f.none')}
            </dd>
          </div>
          {terms.house.guests && (
            <div {...mark('house.guests')}>
              <dt>{t('f.guests')}</dt>
              <dd>{terms.house.guests}</dd>
            </div>
          )}
        </dl>
      </section>

      {terms.notes && (
        <section aria-labelledby="ag-notes" {...mark('notes')}>
          <H id="ag-notes">{t('sections.notes')}</H>
          <p className="agreement-notes">{terms.notes}</p>
        </section>
      )}

      <section aria-labelledby="ag-clauses">
        <H id="ag-clauses">{t('sections.clauses')}</H>
        <ol className="clause-list">
          {content.clauses.map((c) => (
            <li key={c}>
              {t(`clause.${c}` as 'clause.PRIVACY', {
                trial: content.noticeDaysTrial,
                after: content.noticeDaysAfter,
              })}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
