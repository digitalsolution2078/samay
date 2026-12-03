import type { Metadata } from 'next';
import { LegalShell } from '@/components/LegalShell';

export const metadata: Metadata = { title: 'Privacy Policy — SAMAY', description: 'How SAMAY — A Hajiri App collects, uses and protects personal data.' };

export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy Policy" updated="3 December 2026">
      <p>
        SAMAY — A Hajiri App (&quot;SAMAY&quot;) is an attendance and employee-management service provided by Digital Solution Pvt. Ltd., Nepal
        (&quot;we&quot;). This policy explains what we collect, why, and the choices you have. <span lang="ne">समयले तपाईंको स्थान चेक इन/आउट गर्दा मात्र लिन्छ; पृष्ठभूमिमा कहिल्यै ट्र्याक गर्दैन।</span>
      </p>

      <h2>Who is responsible</h2>
      <p>
        For employee data, your employer (the organization that invited you) decides how SAMAY is used and is the controller; we process that data on
        its behalf. For administrator accounts and website visitors, we are the controller.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Account data: name, email address and/or mobile number, password (stored only as a secure hash), language and calendar preferences.</li>
        <li>Employment data entered by your organization: employee code, designation, branch, department, shift, joining date, and optionally an emergency contact.</li>
        <li>Attendance records: check-in/check-out times, method (GPS, QR, web, manual, attendance device), verification status, device identifier, app version and IP address.</li>
        <li>
          <strong>Location, only at the moment you check in or out</strong> (latitude, longitude, reported accuracy). SAMAY does not track your location in
          the background. During an SOS alert, location is sent only if you choose &quot;share my location&quot; for that alert.
        </li>
        <li>Leave, correction and support requests you submit; notifications we send you.</li>
        <li>For organizations: billing records (we do not store card or wallet credentials).</li>
      </ul>

      <h2>What we do not do</h2>
      <ul>
        <li>No background or continuous location tracking.</li>
        <li>No sale of personal data and no advertising profiles.</li>
        <li>No biometric templates: attendance machines send only an employee number and time.</li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To provide attendance, leave and reporting features to your organization.</li>
        <li>To verify attendance and prevent misuse (for example detecting mock locations or reused QR codes). A warning sign is reviewed by a person; it is never treated as proof by itself.</li>
        <li>For security, support, billing and legal compliance.</li>
      </ul>

      <h2>Who can see it</h2>
      <ul>
        <li>Authorized administrators and managers of your organization, limited by their role (for example, branch managers see only their branch). Precise coordinates are visible only to roles with explicit location permission.</li>
        <li>Service providers that host or deliver SAMAY (hosting, database, email, SMS, notifications, payment gateways), under contract.</li>
        <li>Authorities when the law requires it.</li>
      </ul>
      <p>Each organization&apos;s data is isolated from every other organization at the database level.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Precise check-in coordinates are deleted after your organization&apos;s retention period (90 days by default); the in/out result is kept.</li>
        <li>Attendance and employment records are kept while your organization uses SAMAY, or as required by law.</li>
        <li>If you delete your account, your personal account data is removed (see below).</li>
      </ul>

      <h2>Security</h2>
      <p>Encrypted connections (HTTPS), hashed passwords and tokens, role-based access, per-organization isolation enforced by the database, and audit logs of sensitive actions.</p>

      <h2>Your choices and rights</h2>
      <ul>
        <li>See and correct your profile in the app; ask your organization&apos;s administrator to correct employment records.</li>
        <li>Turn off location permission at any time (you may then be unable to use GPS check-in).</li>
        <li>
          Delete your account in the app (Profile → Delete account) or as described on <a className="link" href="/delete-account">samay.digitalsolutionnepal.com/delete-account</a>.
        </li>
      </ul>

      <h2>Children</h2>
      <p>SAMAY is a workplace tool and is not intended for children.</p>

      <h2>Changes and contact</h2>
      <p>
        We will post changes here and notify organizations of material changes. Questions: contact Digital Solution Pvt. Ltd. through{' '}
        <a className="link" href="https://digitalsolutionnepal.com">digitalsolutionnepal.com</a>.
      </p>
    </LegalShell>
  );
}
