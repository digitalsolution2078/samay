import Link from 'next/link';

/** Plain, readable layout for public policy pages (privacy, terms, account deletion). */
export function LegalShell({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <Link href="/" className="mb-6 inline-flex min-h-[48px] items-center gap-2 font-bold">
          <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
            <rect width="64" height="64" rx="14" fill="var(--s-primary)" />
            <circle cx="32" cy="32" r="19" fill="none" stroke="#fff" strokeWidth="5" />
            <path d="M32 20v13l9 6" fill="none" stroke="var(--s-accent-400)" strokeWidth="5" strokeLinecap="round" />
          </svg>
          SAMAY — A Hajiri App
        </Link>
        <main id="main" className="card space-y-4 p-6 leading-relaxed [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc">
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-sm text-muted">Last updated: {updated} · Digital Solution Pvt. Ltd., Nepal</p>
          {children}
        </main>
        <nav className="mt-6 flex flex-wrap gap-4 text-sm" aria-label="Legal">
          <Link className="link" href="/privacy">Privacy Policy</Link>
          <Link className="link" href="/terms">Terms of Service</Link>
          <Link className="link" href="/delete-account">Delete account</Link>
        </nav>
      </div>
    </div>
  );
}
