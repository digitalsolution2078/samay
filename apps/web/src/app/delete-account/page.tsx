import type { Metadata } from 'next';
import { LegalShell } from '@/components/LegalShell';
import { DeleteAccountForm } from './DeleteAccountForm';

export const metadata: Metadata = { title: 'Delete your account — SAMAY', description: 'How to delete your SAMAY — A Hajiri App account and what happens to your data.' };

export default function DeleteAccountPage() {
  return (
    <LegalShell title="Delete your SAMAY account" updated="3 December 2026">
      <p>
        This page explains how to delete your account for <strong>SAMAY — A Hajiri App</strong> by Digital Solution Pvt. Ltd.{' '}
        <span lang="ne">समय खाता मेटाउने तरिका।</span>
      </p>
      <h2>Option 1 — in the app</h2>
      <p>Open SAMAY → <strong>Profile</strong> → <strong>Delete account</strong> → type DELETE → confirm.</p>
      <h2>Option 2 — on this website</h2>
      <p>
        <a className="link" href="/login?next=/delete-account">Sign in</a>, return to this page and confirm below.
      </p>
      <DeleteAccountForm />
      <h2>What is deleted</h2>
      <ul>
        <li>Your name, email address, mobile number, password and connected sign-in methods.</li>
        <li>All active sessions on every device.</li>
        <li>Your memberships in organizations.</li>
      </ul>
      <h2>What is kept, and why</h2>
      <ul>
        <li>
          Attendance, leave and correction records belong to your employer as employment records. They stay with your organization, no longer linked to
          your account, for as long as the organization keeps them or the law requires.
        </li>
        <li>Precise check-in coordinates are still deleted on your organization&apos;s retention schedule (90 days by default).</li>
        <li>Security audit entries that an account was deleted.</li>
      </ul>
      <p>Deletion takes effect immediately. If you own an organization, transfer ownership first.</p>
    </LegalShell>
  );
}
