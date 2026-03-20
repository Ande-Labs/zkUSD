'use client';

import { Badge, StatCard, Card, Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui';
import { TestnetActivityFeed } from '@/components/testnet/activity-feed';
import { ProtocolHealth } from '@/components/testnet/protocol-health';
import { DashboardCharts, CollateralDistribution, Sparkline } from '@/components/testnet/charts';
import { useTestnetUpdates, useHistoricalData } from '@/lib/testnet-websocket';
import { cn, formatBTC, formatUSD, formatZkUSD } from '@/lib/utils';
import { motion } from 'framer-motion';
import { useMemo } from 'react';

// ============================================================================
// Animation Variants
// ============================================================================

const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.08 },
  },
};

const item = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0 },
};

// ============================================================================
// Helper Components
// ============================================================================

function ConnectionStatus({ isConnected }: { isConnected: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className="relative flex h-2.5 w-2.5">
        {isConnected && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
        )}
        <span
          className={cn(
            'relative inline-flex rounded-full h-2.5 w-2.5',
            isConnected ? 'bg-green-500' : 'bg-red-500'
          )}
        />
      </span>
      <span className="text-sm text-zinc-400">
        {isConnected ? 'Live' : 'Disconnected'}
      </span>
    </div>
  );
}

function PriceDisplay({
  price,
  change24h,
}: {
  price: number;
  change24h?: number;
}) {
  const isPositive = (change24h ?? 0) >= 0;

  return (
    <div className="flex items-center gap-3">
      <div>
        <p className="text-sm text-zinc-400">BTC Price</p>
        <p className="text-2xl font-bold text-white font-mono">
          {formatUSD(price, 0)}
        </p>
      </div>
      {change24h !== undefined && (
        <Badge
          variant={isPositive ? 'success' : 'danger'}
          size="sm"
          className="font-mono"
        >
          {isPositive ? '+' : ''}
          {change24h.toFixed(2)}%
        </Badge>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  subValue,
  trend,
  sparklineData,
  className,
}: {
  label: string;
  value: string;
  subValue?: string;
  trend?: { value: number; label: string };
  sparklineData?: number[];
  className?: string;
}) {
  return (
    <motion.div variants={item} className={className}>
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 h-full">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm text-zinc-400 mb-1">{label}</p>
            <p className="text-2xl font-bold text-white font-mono">{value}</p>
            {subValue && (
              <p className="text-sm text-zinc-500 mt-1">{subValue}</p>
            )}
            {trend && (
              <div
                className={cn(
                  'flex items-center gap-1 mt-2 text-xs',
                  trend.value >= 0 ? 'text-green-400' : 'text-red-400'
                )}
              >
                <svg
                  className={cn('w-3 h-3', trend.value < 0 && 'rotate-180')}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 10l7-7m0 0l7 7m-7-7v18"
                  />
                </svg>
                <span>
                  {trend.value >= 0 ? '+' : ''}
                  {trend.value.toFixed(1)}% {trend.label}
                </span>
              </div>
            )}
          </div>
          {sparklineData && sparklineData.length > 2 && (
            <Sparkline values={sparklineData} />
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ============================================================================
// Tab Content Components
// ============================================================================

interface TabContentProps {
  metrics: ReturnType<typeof useTestnetUpdates>['metrics'];
  activities: ReturnType<typeof useTestnetUpdates>['activities'];
  health: ReturnType<typeof useTestnetUpdates>['health'];
  historicalData: ReturnType<typeof useHistoricalData>['data'];
  isLoadingHistory: boolean;
  tvlTrend?: { value: number; label: string };
  sparklineData?: number[];
}

function OverviewContent({
  metrics,
  activities,
  health,
  tvlTrend,
  sparklineData,
}: Omit<TabContentProps, 'historicalData' | 'isLoadingHistory'>) {
  return (
    <motion.div
      variants={container}
      initial="hidden"
      animate="show"
      className="space-y-8"
    >
      {/* Protocol Metrics Grid */}
      <section>
        <h2 className="text-lg font-semibold text-white mb-4">
          Protocol Metrics
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <MetricCard
            label="Total Value Locked"
            value={metrics ? formatBTC(metrics.tvl) : '--'}
            subValue={metrics ? formatUSD(metrics.tvlUsd, 0) : undefined}
            trend={tvlTrend}
            sparklineData={sparklineData}
          />
          <MetricCard
            label="zkUSD Supply"
            value={
              metrics
                ? formatZkUSD(metrics.totalSupply)
                : '--'
            }
            subValue="Total minted"
          />
          <MetricCard
            label="Active Vaults"
            value={metrics?.activeVaults?.toString() ?? '--'}
            subValue="Open positions"
          />
          <MetricCard
            label="Stability Pool"
            value={
              metrics
                ? formatZkUSD(metrics.stabilityPoolSize)
                : '--'
            }
            subValue="Deposited"
          />
          <MetricCard
            label="Global CR"
            value={
              metrics
                ? `${metrics.globalCR.toFixed(0)}%`
                : '--'
            }
            subValue="System health"
          />
          <MetricCard
            label="Avg ICR"
            value={
              metrics
                ? `${metrics.avgICR.toFixed(0)}%`
                : '--'
            }
            subValue="Per vault"
          />
        </div>
      </section>

      {/* Activity Stats */}
      <section>
        <h2 className="text-lg font-semibold text-white mb-4">
          Today's Activity
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <motion.div variants={item}>
            <StatCard
              label="Transactions"
              value={metrics?.transactionsToday?.toString() ?? '0'}
              subValue="Last 24 hours"
            />
          </motion.div>
          <motion.div variants={item}>
            <StatCard
              label="Liquidations"
              value={metrics?.liquidationsToday?.toString() ?? '0'}
              subValue={
                metrics?.liquidationsToday === 0
                  ? 'System healthy'
                  : 'Today'
              }
            />
          </motion.div>
          <motion.div variants={item}>
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
              <CollateralDistribution
                vaultCount={metrics?.activeVaults ?? 0}
                stabilityPoolRatio={0.4}
              />
            </div>
          </motion.div>
          <motion.div variants={item}>
            <Card padding="md">
              <h4 className="text-sm font-medium text-zinc-400 mb-2">
                Quick Health
              </h4>
              {health && (
                <div className="space-y-2">
                  {health.services.map((service) => (
                    <div
                      key={service.name}
                      className="flex items-center justify-between"
                    >
                      <span className="text-sm text-zinc-300">
                        {service.name}
                      </span>
                      <span
                        className={cn(
                          'w-2 h-2 rounded-full',
                          service.status === 'operational'
                            ? 'bg-green-500'
                            : service.status === 'degraded'
                              ? 'bg-yellow-500'
                              : 'bg-red-500'
                        )}
                      />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </motion.div>
        </div>
      </section>

      {/* Recent Activity Preview */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">
            Recent Activity
          </h2>
        </div>
        <Card padding="md">
          <TestnetActivityFeed
            activities={activities.slice(0, 5)}
            showFilters={false}
          />
        </Card>
      </section>
    </motion.div>
  );
}

function ActivityContent({
  activities,
}: Pick<TabContentProps, 'activities'>) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white">
          Live Activity Feed
        </h2>
        <Badge variant="success" size="sm">
          <span className="relative flex h-2 w-2 mr-1.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
          </span>
          Live
        </Badge>
      </div>
      <Card padding="md">
        <TestnetActivityFeed
          activities={activities}
          maxItems={30}
          showFilters={true}
        />
      </Card>
    </motion.div>
  );
}

function HealthContent({
  health,
}: Pick<TabContentProps, 'health'>) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      <h2 className="text-lg font-semibold text-white">
        System Health Monitor
      </h2>
      <Card padding="lg">
        <ProtocolHealth health={health} />
      </Card>

      {/* Additional Health Info */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card title="Oracle Status" padding="md">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-zinc-400">Price Feed</span>
              <Badge variant="success" size="sm">Active</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-zinc-400">Last Update</span>
              <span className="text-sm font-mono text-zinc-300">
                {new Date().toLocaleTimeString()}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-zinc-400">Source</span>
              <span className="text-sm text-zinc-300">CoinGecko</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-zinc-400">Freshness</span>
              <span className="text-sm font-mono text-green-400">
                &lt; 1 min
              </span>
            </div>
          </div>
        </Card>

        <Card title="Prover Status" padding="md">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-zinc-400">Primary</span>
              <Badge variant="success" size="sm">Online</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-zinc-400">Endpoint</span>
              <span className="text-sm font-mono text-zinc-300">
                v11.charms.dev
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-zinc-400">Backup</span>
              <Badge variant="success" size="sm">Standby</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-zinc-400">Avg Response</span>
              <span className="text-sm font-mono text-green-400">
                ~800ms
              </span>
            </div>
          </div>
        </Card>
      </div>
    </motion.div>
  );
}

function ChartsContent({
  historicalData,
  isLoadingHistory,
}: Pick<TabContentProps, 'historicalData' | 'isLoadingHistory'>) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white">
          Protocol Analytics
        </h2>
        <div className="flex items-center gap-2">
          <Badge variant="default" size="sm">24h</Badge>
          <Badge variant="default" size="sm">7d</Badge>
          <Badge variant="default" size="sm">30d</Badge>
        </div>
      </div>
      <DashboardCharts
        data={historicalData}
        isLoading={isLoadingHistory}
      />
    </motion.div>
  );
}

// ============================================================================
// Main Dashboard Component
// ============================================================================

export default function TestnetDashboardPage() {
  const { metrics, activities, health, isConnected } = useTestnetUpdates();
  const { data: historicalData, isLoading: isLoadingHistory } = useHistoricalData({
    points: 24,
    hours: 24,
  });

  // Generate sparkline data from historical
  const sparklineData = useMemo(() => {
    if (!historicalData || historicalData.length < 3) return undefined;
    return historicalData.map((d) => d.tvl);
  }, [historicalData]);

  // Calculate trends
  const tvlTrend = useMemo(() => {
    if (!historicalData || historicalData.length < 2) return undefined;
    const first = historicalData[0].tvl;
    const last = historicalData[historicalData.length - 1].tvl;
    const change = ((last - first) / first) * 100;
    return { value: change, label: '24h' };
  }, [historicalData]);

  return (
    <div className="min-h-screen bg-zinc-950">
      {/* Header */}
      <header className="border-b border-zinc-800 bg-zinc-900/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <h1 className="text-xl font-bold text-white">
                zkUSD Testnet Dashboard
              </h1>
              <Badge variant="warning" size="sm">
                Testnet4
              </Badge>
            </div>
            <div className="flex items-center gap-6">
              {metrics && (
                <PriceDisplay price={metrics.btcPrice} />
              )}
              <ConnectionStatus isConnected={isConnected} />
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="container mx-auto px-4 py-8">
        <Tabs defaultValue="overview">
          <TabsList className="mb-8">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="activity">Activity Feed</TabsTrigger>
            <TabsTrigger value="health">System Health</TabsTrigger>
            <TabsTrigger value="charts">Analytics</TabsTrigger>
          </TabsList>

          {/* Overview Tab */}
          <TabsContent value="overview">
            <OverviewContent
              metrics={metrics}
              activities={activities}
              health={health}
              tvlTrend={tvlTrend}
              sparklineData={sparklineData}
            />
          </TabsContent>

          {/* Activity Feed Tab */}
          <TabsContent value="activity">
            <ActivityContent activities={activities} />
          </TabsContent>

          {/* System Health Tab */}
          <TabsContent value="health">
            <HealthContent health={health} />
          </TabsContent>

          {/* Analytics Tab */}
          <TabsContent value="charts">
            <ChartsContent
              historicalData={historicalData}
              isLoadingHistory={isLoadingHistory}
            />
          </TabsContent>
        </Tabs>
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-800 py-6 mt-12">
        <div className="container mx-auto px-4">
          <div className="flex items-center justify-between text-sm text-zinc-500">
            <div className="flex items-center gap-4">
              <span>zkUSD Protocol</span>
              <span className="text-zinc-700">|</span>
              <span>Testnet4</span>
            </div>
            <div className="flex items-center gap-2">
              <span>Data refreshes every 5s</span>
              <span className="text-zinc-700">|</span>
              <span className="font-mono">
                {new Date().toLocaleTimeString()}
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
