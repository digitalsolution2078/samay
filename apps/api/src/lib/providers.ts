import type { Config } from '../config';
import { DevOutbox, type Messenger, type OutboundMessage, UnconfiguredMessenger } from './messenger';

/** Plain-text bodies for each template (EN + NE). Never log these: OTPs and tokens are inside. */
export function render(msg: OutboundMessage): { subject: string; text: string } {
  const v = msg.vars;
  switch (msg.template) {
    case 'otp':
      return { subject: 'SAMAY code', text: `SAMAY code: ${v.code}. Valid for 10 minutes. Do not share it. / SAMAY कोड: ${v.code} (१० मिनेट)।` };
    case 'verify_email':
      return { subject: 'Verify your SAMAY email', text: `Welcome to SAMAY.\n\nConfirm your email address:\n${v.link}\n\nIf you did not create an account, ignore this email.` };
    case 'reset_password':
      return { subject: 'Reset your SAMAY password', text: `Reset your SAMAY password (link valid for 1 hour):\n${v.link}\n\nIf you did not request this, ignore this email.` };
    case 'invitation':
      return { subject: `You are invited to ${v.org} on SAMAY`, text: `${v.org} invited you to SAMAY — A Hajiri App.\n\nJoin here: ${v.link}\n\n${v.org} ले तपाईंलाई समय एपमा निम्तो दिएको छ।` };
    default:
      return { subject: 'SAMAY', text: Object.values(v).join('\n') };
  }
}

type Fetch = typeof fetch;

/** Resend (https://resend.com) transactional email. */
export class ResendEmail {
  constructor(private apiKey: string, private from: string, private http: Fetch = fetch) {}
  async send(msg: OutboundMessage) {
    const { subject, text } = render(msg);
    const res = await this.http('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: this.from, to: [msg.to], subject: msg.subject ?? subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Email provider error ${res.status}`);
  }
}

/**
 * Sparrow SMS (Nepal). Endpoint/fields follow Sparrow's public v2 API (token, from, to, text);
 * verify against the account's documentation and sender identity before go-live.
 */
export class SparrowSms {
  constructor(private token: string, private from: string, private http: Fetch = fetch) {}
  async send(msg: OutboundMessage) {
    const to = msg.to.replace(/^\+977/, '');
    const body = new URLSearchParams({ token: this.token, from: this.from, to, text: render(msg).text });
    const res = await this.http('https://api.sparrowsms.com/v2/sms/', { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`SMS provider error ${res.status}`);
  }
}

/** Routes by channel to the configured provider; unconfigured channels fail loudly in production. */
export class RoutedMessenger implements Messenger {
  constructor(private email?: { send(m: OutboundMessage): Promise<void> }, private sms?: { send(m: OutboundMessage): Promise<void> }, private fallback: Messenger = new UnconfiguredMessenger()) {}
  async send(msg: OutboundMessage) {
    const p = msg.channel === 'email' ? this.email : this.sms;
    if (p) return p.send(msg);
    return this.fallback.send(msg);
  }
}

export function createMessenger(cfg: Config & { SMS_FROM?: string }): Messenger {
  const email = cfg.EMAIL_PROVIDER === 'resend' && cfg.EMAIL_API_KEY ? new ResendEmail(cfg.EMAIL_API_KEY, cfg.EMAIL_FROM) : undefined;
  const sms = cfg.SMS_PROVIDER === 'sparrow' && cfg.SMS_API_TOKEN ? new SparrowSms(cfg.SMS_API_TOKEN, process.env.SMS_FROM ?? 'SAMAY') : undefined;
  if (cfg.NODE_ENV !== 'production') return new RoutedMessenger(email, sms, new DevOutbox());
  return new RoutedMessenger(email, sms);
}
