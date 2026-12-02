import type { Metadata } from 'next';
import { fetchPlans, Landing } from '@/components/landing/Landing';

export const metadata: Metadata = {
  title: { absolute: 'SAMAY — A Hajiri App | Attendance app for Nepal (हाजिरी एप)' },
  description: 'Manage employee attendance, working hours, leaves and office locations with SAMAY. GPS geofence, dynamic QR, web check-in, Bikram Sambat reports. Free for organizations with up to 10 employees.',
  alternates: { canonical: '/', languages: { en: '/', ne: '/ne' } },
  openGraph: { title: 'SAMAY — A Hajiri App', description: 'Attendance, working hours, leave and office locations for organizations in Nepal.', type: 'website', locale: 'en_US', alternateLocale: ['ne_NP'] },
};

export default async function Home() {
  return <Landing locale="en" plans={await fetchPlans()} />;
}
