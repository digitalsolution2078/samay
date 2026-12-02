'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ApiError } from '@/lib/api';
import { hasKey } from '@/i18n';
import { useT } from '@/lib/prefs';

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(' ');
}

// ------------------------------------------------------------------ brand
export function Logo({ compact = false }: { compact?: boolean }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-2 font-bold text-fg">
      <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="var(--s-primary)" />
        <circle cx="32" cy="32" r="19" fill="none" stroke="#fff" strokeWidth="5" />
        <path d="M32 20v13l9 6" fill="none" stroke="var(--s-accent-400)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {!compact && (
        <span className="leading-tight">
          <span className="block text-lg tracking-wide">{t('brand.name')}</span>
        </span>
      )}
    </span>
  );
}

// ------------------------------------------------------------------ buttons
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
export function Button({ variant = 'primary', size, loading, className, children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm'; loading?: boolean }) {
  return (
    <button {...rest} disabled={disabled || loading} aria-busy={loading || undefined} className={cx('btn', `btn-${variant}`, size === 'sm' && 'btn-sm', className)}>
      {loading && <Spinner small />}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = 'primary', size, className, children, ...rest }: { href: string; variant?: Variant; size?: 'sm'; className?: string; children: ReactNode; target?: string; rel?: string; download?: boolean | string }) {
  const external = /^https?:|^\/api\//.test(href);
  const cls = cx('btn', `btn-${variant}`, size === 'sm' && 'btn-sm', className);
  return external ? (
    <a href={href} className={cls} {...rest}>
      {children}
    </a>
  ) : (
    <Link href={href} className={cls} {...rest}>
      {children}
    </Link>
  );
}

export function Spinner({ small = false, label }: { small?: boolean; label?: string }) {
  return (
    <span role={label ? 'status' : undefined} className="inline-flex items-center gap-2">
      <svg className="animate-spin" width={small ? 16 : 22} height={small ? 16 : 22} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label && <span className="text-muted">{label}</span>}
    </span>
  );
}

export function Loading() {
  const t = useT();
  return (
    <div className="flex justify-center py-10">
      <Spinner label={t('common.loading')} />
    </div>
  );
}

// ------------------------------------------------------------------ form fields
interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  children: (id: string, describedBy: string | undefined) => ReactNode;
  className?: string;
}
export function Field({ label, hint, error, optional, children, className }: FieldProps) {
  const id = useId();
  const t = useT();
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
        {optional && <span className="ml-1 font-normal text-muted">({t('c.optional')})</span>}
      </label>
      {children(id, describedBy)}
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, hint, error, optional, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode; error?: string | null; optional?: boolean }) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} className={className}>
      {(id, d) => <input id={id} aria-describedby={d} aria-invalid={error ? true : undefined} className="input" {...rest} />}
    </Field>
  );
}

export function SelectField({ label, hint, error, optional, className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { label: ReactNode; hint?: ReactNode; error?: string | null; optional?: boolean }) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} className={className}>
      {(id, d) => (
        <select id={id} aria-describedby={d} aria-invalid={error ? true : undefined} className="input" {...rest}>
          {children}
        </select>
      )}
    </Field>
  );
}

export function TextAreaField({ label, hint, error, optional, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: ReactNode; hint?: ReactNode; error?: string | null; optional?: boolean }) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} className={className}>
      {(id, d) => <textarea id={id} aria-describedby={d} aria-invalid={error ? true : undefined} className="input" {...rest} />}
    </Field>
  );
}

export function Checkbox({ label, hint, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className={cx('flex min-h-[44px] items-start gap-3 py-1', className)}>
      <input id={id} type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[var(--s-primary)]" {...rest} />
      <label htmlFor={id} className="cursor-pointer">
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </label>
    </div>
  );
}

