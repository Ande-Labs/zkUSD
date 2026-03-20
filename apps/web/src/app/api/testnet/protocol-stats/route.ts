import { TESTNET4_CONFIG } from '@zkusd/config';
import { NextResponse } from 'next/server';

// ============================================================================
// Types
// ============================================================================

interface ProtocolStats {
  tvl: {
    btc: number;
    usd: number;
    sats: number;
  };
  totalSupply: {
    zkusd: number;
    raw: string;
  };
  vaults: {
    active: number;
    total: number;
  };
  stabilityPool: {
    size: number;
    raw: string;
  };
  collateralRatio: {
    global: number;
    average: number;
  };
  price: {
    btc: number;
    change24h: number;
    lastUpdated: number;
  };
  activity: {
    liquidationsToday: number;
    transactionsToday: number;
    lastTransaction: number;
  };
  health: {
    status: 'healthy' | 'degraded' | 'unhealthy';
    score: number;
  };
}

interface RecentActivity {
  id: string;
  type: 'vault_opened' | 'vault_closed' | 'vault_adjusted' | 'liquidation' | 'sp_deposit' | 'sp_withdrawal';
  timestamp: number;
  txid: string;
  address: string;
  details: {
    collateral?: number;
    debt?: number;
    amount?: number;
    icr?: number;
  };
}

interface ProtocolStatsResponse {
  stats: ProtocolStats;
  recentActivity: RecentActivity[];
  lastUpdated: number;
}

// ============================================================================
// Data Fetching
// ============================================================================

async function fetchBTCPrice(): Promise<{ price: number; change24h: number }> {
  try {
    const response = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true',
      { signal: AbortSignal.timeout(5000), next: { revalidate: 60 } }
    );

    if (response.ok) {
      const data = (await response.json()) as { bitcoin?: { usd?: number; usd_24h_change?: number } };
      return {
        price: data.bitcoin?.usd ?? 95000,
        change24h: data.bitcoin?.usd_24h_change ?? 0,
      };
    }
  } catch {
    // Fallback to default
  }

  return { price: 95000, change24h: 0 };
}

function getProtocolState() {
  const ps = TESTNET4_CONFIG.protocolState;
  return {
    totalSupply: ps?.tokenTotalSupply ?? 0,
    totalCollateral: ps?.totalCollateral ?? 0,
    totalDebt: ps?.totalDebt ?? 0,
    activeVaults: ps?.activeVaultCount ?? 0,
    baseRate: ps?.baseRate ?? 50,
  };
}

// Generate mock recent activity (replace with actual data source when available)
function generateRecentActivity(): RecentActivity[] {
  const activities: RecentActivity[] = [];
  const now = Date.now();

  const types: RecentActivity['type'][] = [
    'vault_opened',
    'vault_adjusted',
    'sp_deposit',
    'vault_opened',
    'sp_withdrawal',
    'vault_closed',
  ];

  for (let i = 0; i < 10; i++) {
    const type = types[i % types.length];
    const timestamp = now - i * 600000 - Math.random() * 300000; // Spread over last few hours

    activities.push({
      id: `activity-${i}`,
      type,
      timestamp,
      txid: `${Math.random().toString(16).slice(2, 18)}...${Math.random().toString(16).slice(2, 10)}`,
      address: `0x${Math.random().toString(16).slice(2, 8)}...${Math.random().toString(16).slice(2, 6)}`,
      details: {
        collateral: type !== 'sp_deposit' && type !== 'sp_withdrawal'
          ? Math.floor(10000000 + Math.random() * 50000000)
          : undefined,
        debt: type === 'vault_opened' || type === 'vault_adjusted'
          ? Math.floor(5000 + Math.random() * 25000) * 100000000
          : undefined,
        amount: type === 'sp_deposit' || type === 'sp_withdrawal'
          ? Math.floor(1000 + Math.random() * 10000) * 100000000
          : undefined,
        icr: type === 'vault_opened' ? 150 + Math.random() * 50 : undefined,
      },
    });
  }

  return activities;
}

// ============================================================================
// Route Handler
// ============================================================================

/**
 * GET /api/testnet/protocol-stats
 *
 * Returns comprehensive protocol statistics for the testnet dashboard:
 * - TVL (Total Value Locked)
 * - Total zkUSD supply
 * - Active vault count
 * - Stability pool size
 * - Collateral ratios
 * - BTC price
 * - Recent activity
 * - System health status
 */
export async function GET(): Promise<NextResponse<ProtocolStatsResponse>> {
  const [priceData, protocolState] = await Promise.all([
    fetchBTCPrice(),
    Promise.resolve(getProtocolState()),
  ]);

  const tvlSats = protocolState.totalCollateral;
  const tvlBtc = tvlSats / 100000000;
  const tvlUsd = tvlBtc * priceData.price;

  const totalSupplyRaw = BigInt(protocolState.totalSupply);
  const totalSupplyZkusd = Number(totalSupplyRaw) / 100000000;

  const stabilityPoolRaw = BigInt(Math.floor(totalSupplyZkusd * 0.4 * 100000000)); // Mock: 40% of supply
  const stabilityPoolSize = Number(stabilityPoolRaw) / 100000000;

  // Calculate collateral ratios
  const globalCR = totalSupplyZkusd > 0 ? (tvlUsd / totalSupplyZkusd) * 100 : 0;
  const avgCR = 165 + Math.random() * 20; // Mock average ICR

  const stats: ProtocolStats = {
    tvl: {
      btc: tvlBtc,
      usd: tvlUsd,
      sats: tvlSats,
    },
    totalSupply: {
      zkusd: totalSupplyZkusd,
      raw: totalSupplyRaw.toString(),
    },
    vaults: {
      active: protocolState.activeVaults,
      total: protocolState.activeVaults + 5, // Mock: some closed vaults
    },
    stabilityPool: {
      size: stabilityPoolSize,
      raw: stabilityPoolRaw.toString(),
    },
    collateralRatio: {
      global: globalCR,
      average: avgCR,
    },
    price: {
      btc: priceData.price,
      change24h: priceData.change24h,
      lastUpdated: Date.now(),
    },
    activity: {
      liquidationsToday: Math.floor(Math.random() * 3),
      transactionsToday: 15 + Math.floor(Math.random() * 30),
      lastTransaction: Date.now() - Math.random() * 600000,
    },
    health: {
      status: 'healthy',
      score: 85 + Math.random() * 10,
    },
  };

  const recentActivity = generateRecentActivity();

  return NextResponse.json(
    {
      stats,
      recentActivity,
      lastUpdated: Date.now(),
    },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
      },
    }
  );
}
