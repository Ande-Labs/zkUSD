'use client';

import { cn } from '@/lib/utils';

export interface UptimeDataPoint {
  timestamp: number;
  status: 'pass' | 'fail' | 'warn';
}

export interface UptimeChartProps {
  data: UptimeDataPoint[];
  className?: string;
}

const statusColors = {
  pass: 'bg-green-500',
  warn: 'bg-yellow-500',
  fail: 'bg-red-500',
};

export function UptimeChart({ data, className }: UptimeChartProps) {
  // Fill in missing slots with pass status for display
  const slots = 24;
  const displayData: UptimeDataPoint[] = [];

  for (let i = 0; i < slots; i++) {
    const existingPoint = data[i];
    if (existingPoint) {
      displayData.push(existingPoint);
    } else {
      // Default to pass for empty slots
      displayData.push({
        timestamp: Date.now() - (slots - i) * 60 * 60 * 1000,
        status: 'pass',
      });
    }
  }

  const passCount = displayData.filter((d) => d.status === 'pass').length;
  const uptimePercent = ((passCount / slots) * 100).toFixed(1);

  return (
    <div className={cn('bg-zinc-900 border border-zinc-800 rounded-xl p-5', className)}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold text-white">Uptime (Last 24 Hours)</h3>
        <span
          className={cn(
            'text-lg font-mono font-bold',
            passCount === slots ? 'text-green-400' : passCount >= 22 ? 'text-yellow-400' : 'text-red-400'
          )}
        >
          {uptimePercent}%
        </span>
      </div>

      <div className="flex gap-1">
        {displayData.map((point, index) => (
          <div
            key={index}
            className={cn(
              'flex-1 h-8 rounded-sm transition-all hover:scale-y-125',
              statusColors[point.status]
            )}
            title={`${new Date(point.timestamp).toLocaleTimeString()} - ${
              point.status === 'pass'
                ? 'Operational'
                : point.status === 'warn'
                  ? 'Degraded'
                  : 'Outage'
            }`}
          />
        ))}
      </div>

      <div className="flex justify-between mt-2 text-xs text-zinc-500">
        <span>24 hours ago</span>
        <span>Now</span>
      </div>

      <div className="flex items-center gap-4 mt-4 pt-4 border-t border-zinc-800">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm bg-green-500" />
          <span className="text-xs text-zinc-400">Operational</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm bg-yellow-500" />
          <span className="text-xs text-zinc-400">Degraded</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm bg-red-500" />
          <span className="text-xs text-zinc-400">Outage</span>
        </div>
      </div>
    </div>
  );
}
