'use client';

import { Badge } from '@/components/ui';
import type { ActivityEvent, ActivityType } from '@/lib/testnet-websocket';
import { cn, formatBTC, formatZkUSD, truncateTxId } from '@/lib/utils';
import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useState } from 'react';

// ============================================================================
// Types & Constants
// ============================================================================

interface ActivityFeedProps {
  activities: ActivityEvent[];
  maxItems?: number;
  showFilters?: boolean;
  className?: string;
}

const ACTIVITY_CONFIG: Record<
  ActivityType,
  {
    label: string;
    icon: string;
    variant: 'success' | 'warning' | 'danger' | 'info' | 'default';
    color: string;
  }
> = {
  vault_opened: {
    label: 'Vault Opened',
    icon: 'vault-open',
    variant: 'success',
    color: 'bg-green-400',
  },
  vault_closed: {
    label: 'Vault Closed',
    icon: 'vault-close',
    variant: 'default',
    color: 'bg-zinc-400',
  },
  vault_adjusted: {
    label: 'Vault Adjusted',
    icon: 'vault-adjust',
    variant: 'info',
    color: 'bg-blue-400',
  },
  liquidation: {
    label: 'Liquidation',
    icon: 'liquidation',
    variant: 'danger',
    color: 'bg-red-400',
  },
  sp_deposit: {
    label: 'SP Deposit',
    icon: 'deposit',
    variant: 'success',
    color: 'bg-emerald-400',
  },
  sp_withdrawal: {
    label: 'SP Withdrawal',
    icon: 'withdrawal',
    variant: 'warning',
    color: 'bg-amber-400',
  },
  price_update: {
    label: 'Price Update',
    icon: 'price',
    variant: 'info',
    color: 'bg-purple-400',
  },
  system_update: {
    label: 'System',
    icon: 'system',
    variant: 'default',
    color: 'bg-zinc-500',
  },
};

// ============================================================================
// Helpers
// ============================================================================

