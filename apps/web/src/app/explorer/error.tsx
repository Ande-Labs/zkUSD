'use client';

import { Button } from '@/components/ui';
import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';

export default function ExplorerError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-8">
      <div className="text-center max-w-md">
        <div className="w-14 h-14 mx-auto mb-5 rounded-full bg-amber-500/20 flex items-center justify-center">
          <svg
            className="w-7 h-7 text-amber-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
        </div>
        <h2 className="text-lg font-semibold text-white mb-2">Explorer Unavailable</h2>
        <p className="text-zinc-400 text-sm mb-6">
          Failed to load protocol data. This may be a temporary issue with the Bitcoin node
          connection.
        </p>
        {error.digest && (
          <p className="text-xs text-zinc-600 font-mono mb-4">Error ID: {error.digest}</p>
        )}
        {process.env.NODE_ENV === 'development' && error.message && (
          <p className="text-xs text-zinc-500 font-mono mb-6 p-3 bg-zinc-900 border border-zinc-800 rounded-lg break-all text-left">
            {error.message}
          </p>
        )}
        <div className="flex gap-3 justify-center">
          <Button variant="outline" onClick={reset}>
            Retry
          </Button>
          <Button variant="secondary" onClick={() => window.location.assign('/')}>
            Back to Home
          </Button>
        </div>
      </div>
    </div>
  );
}
