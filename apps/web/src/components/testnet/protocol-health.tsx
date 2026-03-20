'use client';

import { Badge } from '@/components/ui';
import type { SystemHealth, ServiceStatus } from '@/lib/testnet-websocket';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';

// ============================================================================
// Types & Constants
// ============================================================================

interface ProtocolHealthProps {
  health: SystemHealth | null;
  className?: string;
}

interface ServiceCardProps {
  service: ServiceStatus;
}

const STATUS_CONFIG = {
  operational: {
    label: 'Operational',
    color: 'bg-green-500',
    bgColor: 'bg-green-500/10',
    borderColor: 'border-green-500/30',
    textColor: 'text-green-400',
  },
  degraded: {
    label: 'Degraded',
    color: 'bg-yellow-500',
    bgColor: 'bg-yellow-500/10',
    borderColor: 'border-yellow-500/30',
    textColor: 'text-yellow-400',
  },
  outage: {
    label: 'Outage',
    color: 'bg-red-500',
    bgColor: 'bg-red-500/10',
    borderColor: 'border-red-500/30',
    textColor: 'text-red-400',
  },
};

const HEALTH_CONFIG = {
  healthy: {
    label: 'All Systems Operational',
    color: 'text-green-400',
    bgColor: 'bg-green-500/10',
    borderColor: 'border-green-500/30',
    icon: 'check-circle',
  },
  warning: {
    label: 'Degraded Performance',
    color: 'text-yellow-400',
    bgColor: 'bg-yellow-500/10',
    borderColor: 'border-yellow-500/30',
    icon: 'alert-triangle',
  },
  critical: {
    label: 'System Issues Detected',
    color: 'text-red-400',
    bgColor: 'bg-red-500/10',
    borderColor: 'border-red-500/30',
    icon: 'alert-circle',
  },
};

// ============================================================================
// Components
// ============================================================================

function HealthScore({ score }: { score: number }) {
  const getScoreColor = (s: number) => {
    if (s >= 80) return 'text-green-400';
    if (s >= 60) return 'text-yellow-400';
    return 'text-red-400';
  };

  const getScoreRingColor = (s: number) => {
    if (s >= 80) return 'stroke-green-500';
    if (s >= 60) return 'stroke-yellow-500';
    return 'stroke-red-500';
  };

  const circumference = 2 * Math.PI * 45;
  const strokeDashoffset = circumference - (score / 100) * circumference;

  return (
    <div className="relative w-28 h-28">
      {/* Background ring */}
      <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
        <circle
          cx="50"
          cy="50"
          r="45"
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          className="text-zinc-800"
        />
        <motion.circle
          cx="50"
          cy="50"
          r="45"
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          className={getScoreRingColor(score)}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset }}
          transition={{ duration: 1, ease: 'easeOut' }}
          style={{
            strokeDasharray: circumference,
          }}
        />
      </svg>
      {/* Score text */}
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <motion.span
          className={cn('text-2xl font-bold font-mono', getScoreColor(score))}
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.5 }}
        >
          {Math.round(score)}
        </motion.span>
        <span className="text-xs text-zinc-500">Health</span>
      </div>
    </div>
  );
}

function ServiceCard({ service }: ServiceCardProps) {
  const config = STATUS_CONFIG[service.status];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        'bg-zinc-900 border rounded-lg p-4 transition-colors',
        config.borderColor
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className={cn('w-2.5 h-2.5 rounded-full', config.color)} />
          <div>
            <h4 className="text-sm font-medium text-white">{service.name}</h4>
            <span className={cn('text-xs', config.textColor)}>{config.label}</span>
          </div>
        </div>

        {service.responseTime !== undefined && (
          <div className="text-right">
            <p
              className={cn(
                'text-sm font-mono',
                service.responseTime < 200
                  ? 'text-green-400'
                  : service.responseTime < 500
                    ? 'text-yellow-400'
                    : 'text-red-400'
              )}
            >
              {service.responseTime}ms
            </p>
            <p className="text-xs text-zinc-600">Response</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function AlertItem({
  alert,
}: {
  alert: SystemHealth['alerts'][0];
}) {
  const config = {
    info: { bg: 'bg-blue-500/10', border: 'border-blue-500/30', text: 'text-blue-400' },
    warning: { bg: 'bg-yellow-500/10', border: 'border-yellow-500/30', text: 'text-yellow-400' },
    critical: { bg: 'bg-red-500/10', border: 'border-red-500/30', text: 'text-red-400' },
  }[alert.level];

  return (
    <motion.div
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 10 }}
      className={cn('p-3 rounded-lg border', config.bg, config.border)}
    >
      <div className="flex items-start gap-2">
        <div className={cn('mt-0.5', config.text)}>
          {alert.level === 'critical' ? (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          ) : (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className={cn('text-sm', config.text)}>{alert.message}</p>
          <p className="text-xs text-zinc-600 mt-1">
            {new Date(alert.timestamp).toLocaleTimeString()}
          </p>
        </div>
      </div>
    </motion.div>
  );
}

// ============================================================================
// Main Component
// ============================================================================

export function ProtocolHealth({ health, className }: ProtocolHealthProps) {
  if (!health) {
    return (
      <div className={cn('animate-pulse', className)}>
        <div className="h-8 bg-zinc-800 rounded w-48 mb-4" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 bg-zinc-800 rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  const overallConfig = HEALTH_CONFIG[health.overall];

  return (
    <div className={cn('space-y-6', className)}>
      {/* Overall Status Header */}
      <div
        className={cn(
          'flex items-center justify-between p-4 rounded-xl border',
          overallConfig.bgColor,
          overallConfig.borderColor
        )}
      >
        <div className="flex items-center gap-4">
          <HealthScore score={health.score} />
          <div>
            <h3 className={cn('text-lg font-semibold', overallConfig.color)}>
              {overallConfig.label}
            </h3>
            <p className="text-sm text-zinc-400 mt-1">
              {health.services.filter((s) => s.status === 'operational').length} of{' '}
              {health.services.length} services operational
            </p>
          </div>
        </div>

        <Badge
          variant={
            health.overall === 'healthy'
              ? 'success'
              : health.overall === 'warning'
                ? 'warning'
                : 'danger'
          }
          size="md"
        >
          {health.overall === 'healthy' ? 'Healthy' : health.overall === 'warning' ? 'Warning' : 'Critical'}
        </Badge>
      </div>

      {/* Service Status Grid */}
      <div>
        <h4 className="text-sm font-medium text-zinc-400 mb-3">Service Status</h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {health.services.map((service) => (
            <ServiceCard key={service.name} service={service} />
          ))}
        </div>
      </div>

      {/* Active Alerts */}
      {health.alerts.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-zinc-400 mb-3">Active Alerts</h4>
          <div className="space-y-2">
            <AnimatePresence>
              {health.alerts.map((alert, index) => (
                <AlertItem key={`${alert.level}-${index}`} alert={alert} />
              ))}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* No Alerts */}
      {health.alerts.length === 0 && (
        <div className="flex items-center justify-center gap-2 py-4 text-zinc-500">
          <svg className="w-4 h-4 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span className="text-sm">No active alerts</span>
        </div>
      )}

      {/* Last Updated */}
      <div className="text-center text-xs text-zinc-600">
        Last updated: {new Date().toLocaleTimeString()}
      </div>
    </div>
  );
}
