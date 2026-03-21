'use client';

/**
 * TransactionPreview - Professional pre-transaction confirmation
 *
 * Shows users exactly what will happen before they sign.
 * Includes risk warnings and educational content.
 */

import { Button, ICRBadge, Modal } from '@/components/ui';
import { usePrice } from '@/hooks/use-price';
import { PROTOCOL } from '@/lib/constants';
import { formatBTC, formatUSD, formatZkUSD } from '@/lib/utils';
import { AlertTriangle, ArrowRight, Clock, ExternalLink, Shield, Zap } from 'lucide-react';
import { useMemo } from 'react';

interface TransactionPreviewProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  operation: {
    type: 'open_vault' | 'adjust_vault' | 'close_vault';
    collateral: bigint;
    debt: bigint;
    fee: bigint;
    icr: number;
    liquidationPrice: number;
    interestRateBps?: number;
  };
  isLoading?: boolean;
}

export function TransactionPreview({
  isOpen,
  onClose,
  onConfirm,
  operation,
  isLoading = false,
}: TransactionPreviewProps) {
  const { data: priceData } = usePrice();
  const btcPrice = priceData?.price ?? 0;

  const collateralUSD = (Number(operation.collateral) / 1e8) * btcPrice;

  // Calculate price drop percentage to liquidation
  const priceDropToLiquidation = useMemo(() => {
    if (btcPrice <= 0 || operation.liquidationPrice <= 0) return 0;
    return ((btcPrice - operation.liquidationPrice) / btcPrice) * 100;
  }, [btcPrice, operation.liquidationPrice]);

  const operationTitle = {
    open_vault: 'Open New Vault',
    adjust_vault: 'Adjust Vault',
    close_vault: 'Close Vault',
  }[operation.type];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Confirm Transaction"
      description={operationTitle}
      size="md"
    >
      <div className="px-6 pb-6 space-y-6">
        {/* Operation Summary */}
        <div className="p-4 bg-zinc-800/50 rounded-xl space-y-4">
          <h4 className="text-sm font-medium text-zinc-400 uppercase tracking-wide">
            Transaction Summary
          </h4>

          <div className="space-y-3">
            {/* Collateral */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-amber-500/20 flex items-center justify-center">
                  <span className="text-amber-400 text-sm">₿</span>
                </div>
                <div>
                  <p className="text-sm text-zinc-400">Deposit Collateral</p>
                </div>
              </div>
              <div className="text-right">
                <p className="font-mono text-white">{formatBTC(Number(operation.collateral))}</p>
                <p className="text-xs text-zinc-500">≈ {formatUSD(collateralUSD)}</p>
              </div>
            </div>

            <div className="flex justify-center">
              <ArrowRight className="w-4 h-4 text-zinc-600" />
            </div>

            {/* Receive */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-green-500/20 flex items-center justify-center">
                  <span className="text-green-400 text-sm">$</span>
                </div>
                <div>
                  <p className="text-sm text-zinc-400">Receive zkUSD</p>
                </div>
              </div>
              <div className="text-right">
                <p className="font-mono text-green-400">{formatZkUSD(operation.debt)}</p>
              </div>
            </div>
          </div>

          {/* Fees */}
          <div className="pt-3 border-t border-zinc-700 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-zinc-500">Opening Fee (1%)</span>
              <span className="font-mono text-zinc-400">{formatZkUSD(operation.fee)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-zinc-500">Total Debt</span>
              <span className="font-mono text-white">{formatZkUSD(operation.debt + operation.fee)}</span>
            </div>
            {operation.interestRateBps && (
              <div className="flex justify-between text-sm">
                <span className="text-zinc-500">Interest Rate</span>
                <span className="font-mono text-zinc-400">
                  {(operation.interestRateBps / 100).toFixed(2)}% APR
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Risk Metrics */}
        <div className="p-4 bg-zinc-800/50 rounded-xl space-y-4">
          <h4 className="text-sm font-medium text-zinc-400 uppercase tracking-wide">
            Risk Assessment
          </h4>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-zinc-500 mb-1">Collateral Ratio</p>
              <ICRBadge icr={operation.icr} />
            </div>
            <div>
              <p className="text-xs text-zinc-500 mb-1">Liquidation Price</p>
              <p className="font-mono text-red-400">{formatUSD(operation.liquidationPrice)}</p>
            </div>
          </div>

          {/* Price Buffer */}
          <div className="p-3 bg-zinc-900/50 rounded-lg">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-zinc-500">Current BTC Price</span>
              <span className="font-mono text-sm text-white">{formatUSD(btcPrice)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500">Buffer to Liquidation</span>
              <span className={`font-mono text-sm ${
                priceDropToLiquidation > 30 ? 'text-green-400' :
                priceDropToLiquidation > 15 ? 'text-amber-400' : 'text-red-400'
              }`}>
                -{priceDropToLiquidation.toFixed(1)}%
              </span>
            </div>
          </div>
        </div>

        {/* Risk Warning */}
        <div className="p-4 bg-amber-500/5 border border-amber-500/20 rounded-xl">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 mt-0.5 flex-shrink-0" />
            <div className="space-y-2">
              <p className="text-sm font-medium text-amber-400">Understand the Risks</p>
              <ul className="text-xs text-zinc-400 space-y-1.5">
                <li className="flex items-start gap-2">
                  <span className="text-amber-500 mt-0.5">•</span>
                  <span>
                    Your vault will be liquidated if the collateral ratio falls below {PROTOCOL.MCR / 100}%
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-amber-500 mt-0.5">•</span>
                  <span>
                    Liquidation occurs at BTC price of <strong className="text-amber-200">{formatUSD(operation.liquidationPrice)}</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-amber-500 mt-0.5">•</span>
                  <span>
                    You must repay the full debt + fees to recover your collateral
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Timing Info */}
        <div className="flex items-center gap-4 p-4 bg-zinc-800/30 rounded-xl">
          <div className="flex items-center gap-2 flex-1">
            <Zap className="w-4 h-4 text-amber-400" />
            <div>
              <p className="text-xs text-zinc-400">ZK Proof Generation</p>
              <p className="text-sm text-white">~60-90 seconds</p>
            </div>
          </div>
          <div className="w-px h-8 bg-zinc-700" />
          <div className="flex items-center gap-2 flex-1">
            <Clock className="w-4 h-4 text-blue-400" />
            <div>
              <p className="text-xs text-zinc-400">Bitcoin Confirmation</p>
              <p className="text-sm text-white">~10 minutes</p>
            </div>
          </div>
        </div>

        {/* Network Info */}
        <div className="flex items-center justify-center gap-2 text-xs text-zinc-500">
          <Shield className="w-3.5 h-3.5" />
          <span>Bitcoin Testnet4 • Secured by Charms Protocol</span>
        </div>

        {/* Actions */}
        <div className="flex gap-3 pt-2">
          <Button
            variant="outline"
            fullWidth
            onClick={onClose}
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button
            fullWidth
            onClick={onConfirm}
            loading={isLoading}
          >
            {isLoading ? 'Processing...' : 'Confirm & Sign'}
          </Button>
        </div>

        {/* Help Link */}
        <div className="text-center">
          <a
            href="https://docs.zkusd.io/risks"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-amber-400 transition-colors"
          >
            Learn more about liquidation risks
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </Modal>
  );
}
