import type { Metadata } from 'next';
import { Footer } from '@/components/layout/footer';
import { Header } from '@/components/layout/header';

export const metadata: Metadata = {
  title: 'Stability Pool | zkUSD',
  description:
    'Deposit zkUSD to earn BTC rewards from liquidations. Help maintain protocol stability and earn passive income.',
  openGraph: {
    title: 'Stability Pool | zkUSD',
    description:
      'Deposit zkUSD to earn BTC rewards from liquidations. Help maintain protocol stability and earn passive income.',
  },
};

export default function StabilityPoolLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col">
      <Header />
      <main className="flex-1 container mx-auto px-4 py-8">{children}</main>
      <Footer />
    </div>
  );
}
