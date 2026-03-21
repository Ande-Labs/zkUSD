'use client';

import { Button, ICRBadge, Input, MaxButton } from '@/components/ui';
import { InterestRateSelector } from '@/components/vault/interest-rate-selector';
import { TransactionPreview } from '@/components/vault/transaction-preview';
import { TransactionStatus, type TransactionStage } from '@/components/vault/transaction-status';
import { UtxoStatus, WalletPreparation } from '@/components/wallet';
import { useOpenVault, useOpenVaultDemo, useVaultMetrics } from '@/features/vault';
import { useDemoMode, usePrice } from '@/hooks';
import { PROTOCOL } from '@/lib/constants';
import { formatBTC, formatUSD, formatZkUSD } from '@/lib/utils';
import { useWallet } from '@/stores/wallet';
import { motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useState } from 'react';

export function OpenVaultForm() {
  const { isConnected, balance, connect } = useWallet();
  const { data: priceData } = usePrice();

  // Demo mode detection
  const { isDemoMode: isDemo } = useDemoMode();

  // Call both hooks (React requires unconditional hook calls)
  const realVault = useOpenVault();
  const demoVault = useOpenVaultDemo();

  // Select the appropriate hook based on demo mode
  const {
    openVault,
    isLoading: isSubmitting,
    status,
    error: vaultError,
    errorType,
    isWaiting,
    statusMessage,
    progress,
    getTimeUntilAvailable,
    reset,
  } = isDemo ? demoVault : realVault;

  // Show preparation view instead of error
  const [showPreparation, setShowPreparation] = useState(false);
  const [preparationCollateral, setPreparationCollateral] = useState(0);

  // Professional UX modals
  const [showPreview, setShowPreview] = useState(false);
  const [showTxStatus, setShowTxStatus] = useState(false);
  const [txId, setTxId] = useState<string | undefined>();
  const [txError, setTxError] = useState<string | undefined>();

  // Map hook status to TransactionStage
  const txStage = useMemo((): TransactionStage => {
    if (status === 'idle') return 'idle';
    if (status === 'selecting') return 'building';
    if (status === 'building') return 'building';
    if (status === 'proving') return 'proving';
    if (status === 'signing') return 'signing';
    if (status === 'broadcasting') return 'broadcasting';
    if (status === 'success') return 'confirmed';
    if (status === 'error') return 'error';
    return 'idle';
  }, [status]);

  // Parse UTXO_SPLIT_REQUIRED error and show preparation
  useEffect(() => {
    if (vaultError?.startsWith('UTXO_SPLIT_REQUIRED:')) {
      const parts = vaultError.split(':');
      setPreparationCollateral(Number.parseInt(parts[1], 10));
      setShowPreparation(true);
    }
  }, [vaultError]);

  // Form state
  const [collateralInput, setCollateralInput] = useState('');
  const [debtInput, setDebtInput] = useState('');
  const [interestRateBps, setInterestRateBps] = useState(100); // Default 1% APR

  // Parse inputs to bigint (in satoshis for collateral, in raw units for debt)
  const collateralSats = useMemo(() => {
    const parsed = Number.parseFloat(collateralInput);
    if (Number.isNaN(parsed) || parsed <= 0) return 0n;
    return BigInt(Math.floor(parsed * 1e8));
  }, [collateralInput]);

  const debtRaw = useMemo(() => {
    const parsed = Number.parseFloat(debtInput);
    if (Number.isNaN(parsed) || parsed <= 0) return 0n;
    return BigInt(Math.floor(parsed * 1e8));
  }, [debtInput]);

  // Get metrics
  const metrics = useVaultMetrics(collateralSats, debtRaw);

  // Set max collateral
  const handleMaxCollateral = useCallback(() => {
    // Leave some for fees (0.001 BTC buffer)
    const maxSats = Math.max(0, balance - 100_000);
    setCollateralInput((maxSats / 1e8).toString());
  }, [balance]);

  // Set max debt based on collateral (90% of max for safety margin)
  const handleMaxDebt = useCallback(() => {
    if (metrics.maxDebt > 0n) {
      const safeDebt = (metrics.maxDebt * 90n) / 100n;
      // Ensure at least minimum debt
      const finalDebt = safeDebt < PROTOCOL.MIN_DEBT ? PROTOCOL.MIN_DEBT : safeDebt;
      setDebtInput((Number(finalDebt) / 1e8).toFixed(2));
    }
  }, [metrics.maxDebt]);

  // Set minimum debt
  const handleSetMinDebt = useCallback(() => {
    setDebtInput((Number(PROTOCOL.MIN_DEBT) / 1e8).toString());
  }, []);

  // Check if max debt is below minimum (not enough collateral)
  const maxDebtBelowMin = metrics.maxDebt > 0n && metrics.maxDebt < PROTOCOL.MIN_DEBT;
  const minDebtValue = Number(PROTOCOL.MIN_DEBT) / 1e8;

  // Handle preparation complete - retry vault creation
  const handlePreparationReady = useCallback(async () => {
    setShowPreparation(false);
    reset();

    // Wait a bit for UTXOs to be indexed
    await new Promise((resolve) => setTimeout(resolve, 3000));

    // Retry vault creation
    try {
      await openVault({
        collateralSats,
        debtRaw,
        interestRateBps,
      });
      setCollateralInput('');
      setDebtInput('');
    } catch {
      // Error handled by hook
    }
  }, [reset, openVault, collateralSats, debtRaw, interestRateBps]);

  // Cancel preparation and reset
  const handleCancelPreparation = useCallback(() => {
    setShowPreparation(false);
    setPreparationCollateral(0);
    reset();
  }, [reset]);

  // Handle form submission - show preview first
  const handleSubmit = useCallback(() => {
    if (!isConnected) {
      connect();
      return;
    }

    if (!metrics.isValid) return;

    // Show preview modal before executing
    setShowPreview(true);
  }, [metrics.isValid, isConnected, connect]);

  // Execute transaction after preview confirmation
  const handleConfirmTransaction = useCallback(async () => {
    setShowPreview(false);
    setShowTxStatus(true);
    setTxError(undefined);
    setTxId(undefined);

    try {
      const result = await openVault({
        collateralSats,
        debtRaw,
        interestRateBps,
      });

      // Set txId from result if available
      if (result?.spellTxId) {
        setTxId(result.spellTxId);
      }

      // Clear form on success
      setCollateralInput('');
      setDebtInput('');
    } catch (err) {
      // Set error for display in status modal
      setTxError(err instanceof Error ? err.message : 'Transaction failed');
    }
  }, [openVault, collateralSats, debtRaw, interestRateBps]);

  // Handle retry from status modal
  const handleRetry = useCallback(() => {
    setShowTxStatus(false);
    setTxError(undefined);
    reset();
    // Re-open preview
    setShowPreview(true);
  }, [reset]);

  // Handle close status modal
  const handleCloseStatus = useCallback(() => {
    setShowTxStatus(false);
    setTxError(undefined);
    setTxId(undefined);
    reset();
  }, [reset]);

  // Calculate USD values for display (memoized)
  const collateralUSD = useMemo(
    () => (priceData ? (Number(collateralSats) / 1e8) * priceData.price : 0),
    [priceData, collateralSats]
  );

  // Get button text based on state (memoized)
  const buttonText = useMemo(() => {
    if (!isConnected) return 'Connect Wallet';
    if (isWaiting) {
      const timeLeft = getTimeUntilAvailable();
      return timeLeft ? `Waiting (${timeLeft})` : 'Waiting...';
    }
    if (isSubmitting) return statusMessage || 'Processing...';
    if (!metrics.isValid) return metrics.validationError || 'Enter Amounts';
    return 'Open Vault';
  }, [isConnected, isWaiting, getTimeUntilAvailable, isSubmitting, statusMessage, metrics.isValid, metrics.validationError]);

  // Show wallet preparation if needed
  if (showPreparation && preparationCollateral > 0) {
    return (
      <div className="space-y-6">
        <WalletPreparation
          requiredCollateral={preparationCollateral}
          onReady={handlePreparationReady}
          onSkip={handleCancelPreparation}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Collateral Input */}
      <div>
        <div className="flex justify-between items-center mb-2">
          <span className="text-sm text-zinc-400">Collateral (BTC)</span>
          {isConnected && (
            <span className="text-xs text-zinc-500">Balance: {formatBTC(balance)}</span>
          )}
        </div>
        <Input
          type="number"
          placeholder="0.00"
          min="0"
          step="any"
          value={collateralInput}
          onChange={(e) => setCollateralInput(e.target.value)}
          rightElement={<MaxButton onClick={handleMaxCollateral} disabled={!isConnected} />}
        />
        {collateralUSD > 0 && (
          <p className="text-xs text-zinc-500 mt-1">≈ {formatUSD(collateralUSD)}</p>
        )}
      </div>

      {/* Debt Input */}
      <div>
        <div className="flex justify-between items-center mb-2">
          <span className="text-sm text-zinc-400">Borrow (zkUSD)</span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">
              Min: {minDebtValue} | Max:{' '}
              {metrics.maxDebt > 0n ? (Number(metrics.maxDebt) / 1e8).toFixed(2) : '--'}
            </span>
          </div>
        </div>
        <Input
          type="number"
          placeholder={`Min ${minDebtValue} zkUSD`}
          min="0"
          step="any"
          value={debtInput}
          onChange={(e) => setDebtInput(e.target.value)}
          rightElement={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSetMinDebt}
                disabled={collateralSats === 0n}
                aria-label="Set minimum debt amount"
                className="text-xs font-medium text-zinc-400 hover:text-zinc-300 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                MIN
              </button>
              <span className="text-zinc-600">|</span>
              <MaxButton
                onClick={handleMaxDebt}
                disabled={metrics.maxDebt === 0n || maxDebtBelowMin}
              />
            </div>
          }
          error={metrics.validationError || undefined}
        />
        {maxDebtBelowMin && collateralSats > 0n && (
          <p className="text-xs text-amber-400 mt-1">
            Add more collateral to borrow minimum {minDebtValue} zkUSD
          </p>
        )}
      </div>

      {/* Interest Rate Selector - Liquity V2 Style */}
      <InterestRateSelector
        selectedRate={interestRateBps}
        onRateChange={setInterestRateBps}
        disabled={isSubmitting}
      />

      {/* Metrics Display */}
      {(collateralSats > 0n || debtRaw > 0n) && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="p-4 bg-zinc-800/50 rounded-xl space-y-3"
        >
          <div className="flex justify-between items-center">
            <span className="text-sm text-zinc-400">Collateral Ratio</span>
            <ICRBadge icr={metrics.icr} />
          </div>

          <div className="flex justify-between items-center">
            <span className="text-sm text-zinc-400">Liquidation Price</span>
            <span className="font-mono text-sm text-white">
              {metrics.liquidationPrice > 0 ? formatUSD(metrics.liquidationPrice) : '--'}
            </span>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-sm text-zinc-400">Opening Fee (1%)</span>
            <span className="font-mono text-sm text-white">
              {metrics.fee > 0n ? formatZkUSD(metrics.fee) : '--'}
            </span>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-sm text-zinc-400">Interest Rate</span>
            <span className="font-mono text-sm text-white">
              {(interestRateBps / 100).toFixed(2)}% APR
            </span>
          </div>

          <div className="flex justify-between items-center pt-2 border-t border-zinc-700">
            <span className="text-sm text-white font-medium">Total Debt</span>
            <span className="font-mono text-sm text-white">
              {metrics.totalDebt > 0n ? formatZkUSD(metrics.totalDebt) : '--'}
            </span>
          </div>
        </motion.div>
      )}

      {/* Progress indicator when loading */}
      {isSubmitting && progress > 0 && (
        <div className="space-y-2">
          <div className="flex justify-between text-xs text-zinc-500">
            <span>{statusMessage}</span>
            <span>{progress}%</span>
          </div>
          <div className="w-full bg-zinc-800 rounded-full h-1.5">
            <motion.div
              className="bg-primary h-1.5 rounded-full"
              initial={{ width: 0 }}
              animate={{ width: `${progress}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>
        </div>
      )}

      {/* Waiting state with countdown */}
      {isWaiting && (
        <motion.div
          role="alert"
          aria-live="polite"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-xl"
        >
          <div className="flex items-start gap-3">
            <span className="text-yellow-500 text-lg">⏱</span>
            <div className="flex-1">
              <p className="text-sm font-medium text-yellow-500">UTXO Temporarily Reserved</p>
              <p className="text-xs text-zinc-400 mt-1">
                Your UTXO is reserved in the prover cache. It will become available in{' '}
                <span className="font-medium text-yellow-500">
                  {getTimeUntilAvailable() || '~1 hour'}
                </span>
                .
              </p>
              <p className="text-xs text-zinc-500 mt-2">
                You can wait for it to expire, or get new BTC to try again.
              </p>
              <button
                onClick={reset}
                aria-label="Dismiss waiting message and try with different amounts"
                className="mt-3 text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                Dismiss and try with different amounts
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* Error display for specific error types */}
      {vaultError && !isWaiting && !vaultError.startsWith('UTXO_SPLIT_REQUIRED:') && (
        <motion.div
          role="alert"
          aria-live="assertive"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl"
        >
          <div className="flex items-start gap-3">
            <span className="text-red-500 text-lg">!</span>
            <div className="flex-1">
              <p className="text-sm font-medium text-red-500">
                {errorType === 'user_rejected' ? 'Transaction Cancelled' : 'Error'}
              </p>
              <p className="text-xs text-zinc-400 mt-1">{vaultError}</p>
              <button
                onClick={reset}
                aria-label="Dismiss error and try again"
                className="mt-3 text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                Try again
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* Protocol Info */}
      <div className="text-xs text-zinc-500 space-y-1">
        <p>Minimum collateral ratio: {PROTOCOL.MCR / 100}%</p>
        <p>Minimum debt: {Number(PROTOCOL.MIN_DEBT) / 1e8} zkUSD</p>
        <p>Opening fee: 1% of borrowed amount</p>
      </div>

      {/* UTXO Status - Show when connected */}
      {isConnected && <UtxoStatus />}

      {/* Submit Button */}
      <Button
        fullWidth
        size="lg"
        onClick={handleSubmit}
        loading={isSubmitting}
        disabled={(isConnected && !metrics.isValid) || isWaiting}
      >
        {buttonText}
      </Button>

      {/* Transaction Preview Modal */}
      <TransactionPreview
        isOpen={showPreview}
        onClose={() => setShowPreview(false)}
        onConfirm={handleConfirmTransaction}
        operation={{
          type: 'open_vault',
          collateral: collateralSats,
          debt: debtRaw,
          fee: metrics.fee,
          icr: metrics.icr,
          liquidationPrice: metrics.liquidationPrice,
          interestRateBps,
        }}
        isLoading={false}
      />

      {/* Transaction Status Modal */}
      <TransactionStatus
        isOpen={showTxStatus}
        onClose={handleCloseStatus}
        stage={txStage}
        progress={progress}
        txId={txId}
        error={txError}
        onRetry={handleRetry}
      />
    </div>
  );
}
