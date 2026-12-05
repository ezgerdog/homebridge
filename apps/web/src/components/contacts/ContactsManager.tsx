'use client';

import {
  CONTACT_PERMISSIONS,
  CONTACT_RELATIONSHIPS,
  ContactInviteSchema,
} from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { Field, FormAlert } from '@/components/Field';
import { longDate } from '@/components/listings/format';
import { Check, Group, SelectField } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';

export interface ContactView {
  id: string;
  name: string;
  relationship: string;
  permissions: ('EDIT' | 'MESSAGE')[];
  status: 'INVITED' | 'ACTIVE' | 'REVOKED';
  invitedAt: string;
  acceptedAt: string | null;
  inviteExpiresAt: string | null;
}

type Permission = (typeof CONTACT_PERMISSIONS)[number];

/** Invite form + one row per contact (permissions, new link, remove). */
export function ContactsManager({ contacts, max }: { contacts: ContactView[]; max: number }) {
  const t = useTranslations('contacts');
  const tc = useTranslations('contact');
  const te = useTranslations('errors');
  const locale = useLocale();
  const router = useRouter();
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('CHILD');
  const [permissions, setPermissions] = useState<Permission[]>(['EDIT', 'MESSAGE']);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ name: string; url: string; expiresAt: string }>();
  const [copied, setCopied] = useState(false);

  const toggle = (list: Permission[], p: Permission, on: boolean) =>
    on ? [...new Set([...list, p])] : list.filter((x) => x !== p);
  const fail = (errs: FieldErrors, message: string) => {
    setErrors(errs);
    setAlert(message);
    setAttempt((n) => n + 1);
  };
  const showLink = (who: string, token: string, expiresAt: string) => {
    setCopied(false);
    setLink({ name: who, url: `${window.location.origin}/${locale}/invite/${token}`, expiresAt });
  };

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const parsed = ContactInviteSchema.safeParse({ contactName: name, relationship, permissions });
    if (!parsed.success) return fail(fromZod(parsed.error), te('summary'));
    setBusy(true);
    const res = await api<{ token: string; expiresAt: string }>('/contacts', {
      method: 'POST',
      body: parsed.data,
    });
    setBusy(false);
    if (!res.ok) return fail(fromProblem(res.problem), messageFor(res.problem.code, te));
    setErrors({});
    setAlert(undefined);
    showLink(parsed.data.contactName, res.data.token, res.data.expiresAt);
    setName('');
    router.refresh();
  }

  return (
    <>
      {link && (
        <section className="card panel invite-link" aria-labelledby="link-title" role="status">
          <h2 id="link-title">{t('linkTitle')}</h2>
          <p>
            {t('linkBody', {
              name: link.name,
              date: longDate(link.expiresAt.slice(0, 10), locale),
            })}
          </p>
          <code>{link.url}</code>
          <div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                void navigator.clipboard?.writeText(link.url).then(() => setCopied(true));
              }}
            >
              {copied ? t('copied') : t('copy')}
            </button>
          </div>
        </section>
      )}

      <section className="card panel" aria-labelledby="contacts-list">
        <h2 id="contacts-list">{t('title')}</h2>
        {contacts.length === 0 && <p className="muted">{t('empty')}</p>}
        {contacts.map((c) => (
          <ContactRow
            key={c.id}
            contact={c}
            onLink={(token, expiresAt) => showLink(c.name, token, expiresAt)}
          />
        ))}
      </section>

      {contacts.length < max ? (
        <form
          method="post"
          noValidate
          className="card panel stack-form"
          aria-labelledby="invite-title"
          onSubmit={(e) => void invite(e)}
        >
          <h2 id="invite-title">{t('invite')}</h2>
          {alert && <FormAlert key={attempt} message={alert} />}
          <Field
            name="contactName"
            label={t('name')}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            errorKey={errors['contactName']}
            required
          />
          <SelectField
            name="relationship"
            label={t('relationship')}
            value={relationship}
            onChange={setRelationship}
            options={CONTACT_RELATIONSHIPS.map((r) => ({
              value: r,
              label: tc(`relationship.${r}`),
            }))}
          />
          <Group id="permissions" legend={t('permissions')} hint={t('viewAlways')}>
            {CONTACT_PERMISSIONS.map((p) => (
              <Check
                key={p}
                name="permissions"
                checked={permissions.includes(p)}
                onChange={(on) => setPermissions(toggle(permissions, p, on))}
              >
                {tc(`permission.${p}`)}
              </Check>
            ))}
          </Group>
          <p className="host-only-note">{tc('never')}</p>
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t('sending') : t('send')}
            </button>
          </div>
        </form>
      ) : (
        <p className="muted">{t('limit', { max })}</p>
      )}
    </>
  );
}

function ContactRow({
  contact,
  onLink,
}: {
  contact: ContactView;
  onLink: (token: string, expiresAt: string) => void;
}) {
  const t = useTranslations('contacts');
  const tc = useTranslations('contact');
  const te = useTranslations('errors');
  const locale = useLocale();
  const router = useRouter();
  const [permissions, setPermissions] = useState<Permission[]>(contact.permissions);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const changed = [...permissions].sort().join() !== [...contact.permissions].sort().join();

  async function call(path: string, method: 'POST' | 'PATCH', body: object, ok?: string) {
    setBusy(true);
    const res = await api<{ token?: string; expiresAt?: string }>(
      `/contacts/${contact.id}${path}`,
      { method, body },
    );
    setBusy(false);
    if (!res.ok) return setMessage(messageFor(res.problem.code, te));
    if (res.data?.token && res.data.expiresAt) onLink(res.data.token, res.data.expiresAt);
    setMessage(ok);
    router.refresh();
  }

  return (
    <div className="contact-item">
      <div className="mine-item-head">
        <h3>
          {contact.name}{' '}
          <span className="muted">
            · {tc(`relationship.${contact.relationship}` as 'relationship.CHILD')}
          </span>
        </h3>
        <span
          className="badge"
          data-status={contact.status === 'ACTIVE' ? 'PUBLISHED' : 'PENDING_REVIEW'}
        >
          {tc(`status.${contact.status}`)}
        </span>
      </div>
      <p className="muted">
        {contact.status === 'ACTIVE' && contact.acceptedAt
          ? t('since', { date: longDate(contact.acceptedAt.slice(0, 10), locale) })
          : contact.inviteExpiresAt
            ? t('expires', { date: longDate(contact.inviteExpiresAt.slice(0, 10), locale) })
            : null}
      </p>
      <fieldset className="editor-section">
        <legend className="visually-hidden">{t('permissions')}</legend>
        {CONTACT_PERMISSIONS.map((p) => (
          <Check
            key={p}
            name={`perm-${contact.id}-${p}`}
            checked={permissions.includes(p)}
            onChange={(on) =>
              setPermissions(
                on ? [...new Set([...permissions, p])] : permissions.filter((x) => x !== p),
              )
            }
          >
            {tc(`permission.${p}`)}
          </Check>
        ))}
      </fieldset>
      {message && (
        <p role="status" className="muted">
          {message}
        </p>
      )}
      <div className="row-wrap">
        {changed && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => void call('', 'PATCH', { permissions }, t('saved'))}
          >
            {t('save')}
          </button>
        )}
        {contact.status === 'INVITED' && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={() => void call('/renew', 'POST', {})}
          >
            {t('renew')}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => {
            if (window.confirm(t('revokeConfirm', { name: contact.name })))
              void call('/revoke', 'POST', {});
          }}
        >
          {t('revoke')}
        </button>
      </div>
    </div>
  );
}
