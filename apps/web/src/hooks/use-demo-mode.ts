'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

// ============================================================================
// Constants
// ============================================================================

const STORAGE_KEY = 'zkusd_demo_mode';
const URL_PARAM = 'demo';

// ============================================================================
// External Store for Demo Mode
// ============================================================================

type Listener = () => void;

const listeners = new Set<Listener>();

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function getSnapshot(): boolean {
  if (typeof window === 'undefined') return false;

  // Check environment variable
  const envDemo = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

  // Check URL parameter
  const urlParams = new URLSearchParams(window.location.search);
  const urlDemo = urlParams.get(URL_PARAM) === 'true';

  // Check localStorage
  const localDemo = localStorage.getItem(STORAGE_KEY) === 'true';

  return envDemo || urlDemo || localDemo;
}

function getServerSnapshot(): boolean {
  return false;
}

// ============================================================================
// Hook
// ============================================================================

export interface UseDemoModeReturn {
  /** Whether demo mode is currently active */
  isDemoMode: boolean;
  /** Whether the hook has mounted (useful for SSR) */
  isMounted: boolean;
  /** Enable demo mode */
  enableDemo: () => void;
  /** Disable demo mode */
  disableDemo: () => void;
  /** Toggle demo mode */
  toggleDemo: () => boolean;
  /** Check if demo mode is enabled via URL parameter (read-only) */
  isUrlDemo: boolean;
  /** Check if demo mode is enabled via environment variable (read-only) */
  isEnvDemo: boolean;
}

/**
 * Centralized hook for demo mode state management.
 *
 * This hook provides a single source of truth for demo mode state,
 * replacing scattered localStorage/URL checks throughout the codebase.
 *
 * Features:
 * - Checks environment variable (NEXT_PUBLIC_DEMO_MODE)
 * - Checks URL parameter (?demo=true)
 * - Checks localStorage (zkusd_demo_mode)
 * - Provides memoized values and callbacks
 * - Syncs across components via useSyncExternalStore
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const { isDemoMode, enableDemo, disableDemo, toggleDemo } = useDemoMode();
 *
 *   if (isDemoMode) {
 *     return <DemoContent />;
 *   }
 *   return <RealContent />;
 * }
 * ```
 */
export function useDemoMode(): UseDemoModeReturn {
  const [isMounted, setIsMounted] = useState(false);

  // Use useSyncExternalStore for consistent state across components
  const isDemoMode = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // Track mount state for SSR
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Check URL parameter (memoized)
  const isUrlDemo = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(URL_PARAM) === 'true';
  }, []);

  // Check environment variable (memoized)
  const isEnvDemo = useMemo(() => {
    return process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
  }, []);

  // Enable demo mode
  const enableDemo = useCallback(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, 'true');
    notifyListeners();
  }, []);

  // Disable demo mode
  const disableDemo = useCallback(() => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(STORAGE_KEY);
    notifyListeners();
  }, []);

  // Toggle demo mode
  const toggleDemo = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;

    const currentState = getSnapshot();
    if (currentState) {
      localStorage.removeItem(STORAGE_KEY);
      notifyListeners();
      return false;
    }
    localStorage.setItem(STORAGE_KEY, 'true');
    notifyListeners();
    return true;
  }, []);

  return {
    isDemoMode,
    isMounted,
    enableDemo,
    disableDemo,
    toggleDemo,
    isUrlDemo,
    isEnvDemo,
  };
}

/**
 * Hook for keyboard shortcut to toggle demo mode (Ctrl+Shift+D)
 *
 * This is a separate hook to allow selective use of the shortcut.
 */
export function useDemoKeyboardShortcut(): void {
  const { toggleDemo } = useDemoMode();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key === 'D') {
        e.preventDefault();
        const newState = toggleDemo();
        console.log(`[Demo Mode] ${newState ? 'Enabled' : 'Disabled'}`);
        window.location.reload();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleDemo]);
}
