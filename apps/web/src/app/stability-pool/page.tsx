'use client';

import { Button, Card, Input, MaxButton, Skeleton, StatCard } from '@/components/ui';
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
import { isDemoMode } from '@/lib/services';
import { formatBTC, formatZkUSD } from '@/lib/utils';
import { useWallet } from '@/stores/wallet';
import { motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useState } from 'react';

export default function StabilityPoolPage() {
  const { isConnected, connect } = useWallet();

  // Demo mode detection
  const [isDemo, setIsDemo] = useState(false);
  useEffect(() => {
    setIsDemo(isDemoMode());
  }, []);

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
    } catch {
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

  // Calculate pool share percentage
  const poolSharePercent = useMemo(() => {
    if (!userDeposit?.deposit || !poolState?.totalDeposits || poolState.totalDeposits === 0n) {
      return 0;
    }
    return (Number(userDeposit.deposit) / Number(poolState.totalDeposits)) * 100;
  }, [userDeposit?.deposit, poolState?.totalDeposits]);

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="text-center">
        <h1 className="text-3xl md:text-4xl font-bold mb-3 bg-gradient-to-r from-amber-200 to-orange-400 bg-clip-text text-transparent">
          Stability Pool
        </h1>
        <p className="text-base text-zinc-400 max-w-xl mx-auto">
          Deposit zkUSD to earn BTC rewards from liquidations. Your deposits help maintain protocol
          stability.
        </p>
      </div>

      {/* Pool Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          label="Total Pool Deposits"
          value={poolLoading ? '...' : formatZkUSD(poolState?.totalDeposits ?? 0n)}
          subValue="zkUSD deposited"
        />
        <StatCard
          label="Total Liquidation Rewards"
          value={poolLoading ? '...' : formatBTC(Number(poolState?.totalCollateralGains ?? 0n))}
          subValue="BTC earned by depositors"
        />
        <StatCard
          label="Active Depositors"
          value={poolLoading ? '...' : (poolState?.depositorCount ?? 0).toString()}
          subValue="Participants"
        />
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Deposit/Withdraw Form */}
        <Card title="Manage Deposit" padding="lg">
          <div className="space-y-6">
            {/* Mode Toggle */}
            <div
              className="flex rounded-lg bg-zinc-800 p-1"
              role="group"
              aria-label="Stability pool action"
            >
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
                id="stability-pool-amount"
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
                  To deposit, you need zkUSD tokens. Open a vault first to mint zkUSD against your
                  BTC collateral.
                </p>
              </motion.div>
            )}
          </div>
        </Card>

        {/* Right: Your Position */}
        <Card title="Your Position" padding="lg">
          {!isConnected ? (
            <div className="text-center py-8">
              <p className="text-zinc-400 mb-4">Connect your wallet to view your position</p>
              <Button onClick={connect}>Connect Wallet</Button>
            </div>
          ) : depositLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : userDeposit && userDeposit.deposit > 0n ? (
            <div className="space-y-6">
              {/* Position Stats */}
              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 bg-zinc-800/50 rounded-xl">
                  <p className="text-xs text-zinc-500 mb-1">Your Deposit</p>
                  <p className="text-xl font-mono font-bold text-white">
                    {formatZkUSD(userDeposit.deposit)}
                  </p>
                </div>
                <div className="p-4 bg-zinc-800/50 rounded-xl">
                  <p className="text-xs text-zinc-500 mb-1">Pool Share</p>
                  <p className="text-xl font-mono font-bold text-white">
                    {poolSharePercent.toFixed(2)}%
                  </p>
                </div>
              </div>

              {/* Earned Rewards */}
              <div className="p-4 bg-gradient-to-br from-amber-500/10 to-orange-500/10 border border-amber-500/20 rounded-xl">
                <div className="flex justify-between items-center mb-3">
                  <p className="text-sm text-zinc-400">Earned BTC Rewards</p>
                  <p className="text-2xl font-mono font-bold text-amber-400">
                    {formatBTC(Number(userDeposit.collateralGain))}
                  </p>
                </div>
                {hasClaimableGains && (
                  <Button
                    fullWidth
                    variant="outline"
                    onClick={handleClaimGains}
                    loading={claimingLoading}
                    className="border-amber-500/30 text-amber-400 hover:bg-amber-500/10"
                  >
                    Claim {formatBTC(Number(userDeposit.collateralGain))} BTC
                  </Button>
                )}
              </div>

              {/* Position Summary */}
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Deposit Value</span>
                  <span className="font-mono text-white">{formatZkUSD(userDeposit.deposit)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Pending Rewards</span>
                  <span className="font-mono text-amber-400">
                    {formatBTC(Number(userDeposit.collateralGain))}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-zinc-800">
                  <span className="text-zinc-300 font-medium">Total Value</span>
                  <span className="font-mono text-white font-medium">
                    {formatZkUSD(userDeposit.deposit)} + {formatBTC(Number(userDeposit.collateralGain))}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center py-8">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-zinc-800 flex items-center justify-center">
                <span className="text-2xl">0</span>
              </div>
              <p className="text-zinc-400 mb-2">No Active Deposit</p>
              <p className="text-xs text-zinc-500">
                Deposit zkUSD to start earning BTC rewards from liquidations
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* How Stability Pool Works */}
      <Card title="How the Stability Pool Works" padding="lg">
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              step: 1,
              title: 'Deposit zkUSD',
              desc: 'Deposit your zkUSD tokens into the Stability Pool to earn rewards.',
              icon: '1',
            },
            {
              step: 2,
              title: 'Absorb Liquidations',
              desc: 'When vaults are liquidated, your deposit absorbs a portion of the debt.',
              icon: '2',
            },
            {
              step: 3,
              title: 'Earn BTC',
              desc: 'In return, you receive the liquidated BTC collateral at a discount.',
              icon: '3',
            },
            {
              step: 4,
              title: 'Claim Rewards',
              desc: 'Withdraw your remaining deposit plus accumulated BTC rewards anytime.',
              icon: '4',
            },
          ].map(({ step, title, desc, icon }) => (
            <div key={step} className="text-center">
              <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-lg">
                {icon}
              </div>
              <h4 className="font-semibold text-white mb-2">{title}</h4>
              <p className="text-sm text-zinc-400">{desc}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 p-4 bg-zinc-800/50 rounded-xl">
          <h4 className="font-semibold text-white mb-2">Key Benefits</h4>
          <ul className="space-y-2 text-sm text-zinc-400">
            <li className="flex items-start gap-2">
              <span className="text-amber-400 mt-0.5">*</span>
              <span>
                Earn BTC from liquidated vaults proportionally to your share of the pool
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-amber-400 mt-0.5">*</span>
              <span>
                Liquidation bonus means you receive BTC at below market price
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-amber-400 mt-0.5">*</span>
              <span>
                Withdraw your deposit and rewards at any time - no lock-up period
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-amber-400 mt-0.5">*</span>
              <span>
                Help maintain protocol stability by providing a buffer against bad debt
              </span>
            </li>
          </ul>
        </div>

        <div className="mt-4 p-4 bg-red-500/10 border border-red-500/20 rounded-xl">
          <h4 className="font-semibold text-red-400 mb-2">Important Risks</h4>
          <ul className="space-y-2 text-sm text-zinc-400">
            <li className="flex items-start gap-2">
              <span className="text-red-400 mt-0.5">!</span>
              <span>
                Your zkUSD deposit may be partially used to absorb debt during liquidations
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-red-400 mt-0.5">!</span>
              <span>
                In extreme market conditions, BTC rewards may not fully offset reduced zkUSD balance
              </span>
            </li>
          </ul>
        </div>
      </Card>
    </div>
  );
}
