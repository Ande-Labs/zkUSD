'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// ============================================================================
// Types
// ============================================================================

export type ActivityType =
  | 'vault_opened'
  | 'vault_closed'
  | 'vault_adjusted'
  | 'liquidation'
  | 'sp_deposit'
  | 'sp_withdrawal'
  | 'price_update'
  | 'system_update';

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  timestamp: number;
  data: {
    address?: string;
    txid?: string;
    amount?: number;
    collateral?: number;
    debt?: number;
    icr?: number;
    price?: number;
    message?: string;
  };
}

export interface ProtocolMetrics {
  tvl: number; // Total BTC locked in sats
  tvlUsd: number;
  totalSupply: bigint;
  activeVaults: number;
  stabilityPoolSize: bigint;
  btcPrice: number;
  globalCR: number; // System collateral ratio in %
  avgICR: number; // Average individual CR in %
  liquidationsToday: number;
  transactionsToday: number;
}

export interface ServiceStatus {
  name: string;
  status: 'operational' | 'degraded' | 'outage';
  responseTime?: number;
  lastChecked: number;
}

export interface SystemHealth {
  overall: 'healthy' | 'warning' | 'critical';
  score: number; // 0-100
  services: ServiceStatus[];
  alerts: Array<{
    level: 'info' | 'warning' | 'critical';
    message: string;
    timestamp: number;
  }>;
}

export interface TestnetUpdate {
  type: 'metrics' | 'activity' | 'health' | 'connected' | 'disconnected';
  payload: ProtocolMetrics | ActivityEvent | SystemHealth | null;
  timestamp: number;
}

// ============================================================================
// Mock Data Generator (simulates WebSocket updates)
// ============================================================================

function generateMockMetrics(prevMetrics?: ProtocolMetrics): ProtocolMetrics {
  const btcPrice = prevMetrics
    ? prevMetrics.btcPrice * (1 + (Math.random() - 0.5) * 0.002) // +/- 0.1% fluctuation
    : 95000 + Math.random() * 5000;

  const tvl = prevMetrics
    ? prevMetrics.tvl + Math.floor((Math.random() - 0.4) * 1000000) // Slight upward bias
    : 50000000 + Math.floor(Math.random() * 10000000);

  const tvlBtc = tvl / 100000000;
  const tvlUsd = tvlBtc * btcPrice;

  const totalSupply = prevMetrics
    ? prevMetrics.totalSupply + BigInt(Math.floor((Math.random() - 0.3) * 100000000))
    : BigInt(250000 * 100000000);

  const activeVaults = prevMetrics
    ? Math.max(1, prevMetrics.activeVaults + (Math.random() > 0.7 ? 1 : Math.random() > 0.9 ? -1 : 0))
    : 42 + Math.floor(Math.random() * 20);

  const stabilityPoolSize = prevMetrics
    ? prevMetrics.stabilityPoolSize + BigInt(Math.floor((Math.random() - 0.5) * 50000000))
    : BigInt(100000 * 100000000);

  const debtUsd = Number(totalSupply) / 100000000;
  const globalCR = debtUsd > 0 ? (tvlUsd / debtUsd) * 100 : 0;
  const avgICR = 150 + Math.random() * 50; // 150-200%

  return {
    tvl,
    tvlUsd,
    totalSupply,
    activeVaults,
    stabilityPoolSize,
    btcPrice,
    globalCR,
    avgICR,
    liquidationsToday: Math.floor(Math.random() * 5),
    transactionsToday: prevMetrics
      ? prevMetrics.transactionsToday + (Math.random() > 0.7 ? 1 : 0)
      : 15 + Math.floor(Math.random() * 30),
  };
}

