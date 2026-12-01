import { createHmac } from 'node:crypto';
import type { Config } from '../config';

/**
 * Payment gateway adapters. A payment is marked completed ONLY after the server verifies it
 * with the gateway's own lookup/status API — never from client-supplied redirect parameters alone.
 *
 * Endpoint shapes follow the gateways' public merchant documentation (Khalti ePayment v2,
 * eSewa ePay v2). They MUST be re-verified against current official docs and tested in each
 * gateway's sandbox with real merchant credentials before go-live (see docs/PAYMENTS.md).
 */
export interface InitiateInput {
  paymentId: string;
  amountPaisa: number;
  orderName: string;
  returnUrl: string;
  failureUrl: string;
  websiteUrl: string;
  customer?: { name?: string; email?: string; phone?: string };
}

export interface InitiateResult {
  providerRef: string;
  /** Redirect the browser/app here (Khalti). */
  redirectUrl?: string;
  /** Or auto-submit this form (eSewa). */
  form?: { action: string; fields: Record<string, string> };
}

export interface VerifyResult {
  status: 'completed' | 'pending' | 'failed';
  providerRef: string;
  amountPaisa?: number;
  raw: unknown;
}

export interface PaymentProvider {
  readonly name: 'khalti' | 'esewa' | 'fonepay';
  configured(): boolean;
  initiate(input: InitiateInput): Promise<InitiateResult>;
  verify(payment: { id: string; amountPaisa: number; providerRef: string | null }): Promise<VerifyResult>;
}

export type PaymentProviders = Partial<Record<'khalti' | 'esewa' | 'fonepay', PaymentProvider>>;

type Fetch = typeof fetch;

export class KhaltiProvider implements PaymentProvider {
  readonly name = 'khalti' as const;
  constructor(private cfg: { secretKey?: string; baseUrl: string }, private http: Fetch = fetch) {}
  configured() {
    return !!this.cfg.secretKey;
  }
  private async post(path: string, body: unknown) {
    const res = await this.http(`${this.cfg.baseUrl}${path}`, {
      method: 'POST',
      headers: { Authorization: `Key ${this.cfg.secretKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(`Khalti ${path} failed (${res.status})`);
    return json;
  }
  async initiate(i: InitiateInput): Promise<InitiateResult> {
    const r = await this.post('/epayment/initiate/', {
      return_url: i.returnUrl,
      website_url: i.websiteUrl,
      amount: i.amountPaisa,
      purchase_order_id: i.paymentId,
      purchase_order_name: i.orderName,
      customer_info: i.customer,
    });
    return { providerRef: String(r.pidx), redirectUrl: String(r.payment_url) };
  }
  async verify(p: { id: string; amountPaisa: number; providerRef: string | null }): Promise<VerifyResult> {
    if (!p.providerRef) return { status: 'failed', providerRef: '', raw: null };
    const r = await this.post('/epayment/lookup/', { pidx: p.providerRef });
    const amount = Number(r.total_amount);
    const status = r.status === 'Completed' && amount === p.amountPaisa ? 'completed' : r.status === 'Pending' || r.status === 'Initiated' ? 'pending' : 'failed';
    return { status, providerRef: p.providerRef, amountPaisa: amount, raw: r };
  }
}

export class EsewaProvider implements PaymentProvider {
  readonly name = 'esewa' as const;
  constructor(private cfg: { productCode?: string; secretKey?: string; baseUrl: string; statusBaseUrl?: string }, private http: Fetch = fetch) {}
  configured() {
    return !!this.cfg.productCode && !!this.cfg.secretKey;
  }
  sign(fields: Record<string, string>, names: string[]): string {
    const msg = names.map((n) => `${n}=${fields[n]}`).join(',');
    return createHmac('sha256', this.cfg.secretKey!).update(msg).digest('base64');
  }
  async initiate(i: InitiateInput): Promise<InitiateResult> {
    const total = (i.amountPaisa / 100).toFixed(2);
    const fields: Record<string, string> = {
      amount: total,
      tax_amount: '0',
      total_amount: total,
      transaction_uuid: i.paymentId,
      product_code: this.cfg.productCode!,
      product_service_charge: '0',
      product_delivery_charge: '0',
      success_url: i.returnUrl,
      failure_url: i.failureUrl,
      signed_field_names: 'total_amount,transaction_uuid,product_code',
    };
    fields.signature = this.sign(fields, ['total_amount', 'transaction_uuid', 'product_code']);
    return { providerRef: i.paymentId, form: { action: `${this.cfg.baseUrl}/api/epay/main/v2/form`, fields } };
  }
  async verify(p: { id: string; amountPaisa: number; providerRef: string | null }): Promise<VerifyResult> {
    const total = (p.amountPaisa / 100).toFixed(2);
    const base = this.cfg.statusBaseUrl ?? this.cfg.baseUrl;
    const url = `${base}/api/epay/transaction/status/?product_code=${encodeURIComponent(this.cfg.productCode!)}&total_amount=${total}&transaction_uuid=${encodeURIComponent(p.id)}`;
    const res = await this.http(url, { signal: AbortSignal.timeout(15_000) });
    const r = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const status = r.status === 'COMPLETE' ? 'completed' : r.status === 'PENDING' || r.status === 'AMBIGUOUS' ? 'pending' : 'failed';
    return { status, providerRef: String(r.ref_id ?? p.id), raw: r };
  }
}

/** Fonepay requires a merchant agreement and bank-issued credentials; adapter intentionally not implemented until then. */
export class FonepayProvider implements PaymentProvider {
  readonly name = 'fonepay' as const;
  configured() {
    return false;
  }
  async initiate(): Promise<InitiateResult> {
    throw new Error('Fonepay is not configured');
  }
  async verify(): Promise<VerifyResult> {
    throw new Error('Fonepay is not configured');
  }
}

export function createPaymentProviders(cfg: Config): PaymentProviders {
  return {
    khalti: new KhaltiProvider({ secretKey: cfg.KHALTI_SECRET_KEY, baseUrl: cfg.KHALTI_BASE_URL }),
    esewa: new EsewaProvider({ productCode: cfg.ESEWA_PRODUCT_CODE, secretKey: cfg.ESEWA_SECRET_KEY, baseUrl: cfg.ESEWA_BASE_URL }),
    fonepay: new FonepayProvider(),
  };
}
