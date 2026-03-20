'use client';

import { Footer } from '@/components/layout/footer';
import { Header } from '@/components/layout/header';
import { Badge, Button, Card, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui';
import { useTestnetRewards } from '@/hooks/use-testnet-rewards';
import {
  ACTION_DESCRIPTIONS,
  formatPoints,
  getTimeRemaining,
  POINTS,
  TESTNET_CONFIG,
  type ActionType,
  type LeaderboardEntry,
} from '@/lib/testnet-rewards';
import { truncateAddress } from '@/lib/utils';
import { useWalletAddress, useWalletConnection } from '@/stores/wallet';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useState } from 'react';

// ============================================================================
// Countdown Component
// ============================================================================

function Countdown() {
  const [timeRemaining, setTimeRemaining] = useState(getTimeRemaining());

  useEffect(() => {
    const interval = setInterval(() => {
      setTimeRemaining(getTimeRemaining());
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  if (timeRemaining.isEnded) {
    return (
      <div className="text-center py-4">
        <Badge variant="danger" size="md">
          Testnet Ended
        </Badge>
      </div>
    );
  }

  return (
    <div className="flex justify-center gap-3 md:gap-4">
      {[
        { value: timeRemaining.days, label: 'Days' },
        { value: timeRemaining.hours, label: 'Hours' },
        { value: timeRemaining.minutes, label: 'Min' },
        { value: timeRemaining.seconds, label: 'Sec' },
      ].map((item) => (
        <div key={item.label} className="text-center">
          <div className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 md:px-4 md:py-3 min-w-[60px] md:min-w-[70px]">
            <span className="text-xl md:text-2xl font-bold font-mono text-amber-400">
              {String(item.value).padStart(2, '0')}
            </span>
          </div>
          <span className="text-xs text-zinc-500 mt-1 block">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

// ============================================================================
// Leaderboard Table
// ============================================================================

interface LeaderboardTableProps {
  entries: LeaderboardEntry[];
  userAddress?: string | null;
  isLoading: boolean;
}

function LeaderboardTable({ entries, userAddress, isLoading }: LeaderboardTableProps) {
  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-14 bg-zinc-800/50 rounded-lg animate-pulse" />
        ))}
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className="text-center py-12 text-zinc-500">
        No participants yet. Be the first to earn points!
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="text-left text-xs text-zinc-500 uppercase tracking-wider">
            <th className="pb-3 pl-4">Rank</th>
            <th className="pb-3">Address</th>
            <th className="pb-3 text-right">Points</th>
            <th className="pb-3 text-right pr-4 hidden md:table-cell">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/50">
          {entries.map((entry) => {
            const isCurrentUser =
              userAddress && entry.address.toLowerCase() === userAddress.toLowerCase();

            return (
              <motion.tr
                key={entry.address}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: entry.rank * 0.02 }}
                className={`group hover:bg-zinc-800/30 transition-colors ${
                  isCurrentUser ? 'bg-amber-500/10' : ''
                }`}
              >
                <td className="py-3 pl-4">
                  <div className="flex items-center gap-2">
                    {entry.rank <= 3 ? (
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                          entry.rank === 1
                            ? 'bg-yellow-500 text-black'
                            : entry.rank === 2
                              ? 'bg-zinc-400 text-black'
                              : 'bg-amber-700 text-white'
                        }`}
                      >
                        {entry.rank}
                      </span>
                    ) : (
                      <span className="w-6 h-6 flex items-center justify-center text-sm text-zinc-400">
                        {entry.rank}
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm">
                      {truncateAddress(entry.address, 8)}
                    </span>
                    {isCurrentUser && (
                      <Badge variant="success" size="sm">
                        You
                      </Badge>
                    )}
                  </div>
                </td>
                <td className="py-3 text-right">
                  <span className="font-mono text-amber-400 font-semibold">
                    {formatPoints(entry.totalPoints)}
                  </span>
                </td>
                <td className="py-3 text-right pr-4 hidden md:table-cell">
                  <span className="text-zinc-500">{entry.actionCount}</span>
                </td>
              </motion.tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ============================================================================
// User Stats Card
// ============================================================================

function UserStatsCard() {
  const { isConnected } = useWalletConnection();
  const { address } = useWalletAddress();
  const { userStats, isLoadingStats } = useTestnetRewards();

  if (!isConnected) {
    return (
      <Card className="p-6">
        <div className="text-center py-8">
          <h3 className="text-lg font-semibold text-white mb-2">Connect Wallet</h3>
          <p className="text-sm text-zinc-400 mb-4">
            Connect your wallet to view your stats and track your progress.
          </p>
        </div>
      </Card>
    );
  }

  if (isLoadingStats) {
    return (
      <Card className="p-6">
        <div className="space-y-4 animate-pulse">
          <div className="h-8 bg-zinc-800 rounded w-1/2" />
          <div className="h-4 bg-zinc-800 rounded w-3/4" />
          <div className="grid grid-cols-2 gap-4">
            <div className="h-20 bg-zinc-800 rounded" />
            <div className="h-20 bg-zinc-800 rounded" />
          </div>
        </div>
      </Card>
    );
  }

  if (!userStats) {
    return (
      <Card className="p-6">
        <div className="text-center py-8">
          <h3 className="text-lg font-semibold text-white mb-2">Start Earning!</h3>
          <p className="text-sm text-zinc-400 mb-4">
            Open a vault or deposit to the stability pool to earn your first points.
          </p>
          <div className="flex gap-3 justify-center">
            <Link href="/">
              <Button variant="primary" size="sm">
                Open Vault
              </Button>
            </Link>
            <Link href="/stability-pool">
              <Button variant="outline" size="sm">
                Stability Pool
              </Button>
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-lg font-semibold text-white">Your Stats</h3>
          <p className="text-sm text-zinc-400 font-mono">{truncateAddress(address || '', 10)}</p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-amber-400 font-mono">
            #{userStats.rank}
          </div>
          <div className="text-xs text-zinc-500">Top {userStats.percentile.toFixed(1)}%</div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-zinc-800/50 rounded-lg p-3">
          <div className="text-xs text-zinc-500 mb-1">Total Points</div>
          <div className="text-xl font-bold text-amber-400 font-mono">
            {formatPoints(userStats.totalPoints)}
          </div>
        </div>
        <div className="bg-zinc-800/50 rounded-lg p-3">
          <div className="text-xs text-zinc-500 mb-1">Actions</div>
          <div className="text-xl font-bold text-white font-mono">{userStats.actions.length}</div>
        </div>
        <div className="bg-zinc-800/50 rounded-lg p-3">
          <div className="text-xs text-zinc-500 mb-1">Streak</div>
          <div className="text-xl font-bold text-white font-mono flex items-center gap-1">
            {userStats.streak}
            {userStats.streak >= 3 && <span className="text-orange-400">*</span>}
          </div>
        </div>
        <div className="bg-zinc-800/50 rounded-lg p-3">
          <div className="text-xs text-zinc-500 mb-1">Est. Tokens</div>
          <div className="text-xl font-bold text-green-400 font-mono">
            {formatPoints(userStats.estimatedTokens)}
          </div>
        </div>
      </div>

      {userStats.actions.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-zinc-400 mb-3">Recent Activity</h4>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {userStats.actions.slice(0, 5).map((action) => (
              <div
                key={action.id}
                className="flex items-center justify-between py-2 border-b border-zinc-800/50 last:border-0"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm">{ACTION_DESCRIPTIONS[action.type].title}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-amber-400 font-mono text-sm">+{action.points}</span>
                  <span className="text-xs text-zinc-500">
                    {new Date(action.timestamp).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

// ============================================================================
// How to Earn Section
// ============================================================================

function HowToEarn() {
  const actionItems: { type: ActionType; points: number }[] = [
    { type: 'open_vault', points: POINTS.open_vault },
    { type: 'adjust_vault', points: POINTS.adjust_vault },
    { type: 'deposit_sp', points: POINTS.deposit_sp },
    { type: 'close_vault', points: POINTS.close_vault },
    { type: 'withdraw_sp', points: POINTS.withdraw_sp },
    { type: 'liquidate', points: POINTS.liquidate },
  ];

  return (
    <Card className="p-6">
      <h3 className="text-lg font-semibold text-white mb-4">How to Earn Points</h3>
      <div className="grid gap-3">
        {actionItems.map(({ type, points }) => {
          const desc = ACTION_DESCRIPTIONS[type];
          return (
            <div
              key={type}
              className="flex items-center justify-between py-2 border-b border-zinc-800/50 last:border-0"
            >
              <div>
                <div className="text-sm font-medium text-white">{desc.title}</div>
                <div className="text-xs text-zinc-500">{desc.description}</div>
              </div>
              <Badge variant="success" size="sm">
                +{points} pts
              </Badge>
            </div>
          );
        })}
      </div>

      <div className="mt-6 p-4 bg-amber-500/10 border border-amber-500/30 rounded-lg">
        <h4 className="text-sm font-semibold text-amber-400 mb-2">Bonus: Bug Reports</h4>
        <div className="text-xs text-zinc-400 space-y-1">
          <div className="flex justify-between">
            <span>Low severity</span>
            <span className="text-amber-400">+{POINTS.bug_report_low} pts</span>
          </div>
          <div className="flex justify-between">
            <span>Medium severity</span>
            <span className="text-amber-400">+{POINTS.bug_report_medium} pts</span>
          </div>
          <div className="flex justify-between">
            <span>High severity</span>
            <span className="text-amber-400">+{POINTS.bug_report_high} pts</span>
          </div>
          <div className="flex justify-between">
            <span>Critical severity</span>
            <span className="text-amber-400">+{POINTS.bug_report_critical} pts</span>
          </div>
        </div>
      </div>

      <div className="mt-4 p-4 bg-zinc-800/50 rounded-lg">
        <h4 className="text-sm font-semibold text-white mb-2">Streak Bonuses</h4>
        <div className="text-xs text-zinc-400 space-y-1">
          <div className="flex justify-between">
            <span>3+ day streak</span>
            <span className="text-green-400">+10% bonus</span>
          </div>
          <div className="flex justify-between">
            <span>7+ day streak</span>
            <span className="text-green-400">+25% bonus</span>
          </div>
          <div className="flex justify-between">
            <span>14+ day streak</span>
            <span className="text-green-400">+50% bonus</span>
          </div>
          <div className="flex justify-between">
            <span>30+ day streak</span>
            <span className="text-green-400">+100% bonus</span>
          </div>
        </div>
      </div>
    </Card>
  );
}

// ============================================================================
// Prize Pool Section
// ============================================================================

function PrizePool() {
  const { prizePool } = TESTNET_CONFIG;

  return (
    <Card className="p-6">
      <h3 className="text-lg font-semibold text-white mb-4">Prize Pool</h3>
      <div className="text-center mb-6">
        <div className="text-4xl font-bold bg-gradient-to-r from-amber-200 to-orange-400 bg-clip-text text-transparent">
          {prizePool.totalTokens.toLocaleString()} {prizePool.unit}
        </div>
        <div className="text-sm text-zinc-500 mt-1">Total Rewards</div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between p-3 bg-yellow-500/10 border border-yellow-500/30 rounded-lg">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-yellow-500 text-black text-xs font-bold flex items-center justify-center">
              1
            </span>
            <span className="text-sm text-white">Top 10%</span>
          </div>
          <span className="text-sm font-semibold text-yellow-400">
            {(prizePool.distribution.top10Percent * 100).toFixed(0)}% of pool
          </span>
        </div>
        <div className="flex items-center justify-between p-3 bg-zinc-400/10 border border-zinc-400/30 rounded-lg">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-zinc-400 text-black text-xs font-bold flex items-center justify-center">
              2
            </span>
            <span className="text-sm text-white">Top 11-50%</span>
          </div>
          <span className="text-sm font-semibold text-zinc-300">
            {(prizePool.distribution.next40Percent * 100).toFixed(0)}% of pool
          </span>
        </div>
        <div className="flex items-center justify-between p-3 bg-amber-700/10 border border-amber-700/30 rounded-lg">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-amber-700 text-white text-xs font-bold flex items-center justify-center">
              3
            </span>
            <span className="text-sm text-white">Top 51-100%</span>
          </div>
          <span className="text-sm font-semibold text-amber-600">
            {(prizePool.distribution.remaining * 100).toFixed(0)}% of pool
          </span>
        </div>
      </div>

      <p className="text-xs text-zinc-500 mt-4 text-center">
        Minimum {TESTNET_CONFIG.minimumPoints} points required to qualify
      </p>
    </Card>
  );
}

// ============================================================================
// Main Content
// ============================================================================

export function TestnetContent() {
  const { leaderboard, isLoadingLeaderboard, refreshLeaderboard } = useTestnetRewards();
  const { address } = useWalletAddress();

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col">
      <Header />

      <main className="flex-1 container mx-auto px-4 py-8 max-w-5xl">
        {/* Page Header */}
        <motion.div
          className="text-center mb-10"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <h1 className="text-3xl md:text-4xl font-bold mb-3 bg-gradient-to-r from-amber-200 to-orange-400 bg-clip-text text-transparent">
            Testnet Rewards
          </h1>
          <p className="text-base text-zinc-400 max-w-xl mx-auto mb-6">
            Earn points by using zkUSD on testnet. Top participants receive tokens at mainnet
            launch.
          </p>

          <div className="flex justify-center items-center gap-2 mb-6">
            <Badge variant="success" size="sm">
              <span className="w-1.5 h-1.5 rounded-full bg-green-400 mr-1.5 animate-pulse" />
              Active
            </Badge>
            <Badge variant="warning" size="sm">
              Testnet4
            </Badge>
          </div>

          {/* Countdown */}
          <div className="mb-6">
            <p className="text-xs text-zinc-500 mb-3">Time Remaining</p>
            <Countdown />
          </div>
        </motion.div>

        {/* Stats Overview */}
        {leaderboard && (
          <motion.div
            className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 }}
          >
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-white font-mono">
                {leaderboard.totalParticipants}
              </div>
              <div className="text-xs text-zinc-500">Participants</div>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-amber-400 font-mono">
                {formatPoints(leaderboard.totalPointsDistributed)}
              </div>
              <div className="text-xs text-zinc-500">Total Points</div>
            </div>
            {leaderboard.userRank && (
              <>
                <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-center">
                  <div className="text-2xl font-bold text-green-400 font-mono">
                    #{leaderboard.userRank}
                  </div>
                  <div className="text-xs text-zinc-500">Your Rank</div>
                </div>
                <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-center">
                  <div className="text-2xl font-bold text-amber-400 font-mono">
                    {formatPoints(leaderboard.userPoints || 0)}
                  </div>
                  <div className="text-xs text-zinc-500">Your Points</div>
                </div>
              </>
            )}
          </motion.div>
        )}

        {/* Tabs */}
        <Tabs defaultValue="leaderboard" className="mb-8">
          <TabsList className="rounded-t-xl" aria-label="Testnet sections">
            <TabsTrigger value="leaderboard">Leaderboard</TabsTrigger>
            <TabsTrigger value="my-stats">My Stats</TabsTrigger>
            <TabsTrigger value="how-to-earn">How to Earn</TabsTrigger>
            <TabsTrigger value="prizes">Prizes</TabsTrigger>
          </TabsList>

          <TabsContent value="leaderboard" className="pt-6">
            <Card padding="none">
              <div className="flex items-center justify-between p-4 border-b border-zinc-800">
                <h2 className="text-lg font-semibold text-white">Top Participants</h2>
                <Button variant="ghost" size="sm" onClick={refreshLeaderboard}>
                  Refresh
                </Button>
              </div>
              <div className="p-4">
                <LeaderboardTable
                  entries={leaderboard?.entries || []}
                  userAddress={address}
                  isLoading={isLoadingLeaderboard}
                />
              </div>
            </Card>
          </TabsContent>

          <TabsContent value="my-stats" className="pt-6">
            <UserStatsCard />
          </TabsContent>

          <TabsContent value="how-to-earn" className="pt-6">
            <HowToEarn />
          </TabsContent>

          <TabsContent value="prizes" className="pt-6">
            <PrizePool />
          </TabsContent>
        </Tabs>

        {/* CTA */}
        <motion.div
          className="text-center mt-8"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 0.3 }}
        >
          <p className="text-sm text-zinc-400 mb-4">Ready to start earning?</p>
          <div className="flex gap-3 justify-center flex-wrap">
            <Link href="/">
              <Button variant="primary" size="lg">
                Open a Vault
              </Button>
            </Link>
            <Link href="/stability-pool">
              <Button variant="outline" size="lg">
                Join Stability Pool
              </Button>
            </Link>
          </div>
        </motion.div>
      </main>

      <Footer />
    </div>
  );
}
