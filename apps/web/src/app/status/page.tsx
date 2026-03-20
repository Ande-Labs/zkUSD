import type { Metadata } from 'next';
import { StatusContent } from './status-content';

export const metadata: Metadata = {
  title: 'System Status',
  description:
    'Real-time status monitoring for zkUSD protocol services including Bitcoin API, Charms Prover, and Price API.',
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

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

async function getHealthStatus(): Promise<HealthData | null> {
  try {
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    const response = await fetch(`${baseUrl}/api/health`, {
      cache: 'no-store',
    });

    if (!response.ok) {
      return null;
    }

    return response.json() as Promise<HealthData>;
  } catch (error) {
    console.error('Failed to fetch health status:', error);
    return null;
  }
}

export default async function StatusPage() {
  const healthData = await getHealthStatus();

  return <StatusContent healthData={healthData} />;
}
