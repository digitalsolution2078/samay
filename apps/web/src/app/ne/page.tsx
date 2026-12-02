import type { Metadata } from 'next';
import { fetchPlans, Landing } from '@/components/landing/Landing';

export const metadata: Metadata = {
  title: { absolute: 'समय — हाजिरी एप | नेपालका लागि डिजिटल हाजिरी (SAMAY)' },
  description: 'समयसँग कर्मचारीको हाजिरी, काम गरेको समय, बिदा र कार्यालयको स्थान व्यवस्थापन गर्नुहोस्। GPS, QR, वेब हाजिरी र विक्रम संवत् प्रतिवेदन। १० जनासम्म कर्मचारी भएका संस्थाका लागि निःशुल्क।',
  keywords: ['हाजिरी', 'हाजिरी एप', 'डिजिटल हाजिरी', 'कर्मचारी हाजिरी', 'बिदा व्यवस्थापन', 'attendance app Nepal', 'समय'],
  alternates: { canonical: '/ne', languages: { en: '/', ne: '/ne' } },
  openGraph: { title: 'समय — हाजिरी एप', description: 'नेपाली संस्थाका लागि हाजिरी, कार्य समय, बिदा र कार्यालय स्थान व्यवस्थापन।', type: 'website', locale: 'ne_NP', alternateLocale: ['en_US'] },
};

export default async function HomeNe() {
  return <Landing locale="ne" plans={await fetchPlans()} />;
}
