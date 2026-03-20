'use client';

import {
  generateActionId,
  getPointsForAction,
  getStoredActions,
  getStoredUserStats,
  storeAction,
  storeUserStats,
  type ActionType,
  type BugSeverity,
  type LeaderboardResponse,
  type TestnetAction,
  type UserRewards,
  type UserStatsResponse,
} from '@/lib/testnet-rewards';
import { useWalletAddress } from '@/stores/wallet';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';

// ============================================================================
// Types
// ============================================================================

export interface UseTestnetRewardsReturn {
  // Leaderboard
  leaderboard: LeaderboardResponse | null;
  isLoadingLeaderboard: boolean;
  refreshLeaderboard: () => void;

  // User stats
  userStats: UserStatsResponse | null;
  isLoadingStats: boolean;
  refreshStats: () => void;

  // Actions
  trackAction: (type: ActionType, txHash?: string, metadata?: Record<string, unknown>) => Promise<void>;
  trackBugReport: (severity: BugSeverity, description: string) => Promise<void>;

  // Notifications
  lastPointsEarned: number | null;
  clearNotification: () => void;

  // Local state
  localActions: TestnetAction[];
  localPoints: number;
}

// ============================================================================
// API Functions
// ============================================================================

async function fetchLeaderboard(address?: string | null): Promise<LeaderboardResponse> {
  const url = new URL('/api/testnet/leaderboard', window.location.origin);
  url.searchParams.set('limit', '100');
  if (address) {
    url.searchParams.set('address', address);
  }

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error('Failed to fetch leaderboard');
  }
  return response.json();
}

async function fetchUserStats(address: string): Promise<UserStatsResponse> {
  const response = await fetch(`/api/testnet/stats/${address}`);
  if (!response.ok) {
    throw new Error('Failed to fetch user stats');
  }
  return response.json();
}

async function recordAction(
  address: string,
  action: TestnetAction
): Promise<{ success: boolean; totalPoints: number; rank: number }> {
  const response = await fetch(`/api/testnet/stats/${address}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });

  if (!response.ok) {
    throw new Error('Failed to record action');
  }
  return response.json();
}

// ============================================================================
// Hook
// ============================================================================

export function useTestnetRewards(): UseTestnetRewardsReturn {
  const { address } = useWalletAddress();
  const queryClient = useQueryClient();

  // Local state for optimistic updates and offline support
  const [localActions, setLocalActions] = useState<TestnetAction[]>([]);
  const [localPoints, setLocalPoints] = useState(0);
  const [lastPointsEarned, setLastPointsEarned] = useState<number | null>(null);

  // Initialize local state from storage
  useEffect(() => {
    if (address) {
      const storedActions = getStoredActions(address);
      setLocalActions(storedActions);
      setLocalPoints(storedActions.reduce((sum, a) => sum + a.points, 0));
    }
  }, [address]);

  // Fetch leaderboard
  const {
    data: leaderboard,
    isLoading: isLoadingLeaderboard,
    refetch: refreshLeaderboard,
  } = useQuery({
    queryKey: ['testnet', 'leaderboard', address],
    queryFn: () => fetchLeaderboard(address),
    staleTime: 30 * 1000, // 30 seconds
    refetchInterval: 60 * 1000, // Refresh every minute
  });

  // Fetch user stats
  const {
    data: userStats,
    isLoading: isLoadingStats,
    refetch: refreshStats,
  } = useQuery({
    queryKey: ['testnet', 'stats', address],
    queryFn: () => fetchUserStats(address!),
    enabled: !!address,
    staleTime: 10 * 1000, // 10 seconds
  });

  // Track action
  const trackAction = useCallback(
    async (type: ActionType, txHash?: string, metadata?: Record<string, unknown>) => {
      if (!address) {
        console.warn('[TestnetRewards] Cannot track action: no wallet connected');
        return;
      }

      const points = getPointsForAction(type);
      const action: TestnetAction = {
        id: generateActionId(),
        type,
        userId: address,
        timestamp: Date.now(),
        txHash,
        points,
        metadata,
      };

      // Optimistic update
      setLocalActions((prev) => [action, ...prev]);
      setLocalPoints((prev) => prev + points);
      setLastPointsEarned(points);

      // Store locally
      storeAction(action);

      // Sync with server
      try {
        await recordAction(address, action);

        // Invalidate queries to refresh data
        queryClient.invalidateQueries({ queryKey: ['testnet', 'leaderboard'] });
        queryClient.invalidateQueries({ queryKey: ['testnet', 'stats', address] });
      } catch (error) {
        console.error('[TestnetRewards] Failed to sync action:', error);
        // Action is still stored locally, will be synced later
      }

      // Auto-clear notification after 3 seconds
      setTimeout(() => {
        setLastPointsEarned(null);
      }, 3000);
    },
    [address, queryClient]
  );

  // Track bug report
  const trackBugReport = useCallback(
    async (severity: BugSeverity, description: string) => {
      if (!address) {
        console.warn('[TestnetRewards] Cannot track bug report: no wallet connected');
        return;
      }

      const points = getPointsForAction('bug_report', severity);
      const action: TestnetAction = {
        id: generateActionId(),
        type: 'bug_report',
        userId: address,
        timestamp: Date.now(),
        points,
        metadata: { severity, description },
      };

      // Optimistic update
      setLocalActions((prev) => [action, ...prev]);
      setLocalPoints((prev) => prev + points);
      setLastPointsEarned(points);

      // Store locally
      storeAction(action);

      // Sync with server
      try {
        await recordAction(address, action);
        queryClient.invalidateQueries({ queryKey: ['testnet'] });
      } catch (error) {
        console.error('[TestnetRewards] Failed to sync bug report:', error);
      }

      setTimeout(() => {
        setLastPointsEarned(null);
      }, 3000);
    },
    [address, queryClient]
  );

  // Clear notification
  const clearNotification = useCallback(() => {
    setLastPointsEarned(null);
  }, []);

  return {
    // Leaderboard
    leaderboard: leaderboard || null,
    isLoadingLeaderboard,
    refreshLeaderboard: () => refreshLeaderboard(),

    // User stats
    userStats: userStats || null,
    isLoadingStats,
    refreshStats: () => refreshStats(),

    // Actions
    trackAction,
    trackBugReport,

    // Notifications
    lastPointsEarned,
    clearNotification,

    // Local state
    localActions,
    localPoints,
  };
}

// ============================================================================
// Points Notification Component (can be used anywhere)
// ============================================================================

export function usePointsNotification() {
  const { lastPointsEarned, clearNotification } = useTestnetRewards();
  return { points: lastPointsEarned, clear: clearNotification };
}