function generateMockActivity(): ActivityEvent {
  const types: ActivityType[] = [
    'vault_opened',
    'vault_closed',
    'vault_adjusted',
    'sp_deposit',
    'sp_withdrawal',
    'liquidation',
  ];
  const weights = [0.3, 0.1, 0.25, 0.2, 0.1, 0.05];

  let rand = Math.random();
  let typeIndex = 0;
  for (let i = 0; i < weights.length; i++) {
    rand -= weights[i];
    if (rand <= 0) {
      typeIndex = i;
      break;
    }
  }

  const type = types[typeIndex];
  const address = `0x${Math.random().toString(16).slice(2, 10)}...${Math.random().toString(16).slice(2, 6)}`;
  const txid = Math.random().toString(16).slice(2, 66);

  const baseData = { address, txid };

  switch (type) {
    case 'vault_opened':
      return {
        id: crypto.randomUUID(),
        type,
        timestamp: Date.now(),
        data: {
          ...baseData,
          collateral: Math.floor(10000000 + Math.random() * 90000000), // 0.1-1 BTC
          debt: Math.floor(5000 + Math.random() * 45000) * 100000000, // 5k-50k zkUSD
          icr: 150 + Math.random() * 100,
        },
      };
    case 'vault_closed':
      return {
        id: crypto.randomUUID(),
        type,
        timestamp: Date.now(),
        data: {
          ...baseData,
          collateral: Math.floor(10000000 + Math.random() * 50000000),
        },
      };
    case 'vault_adjusted':
      return {
        id: crypto.randomUUID(),
        type,
        timestamp: Date.now(),
        data: {
          ...baseData,
          collateral: Math.floor(-20000000 + Math.random() * 40000000),
          debt: Math.floor(-10000 + Math.random() * 20000) * 100000000,
        },
      };
    case 'sp_deposit':
    case 'sp_withdrawal':
      return {
        id: crypto.randomUUID(),
        type,
        timestamp: Date.now(),
        data: {
          ...baseData,
          amount: Math.floor(1000 + Math.random() * 9000) * 100000000,
        },
      };
    case 'liquidation':
      return {
        id: crypto.randomUUID(),
        type,
        timestamp: Date.now(),
        data: {
          ...baseData,
          collateral: Math.floor(5000000 + Math.random() * 20000000),
          debt: Math.floor(3000 + Math.random() * 15000) * 100000000,
          icr: 100 + Math.random() * 10,
        },
      };
    default:
      return {
        id: crypto.randomUUID(),
        type: 'system_update',
        timestamp: Date.now(),
        data: { message: 'System update' },
      };
  }
}

function generateMockHealth(): SystemHealth {
  const services: ServiceStatus[] = [
    {
      name: 'Bitcoin API',
      status: Math.random() > 0.05 ? 'operational' : 'degraded',
      responseTime: 100 + Math.floor(Math.random() * 200),
      lastChecked: Date.now(),
    },
    {
      name: 'Charms Prover',
      status: Math.random() > 0.1 ? 'operational' : Math.random() > 0.5 ? 'degraded' : 'outage',
      responseTime: 500 + Math.floor(Math.random() * 1500),
      lastChecked: Date.now(),
    },
    {
      name: 'Price Oracle',
      status: Math.random() > 0.02 ? 'operational' : 'degraded',
      responseTime: 50 + Math.floor(Math.random() * 150),
      lastChecked: Date.now(),
    },
  ];

  const hasOutage = services.some((s) => s.status === 'outage');
  const hasDegraded = services.some((s) => s.status === 'degraded');

  const overall = hasOutage ? 'critical' : hasDegraded ? 'warning' : 'healthy';
  const score = hasOutage ? 30 + Math.random() * 20 : hasDegraded ? 60 + Math.random() * 20 : 85 + Math.random() * 15;

  const alerts: SystemHealth['alerts'] = [];
  if (hasOutage) {
    alerts.push({
      level: 'critical',
      message: 'Service outage detected - some operations may be unavailable',
      timestamp: Date.now(),
    });
  }
  if (hasDegraded) {
    alerts.push({
      level: 'warning',
      message: 'Degraded performance detected - operations may be slower than usual',
      timestamp: Date.now(),
    });
  }

  return { overall, score, services, alerts };
}

// ============================================================================
// Hooks
// ============================================================================

interface UseTestnetUpdatesOptions {
  /** Update interval in milliseconds (default: 5000) */
  metricsInterval?: number;
  /** Activity generation interval (default: 8000) */
  activityInterval?: number;
  /** Health check interval (default: 30000) */
  healthInterval?: number;
  /** Enable mock data generation */
  enableMockData?: boolean;
}

