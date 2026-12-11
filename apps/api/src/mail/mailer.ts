import { Injectable, Logger } from '@nestjs/common';
import type { Locale } from '@homebridge/shared';

export type MailTemplate =
  'VERIFY_EMAIL' | 'PASSWORD_RESET' | 'ACCOUNT_ALREADY_EXISTS' | 'SET_PASSWORD';

export interface MailMessage {
  to: string;
  template: MailTemplate;
  locale: Locale;
  /** Values interpolated into the template, e.g. `{ link }`. */
  params: Record<string, string>;
}

export interface RenderedMail {
  subject: string;
  text: string;
}

export const MAILER = Symbol('MAILER');

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

const TEMPLATES: Record<
  MailTemplate,
  Record<Locale, (p: Record<string, string>) => RenderedMail>
> = {
  VERIFY_EMAIL: {
    en: (p) => ({
      subject: 'Confirm your Porchlight email address',
      text: `Welcome to Porchlight.\n\nConfirm your email address within 24 hours:\n${p['link']}\n\nIf you did not create an account, ignore this email.`,
    }),
    tr: (p) => ({
      subject: 'Porchlight e-posta adresini doğrula',
      text: `Porchlight'a hoş geldin.\n\nE-posta adresini 24 saat içinde doğrula:\n${p['link']}\n\nBu hesabı sen oluşturmadıysan bu e-postayı dikkate alma.`,
    }),
  },
  PASSWORD_RESET: {
    en: (p) => ({
      subject: 'Reset your Porchlight password',
      text: `Someone asked to reset the password for this account. The link works once and expires in 30 minutes:\n${p['link']}\n\nIf it was not you, ignore this email. Your password stays the same.`,
    }),
    tr: (p) => ({
      subject: 'Porchlight şifreni sıfırla',
      text: `Bu hesap için şifre sıfırlama istendi. Bağlantı tek kullanımlıktır ve 30 dakika içinde geçerliliğini yitirir:\n${p['link']}\n\nİsteği sen yapmadıysan bu e-postayı dikkate alma. Şifren değişmeyecek.`,
    }),
  },
  SET_PASSWORD: {
    en: (p) => ({
      subject: 'Your Porchlight account is ready',
      text: `Hello ${p['name']},\n\n${p['opener']} opened a Porchlight account for you, as you agreed. Choose your own password with this link. It works once and is valid for 7 days:\n${p['link']}\n\nNobody else knows this password. If you did not agree to this, ignore this email and the account stays unused.`,
    }),
    tr: (p) => ({
      subject: 'Porchlight hesabınız hazır',
      text: `Merhaba ${p['name']},\n\nKonuştuğumuz gibi Porchlight hesabınızı açtık (${p['opener']}). Kendi şifrenizi bu bağlantıyla belirleyin. Bağlantı tek kullanımlıktır ve 7 gün geçerlidir:\n${p['link']}\n\nŞifrenizi sizden başka kimse bilmez. Böyle bir şeye onay vermediyseniz bu e-postayı dikkate almayın; hesap kullanılmadan kalır.`,
    }),
  },
  ACCOUNT_ALREADY_EXISTS: {
    en: (p) => ({
      subject: 'Someone tried to register with your email',
      text: `Someone tried to create a Porchlight account with this email address, but you already have one. You can sign in here:\n${p['link']}\n\nIf you forgot your password, use "Forgot password" on that page.`,
    }),
    tr: (p) => ({
      subject: 'E-posta adresinle kayıt olunmaya çalışıldı',
      text: `Bu e-posta adresiyle yeni bir Porchlight hesabı açılmaya çalışıldı, ancak zaten bir hesabın var. Buradan giriş yapabilirsin:\n${p['link']}\n\nŞifreni unuttuysan o sayfadaki "Şifremi unuttum" seçeneğini kullan.`,
    }),
  },
};

export function renderMail(message: MailMessage): RenderedMail {
  return TEMPLATES[message.template][message.locale](message.params);
}

/**
 * Development transport: logs the rendered email (including the link) instead of sending it.
 * A real transport (SMTP or a provider API) implements the same interface.
 */
@Injectable()
export class LogMailer implements Mailer {
  private readonly logger = new Logger('Mail');

  async send(message: MailMessage): Promise<void> {
    const { subject, text } = renderMail(message);
    this.logger.log(
      { to: message.to, template: message.template, subject, text },
      'Email (log transport)',
    );
  }
}
