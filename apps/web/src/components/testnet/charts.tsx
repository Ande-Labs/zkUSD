'use client';

import type { HistoricalDataPoint } from '@/lib/testnet-websocket';
import { cn, formatBTC, formatZkUSD } from '@/lib/utils';
import { motion } from 'framer-motion';
import { useMemo, useState } from 'react';

// ============================================================================
// Types
// ============================================================================

interface ChartProps {
  data: HistoricalDataPoint[];
  className?: string;
}

interface LineChartProps extends ChartProps {
  dataKey: keyof HistoricalDataPoint;
  color: string;
  label: string;
  formatter?: (value: number) => string;
}

interface BarChartProps extends ChartProps {
  dataKey: keyof HistoricalDataPoint;
  color: string;
  label: string;
}

// ============================================================================
// Line Chart Component
// ============================================================================

export function LineChart({
  data,
  dataKey,
  color,
  label,
  formatter = (v) => v.toLocaleString(),
  className,
}: LineChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const { path, points, minY, maxY, width, height, padding } = useMemo(() => {
    if (data.length === 0) return { path: '', points: [], minY: 0, maxY: 0, width: 0, height: 0, padding: 0 };

    const width = 400;
    const height = 150;
    const padding = 20;

    const values = data.map((d) => Number(d[dataKey]));
    const minY = Math.min(...values) * 0.95;
    const maxY = Math.max(...values) * 1.05;

    const xScale = (width - padding * 2) / (data.length - 1);
    const yScale = (height - padding * 2) / (maxY - minY);

    const points = data.map((d, i) => ({
      x: padding + i * xScale,
      y: height - padding - (Number(d[dataKey]) - minY) * yScale,
      value: Number(d[dataKey]),
      timestamp: d.timestamp,
    }));

    const pathD = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
      .join(' ');

    return { path: pathD, points, minY, maxY, width, height, padding };
  }, [data, dataKey]);

  if (data.length === 0) {
    return (
      <div className={cn('h-40 flex items-center justify-center text-zinc-500', className)}>
        No data available
      </div>
    );
  }

  const hoveredPoint = hoveredIndex !== null ? points[hoveredIndex] : null;

  return (
    <div className={cn('relative', className)}>
      <h4 className="text-sm font-medium text-zinc-400 mb-2">{label}</h4>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-40"
        onMouseLeave={() => setHoveredIndex(null)}
      >
        {/* Grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
          <line
            key={ratio}
            x1={padding}
            y1={padding + (height - padding * 2) * ratio}
            x2={width - padding}
            y2={padding + (height - padding * 2) * ratio}
            stroke="currentColor"
            strokeOpacity={0.1}
            className="text-zinc-600"
          />
        ))}

        {/* Gradient area */}
        <defs>
          <linearGradient id={`gradient-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.3} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>

        {/* Area fill */}
        <motion.path
          d={`${path} L ${points[points.length - 1]?.x ?? 0} ${height - padding} L ${padding} ${height - padding} Z`}
          fill={`url(#gradient-${dataKey})`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5 }}
        />

        {/* Line */}
        <motion.path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1, ease: 'easeOut' }}
        />

        {/* Interactive points */}
        {points.map((point, index) => (
          <circle
            key={point.timestamp}
            cx={point.x}
            cy={point.y}
            r={hoveredIndex === index ? 5 : 3}
            fill={color}
            className="cursor-pointer transition-all"
            onMouseEnter={() => setHoveredIndex(index)}
          />
        ))}

        {/* Hover indicator line */}
        {hoveredPoint && (
          <line
            x1={hoveredPoint.x}
            y1={padding}
            x2={hoveredPoint.x}
            y2={height - padding}
            stroke={color}
            strokeOpacity={0.3}
            strokeDasharray="4 4"
          />
        )}
      </svg>

      {/* Tooltip */}
      {hoveredPoint && (
        <motion.div
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          className="absolute top-8 left-1/2 -translate-x-1/2 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 shadow-lg z-10"
        >
          <p className="text-xs text-zinc-400">
            {new Date(hoveredPoint.timestamp).toLocaleTimeString()}
          </p>
          <p className="text-sm font-mono font-medium" style={{ color }}>
            {formatter(hoveredPoint.value)}
          </p>
        </motion.div>
      )}

      {/* Y-axis labels */}
      <div className="absolute left-0 top-0 bottom-0 flex flex-col justify-between py-6 text-xs text-zinc-600 font-mono">
        <span>{formatter(maxY)}</span>
        <span>{formatter(minY)}</span>
      </div>
    </div>
  );
}

