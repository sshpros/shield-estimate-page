import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pre-Wire Close-Out — Shield Low Voltage',
  description: 'As-built record of the low-voltage pre-wire: plans, cable schedule, head-end map and in-wall photos.',
  robots: { index: false, follow: false },
};

export default function CloseoutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
