'use client';

import { formatPoints } from '@/lib/testnet-rewards';
import { cn } from '@/lib/utils';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';

export interface PointsToastProps {
  points: number | null;
  onDismiss?: () => void;
  className?: string;
}

export function PointsToast({ points, onDismiss, className }: PointsToastProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (points !== null && points > 0) {
      setIsVisible(true);

      const timer = setTimeout(() => {
        setIsVisible(false);
        onDismiss?.();
      }, 3000);

      return () => clearTimeout(timer);
    }
  }, [points, onDismiss]);

  return (
    <AnimatePresence>
      {isVisible && points !== null && (
        <motion.div
          initial={{ opacity: 0, y: 50, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.9 }}
          transition={{ type: 'spring', stiffness: 400, damping: 25 }}
          className={cn(
            'fixed bottom-6 right-6 z-50',
            'bg-gradient-to-r from-amber-500 to-orange-500',
            'text-black font-bold px-6 py-4 rounded-xl',
            'shadow-lg shadow-amber-500/30',
            'flex items-center gap-3',
            className
          )}
        >
          <motion.div
            initial={{ rotate: -15 }}
            animate={{ rotate: [0, 15, -15, 0] }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="text-2xl"
          >
            +
          </motion.div>
          <div>
            <div className="text-2xl font-mono">{formatPoints(points)}</div>
            <div className="text-xs opacity-80">Points Earned!</div>
          </div>
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: [1, 1.2, 1] }}
            transition={{ duration: 0.3, delay: 0.1 }}
            className="ml-2"
          >
            <svg
              className="w-6 h-6"
              fill="currentColor"
              viewBox="0 0 20 20"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                clipRule="evenodd"
              />
            </svg>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Hook to use the toast
export function usePointsToast() {
  const [points, setPoints] = useState<number | null>(null);

  const showPoints = (amount: number) => {
    setPoints(amount);
  };

  const dismiss = () => {
    setPoints(null);
  };

  return {
    points,
    showPoints,
    dismiss,
    Toast: () => <PointsToast points={points} onDismiss={dismiss} />,
  };
}
