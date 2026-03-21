'use client';

/**
 * TransactionStatus - Professional transaction progress display
 *
 * Shows clear status for each stage with educational content
 * and links to block explorer.
 */

import { Button, Modal } from '@/components/ui';
import { DEFAULT_NETWORK, NETWORKS } from '@/lib/constants';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  Loader2,
  Shield,
  X,
  AlertCircle,
} from 'lucide-react';
import { useMemo } from 'react';

export type TransactionStage =
  | 'idle'
  | 'building'
  | 'proving'
  | 'signing'
  | 'broadcasting'
  | 'confirming'
  | 'confirmed'
  | 'error';

interface TransactionStatusProps {
  isOpen: boolean;
  onClose: () => void;
  stage: TransactionStage;
  progress?: number;
  txId?: string;
  error?: string;
  onRetry?: () => void;
}

interface StageInfo {
  id: TransactionStage;
  label: string;
  description: string;
  duration: string;
  education?: string;
}

const STAGES: StageInfo[] = [
  {
    id: 'building',
    label: 'Building Transaction',
    description: 'Preparing the Charms spell',
    duration: '~5s',
    education: 'Charms spells encode your vault operation into a Bitcoin transaction.',
  },
  {
    id: 'proving',
    label: 'Generating ZK Proof',
    description: 'Creating cryptographic proof',
    duration: '~60-90s',
    education: 'Zero-knowledge proofs verify your vault is valid without revealing private data.',
  },
  {
    id: 'signing',
    label: 'Waiting for Signature',
    description: 'Please confirm in your wallet',
    duration: 'User action',
    education: 'Your signature authorizes the transaction. Only you can sign.',
  },
  {
    id: 'broadcasting',
    label: 'Broadcasting',
    description: 'Sending to Bitcoin network',
    duration: '~10s',
    education: 'Your transaction is being propagated across Bitcoin nodes.',
  },
  {
    id: 'confirming',
    label: 'Awaiting Confirmation',
    description: 'Waiting for block inclusion',
    duration: '~10 min',
    education: 'Bitcoin blocks are mined approximately every 10 minutes.',
  },
];

function StageIcon({
  stage,
  currentStage,
  isError,
}: {
  stage: TransactionStage;
  currentStage: TransactionStage;
  isError: boolean;
}) {
  const stageIndex = STAGES.findIndex((s) => s.id === stage);
  const currentIndex = STAGES.findIndex((s) => s.id === currentStage);

  if (isError && stage === currentStage) {
    return <AlertCircle className="w-5 h-5 text-red-400" />;
  }

  if (stageIndex < currentIndex || currentStage === 'confirmed') {
    return <CheckCircle2 className="w-5 h-5 text-green-400" />;
  }

  if (stage === currentStage) {
    return <Loader2 className="w-5 h-5 text-amber-400 animate-spin" />;
  }

  return <Circle className="w-5 h-5 text-zinc-600" />;
}

