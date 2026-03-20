'use client';

import { Skeleton } from '@/components/ui';
import type { TrackedVault } from '@/stores/vaults';
import { type ComponentType, Suspense, lazy } from 'react';

// ============================================================================
// Types
// ============================================================================

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  vault: TrackedVault;
}

// ============================================================================
// Lazy Modal Loading
// ============================================================================

const LazyAdjustVaultModal = lazy(() =>
  import('./adjust-vault-modal').then((mod) => ({ default: mod.AdjustVaultModal }))
);

const LazyCloseVaultModal = lazy(() =>
  import('./close-vault-modal').then((mod) => ({ default: mod.CloseVaultModal }))
);

// ============================================================================
// Modal Loading Fallback
// ============================================================================

function ModalLoadingFallback() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative z-10 w-full max-w-md mx-4 p-6 bg-zinc-900 rounded-2xl border border-zinc-800">
        <Skeleton className="h-6 w-32 mb-4" />
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-10 w-full" />
          <div className="flex gap-3">
            <Skeleton className="h-10 flex-1" />
            <Skeleton className="h-10 flex-1" />
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Lazy Modal Wrapper HOC
// ============================================================================

function withLazyLoading<P extends ModalProps>(
  LazyComponent: ComponentType<P>,
  displayName: string
) {
  function LazyModalWrapper(props: P) {
    // Only render the lazy component when the modal is open
    // This prevents unnecessary loading of modal code
    if (!props.isOpen) {
      return null;
    }

    return (
      <Suspense fallback={<ModalLoadingFallback />}>
        <LazyComponent {...props} />
      </Suspense>
    );
  }

  LazyModalWrapper.displayName = displayName;
  return LazyModalWrapper;
}

// ============================================================================
// Exported Lazy Modals
// ============================================================================

/**
 * Lazy-loaded AdjustVaultModal
 *
 * The modal component code is only loaded when the modal is opened,
 * reducing initial bundle size and improving page load performance.
 */
export const AdjustVaultModalLazy = withLazyLoading<ModalProps>(
  LazyAdjustVaultModal,
  'AdjustVaultModalLazy'
);

/**
 * Lazy-loaded CloseVaultModal
 *
 * The modal component code is only loaded when the modal is opened,
 * reducing initial bundle size and improving page load performance.
 */
export const CloseVaultModalLazy = withLazyLoading<ModalProps>(
  LazyCloseVaultModal,
  'CloseVaultModalLazy'
);
