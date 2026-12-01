import type { Metadata, Viewport } from 'next';
import { Inter, Noto_Sans_Devanagari } from 'next/font/google';
import { cookies, headers } from 'next/headers';
import type { Locale } from '@samay/core';
import { PrefsProvider } from '@/lib/prefs';
import { themeCss } from '@/lib/theme';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const deva = Noto_Sans_Devanagari({ subsets: ['devanagari', 'latin'], variable: '--font-deva', display: 'swap', weight: ['400', '500', '600', '700'] });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'SAMAY — A Hajiri App | Attendance app for Nepal', template: '%s · SAMAY' },
  description: 'SAMAY (समय — हाजिरी एप) is an employee attendance, working hours, leave and office location management app for organizations in Nepal. Free for up to 10 employees.',
  applicationName: 'SAMAY',
  keywords: ['हाजिरी', 'हाजिरी एप', 'attendance app Nepal', 'employee attendance Nepal', 'Bikram Sambat attendance', 'leave management Nepal', 'GPS attendance', 'QR attendance', 'समय'],
  authors: [{ name: 'Digital Solution Pvt. Ltd.', url: 'https://digitalsolutionnepal.com' }],
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F8FA' },
    { media: '(prefers-color-scheme: dark)', color: '#0B0D10' },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const path = (await headers()).get('x-samay-path') ?? '';
  const cookieLocale = (await cookies()).get('samay_locale')?.value;
  const locale: Locale = path === '/ne' || path.startsWith('/ne/') ? 'ne' : path === '/' ? 'en' : cookieLocale === 'ne' ? 'ne' : 'en';
  return (
    <html lang={locale} className={`${inter.variable} ${deva.variable}`} suppressHydrationWarning>
      <head>
        <style id="samay-tokens" dangerouslySetInnerHTML={{ __html: themeCss() }} />
      </head>
      <body className="min-h-screen antialiased">
        <PrefsProvider initialLocale={locale}>{children}</PrefsProvider>
      </body>
    </html>
  );
}
