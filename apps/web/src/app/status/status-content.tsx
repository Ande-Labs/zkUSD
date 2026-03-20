'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { ServiceStatusCard } from '@/components/status/service-status-card';
import { UptimeChart, type UptimeDataPoint } from '@/components/status/uptime-chart';

interface ServiceCheck {
  name: string;
  displayName: string;
  status: 'pass' | 'fail' | 'warn';
  responseTime?: number;
  message?: string;
  endpoint?: string;
}

interface UptimeEntry {
  timestamp: number;
  status: 'pass' | 'fail' | 'warn';
}

interface HealthData {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: number;
  version: string;
  checks: ServiceCheck[];
  uptime: {
    bitcoin_api: UptimeEntry[];
    charms_prover: UptimeEntry[];
    price_api: UptimeEntry[];
  };
}

const overallStatusConfig = {
  healthy: {
    color: 'bg-green-500',
    bgColor: 'bg-green-500/10',
    borderColor: 'border-green-500/30',
    textColor: 'text-green-400',
    label: 'All Systems Operational',
  },
  degraded: {
    color: 'bg-yellow-500',
    bgColor: 'bg-yellow-500/10',
    borderColor: 'border-yellow-500/30',
    textColor: 'text-yellow-400',
    label: 'Partial System Degradation',
  },
  unhealthy: {
    color: 'bg-red-500',
    bgColor: 'bg-red-500/10',
    borderColor: 'border-red-500/30',
    textColor: 'text-red-400',
    label: 'System Outage Detected',
  },
};

interface StatusContentProps {
  healthData: HealthData | null;
}

export function StatusContent({ healthData: initialData }: StatusContentProps) {
  const [healthData, setHealthData] = useState<HealthData | null>(initialData);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refreshStatus = async () => {
    setIsRefreshing(true);
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (response.ok) {
        const data = await response.json();
        setHealthData(data);
        setLastRefresh(new Date());
      }
    } catch (error) {
      console.error('Failed to refresh status:', error);
    } finally {
      setIsRefreshing(false);
    }
  };

  // Auto-refresh every 30 seconds
  useEffect(() => {
    const interval = setInterval(refreshStatus, 30000);
    return () => clearInterval(interval);
  }, []);

  if (!healthData) {
    return (
      <main className="min-h-screen bg-zinc-950">
        <div className="max-w-4xl mx-auto px-4 py-12">
          <div className="text-center">
            <h1 className="text-3xl font-bold text-white mb-4">System Status</h1>
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-6">
              <div className="w-4 h-4 rounded-full bg-red-500 mx-auto mb-4" />
              <p className="text-red-400 text-lg font-semibold">Unable to fetch system status</p>
              <p className="text-zinc-400 mt-2">
                The status monitoring service is currently unavailable.
              </p>
              <button
                onClick={refreshStatus}
                disabled={isRefreshing}
                className="mt-4 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors disabled:opacity-50"
              >
                {isRefreshing ? 'Refreshing...' : 'Try Again'}
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const config = overallStatusConfig[healthData.status];

  // Combine all uptime data for the overall chart
  const combinedUptime: UptimeDataPoint[] = [];
  const allServices = [
    healthData.uptime.bitcoin_api,
    healthData.uptime.charms_prover,
    healthData.uptime.price_api,
  ];

  // Create a combined uptime based on worst status at each timestamp
  const allTimestamps = new Set<number>();
  allServices.forEach((service) => {
    service.forEach((entry) => allTimestamps.add(entry.timestamp));
  });

  Array.from(allTimestamps)
    .sort((a, b) => a - b)
    .forEach((timestamp) => {
      const statuses = allServices.map((service) => {
        const entry = service.find((e) => e.timestamp === timestamp);
        return entry?.status || 'pass';
      });

      // Worst status wins
      let combinedStatus: 'pass' | 'fail' | 'warn' = 'pass';
      if (statuses.includes('fail')) {
        combinedStatus = 'fail';
      } else if (statuses.includes('warn')) {
        combinedStatus = 'warn';
      }

      combinedUptime.push({ timestamp, status: combinedStatus });
    });

  return (
    <main className="min-h-screen bg-zinc-950">
      <div className="max-w-4xl mx-auto px-4 py-12">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-bold text-white">System Status</h1>
            <p className="text-zinc-400 mt-1">zkUSD Protocol Services</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-zinc-500">Version {healthData.version}</p>
            <button
              onClick={refreshStatus}
              disabled={isRefreshing}
              className="mt-1 text-sm text-amber-400 hover:text-amber-300 transition-colors disabled:opacity-50"
            >
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* Overall Status Banner */}
        <div
          className={cn(
            'rounded-xl p-6 mb-8 border',
            config.bgColor,
            config.borderColor
          )}
        >
          <div className="flex items-center gap-4">
            <div className={cn('w-5 h-5 rounded-full animate-pulse', config.color)} />
            <div>
              <h2 className={cn('text-xl font-bold', config.textColor)}>{config.label}</h2>
              <p className="text-zinc-400 text-sm mt-1">
                Last checked: {lastRefresh.toLocaleTimeString()} ({lastRefresh.toLocaleDateString()})
              </p>
            </div>
          </div>
        </div>

        {/* Service Status Cards */}
        <div className="mb-8">
          <h2 className="text-lg font-semibold text-white mb-4">Services</h2>
          <div className="grid gap-4">
            {healthData.checks.map((check) => (
              <ServiceStatusCard
                key={check.name}
                name={check.displayName}
                status={check.status}
                responseTime={check.responseTime}
                lastChecked={lastRefresh}
                message={check.endpoint ? `${check.message} (${check.endpoint})` : check.message}
              />
            ))}
          </div>
        </div>

        {/* Uptime Chart */}
        <div className="mb-8">
          <h2 className="text-lg font-semibold text-white mb-4">Overall Uptime</h2>
          <UptimeChart data={combinedUptime} />
        </div>

        {/* Individual Service Uptime */}
        <div>
          <h2 className="text-lg font-semibold text-white mb-4">Service Uptime</h2>
          <div className="grid gap-4">
            {healthData.checks.map((check) => {
              const uptimeKey = check.name as keyof typeof healthData.uptime;
              const uptimeData = healthData.uptime[uptimeKey] || [];
              return (
                <div key={`uptime-${check.name}`}>
                  <p className="text-sm text-zinc-400 mb-2">{check.displayName}</p>
                  <UptimeChart data={uptimeData} />
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Info */}
        <div className="mt-12 pt-8 border-t border-zinc-800">
          <div className="flex items-center justify-between text-sm text-zinc-500">
            <p>Monitoring updates every 30 seconds</p>
            <a
              href="/"
              className="text-amber-400 hover:text-amber-300 transition-colors"
            >
              Back to zkUSD
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
