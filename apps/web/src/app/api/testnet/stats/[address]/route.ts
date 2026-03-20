import { NextResponse } from 'next/server';
import type { ActionType, TestnetAction, UserStatsResponse } from '@/lib/testnet-rewards';
import {
  estimateTokenAllocation,
  getPointsForAction,
  POINTS,
  TESTNET_CONFIG,
} from '@/lib/testnet-rewards';

// ============================================================================
// Types
// ============================================================================

interface StoredUserData {
  address: string;
  actions: TestnetAction[];
  totalPoints: number;
  lastActionAt: number;
  streak: number;
}

// ============================================================================
// In-Memory Storage (shared with leaderboard route in production via DB)
// ============================================================================

// For demo purposes, we simulate user data
// In production, this would query a shared database
const userDataStore = new Map<string, StoredUserData>();

// Generate sample actions for demo users
function generateSampleActions(address: string, totalPoints: number): TestnetAction[] {
  const actions: TestnetAction[] = [];
  const actionTypes: ActionType[] = [
    'open_vault',
    'adjust_vault',
    'deposit_sp',
    'close_vault',
    'withdraw_sp',
  ];
  let remainingPoints = totalPoints;
  let timestamp = Date.now() - 1000 * 60 * 60 * 24 * 7; // Start a week ago

  while (remainingPoints > 0) {
    const actionType = actionTypes[Math.floor(Math.random() * actionTypes.length)];
    const points = getPointsForAction(actionType);

    if (points <= remainingPoints) {
      actions.push({
        id: `${timestamp}-${Math.random().toString(36).substr(2, 9)}`,
        type: actionType,
        userId: address,
        timestamp,
        points,
        txHash: `${Math.random().toString(16).substr(2, 64)}`,
      });
      remainingPoints -= points;
      timestamp += 1000 * 60 * 60 * Math.random() * 12; // Random interval up to 12 hours
    } else {
      break;
    }
  }

  return actions.sort((a, b) => b.timestamp - a.timestamp);
}

