/**
 * Outbound SMS / email. Real providers are configured via env. Without a provider:
 *  - development/test: messages go to an in-memory outbox (never logged, never persisted),
 *  - production: sending fails loudly rather than silently dropping OTPs or invitations.
 */
export interface OutboundMessage {
  channel: 'sms' | 'email';
  to: string;
  template: string;
  vars: Record<string, string>;
  subject?: string;
}

export interface Messenger {
  send(msg: OutboundMessage): Promise<void>;
}

export class DevOutbox implements Messenger {
  readonly messages: OutboundMessage[] = [];
  async send(msg: OutboundMessage) {
    this.messages.push(msg);
    if (this.messages.length > 500) this.messages.shift();
  }
  last(to: string, template?: string): OutboundMessage | undefined {
    return [...this.messages].reverse().find((m) => m.to === to && (!template || m.template === template));
  }
}

export class UnconfiguredMessenger implements Messenger {
  async send(msg: OutboundMessage): Promise<void> {
    throw new Error(`No ${msg.channel} provider configured (set ${msg.channel === 'sms' ? 'SMS_PROVIDER' : 'EMAIL_PROVIDER'})`);
  }
}