/** Segmented choice (radio group) with large touch targets. */
export function Segmented<T extends string>({ label, value, onChange, options, name }: { label: string; value: T; onChange: (v: T) => void; options: Array<{ value: T; label: ReactNode }>; name?: string }) {
  const gid = useId();
  return (
    <fieldset>
      <legend className="field-label">{label}</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup">
        {options.map((o) => (
          <label
            key={o.value}
            className={cx(
              'flex min-h-[48px] cursor-pointer items-center rounded-md border px-4 font-medium',
              value === o.value ? 'border-primary bg-brand-50 text-brand-700' : 'border-line bg-surface',
            )}
          >
            <input type="radio" className="sr-only" name={name ?? gid} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ------------------------------------------------------------------ layout bits
export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight sm:text-[1.7rem]">{title}</h1>
        {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, bodyClass }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      <div className={cx('p-4 sm:p-5', bodyClass)}>{children}</div>
    </section>
  );
}

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand';
const toneCls: Record<Tone, string> = {
  neutral: 'bg-surface-alt text-fg',
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  danger: 'bg-danger-bg text-danger',
  info: 'bg-info-bg text-info',
  brand: 'bg-brand-50 text-brand-700',
};
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', toneCls[tone])}>{children}</span>;
}

export function Alert({ tone = 'info', title, children, action }: { tone?: Exclude<Tone, 'brand' | 'neutral'>; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3', toneCls[tone], 'border-current/20')}>
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx('text-sm', !!title && 'mt-0.5', 'text-fg')}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-muted">
      <p>{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Localised message for an API error (shared catalog first, then the server's message). */
export function useErrorMessage() {
  const t = useT();
  return (e: unknown): string => {
    if (!(e instanceof ApiError)) return t('common.error');
    if (e.code === 'network' || e.code === 'api_unreachable') return e.message;
    const key = `errors.${e.code}`;
    if (hasKey(key)) {
      const d = (e.details ?? {}) as Record<string, string | number>;
      return t(key, d);
    }
    if (e.code === 'validation') {
      const issues = (e.details as Array<{ instancePath?: string; message?: string }> | undefined) ?? [];
      const first = Array.isArray(issues) ? issues[0] : undefined;
      return first?.message ? `${t('errors.validation')} (${(first.instancePath ?? '').replace(/^\/body\/?/, '')}: ${first.message})` : t('errors.validation');
    }
    return e.message;
  };
}

export function ErrorAlert({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  const msg = useErrorMessage();
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  const upgrade = e?.status === 402;
  return (
    <Alert
      tone={upgrade ? 'warning' : 'danger'}
      title={upgrade ? t('c.planLimit') : undefined}
      action={
        upgrade ? (
          <LinkButton href="/app/billing" size="sm">
            {t('c.upgrade')}
          </LinkButton>
        ) : onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        ) : undefined
      }
    >
      {msg(error)}
    </Alert>
  );
}

// ------------------------------------------------------------------ dialog
export function Dialog({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useT();
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={cx('m-auto max-h-[92vh] w-[calc(100%-1.5rem)] rounded-xl border border-line bg-surface p-0 text-fg shadow-xl backdrop:bg-black/50', wide ? 'max-w-3xl' : 'max-w-lg')}
    >
      {open && (
        <div className="flex max-h-[92vh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <button type="button" onClick={onClose} className="btn btn-ghost btn-sm" aria-label={t('c.close')}>
              ✕
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** Confirmation dialog with optional required reason text. */
export function ConfirmDialog({
  open,
  onClose,
  title,
  body,
  confirmLabel,
  tone = 'primary',
  reasonLabel,
  reasonRequired,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: string;
  tone?: Variant;
  reasonLabel?: string;
  reasonRequired?: boolean;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setReason('');
      setErr(null);
    }
  }, [open]);
  const submit = async () => {
    if (reasonRequired && reason.trim().length < 3) {
      setErr(new ApiError(400, 'reason', t('c.reasonRequired')));
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant={tone} loading={busy} onClick={submit}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {body && <div className="text-muted">{body}</div>}
        {reasonLabel && <TextAreaField label={reasonLabel} value={reason} onChange={(e) => setReason(e.target.value)} required={reasonRequired} maxLength={500} rows={3} />}
        {err ? <ErrorAlert error={err} /> : null}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ misc
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ value: T; label: ReactNode; count?: number }>; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="no-print mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((tb) => (
        <button
          key={tb.value}
          role="tab"
          type="button"
          aria-selected={value === tb.value}
          onClick={() => onChange(tb.value)}
          className={cx(
            '-mb-px flex min-h-[48px] items-center gap-2 border-b-2 px-4 font-semibold whitespace-nowrap',
            value === tb.value ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-fg',
          )}
        >
          {tb.label}
          {tb.count ? <Badge tone="brand">{tb.count}</Badge> : null}
        </button>
      ))}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const t = useT();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="no-print mt-4 flex items-center justify-between gap-3" aria-label="Pagination">
      <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ← {t('c.previous')}
      </Button>
      <span className="text-sm text-muted">{t('c.pageOf', { page, pages })}</span>
      <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {t('c.nextPage')} →
      </Button>
    </nav>
  );
}

export function StatCard({ label, value, tone = 'neutral', href, sub }: { label: ReactNode; value: ReactNode; tone?: Tone; href?: string; sub?: ReactNode }) {
  const inner = (
    <>
      <span className="text-sm font-medium text-muted">{label}</span>
      <span className={cx('mt-1 block text-3xl font-bold tabular-nums', tone === 'danger' && 'text-danger', tone === 'success' && 'text-success', tone === 'warning' && 'text-warning', tone === 'info' && 'text-info')}>{value}</span>
      {sub && <span className="mt-1 block text-xs text-muted">{sub}</span>}
    </>
  );
  return href ? (
    <Link href={href} className="card block p-4 hover:border-primary">
      {inner}
    </Link>
  ) : (
    <div className="card p-4">{inner}</div>
  );
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard unavailable: the text is visible to copy manually */
        }
      }}
    >
      {done ? t('c.copied') : (label ?? t('c.copy'))}
    </Button>
  );
}

/** Render text as a QR code (SVG) using the `qrcode` library. */
export function QrCode({ value, size = 220, label }: { value: string; size?: number; label: string }) {
  const [svg, setSvg] = useState<string>('');
  useEffect(() => {
    let alive = true;
    void import('qrcode').then((QR) =>
      QR.toString(value, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#FFFFFF' } }).then((s) => {
        if (alive) setSvg(s);
      }),
    );
    return () => {
      alive = false;
    };
  }, [value]);
  return <div role="img" aria-label={label} style={{ width: size, height: size }} className="rounded-md bg-white p-1 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}
