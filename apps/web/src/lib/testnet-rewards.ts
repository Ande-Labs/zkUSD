// ============================================================================
// Testnet Rewards Tracking System
// ============================================================================
// Track user actions and assign points for testnet rewards program
// Points will be used to determine token allocation at mainnet launch

// ============================================================================
// Types
// ============================================================================

export type ActionType =
  | 'open_vault'
  | 'close_vault'
  | 'adjust_vault'
  | 'deposit_sp'
  | 'withdraw_sp'
  | 'liquidate'
  | 'bug_report';

export type BugSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface TestnetAction {
  id: string;
  type: ActionType;
  userId: string;
  timestamp: number;
  txHash?: string;
  points: number;
  metadata?: Record<string, unknown>;
}

export interface UserRewards {
  userId: string;
  address: string;
  totalPoints: number;
  actions: TestnetAction[];
  rank?: number;
  estimatedTokens?: number;
  streak?: number;
  lastActionAt?: number;
}

export interface LeaderboardEntry {
  rank: number;
  address: string;
  totalPoints: number;
  actionCount: number;
  lastActionAt: number;
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  totalParticipants: number;
  totalPointsDistributed: number;
  userRank?: number;
  userPoints?: number;
  lastUpdated: number;
}

export interface UserStatsResponse {
  address: string;
  totalPoints: number;
  actions: TestnetAction[];
  rank: number;
  estimatedTokens: number;
  streak: number;
  actionBreakdown: Record<ActionType, number>;
  percentile: number;
}

// ============================================================================
// Point Values
// ============================================================================

export const POINTS = {
  open_vault: 50,
  close_vault: 20,
  adjust_vault: 30,
  deposit_sp: 40,
  withdraw_sp: 20,
  liquidate: 100,
  bug_report_low: 100,
  bug_report_medium: 500,
  bug_report_high: 2000,
  bug_report_critical: 10000,
} as const;

// Streak bonuses (consecutive days of activity)
export const STREAK_BONUSES = {
  3: 1.1, // 10% bonus
  7: 1.25, // 25% bonus
  14: 1.5, // 50% bonus
  30: 2.0, // 100% bonus
} as const;

// First action bonus
export const FIRST_ACTION_BONUS = 100;

// ============================================================================
// Testnet Configuration
// ============================================================================

export const TESTNET_CONFIG = {
  // Testnet end date (configurable)
  endDate: new Date('2025-06-30T23:59:59Z'),

  // Prize pool information
  prizePool: {
    totalTokens: 1_000_000,
    unit: 'zkUSD',
    distribution: {
      top10Percent: 0.5, // 50% to top 10%
      next40Percent: 0.35, // 35% to next 40%
      remaining: 0.15, // 15% to remaining 50%
    },
  },

  // Minimum points to qualify
  minimumPoints: 50,
} as const;

// ============================================================================
// Storage Keys
// ============================================================================

const STORAGE_KEYS = {
  actions: 'zkusd_testnet_actions',
  userStats: 'zkusd_testnet_user_stats',
  lastSync: 'zkusd_testnet_last_sync',
} as const;

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Generate a unique action ID
 */
export function generateActionId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Get points for an action type
 */
export function getPointsForAction(type: ActionType, severity?: BugSeverity): number {
  if (type === 'bug_report' && severity) {
    return POINTS[`bug_report_${severity}` as keyof typeof POINTS];
  }
  return POINTS[type as keyof typeof POINTS] || 0;
}

/**
 * Calculate streak bonus multiplier
 */
export function getStreakMultiplier(streakDays: number): number {
  if (streakDays >= 30) return STREAK_BONUSES[30];
  if (streakDays >= 14) return STREAK_BONUSES[14];
  if (streakDays >= 7) return STREAK_BONUSES[7];
  if (streakDays >= 3) return STREAK_BONUSES[3];
  return 1.0;
}

/**
 * Calculate estimated token allocation based on points
 */
