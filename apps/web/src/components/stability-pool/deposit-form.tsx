'use client';

import { Button, Input, MaxButton, Skeleton } from '@/components/ui';
import {
  useStabilityPoolClaimGains,
  useStabilityPoolClaimGainsDemo,
  useStabilityPoolDeposit,
  useStabilityPoolDepositDemo,
  useStabilityPoolState,
  useStabilityPoolStateDemo,
  useStabilityPoolWithdraw,
  useStabilityPoolWithdrawDemo,
  useUserDeposit,
  useUserDepositDemo,
} from '@/features/stability-pool';
import { useDemoMode } from '@/hooks';
import { formatBTC, formatZkUSD } from '@/lib/utils';
import { useWallet } from '@/stores/wallet';
import { motion } from 'framer-motion';
import { useCallback, useMemo, useState } from 'react';

export function StabilityPoolForm() {
  const { isConnected, connect } = useWallet();

  // Demo mode detection
  const { isDemoMode: isDemo } = useDemoMode();

  // Call both hooks (React requires unconditional hook calls)
  const realPoolState = useStabilityPoolState();
  const demoPoolState = useStabilityPoolStateDemo();
  const realUserDeposit = useUserDeposit();
  const demoUserDeposit = useUserDepositDemo();
  const realDeposit = useStabilityPoolDeposit();
  const demoDeposit = useStabilityPoolDepositDemo();
  const realWithdraw = useStabilityPoolWithdraw();
  const demoWithdraw = useStabilityPoolWithdrawDemo();
  const realClaim = useStabilityPoolClaimGains();
  const demoClaim = useStabilityPoolClaimGainsDemo();

  // Select appropriate hooks based on demo mode
  const { data: poolState, isLoading: poolLoading } = isDemo ? demoPoolState : realPoolState;
  const { data: userDeposit, isLoading: depositLoading } = isDemo
    ? demoUserDeposit
    : realUserDeposit;
  const { deposit, isLoading: depositingLoading } = isDemo ? demoDeposit : realDeposit;
  const { withdraw, isLoading: withdrawingLoading } = isDemo ? demoWithdraw : realWithdraw;
  const { claimGains, isLoading: claimingLoading } = isDemo ? demoClaim : realClaim;

  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [amountInput, setAmountInput] = useState('');

  const amountRaw = useMemo(() => {
    const parsed = Number.parseFloat(amountInput);
    if (Number.isNaN(parsed) || parsed <= 0) return 0n;
    return BigInt(Math.floor(parsed * 1e8));
  }, [amountInput]);

  const handleSubmit = useCallback(async () => {
    if (!isConnected) {
      connect();
      return;
    }

    if (amountRaw === 0n) return;

    try {
      if (mode === 'deposit') {
        await deposit(amountRaw);
      } else {
        await withdraw(amountRaw);
      }
      setAmountInput('');
    } catch (_error) {
      // Error handled in hooks
    }
  }, [isConnected, connect, mode, amountRaw, deposit, withdraw]);

  const handleMaxWithdraw = useCallback(() => {
    if (userDeposit?.deposit) {
      setAmountInput((Number(userDeposit.deposit) / 1e8).toString());
    }
  }, [userDeposit]);

  const handleClaimGains = useCallback(async () => {
    if (!isConnected) {
      connect();
      return;
    }
    try {
      await claimGains();
    } catch {
      // Error handled in hook
    }
  }, [isConnected, connect, claimGains]);

  const isLoading = depositingLoading || withdrawingLoading || claimingLoading;
  const hasClaimableGains = userDeposit && userDeposit.collateralGain > 0n;

  return (
    <div className="space-y-6">
      {/* Mode Toggle */}
      <div className="flex rounded-lg bg-zinc-800 p-1" role="group" aria-label="Stability pool action">
        <button
          type="button"
          aria-pressed={mode === 'deposit'}
          onClick={() => setMode('deposit')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            mode === 'deposit' ? 'bg-amber-500 text-black' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Deposit
        </button>
        <button
          type="button"
          aria-pressed={mode === 'withdraw'}
          onClick={() => setMode('withdraw')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            mode === 'withdraw' ? 'bg-amber-500 text-black' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Withdraw
        </button>
      </div>

      {/* Pool Stats */}
      <div className="grid grid-cols-2 gap-4 p-4 bg-zinc-800/50 rounded-xl">
        <div>
          <p className="text-xs text-zinc-500 mb-1">Total Pool Deposits</p>
          {poolLoading ? (
            <Skeleton className="h-5 w-24" />
          ) : (
            <p className="font-mono text-white">{formatZkUSD(poolState?.totalDeposits ?? 0n)}</p>
          )}
        </div>
        <div>
          <p className="text-xs text-zinc-500 mb-1">Liquidation Rewards</p>
          {poolLoading ? (
            <Skeleton className="h-5 w-20" />
          ) : (
            <p className="font-mono text-white">
              {formatBTC(Number(poolState?.totalCollateralGains ?? 0n))}
            </p>
          )}
        </div>
      </div>

      {/* User Position */}
      {isConnected && (
        <div className="p-4 bg-zinc-800/50 rounded-xl">
          <p className="text-xs text-zinc-500 mb-2">Your Position</p>
          {depositLoading ? (
            <Skeleton className="h-6 w-32" />
          ) : userDeposit ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Deposited</span>
                  <span className="font-mono text-white">{formatZkUSD(userDeposit.deposit)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">BTC Rewards</span>
                  <span className="font-mono text-amber-400">
                    {formatBTC(Number(userDeposit.collateralGain))}
                  </span>
                </div>
              </div>
              {hasClaimableGains && (
                <Button
                  size="sm"
                  variant="outline"
                  fullWidth
                  onClick={handleClaimGains}
                  loading={claimingLoading}
                  className="border-amber-500/30 text-amber-400 hover:bg-amber-500/10"
                >
                  Claim {formatBTC(Number(userDeposit.collateralGain))} BTC
                </Button>
              )}
            </div>
          ) : (
            <p className="text-zinc-400 text-sm">No active deposit</p>
          )}
        </div>
      )}

      {/* Amount Input */}
      <div>
        <div className="flex justify-between items-center mb-2">
          <label htmlFor="stability-pool-amount" className="text-sm text-zinc-400">
            {mode === 'deposit' ? 'Deposit Amount (zkUSD)' : 'Withdraw Amount (zkUSD)'}
          </label>
          {mode === 'withdraw' && userDeposit && (
            <span className="text-xs text-zinc-500">
              Available: {formatZkUSD(userDeposit.deposit)}
            </span>
          )}
        </div>
        <Input
          type="number"
          placeholder="0.00"
          min="0"
          step="any"
          value={amountInput}
          onChange={(e) => setAmountInput(e.target.value)}
          rightElement={
            mode === 'withdraw' && userDeposit ? (
              <MaxButton onClick={handleMaxWithdraw} />
            ) : undefined
          }
        />
      </div>

      {/* Info */}
      <div className="text-xs text-zinc-500 space-y-1">
        <p>• Earn BTC from liquidated vaults proportionally to your deposit</p>
        <p>• Deposits may be used to absorb debt during liquidations</p>
        <p>• Withdraw anytime with accumulated rewards</p>
      </div>

      {/* Submit Button */}
      <Button
        fullWidth
        size="lg"
        onClick={handleSubmit}
        loading={isLoading}
        disabled={isConnected && amountRaw === 0n}
      >
        {!isConnected
          ? 'Connect Wallet'
          : isLoading
            ? 'Processing...'
            : mode === 'deposit'
              ? 'Deposit zkUSD'
              : 'Withdraw zkUSD'}
      </Button>

      {/* Note about zkUSD requirement */}
      {isConnected && mode === 'deposit' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg"
        >
          <p className="text-xs text-amber-400">
            To deposit, you need zkUSD tokens. Open a vault first to mint zkUSD against your BTC
            collateral.
          </p>
        </motion.div>
      )}
    </div>
  );
}
