'use client';

import { useDemoMode, useDemoKeyboardShortcut as useDemoKeyboardShortcutHook } from '@/hooks';
import { cn } from '@/lib/utils';

/**
 * Demo Mode Indicator
 *
 * Shows when demo mode is active and provides controls to toggle it.
 * Professional presentation-ready design.
 */
export function DemoIndicator() {
  const { isDemoMode, isMounted, disableDemo } = useDemoMode();

  if (!isMounted || !isDemoMode) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2">
      <div
        className={cn(
          'flex items-center gap-2 px-3 py-1.5 rounded-full',
          'bg-amber-500/20 border border-amber-500/30',
          'text-amber-400 text-xs font-medium',
          'backdrop-blur-sm shadow-lg'
        )}
      >
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
        </span>
        <span>Demo Mode</span>
        <button
          type="button"
          onClick={() => {
            disableDemo();
            window.location.reload();
          }}
          className="ml-1 text-amber-300 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
          aria-label="Exit Demo Mode"
        >
          <svg
            className="w-3.5 h-3.5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}

/**
 * Demo Mode Banner - More prominent version for presentations
 */
export function DemoModeBanner() {
  const { isDemoMode, isMounted } = useDemoMode();

  if (!isMounted || !isDemoMode) return null;

  return (
    <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/20 to-amber-500/10 border-b border-amber-500/20">
      <div className="container mx-auto px-4 py-2 flex items-center justify-center gap-3">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
        </span>
        <span className="text-sm text-amber-300 font-medium">
          Demo Mode - Simulated transactions for presentation
        </span>
        <span className="text-xs text-amber-500/60">|</span>
        <span className="text-xs text-amber-500/80">Testnet4</span>
      </div>
    </div>
  );
}

/**
 * Demo Toggle Button - For manually entering demo mode
 */
export function DemoToggleButton({ className }: { className?: string }) {
  const { isDemoMode, isMounted, toggleDemo } = useDemoMode();

  if (!isMounted) return null;

  return (
    <button
      type="button"
      onClick={() => {
        toggleDemo();
        window.location.reload();
      }}
      className={cn(
        'text-xs px-2 py-1 rounded',
        'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
        isDemoMode
          ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
          : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-300',
        className
      )}
      aria-pressed={isDemoMode}
      aria-label={isDemoMode ? 'Exit Demo Mode' : 'Enter Demo Mode'}
    >
      {isDemoMode ? 'Exit Demo' : 'Demo Mode'}
    </button>
  );
}

/**
 * Keyboard shortcut to toggle demo mode (Ctrl+Shift+D)
 * Re-exported from hooks for convenience
 */
export const useDemoKeyboardShortcut = useDemoKeyboardShortcutHook;
