'use client';

import { cn } from '@/lib/utils';

export interface ServiceStatusCardProps {
  name: string;
  status: 'pass' | 'fail' | 'warn';
  responseTime?: number;
  lastChecked?: Date;
  message?: string;
}

const statusConfig = {
  pass: {
    color: 'bg-green-500',
    bgColor: 'bg-green-500/10',
    borderColor: 'border-green-500/30',
    textColor: 'text-green-400',
    label: 'Operational',
  },
  warn: {
    color: 'bg-yellow-500',
    bgColor: 'bg-yellow-500/10',
    borderColor: 'border-yellow-500/30',
    textColor: 'text-yellow-400',
    label: 'Degraded',
  },
  fail: {
    color: 'bg-red-500',
    bgColor: 'bg-red-500/10',
    borderColor: 'border-red-500/30',
    textColor: 'text-red-400',
    label: 'Outage',
  },
};

export function ServiceStatusCard({
  name,
  status,
  responseTime,
  lastChecked,
  message,
}: ServiceStatusCardProps) {
  const config = statusConfig[status];

  return (
    <div
      className={cn(
        'bg-zinc-900 border rounded-xl p-5 transition-colors',
        config.borderColor
      )}
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className={cn('w-3 h-3 rounded-full', config.color)} />
          <div>
            <h3 className="font-semibold text-white">{name}</h3>
            <span className={cn('text-sm', config.textColor)}>{config.label}</span>
          </div>
        </div>

        {responseTime !== undefined && (
          <div className="text-right">
            <p className="text-sm text-zinc-400">Response Time</p>
            <p className={cn('text-lg font-mono', getResponseTimeColor(responseTime))}>
              {responseTime}ms
            </p>
          </div>
        )}
      </div>

      {message && (
        <div className="mt-4 pt-4 border-t border-zinc-800">
          <p className="text-sm text-zinc-400">{message}</p>
        </div>
      )}

      {lastChecked && (
        <div className="mt-3">
          <p className="text-xs text-zinc-500">
            Last checked: {lastChecked.toLocaleTimeString()}
          </p>
        </div>
      )}
    </div>
  );
}

function getResponseTimeColor(ms: number): string {
  if (ms < 200) return 'text-green-400';
  if (ms < 500) return 'text-yellow-400';
  return 'text-red-400';
}
