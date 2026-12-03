import type { Metadata } from 'next';
import { LegalShell } from '@/components/LegalShell';

export const metadata: Metadata = { title: 'Terms of Service — SAMAY', description: 'Terms for using SAMAY — A Hajiri App.' };

export default function TermsPage() {
  return (
    <LegalShell title="Terms of Service" updated="3 December 2026">
      <p>These terms apply to SAMAY — A Hajiri App, provided by Digital Solution Pvt. Ltd., Nepal. By using SAMAY you agree to them.</p>
      <h2>The service</h2>
      <p>SAMAY records attendance, working hours and leave for organizations. The SOS feature only notifies contacts chosen by your organization; SAMAY is not an emergency service. In danger, call Nepal Police 100, Ambulance 102 or Fire 101.</p>
      <h2>Accounts</h2>
      <p>Organizations are responsible for whom they invite, the roles they assign and the accuracy of the data they enter. Keep your sign-in details confidential.</p>
      <h2>Acceptable use</h2>
      <p>Do not attempt to fake attendance, bypass verification, access another organization&apos;s data or disrupt the service. Organizations must inform employees that location is recorded at check-in and check-out.</p>
      <h2>Plans and payment</h2>
      <p>The Free plan covers up to 10 active employees. Paid plans are billed in advance in Nepali rupees as shown at purchase. If a payment lapses, existing data is kept and remains exportable; adding employees beyond the free limit is paused until renewal.</p>
      <h2>Accuracy</h2>
      <p>GPS, browser location and device clocks can be inaccurate. SAMAY provides verification signals and review workflows; final attendance decisions rest with your organization.</p>
      <h2>Your data</h2>
      <p>Organizations own their data and can export it. Our handling of personal data is described in the <a className="link" href="/privacy">Privacy Policy</a>.</p>
      <h2>Changes and termination</h2>
      <p>We may update these terms and will notify organizations of material changes. You may stop using SAMAY at any time and delete your account.</p>
      <h2>Contact</h2>
      <p>Digital Solution Pvt. Ltd., Nepal — <a className="link" href="https://digitalsolutionnepal.com">digitalsolutionnepal.com</a>.</p>
    </LegalShell>
  );
}