export function estimateTokenAllocation(
  userPoints: number,
  totalPoints: number,
  userRank: number,
  totalParticipants: number
): number {
  if (totalPoints === 0 || userPoints < TESTNET_CONFIG.minimumPoints) return 0;

  const { prizePool } = TESTNET_CONFIG;
  const percentile = (totalParticipants - userRank + 1) / totalParticipants;

  let poolShare: number;
  if (percentile >= 0.9) {
    // Top 10%
    poolShare = prizePool.distribution.top10Percent;
  } else if (percentile >= 0.5) {
    // Next 40%
    poolShare = prizePool.distribution.next40Percent;
  } else {
    // Remaining 50%
    poolShare = prizePool.distribution.remaining;
  }

  // Calculate individual share based on points within tier
  const tierShare = (userPoints / totalPoints) * poolShare;
  return Math.floor(tierShare * prizePool.totalTokens);
}

/**
 * Format points with appropriate suffix
 */
export function formatPoints(points: number): string {
  if (points >= 1000000) {
    return `${(points / 1000000).toFixed(1)}M`;
  }
  if (points >= 1000) {
    return `${(points / 1000).toFixed(1)}K`;
  }
  return points.toLocaleString();
}

/**
 * Get time remaining until testnet ends
 */
export function getTimeRemaining(): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isEnded: boolean;
} {
  const now = Date.now();
  const end = TESTNET_CONFIG.endDate.getTime();
  const diff = end - now;

  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, isEnded: true };
  }

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);

  return { days, hours, minutes, seconds, isEnded: false };
}

// ============================================================================
// Local Storage Helpers
// ============================================================================

/**
 * Get actions from local storage
 */
export function getStoredActions(userId: string): TestnetAction[] {
  if (typeof window === 'undefined') return [];

  try {
    const stored = localStorage.getItem(STORAGE_KEYS.actions);
    if (!stored) return [];

    const allActions = JSON.parse(stored) as TestnetAction[];
    return allActions.filter((a) => a.userId === userId);
  } catch {
    return [];
  }
}

/**
 * Store a new action locally
 */
export function storeAction(action: TestnetAction): void {
  if (typeof window === 'undefined') return;

  try {
    const stored = localStorage.getItem(STORAGE_KEYS.actions);
    const actions: TestnetAction[] = stored ? JSON.parse(stored) : [];
    actions.push(action);
    localStorage.setItem(STORAGE_KEYS.actions, JSON.stringify(actions));
  } catch (error) {
    console.error('[TestnetRewards] Failed to store action:', error);
  }
}

/**
 * Get user stats from local storage
 */
export function getStoredUserStats(userId: string): UserRewards | null {
  if (typeof window === 'undefined') return null;

  try {
    const stored = localStorage.getItem(`${STORAGE_KEYS.userStats}_${userId}`);
    if (!stored) return null;
    return JSON.parse(stored) as UserRewards;
  } catch {
    return null;
  }
}

/**
 * Store user stats locally
 */
export function storeUserStats(stats: UserRewards): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem(`${STORAGE_KEYS.userStats}_${stats.userId}`, JSON.stringify(stats));
  } catch (error) {
    console.error('[TestnetRewards] Failed to store user stats:', error);
  }
}

// ============================================================================
// Action Descriptions (for UI)
// ============================================================================

export const ACTION_DESCRIPTIONS: Record<
  ActionType,
  { title: string; description: string; icon: string }
> = {
  open_vault: {
    title: 'Open Vault',
    description: 'Create a new collateralized vault and mint zkUSD',
    icon: 'plus-circle',
  },
  close_vault: {
    title: 'Close Vault',
    description: 'Repay debt and close your vault',
    icon: 'x-circle',
  },
  adjust_vault: {
    title: 'Adjust Vault',
    description: 'Add/remove collateral or adjust debt',
    icon: 'sliders',
  },
  deposit_sp: {
    title: 'Deposit to Stability Pool',
    description: 'Provide zkUSD liquidity to the stability pool',
    icon: 'arrow-down-circle',
  },
  withdraw_sp: {
    title: 'Withdraw from Stability Pool',
    description: 'Remove zkUSD from the stability pool',
    icon: 'arrow-up-circle',
  },
  liquidate: {
    title: 'Liquidate Vault',
    description: 'Liquidate an undercollateralized vault',
    icon: 'zap',
  },
  bug_report: {
    title: 'Bug Report',
    description: 'Report a bug or security vulnerability',
    icon: 'bug',
  },
};
