'use client';

import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';

export interface InterestRateSelectorProps {
  selectedRate: number;
  onRateChange: (rate: number) => void;
  disabled?: boolean;
}

const INTEREST_RATES = [
  { label: '0.5%', value: 50, risk: 'high', riskLabel: 'High Risk' },
  { label: '1%', value: 100, risk: 'medium', riskLabel: 'Medium Risk' },
  { label: '2%', value: 200, risk: 'low', riskLabel: 'Low Risk' },
  { label: '5%', value: 500, risk: 'minimal', riskLabel: 'Minimal Risk' },
] as const;

type RiskLevel = (typeof INTEREST_RATES)[number]['risk'];

const riskColors: Record<RiskLevel, { bg: string; text: string; border: string; indicator: string }> = {
  high: {
    bg: 'bg-red-500/10',
    text: 'text-red-400',
    border: 'border-red-500/30',
    indicator: 'bg-red-500',
  },
  medium: {
    bg: 'bg-amber-500/10',
    text: 'text-amber-400',
    border: 'border-amber-500/30',
    indicator: 'bg-amber-500',
  },
  low: {
    bg: 'bg-green-500/10',
    text: 'text-green-400',
    border: 'border-green-500/30',
    indicator: 'bg-green-500',
  },
  minimal: {
    bg: 'bg-blue-500/10',
    text: 'text-blue-400',
    border: 'border-blue-500/30',
    indicator: 'bg-blue-500',
  },
};

export function InterestRateSelector({
  selectedRate,
  onRateChange,
  disabled = false,
}: InterestRateSelectorProps) {
  const selectedRateInfo = INTEREST_RATES.find((r) => r.value === selectedRate) ?? INTEREST_RATES[1];

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex justify-between items-center">
        <span className="text-sm text-zinc-400">Interest Rate (APR)</span>
        <span className="text-xs text-zinc-500">Lower rate = first in line for redemptions</span>
      </div>

      {/* Rate Buttons */}
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Select interest rate">
        {INTEREST_RATES.map((rate) => {
          const isSelected = selectedRate === rate.value;
          const colors = riskColors[rate.risk];

          return (
            <button
              key={rate.value}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              aria-label={`Select ${rate.label} annual interest rate - ${rate.riskLabel} of redemption`}
              onClick={() => onRateChange(rate.value)}
              className={cn(
                'relative py-3 px-2 rounded-lg text-sm font-medium transition-all',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                isSelected
                  ? 'bg-primary text-black shadow-lg shadow-amber-500/20'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              )}
            >
              <span className="block text-base font-bold">{rate.label}</span>
              <span
                className={cn(
                  'block text-[10px] mt-0.5',
                  isSelected ? 'text-black/70' : colors.text
                )}
              >
                {rate.riskLabel}
              </span>

              {/* Risk Indicator Dot */}
              <span
                className={cn(
                  'absolute top-1.5 right-1.5 w-2 h-2 rounded-full',
                  isSelected ? 'bg-black/30' : colors.indicator
                )}
              />
            </button>
          );
        })}
      </div>

      {/* Selected Rate Info */}
      <motion.div
        key={selectedRate}
        initial={{ opacity: 0, y: -5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className={cn(
          'p-3 rounded-lg border',
          riskColors[selectedRateInfo.risk].bg,
          riskColors[selectedRateInfo.risk].border
        )}
      >
        <div className="flex items-center gap-2 mb-1">
          <span
            className={cn('w-2 h-2 rounded-full', riskColors[selectedRateInfo.risk].indicator)}
          />
          <span className={cn('text-sm font-medium', riskColors[selectedRateInfo.risk].text)}>
            {selectedRateInfo.riskLabel} of Redemption
          </span>
        </div>
        <p className="text-xs text-zinc-400">
          {selectedRateInfo.risk === 'high' &&
            'Lowest interest cost but your vault will be redeemed first during redemption events.'}
          {selectedRateInfo.risk === 'medium' &&
            'Balanced option with moderate interest and redemption risk.'}
          {selectedRateInfo.risk === 'low' &&
            'Higher interest provides better protection from redemptions.'}
          {selectedRateInfo.risk === 'minimal' &&
            'Maximum protection from redemptions at the highest interest cost.'}
        </p>
      </motion.div>

      {/* Help Text */}
      <p className="text-xs text-zinc-500">
        When users redeem zkUSD for BTC, vaults with lower interest rates are redeemed first. Choose
        a higher rate to reduce your redemption risk.
      </p>
    </div>
  );
}