export function TransactionStatus({
  isOpen,
  onClose,
  stage,
  progress = 0,
  txId,
  error,
  onRetry,
}: TransactionStatusProps) {
  const network = NETWORKS[DEFAULT_NETWORK];
  const explorerUrl = network.explorerUrl;

  const currentStageInfo = useMemo(() => {
    return STAGES.find((s) => s.id === stage);
  }, [stage]);

  const isError = stage === 'error';
  const isComplete = stage === 'confirmed';
  const canClose = isComplete || isError || stage === 'confirming';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeOnOverlayClick={canClose}
      title={
        isComplete
          ? 'Transaction Confirmed'
          : isError
            ? 'Transaction Failed'
            : 'Processing Transaction'
      }
      size="md"
    >
      <div className="px-6 pb-6 space-y-6">
        {/* Success State */}
        {isComplete && (
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="flex flex-col items-center py-6"
          >
            <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mb-4">
              <CheckCircle2 className="w-8 h-8 text-green-400" />
            </div>
            <h3 className="text-xl font-semibold text-white mb-2">Success!</h3>
            <p className="text-sm text-zinc-400 text-center">
              Your vault has been created on Bitcoin.
            </p>
          </motion.div>
        )}

        {/* Error State */}
        {isError && (
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="flex flex-col items-center py-6"
          >
            <div className="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center mb-4">
              <X className="w-8 h-8 text-red-400" />
            </div>
            <h3 className="text-xl font-semibold text-white mb-2">Transaction Failed</h3>
            <p className="text-sm text-zinc-400 text-center max-w-xs">
              {error || 'Something went wrong. Please try again.'}
            </p>
          </motion.div>
        )}

        {/* Progress State */}
        {!isComplete && !isError && (
          <>
            {/* Progress Bar */}
            {progress > 0 && stage === 'proving' && (
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-400">Generating proof...</span>
                  <span className="text-amber-400">{progress}%</span>
                </div>
                <div className="h-2 bg-zinc-800 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-gradient-to-r from-amber-500 to-orange-500"
                    initial={{ width: 0 }}
                    animate={{ width: `${progress}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
              </div>
            )}

            {/* Stages List */}
            <div className="space-y-1">
              {STAGES.map((stageInfo, index) => {
                const stageIndex = STAGES.findIndex((s) => s.id === stage);
                const isActive = stageInfo.id === stage;
                const isPast = index < stageIndex;
                const isFuture = index > stageIndex;

                return (
                  <motion.div
                    key={stageInfo.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: index * 0.1 }}
                    className={`flex items-start gap-3 p-3 rounded-lg transition-colors ${
                      isActive
                        ? 'bg-amber-500/10 border border-amber-500/20'
                        : isPast
                          ? 'bg-green-500/5'
                          : 'opacity-50'
                    }`}
                  >
                    <div className="mt-0.5">
                      <StageIcon
                        stage={stageInfo.id}
                        currentStage={stage}
                        isError={isError}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <p
                          className={`font-medium ${
                            isActive
                              ? 'text-white'
                              : isPast
                                ? 'text-green-400'
                                : 'text-zinc-500'
                          }`}
                        >
                          {stageInfo.label}
                        </p>
                        <span className="text-xs text-zinc-500">{stageInfo.duration}</span>
                      </div>
                      {isActive && (
                        <motion.p
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className="text-sm text-zinc-400 mt-1"
                        >
                          {stageInfo.description}
                        </motion.p>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>

            {/* Educational Tip */}
            {currentStageInfo?.education && (
              <motion.div
                key={stage}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-4 bg-zinc-800/50 rounded-xl border border-zinc-700/50"
              >
                <div className="flex items-start gap-3">
                  <Shield className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-zinc-400">{currentStageInfo.education}</p>
                </div>
              </motion.div>
            )}
          </>
        )}

        {/* Confirming State - Can close */}
        {stage === 'confirming' && (
          <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl">
            <div className="flex items-start gap-3">
              <Clock className="w-5 h-5 text-blue-400 mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-sm font-medium text-blue-400">
                  Waiting for Bitcoin confirmation
                </p>
                <p className="text-xs text-zinc-400 mt-1">
                  You can close this window. We'll notify you when the transaction is confirmed.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Transaction Link */}
        {txId && (
          <a
            href={`${explorerUrl}/tx/${txId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 p-3 bg-zinc-800/50 rounded-lg text-sm text-zinc-400 hover:text-amber-400 transition-colors"
          >
            <span className="font-mono text-xs">
              {txId.slice(0, 8)}...{txId.slice(-8)}
            </span>
            <ExternalLink className="w-4 h-4" />
          </a>
        )}

        {/* Actions */}
        <div className="flex gap-3">
          {isError && onRetry && (
            <Button fullWidth onClick={onRetry}>
              Try Again
            </Button>
          )}

          {(isComplete || stage === 'confirming') && (
            <Button fullWidth onClick={onClose}>
              {isComplete ? 'Done' : 'Close'}
            </Button>
          )}

          {isError && (
            <Button variant="outline" fullWidth onClick={onClose}>
              Cancel
            </Button>
          )}
        </div>

        {/* Network Badge */}
        <div className="flex items-center justify-center gap-2 text-xs text-zinc-500">
          <div className="w-2 h-2 rounded-full bg-green-500" />
          <span>Bitcoin Testnet4</span>
        </div>
      </div>
    </Modal>
  );
}