function formatRelativeTime(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function getActivityDescription(event: ActivityEvent): string {
  const { type, data } = event;
  const addr = data.address ? truncateTxId(data.address, 4) : 'Unknown';

  switch (type) {
    case 'vault_opened':
      return `${addr} opened vault with ${formatBTC(data.collateral ?? 0)} BTC`;
    case 'vault_closed':
      return `${addr} closed vault, withdrew ${formatBTC(data.collateral ?? 0)} BTC`;
    case 'vault_adjusted':
      const collChange = data.collateral ?? 0;
      const debtChange = data.debt ?? 0;
      const parts: string[] = [];
      if (collChange !== 0) {
        parts.push(`${collChange > 0 ? '+' : ''}${formatBTC(collChange)} BTC`);
      }
      if (debtChange !== 0) {
        parts.push(`${debtChange > 0 ? '+' : ''}${formatZkUSD(debtChange)} zkUSD`);
      }
      return `${addr} adjusted vault: ${parts.join(', ')}`;
    case 'liquidation':
      return `Vault ${addr} liquidated at ${data.icr?.toFixed(0)}% ICR`;
    case 'sp_deposit':
      return `${addr} deposited ${formatZkUSD(data.amount ?? 0)} zkUSD to SP`;
    case 'sp_withdrawal':
      return `${addr} withdrew ${formatZkUSD(data.amount ?? 0)} zkUSD from SP`;
    case 'price_update':
      return `BTC price updated to $${data.price?.toLocaleString()}`;
    case 'system_update':
      return data.message ?? 'System update';
    default:
      return 'Unknown activity';
  }
}

// ============================================================================
// Activity Item Component
// ============================================================================

interface ActivityItemProps {
  event: ActivityEvent;
  isNew?: boolean;
}

function ActivityItem({ event, isNew = false }: ActivityItemProps) {
  const config = ACTIVITY_CONFIG[event.type];

  return (
    <motion.div
      initial={{ opacity: 0, x: -20, height: 0 }}
      animate={{ opacity: 1, x: 0, height: 'auto' }}
      exit={{ opacity: 0, x: 20, height: 0 }}
      transition={{ duration: 0.3 }}
      className={cn(
        'relative pl-6 py-3 rounded-lg transition-colors',
        isNew && 'bg-zinc-900/50'
      )}
    >
      {/* Timeline dot */}
      <div
        className={cn(
          'absolute left-0 top-[18px] w-2.5 h-2.5 rounded-full z-10',
          config.color,
          isNew && 'animate-pulse'
        )}
      />

      {/* Content */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant={config.variant} size="sm">
              {config.label}
            </Badge>
            {event.type === 'liquidation' && (
              <Badge variant="danger" size="sm" className="animate-pulse">
                Alert
              </Badge>
            )}
          </div>

          <p className="text-sm text-zinc-300 mt-1 truncate">
            {getActivityDescription(event)}
          </p>

          {/* Details row */}
          <div className="flex items-center gap-2 mt-1 text-xs text-zinc-600">
            <span>{formatRelativeTime(event.timestamp)}</span>
            {event.data.txid && (
              <>
                <span className="text-zinc-700">|</span>
                <span className="font-mono text-zinc-500">
                  {truncateTxId(event.data.txid, 6)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Amounts */}
        <div className="shrink-0 text-right">
          {event.data.collateral !== undefined && event.data.collateral !== 0 && (
            <p className="text-sm font-mono text-zinc-400">
              {event.data.collateral > 0 ? '+' : ''}
              {formatBTC(event.data.collateral)} BTC
            </p>
          )}
          {event.data.debt !== undefined && event.data.debt !== 0 && (
            <p className="text-sm font-mono text-amber-400">
              {event.data.debt > 0 ? '+' : ''}
              {formatZkUSD(event.data.debt)} zkUSD
            </p>
          )}
          {event.data.amount !== undefined && (
            <p className="text-sm font-mono text-amber-400">
              {formatZkUSD(event.data.amount)} zkUSD
            </p>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ============================================================================
// Activity Feed Component
// ============================================================================

export function TestnetActivityFeed({
  activities,
  maxItems = 20,
  showFilters = true,
  className,
}: ActivityFeedProps) {
  const [filter, setFilter] = useState<ActivityType | 'all'>('all');
  const [recentIds, setRecentIds] = useState<Set<string>>(new Set());

  // Track new items for animation
  const markAsNew = useCallback((id: string) => {
    setRecentIds((prev) => new Set([...prev, id]));
    setTimeout(() => {
      setRecentIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 3000);
  }, []);

  const filteredActivities = activities
    .filter((a) => filter === 'all' || a.type === filter)
    .slice(0, maxItems);

  const filterOptions: Array<{ value: ActivityType | 'all'; label: string }> = [
    { value: 'all', label: 'All' },
    { value: 'vault_opened', label: 'Vault Opens' },
    { value: 'vault_adjusted', label: 'Adjustments' },
    { value: 'liquidation', label: 'Liquidations' },
    { value: 'sp_deposit', label: 'SP Deposits' },
  ];

  return (
    <div className={cn('', className)}>
      {/* Filters */}
      {showFilters && (
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          {filterOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setFilter(option.value)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-full transition-colors',
                filter === option.value
                  ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                  : 'bg-zinc-800 text-zinc-400 border border-zinc-700 hover:border-zinc-600'
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      {/* Activity List */}
      <div className="relative">
        {/* Timeline line */}
        <div className="absolute left-[4px] top-4 bottom-4 w-px bg-zinc-800" />

        {filteredActivities.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-zinc-500">No activity yet</p>
            <p className="text-xs text-zinc-600 mt-1">
              Transactions will appear here in real-time
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <AnimatePresence initial={false}>
              {filteredActivities.map((event) => (
                <ActivityItem
                  key={event.id}
                  event={event}
                  isNew={recentIds.has(event.id)}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Live indicator */}
      <div className="flex items-center justify-center gap-2 mt-4 pt-4 border-t border-zinc-800">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
        </span>
        <span className="text-xs text-zinc-500">Live updates</span>
      </div>
    </div>
  );
}