// ============================================================================
// Bar Chart Component
// ============================================================================

export function BarChart({
  data,
  dataKey,
  color,
  label,
  className,
}: BarChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const { bars, maxY, width, height, padding } = useMemo(() => {
    if (data.length === 0) return { bars: [], maxY: 0, width: 0, height: 0, padding: 0 };

    const width = 400;
    const height = 120;
    const padding = 20;
    const gap = 4;

    const values = data.map((d) => Number(d[dataKey]));
    const maxY = Math.max(...values, 1) * 1.1;

    const barWidth = (width - padding * 2 - gap * (data.length - 1)) / data.length;
    const yScale = (height - padding * 2) / maxY;

    const bars = data.map((d, i) => ({
      x: padding + i * (barWidth + gap),
      y: height - padding - Number(d[dataKey]) * yScale,
      width: barWidth,
      height: Number(d[dataKey]) * yScale,
      value: Number(d[dataKey]),
      timestamp: d.timestamp,
    }));

    return { bars, maxY, width, height, padding };
  }, [data, dataKey]);

  if (data.length === 0) {
    return (
      <div className={cn('h-32 flex items-center justify-center text-zinc-500', className)}>
        No data available
      </div>
    );
  }

  return (
    <div className={cn('relative', className)}>
      <h4 className="text-sm font-medium text-zinc-400 mb-2">{label}</h4>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-32"
        onMouseLeave={() => setHoveredIndex(null)}
      >
        {/* Grid lines */}
        {[0, 0.5, 1].map((ratio) => (
          <line
            key={ratio}
            x1={padding}
            y1={padding + (height - padding * 2) * ratio}
            x2={width - padding}
            y2={padding + (height - padding * 2) * ratio}
            stroke="currentColor"
            strokeOpacity={0.1}
            className="text-zinc-600"
          />
        ))}

        {/* Bars */}
        {bars.map((bar, index) => (
          <motion.rect
            key={bar.timestamp}
            x={bar.x}
            y={bar.y}
            width={bar.width}
            height={Math.max(bar.height, 2)}
            fill={color}
            rx={2}
            initial={{ height: 0, y: height - padding }}
            animate={{ height: Math.max(bar.height, 2), y: bar.y }}
            transition={{ duration: 0.5, delay: index * 0.02 }}
            className={cn(
              'cursor-pointer transition-opacity',
              hoveredIndex !== null && hoveredIndex !== index && 'opacity-50'
            )}
            onMouseEnter={() => setHoveredIndex(index)}
          />
        ))}
      </svg>

      {/* Tooltip */}
      {hoveredIndex !== null && bars[hoveredIndex] && (
        <motion.div
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          className="absolute top-8 left-1/2 -translate-x-1/2 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 shadow-lg z-10"
        >
          <p className="text-xs text-zinc-400">
            {new Date(bars[hoveredIndex].timestamp).toLocaleDateString()}
          </p>
          <p className="text-sm font-mono font-medium" style={{ color }}>
            {bars[hoveredIndex].value} liquidations
          </p>
        </motion.div>
      )}
    </div>
  );
}

// ============================================================================
// Mini Sparkline Component
// ============================================================================

interface SparklineProps {
  values: number[];
  color?: string;
  height?: number;
  className?: string;
}

