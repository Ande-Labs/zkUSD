import { NextResponse } from 'next/server';
import type { LeaderboardEntry, LeaderboardResponse, TestnetAction } from '@/lib/testnet-rewards';

// ============================================================================
// In-Memory Storage (would be replaced with database in production)
// ============================================================================

interface StoredUserData {
  address: string;
  actions: TestnetAction[];
  totalPoints: number;
  lastActionAt: number;
}

// In-memory store - in production, this would be a database
const userDataStore = new Map<string, StoredUserData>();

// Seed with some demo data
const DEMO_LEADERBOARD: StoredUserData[] = [
  {
    address: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
    actions: [],
    totalPoints: 15420,
    lastActionAt: Date.now() - 1000 * 60 * 30,
  },
  {
    address: 'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0g',
    actions: [],
    totalPoints: 12850,
    lastActionAt: Date.now() - 1000 * 60 * 45,
  },
  {
    address: 'tb1q0ht9tyks4vh7p5p904t340cr9nvahy7u3re7zg',
    actions: [],
    totalPoints: 11200,
    lastActionAt: Date.now() - 1000 * 60 * 60,
  },
  {
    address: 'tb1qp8f842ywwr9h5rdxyzggex7q3trvvvaarfssxc',
    actions: [],
    totalPoints: 9800,
    lastActionAt: Date.now() - 1000 * 60 * 90,
  },
  {
    address: 'tb1qm34lsc65zpw79lxes69zkqmk6ee3ewf0j77s3h',
    actions: [],
    totalPoints: 8650,
    lastActionAt: Date.now() - 1000 * 60 * 120,
  },
  {
    address: 'tb1qhk5tp2x9ckj90qx8x2w8rfklpqp48k8u8wnzgr',
    actions: [],
    totalPoints: 7420,
    lastActionAt: Date.now() - 1000 * 60 * 180,
  },
  {
    address: 'tb1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el',
    actions: [],
    totalPoints: 6300,
    lastActionAt: Date.now() - 1000 * 60 * 240,
  },
  {
    address: 'tb1qqzh3svf7mxqxy9kwt7qr0gvmf2pmmkkrly9gtw',
    actions: [],
    totalPoints: 5150,
    lastActionAt: Date.now() - 1000 * 60 * 300,
  },
  {
    address: 'tb1qn9d5xj8r5krqw3c8xkhjxq9q3e9xcxnqp0q4y8',
    actions: [],
    totalPoints: 4200,
    lastActionAt: Date.now() - 1000 * 60 * 360,
  },
  {
    address: 'tb1qdxlxf5n2y3g5k7hj8m9n0p1q2r3s4t5u6v7w8x',
    actions: [],
    totalPoints: 3100,
    lastActionAt: Date.now() - 1000 * 60 * 420,
  },
];

// Initialize demo data
if (userDataStore.size === 0) {
  for (const user of DEMO_LEADERBOARD) {
    userDataStore.set(user.address.toLowerCase(), user);
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

function getLeaderboardEntries(): LeaderboardEntry[] {
  const entries: LeaderboardEntry[] = [];

  for (const [, userData] of userDataStore) {
    entries.push({
      rank: 0, // Will be assigned after sorting
      address: userData.address,
      totalPoints: userData.totalPoints,
      actionCount: userData.actions.length,
      lastActionAt: userData.lastActionAt,
    });
  }

  // Sort by points descending
  entries.sort((a, b) => b.totalPoints - a.totalPoints);

  // Assign ranks
  for (let i = 0; i < entries.length; i++) {
    entries[i].rank = i + 1;
  }

  return entries;
}

function getUserRank(address: string): { rank: number; points: number } | null {
  const entries = getLeaderboardEntries();
  const normalizedAddress = address.toLowerCase();

  const userEntry = entries.find((e) => e.address.toLowerCase() === normalizedAddress);

  if (!userEntry) {
    return null;
  }

  return { rank: userEntry.rank, points: userEntry.totalPoints };
}

// ============================================================================
// API Routes
// ============================================================================

/**
 * GET /api/testnet/leaderboard
 *
 * Returns the testnet leaderboard with optional user context
 *
 * Query Parameters:
 * - limit: number of entries to return (default 100, max 1000)
 * - offset: pagination offset (default 0)
 * - address: user address to include rank for (optional)
 */
export async function GET(request: Request): Promise<NextResponse<LeaderboardResponse>> {
  const { searchParams } = new URL(request.url);

  const limit = Math.min(parseInt(searchParams.get('limit') || '100', 10), 1000);
  const offset = parseInt(searchParams.get('offset') || '0', 10);
  const userAddress = searchParams.get('address');

  // Get all entries sorted by points
  const allEntries = getLeaderboardEntries();

  // Paginate
  const paginatedEntries = allEntries.slice(offset, offset + limit);

  // Calculate totals
  const totalParticipants = allEntries.length;
  const totalPointsDistributed = allEntries.reduce((sum, e) => sum + e.totalPoints, 0);

  // Get user rank if address provided
  let userRank: number | undefined;
  let userPoints: number | undefined;

  if (userAddress) {
    const userData = getUserRank(userAddress);
    if (userData) {
      userRank = userData.rank;
      userPoints = userData.points;
    }
  }

  const response: LeaderboardResponse = {
    entries: paginatedEntries,
    totalParticipants,
    totalPointsDistributed,
    userRank,
    userPoints,
    lastUpdated: Date.now(),
  };

  return NextResponse.json(response, {
    headers: {
      'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
    },
  });
}

/**
 * POST /api/testnet/leaderboard
 *
 * Record a new action for a user
 *
 * Body:
 * - address: user wallet address
 * - action: TestnetAction object
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = (await request.json()) as {
      address: string;
      action: TestnetAction;
    };

    const { address, action } = body;

    if (!address || !action) {
      return NextResponse.json({ error: 'Missing address or action' }, { status: 400 });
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
      };
    }

    // Add action
    userData.actions.push(action);
    userData.totalPoints += action.points;
    userData.lastActionAt = action.timestamp;

    // Store updated data
    userDataStore.set(normalizedAddress, userData);

    // Get updated rank
    const rankData = getUserRank(address);

    return NextResponse.json({
      success: true,
      totalPoints: userData.totalPoints,
      rank: rankData?.rank,
      actionCount: userData.actions.length,
    });
  } catch (error) {
    console.error('[Leaderboard API] Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
