import type { Metadata } from 'next';
import { TestnetContent } from './testnet-content';

export const metadata: Metadata = {
  title: 'Testnet Rewards | zkUSD',
  description:
    'Earn points by participating in the zkUSD testnet. Complete actions, climb the leaderboard, and earn rewards at mainnet launch.',
};

export default function TestnetPage() {
  return <TestnetContent />;
}