export function Sparkline({
  values,
  color = '#f59e0b',
  height = 30,
  className,
}: SparklineProps) {
  const path = useMemo(() => {
    if (values.length < 2) return '';

    const width = 100;
    const padding = 2;

    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;

    const xScale = (width - padding * 2) / (values.length - 1);
    const yScale = (height - padding * 2) / range;

    return values
      .map((v, i) => {
        const x = padding + i * xScale;
        const y = height - padding - (v - min) * yScale;
        return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ');
  }, [values, height]);

  if (values.length < 2) return null;

  return (
    <svg viewBox={`0 0 100 ${height}`} className={cn('w-16 h-8', className)}>
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ============================================================================
// Dashboard Charts Grid
// ============================================================================

interface DashboardChartsProps {
  data: HistoricalDataPoint[];
  isLoading?: boolean;
  className?: string;
}

export function DashboardCharts({ data, isLoading, className }: DashboardChartsProps) {
  if (isLoading) {
    return (
      <div className={cn('grid grid-cols-1 lg:grid-cols-2 gap-6', className)}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
            <div className="h-4 w-32 bg-zinc-800 rounded mb-4 animate-pulse" />
            <div className="h-40 bg-zinc-800 rounded animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={cn('grid grid-cols-1 lg:grid-cols-2 gap-6', className)}>
      {/* TVL Chart */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
        <LineChart
          data={data}
          dataKey="tvl"
          color="#22c55e"
          label="Total Value Locked (BTC)"
          formatter={(v) => formatBTC(v)}
        />
      </div>

      {/* Supply Chart */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
        <LineChart
          data={data}
          dataKey="supply"
          color="#f59e0b"
          label="zkUSD Supply"
          formatter={(v) => formatZkUSD(v)}
        />
      </div>

      {/* Active Vaults Chart */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
        <LineChart
          data={data}
          dataKey="vaults"
          color="#3b82f6"
          label="Active Vaults"
          formatter={(v) => v.toString()}
        />
      </div>

      {/* Liquidations Chart */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
        <BarChart
          data={data}
          dataKey="liquidations"
          color="#ef4444"
          label="Daily Liquidations"
        />
      </div>
    </div>
  );
}

// ============================================================================
// Collateral Distribution Pie Chart
// ============================================================================

interface CollateralDistributionProps {
  vaultCount: number;
  stabilityPoolRatio: number;
  className?: string;
}

export function CollateralDistribution({
  vaultCount,
  stabilityPoolRatio,
  className,
}: CollateralDistributionProps) {
  const vaultRatio = 1 - stabilityPoolRatio;

  // Calculate pie slices
  const vaultEndAngle = vaultRatio * 360;
  const spStartAngle = vaultEndAngle;

  const createArcPath = (startAngle: number, endAngle: number, radius: number) => {
    const start = polarToCartesian(50, 50, radius, endAngle);
    const end = polarToCartesian(50, 50, radius, startAngle);
    const largeArcFlag = endAngle - startAngle <= 180 ? 0 : 1;

    return [
      'M', start.x, start.y,
      'A', radius, radius, 0, largeArcFlag, 0, end.x, end.y,
      'L', 50, 50,
      'Z',
    ].join(' ');
  };

  const polarToCartesian = (cx: number, cy: number, radius: number, angle: number) => {
    const rad = ((angle - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad),
    };
  };

  return (
    <div className={cn('', className)}>
      <h4 className="text-sm font-medium text-zinc-400 mb-3">Collateral Distribution</h4>

      <div className="flex items-center gap-6">
        <svg viewBox="0 0 100 100" className="w-24 h-24">
          {/* Vault slice */}
          <motion.path
            d={createArcPath(0, vaultEndAngle, 40)}
            fill="#3b82f6"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.5 }}
            style={{ transformOrigin: '50px 50px' }}
          />
          {/* Stability Pool slice */}
          <motion.path
            d={createArcPath(spStartAngle, 360, 40)}
            fill="#22c55e"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.5, delay: 0.2 }}
            style={{ transformOrigin: '50px 50px' }}
          />
          {/* Center hole */}
          <circle cx="50" cy="50" r="25" fill="#18181b" />
        </svg>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-blue-500" />
            <span className="text-sm text-zinc-400">Vaults ({vaultCount})</span>
            <span className="text-sm font-mono text-white">
              {(vaultRatio * 100).toFixed(1)}%
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-green-500" />
            <span className="text-sm text-zinc-400">Stability Pool</span>
            <span className="text-sm font-mono text-white">
              {(stabilityPoolRatio * 100).toFixed(1)}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