interface UseTestnetUpdatesResult {
  metrics: ProtocolMetrics | null;
  activities: ActivityEvent[];
  health: SystemHealth | null;
  isConnected: boolean;
  error: Error | null;
  clearActivities: () => void;
}

/**
 * Subscribe to real-time testnet updates.
 * Currently uses mock data generation to simulate WebSocket updates.
 * Can be replaced with actual WebSocket connection when backend is ready.
 */
export function useTestnetUpdates(options: UseTestnetUpdatesOptions = {}): UseTestnetUpdatesResult {
  const {
    metricsInterval = 5000,
    activityInterval = 8000,
    healthInterval = 30000,
    enableMockData = true,
  } = options;

  const [metrics, setMetrics] = useState<ProtocolMetrics | null>(null);
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const metricsRef = useRef<ProtocolMetrics | null>(null);

  const clearActivities = useCallback(() => {
    setActivities([]);
  }, []);

  useEffect(() => {
    if (!enableMockData) {
      // TODO: Implement actual WebSocket connection
      // const ws = new WebSocket(TESTNET_WS_URL);
      // ws.onmessage = (event) => { ... };
      return;
    }

    // Simulate connection
    setIsConnected(true);
    setError(null);

    // Initial data
    const initialMetrics = generateMockMetrics();
    metricsRef.current = initialMetrics;
    setMetrics(initialMetrics);
    setHealth(generateMockHealth());

    // Metrics updates
    const metricsTimer = setInterval(() => {
      const newMetrics = generateMockMetrics(metricsRef.current ?? undefined);
      metricsRef.current = newMetrics;
      setMetrics(newMetrics);
    }, metricsInterval);

    // Activity updates
    const activityTimer = setInterval(() => {
      const newActivity = generateMockActivity();
      setActivities((prev) => [newActivity, ...prev].slice(0, 50)); // Keep last 50
    }, activityInterval);

    // Health updates
    const healthTimer = setInterval(() => {
      setHealth(generateMockHealth());
    }, healthInterval);

    return () => {
      clearInterval(metricsTimer);
      clearInterval(activityTimer);
      clearInterval(healthTimer);
      setIsConnected(false);
    };
  }, [enableMockData, metricsInterval, activityInterval, healthInterval]);

  return {
    metrics,
    activities,
    health,
    isConnected,
    error,
    clearActivities,
  };
}

// ============================================================================
// Historical Data Hook (for charts)
// ============================================================================

export interface HistoricalDataPoint {
  timestamp: number;
  tvl: number;
  supply: number;
  vaults: number;
  liquidations: number;
}

interface UseHistoricalDataOptions {
  /** Number of data points to generate */
  points?: number;
  /** Time range in hours */
  hours?: number;
}

/**
 * Get historical data for charts.
 * Currently returns mock data. Replace with API call when available.
 */
export function useHistoricalData(options: UseHistoricalDataOptions = {}) {
  const { points = 24, hours = 24 } = options;

  const [data, setData] = useState<HistoricalDataPoint[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Generate mock historical data
    const now = Date.now();
    const interval = (hours * 60 * 60 * 1000) / points;

    const historicalData: HistoricalDataPoint[] = [];
    let baseTvl = 45000000; // Start at 0.45 BTC
    let baseSupply = 200000 * 100000000; // Start at 200k zkUSD
    let baseVaults = 35;

    for (let i = points - 1; i >= 0; i--) {
      const timestamp = now - i * interval;

      // Add some variation
      baseTvl = Math.max(10000000, baseTvl + (Math.random() - 0.45) * 2000000);
      baseSupply = Math.max(50000 * 100000000, baseSupply + (Math.random() - 0.45) * 5000 * 100000000);
      baseVaults = Math.max(10, baseVaults + (Math.random() > 0.7 ? 1 : Math.random() > 0.9 ? -1 : 0));

      historicalData.push({
        timestamp,
        tvl: Math.floor(baseTvl),
        supply: Math.floor(baseSupply),
        vaults: baseVaults,
        liquidations: Math.random() > 0.8 ? Math.floor(Math.random() * 3) : 0,
      });
    }

    setData(historicalData);
    setIsLoading(false);
  }, [points, hours]);

  return { data, isLoading };
}