// Demo users with approximate points
const DEMO_USERS: { address: string; totalPoints: number; streak: number }[] = [
  { address: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', totalPoints: 15420, streak: 12 },
  { address: 'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0g', totalPoints: 12850, streak: 8 },
  { address: 'tb1q0ht9tyks4vh7p5p904t340cr9nvahy7u3re7zg', totalPoints: 11200, streak: 15 },
  { address: 'tb1qp8f842ywwr9h5rdxyzggex7q3trvvvaarfssxc', totalPoints: 9800, streak: 5 },
  { address: 'tb1qm34lsc65zpw79lxes69zkqmk6ee3ewf0j77s3h', totalPoints: 8650, streak: 7 },
  { address: 'tb1qhk5tp2x9ckj90qx8x2w8rfklpqp48k8u8wnzgr', totalPoints: 7420, streak: 3 },
  { address: 'tb1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el', totalPoints: 6300, streak: 4 },
  { address: 'tb1qqzh3svf7mxqxy9kwt7qr0gvmf2pmmkkrly9gtw', totalPoints: 5150, streak: 2 },
  { address: 'tb1qn9d5xj8r5krqw3c8xkhjxq9q3e9xcxnqp0q4y8', totalPoints: 4200, streak: 1 },
  { address: 'tb1qdxlxf5n2y3g5k7hj8m9n0p1q2r3s4t5u6v7w8x', totalPoints: 3100, streak: 0 },
];

// Initialize demo data
function initializeDemoData() {
  if (userDataStore.size === 0) {
    for (const user of DEMO_USERS) {
      const actions = generateSampleActions(user.address, user.totalPoints);
      userDataStore.set(user.address.toLowerCase(), {
        address: user.address,
        actions,
        totalPoints: user.totalPoints,
        lastActionAt: actions[0]?.timestamp || Date.now(),
        streak: user.streak,
      });
    }
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

function calculateActionBreakdown(actions: TestnetAction[]): Record<ActionType, number> {
  const breakdown: Record<ActionType, number> = {
    open_vault: 0,
    close_vault: 0,
    adjust_vault: 0,
    deposit_sp: 0,
    withdraw_sp: 0,
    liquidate: 0,
    bug_report: 0,
  };

  for (const action of actions) {
    breakdown[action.type] = (breakdown[action.type] || 0) + 1;
  }

  return breakdown;
}

function getUserRank(address: string): { rank: number; totalParticipants: number; totalPoints: number } {
  const entries = Array.from(userDataStore.values())
    .sort((a, b) => b.totalPoints - a.totalPoints);

  const normalizedAddress = address.toLowerCase();
  const rank = entries.findIndex((e) => e.address.toLowerCase() === normalizedAddress) + 1;

  return {
    rank: rank || entries.length + 1,
    totalParticipants: entries.length,
    totalPoints: entries.reduce((sum, e) => sum + e.totalPoints, 0),
  };
}

// ============================================================================
// API Route
// ============================================================================

interface RouteParams {
  params: Promise<{
    address: string;
  }>;
}

/**
 * GET /api/testnet/stats/[address]
 *
 * Returns detailed statistics for a specific user
 */
export async function GET(
  request: Request,
  { params }: RouteParams
): Promise<NextResponse<UserStatsResponse | { error: string }>> {
  // Initialize demo data on first request
  initializeDemoData();

  const resolvedParams = await params;
  const { address } = resolvedParams;

  if (!address) {
    return NextResponse.json({ error: 'Address is required' }, { status: 400 });
  }

  const normalizedAddress = address.toLowerCase();

  // Get user data
  let userData = userDataStore.get(normalizedAddress);

  // If user not found, create empty profile
  if (!userData) {
    userData = {
      address,
      actions: [],
      totalPoints: 0,
      lastActionAt: 0,
      streak: 0,
    };
    // Don't store - just return empty profile
  }

  // Get rank info
  const { rank, totalParticipants, totalPoints: allUsersPoints } = getUserRank(address);

  // Calculate percentile
  const percentile =
    totalParticipants > 0 ? ((totalParticipants - rank + 1) / totalParticipants) * 100 : 0;

  // Calculate estimated tokens
  const estimatedTokens = estimateTokenAllocation(
    userData.totalPoints,
    allUsersPoints,
    rank,
    totalParticipants
  );

  // Build response
  const response: UserStatsResponse = {
    address: userData.address || address,
    totalPoints: userData.totalPoints,
    actions: userData.actions.slice(0, 50), // Limit to last 50 actions
    rank,
    estimatedTokens,
    streak: userData.streak,
    actionBreakdown: calculateActionBreakdown(userData.actions),
    percentile: Math.round(percentile * 10) / 10,
  };

  return NextResponse.json(response, {
    headers: {
      'Cache-Control': 'private, max-age=10, stale-while-revalidate=30',
    },
  });
}

/**
 * POST /api/testnet/stats/[address]
 *
 * Record a new action for the user
 */
export async function POST(
  request: Request,
  { params }: RouteParams
): Promise<NextResponse> {
  // Initialize demo data
  initializeDemoData();

  const resolvedParams = await params;
  const { address } = resolvedParams;

  if (!address) {
    return NextResponse.json({ error: 'Address is required' }, { status: 400 });
  }

  try {
    const body = (await request.json()) as {
      action: TestnetAction;
    };

    const { action } = body;

    if (!action || !action.type) {
      return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
    }

    const normalizedAddress = address.toLowerCase();

    // Get or create user data
    let userData = userDataStore.get(normalizedAddress);

    if (!userData) {
      userData = {
        address,
        actions: [],
        totalPoints: 0,
        lastActionAt: 0,
        streak: 0,
      };
    }

    // Check streak
    const oneDayAgo = Date.now() - 1000 * 60 * 60 * 24;
    const twoDaysAgo = Date.now() - 1000 * 60 * 60 * 48;

    if (userData.lastActionAt >= oneDayAgo) {
      // Already had action today, streak continues
    } else if (userData.lastActionAt >= twoDaysAgo) {
      // Last action was yesterday, increment streak
      userData.streak += 1;
    } else {
      // Streak broken, reset
      userData.streak = 1;
    }

    // Add action
    const newAction: TestnetAction = {
      ...action,
      id: action.id || `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      userId: address,
      timestamp: Date.now(),
    };

    userData.actions.unshift(newAction);
    userData.totalPoints += action.points;
    userData.lastActionAt = newAction.timestamp;

    // Store
    userDataStore.set(normalizedAddress, userData);

    // Get updated rank
    const { rank } = getUserRank(address);

    return NextResponse.json({
      success: true,
      totalPoints: userData.totalPoints,
      rank,
      streak: userData.streak,
      pointsEarned: action.points,
    });
  } catch (error) {
    console.error('[Stats API] Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
