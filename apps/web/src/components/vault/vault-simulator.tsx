'use client';

/**
 * VaultSimulator - Professional DeFi Calculator
 *
 * Allows users to simulate vault operations with REAL market data
 * WITHOUT connecting a wallet. Builds trust through transparency.
 */

import { Button, ICRBadge, Input } from '@/components/ui';
import { usePrice } from '@/hooks/use-price';
import { PROTOCOL } from '@/lib/constants';
import { calculateICR, formatBTC, formatUSD, formatZkUSD } from '@/lib/utils';
import { useWalletConnection } from '@/stores/wallet';
import { motion, AnimatePresence } from 'framer-motion';
import { Calculator, TrendingDown, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

// Educational tooltips for DeFi terms
const TOOLTIPS = {
  collateralRatio: 'The ratio of your collateral value to your debt. Must stay above 110% to avoid liquidation.',
  liquidationPrice: 'If BTC drops to this price, your vault will be liquidated and you lose your collateral.',
  openingFee: 'One-time fee charged when opening the vault. Added to your total debt.',
  minDebt: 'The minimum amount you must borrow. This ensures vaults are economically viable.',
  interestRate: 'Annual interest rate on your debt. Lower rates mean you get redeemed first.',
} as const;

interface SimulationResult {
  icr: number;
  liquidationPrice: number;
  maxDebt: bigint;
  fee: bigint;
  totalDebt: bigint;
  isValid: boolean;
  healthStatus: 'safe' | 'warning' | 'danger';
  validationError: string | null;
}

function Tooltip({ content }: { content: string }) {
  return (
    <div className="group relative inline-flex ml-1">
      <Info className="w-3.5 h-3.5 text-zinc-500 cursor-help" />
      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-xs text-zinc-300 w-56 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 shadow-xl">
        {content}
        <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-zinc-800" />
      </div>
    </div>
  );
}

export function VaultSimulator() {
  const { data: priceData, isLoading: priceLoading } = usePrice();
  const { isConnected, connect } = useWalletConnection();

  // Form state
  const [collateralInput, setCollateralInput] = useState('');
  const [debtInput, setDebtInput] = useState('');
  const [interestRateBps, setInterestRateBps] = useState(100);
  const [showDetails, setShowDetails] = useState(false);

  // Parse inputs
  const collateralSats = useMemo(() => {
    const parsed = parseFloat(collateralInput);
    if (isNaN(parsed) || parsed <= 0) return 0n;
    return BigInt(Math.floor(parsed * 1e8));
  }, [collateralInput]);

  const debtRaw = useMemo(() => {
    const parsed = parseFloat(debtInput);
    if (isNaN(parsed) || parsed <= 0) return 0n;
    return BigInt(Math.floor(parsed * 1e8));
  }, [debtInput]);

  // Calculate simulation
  const simulation = useMemo((): SimulationResult => {
    if (!priceData || collateralSats === 0n) {
      return {
        icr: 0,
        liquidationPrice: 0,
        maxDebt: 0n,
        fee: 0n,
        totalDebt: 0n,
        isValid: false,
        healthStatus: 'safe',
        validationError: null,
      };
    }

    const btcPrice = priceData.price;

    // Calculate fee (1%)
    const fee = (debtRaw * 100n) / 10000n;
    const totalDebt = debtRaw + fee;

    // Calculate ICR
    const icr = totalDebt > 0n ? calculateICR(collateralSats, totalDebt, btcPrice) : 0;

    // Health status
    let healthStatus: 'safe' | 'warning' | 'danger' = 'safe';
    if (icr > 0 && icr < PROTOCOL.MCR) {
      healthStatus = 'danger';
    } else if (icr > 0 && icr < PROTOCOL.CCR) {
      healthStatus = 'warning';
    }

    // Liquidation price
    const liquidationPrice = collateralSats > 0n && totalDebt > 0n
      ? (Number(totalDebt) * PROTOCOL.MCR) / (Number(collateralSats) * 10000)
      : 0;

    // Max debt at MCR
    const maxDebt = collateralSats > 0n
      ? BigInt(Math.floor((Number(collateralSats) * btcPrice * 10000) / PROTOCOL.MCR))
      : 0n;

    // Validation
    let validationError: string | null = null;
    let isValid = true;

    if (debtRaw > 0n && debtRaw < PROTOCOL.MIN_DEBT) {
      validationError = `Minimum debt is ${Number(PROTOCOL.MIN_DEBT) / 1e8} zkUSD`;
      isValid = false;
    } else if (totalDebt > 0n && icr < PROTOCOL.MCR) {
      validationError = `Collateral ratio must be at least ${PROTOCOL.MCR / 100}%`;
      isValid = false;
    } else if (collateralSats > 0n && debtRaw === 0n) {
      validationError = 'Enter debt amount to see simulation';
      isValid = false;
    }

    return {
      icr,
      liquidationPrice,
      maxDebt,
      fee,
      totalDebt,
      isValid: isValid && debtRaw > 0n && collateralSats > 0n,
      healthStatus,
      validationError,
    };
  }, [priceData, collateralSats, debtRaw]);

  // USD values
  const collateralUSD = priceData ? (Number(collateralSats) / 1e8) * priceData.price : 0;
  const btcPrice = priceData?.price ?? 0;

  // Quick presets
  const presets = [
    { label: '0.01 BTC', collateral: '0.01' },
    { label: '0.05 BTC', collateral: '0.05' },
    { label: '0.1 BTC', collateral: '0.1' },
  ];

  const handlePreset = useCallback((collateral: string) => {
    setCollateralInput(collateral);
    // Auto-calculate safe debt (80% of max)
    if (priceData) {
      const collateralSats = parseFloat(collateral) * 1e8;
      const maxDebt = (collateralSats * priceData.price * 10000) / PROTOCOL.MCR;
      const safeDebt = (maxDebt * 0.8) / 1e8;
      setDebtInput(safeDebt.toFixed(0));
    }
  }, [priceData]);

  const handleSetMaxDebt = useCallback(() => {
    if (simulation.maxDebt > 0n) {
      const safeDebt = (simulation.maxDebt * 85n) / 100n;
      const finalDebt = safeDebt < PROTOCOL.MIN_DEBT ? PROTOCOL.MIN_DEBT : safeDebt;
      setDebtInput((Number(finalDebt) / 1e8).toFixed(0));
    }
  }, [simulation.maxDebt]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calculator className="w-5 h-5 text-amber-400" />
          <h3 className="font-semibold text-white">Vault Simulator</h3>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-zinc-500">BTC Price:</span>
          <span className="font-mono text-white">
            {priceLoading ? '...' : formatUSD(btcPrice)}
          </span>
          <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" title="Live price" />
        </div>
      </div>

      {/* Description */}
      <p className="text-sm text-zinc-400">
        Simulate vault operations with real market data. No wallet required.
      </p>

      {/* Quick Presets */}
      <div className="flex gap-2">
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => handlePreset(preset.collateral)}
            className="px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg transition-colors"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Collateral Input */}
      <div>
        <div className="flex justify-between items-center mb-2">
          <div className="flex items-center">
            <span className="text-sm text-zinc-400">Collateral (BTC)</span>
            <Tooltip content={TOOLTIPS.collateralRatio} />
          </div>
        </div>
        <Input
          type="number"
          placeholder="0.00"
          min="0"
          step="any"
          value={collateralInput}
          onChange={(e) => setCollateralInput(e.target.value)}
        />
        {collateralUSD > 0 && (
          <p className="text-xs text-zinc-500 mt-1">≈ {formatUSD(collateralUSD)}</p>
        )}
      </div>

      {/* Debt Input */}
      <div>
        <div className="flex justify-between items-center mb-2">
          <div className="flex items-center">
            <span className="text-sm text-zinc-400">Borrow (zkUSD)</span>
            <Tooltip content={TOOLTIPS.minDebt} />
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <span>Max: {simulation.maxDebt > 0n ? formatZkUSD(simulation.maxDebt) : '--'}</span>
            {simulation.maxDebt > 0n && (
              <button
                type="button"
                onClick={handleSetMaxDebt}
                className="text-amber-400 hover:text-amber-300"
              >
                (85%)
              </button>
            )}
          </div>
        </div>
        <Input
          type="number"
          placeholder={`Min ${Number(PROTOCOL.MIN_DEBT) / 1e8} zkUSD`}
          min="0"
          step="any"
          value={debtInput}
          onChange={(e) => setDebtInput(e.target.value)}
          error={simulation.validationError || undefined}
        />
      </div>

      {/* Simulation Results */}
      <AnimatePresence>
        {(collateralSats > 0n || debtRaw > 0n) && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="p-4 bg-zinc-800/50 rounded-xl border border-zinc-700/50 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-300">Simulation Result</span>
                {simulation.isValid && (
                  <span className="flex items-center gap-1 text-xs text-green-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Valid
                  </span>
                )}
              </div>

              {/* Main Metrics */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center mb-1">
                    <span className="text-xs text-zinc-500">Collateral Ratio</span>
                    <Tooltip content={TOOLTIPS.collateralRatio} />
                  </div>
                  <ICRBadge icr={simulation.icr} />
                </div>

                <div>
                  <div className="flex items-center mb-1">
                    <span className="text-xs text-zinc-500">Liquidation Price</span>
                    <Tooltip content={TOOLTIPS.liquidationPrice} />
                  </div>
                  <div className="flex items-center gap-1">
                    <TrendingDown className="w-4 h-4 text-red-400" />
                    <span className="font-mono text-white">
                      {simulation.liquidationPrice > 0
                        ? formatUSD(simulation.liquidationPrice)
                        : '--'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Risk Warning */}
              {simulation.healthStatus === 'warning' && (
                <div className="flex items-start gap-2 p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg">
                  <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-amber-200">
                    Low collateral ratio. Your vault is at higher risk of liquidation
                    if BTC price drops.
                  </p>
                </div>
              )}

              {simulation.healthStatus === 'danger' && (
                <div className="flex items-start gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                  <AlertTriangle className="w-4 h-4 text-red-400 mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-red-200">
                    Collateral ratio below minimum (110%). This vault cannot be opened.
                  </p>
                </div>
              )}

              {/* Detailed Breakdown */}
              <button
                type="button"
                onClick={() => setShowDetails(!showDetails)}
                className="text-xs text-zinc-400 hover:text-zinc-300 flex items-center gap-1"
              >
                {showDetails ? 'Hide' : 'Show'} details
                <motion.span
                  animate={{ rotate: showDetails ? 180 : 0 }}
                  className="inline-block"
                >
                  ▼
                </motion.span>
              </button>

              <AnimatePresence>
                {showDetails && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="space-y-2 text-sm"
                  >
                    <div className="flex justify-between">
                      <div className="flex items-center">
                        <span className="text-zinc-500">Opening Fee (1%)</span>
                        <Tooltip content={TOOLTIPS.openingFee} />
                      </div>
                      <span className="font-mono text-zinc-300">
                        {simulation.fee > 0n ? formatZkUSD(simulation.fee) : '--'}
                      </span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-zinc-500">Interest Rate</span>
                      <span className="font-mono text-zinc-300">
                        {(interestRateBps / 100).toFixed(2)}% APR
                      </span>
                    </div>

                    <div className="flex justify-between pt-2 border-t border-zinc-700">
                      <span className="text-zinc-300 font-medium">Total Debt</span>
                      <span className="font-mono text-white">
                        {simulation.totalDebt > 0n ? formatZkUSD(simulation.totalDebt) : '--'}
                      </span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-zinc-300 font-medium">You Receive</span>
                      <span className="font-mono text-green-400">
                        {debtRaw > 0n ? formatZkUSD(debtRaw) : '--'}
                      </span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CTA */}
      <div className="space-y-3">
        {!isConnected ? (
          <>
            <Button
              fullWidth
              size="lg"
              onClick={connect}
              disabled={!simulation.isValid}
            >
              {simulation.isValid
                ? 'Connect Wallet to Open Vault'
                : 'Enter Valid Amounts Above'}
            </Button>
            <p className="text-xs text-center text-zinc-500">
              Connect your Unisat wallet to execute this operation on Bitcoin Testnet4
            </p>
          </>
        ) : (
          <Button
            fullWidth
            size="lg"
            disabled={!simulation.isValid}
          >
            Continue to Open Vault
          </Button>
        )}
      </div>

      {/* Protocol Info */}
      <div className="text-xs text-zinc-500 space-y-1 pt-4 border-t border-zinc-800">
        <p>Minimum collateral ratio: {PROTOCOL.MCR / 100}%</p>
        <p>Minimum debt: {Number(PROTOCOL.MIN_DEBT) / 1e8} zkUSD</p>
        <p>Network: Bitcoin Testnet4</p>
      </div>
    </div>
  );
}
