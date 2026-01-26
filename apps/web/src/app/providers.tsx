'use client';

import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Toaster, toast } from 'sonner';

import { DemoIndicator, ErrorBoundary, useDemoKeyboardShortcut } from '@/components/ui';
import { createLogger } from '@/lib/logger';

const queryLogger = createLogger('QueryClient');

interface ProvidersProps {
  children: ReactNode;
}

function DemoKeyboardHandler() {
  useDemoKeyboardShortcut();
  return null;
}

export function Providers({ children }: ProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
            refetchOnWindowFocus: false,
            retry: 2,
          },
        },
        queryCache: new QueryCache({
          onError: (error, query) => {
            queryLogger.error('Query failed', error, {
              queryKey: JSON.stringify(query.queryKey),
            });
            // Only show toast for queries that have already been rendered
            // (prevents duplicate toasts on initial load failures)
            if (query.state.data !== undefined) {
              toast.error('Failed to refresh data. Retrying...');
            }
          },
        }),
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>{children}</ErrorBoundary>
      <DemoIndicator />
      <DemoKeyboardHandler />
      <Toaster
        position="bottom-right"
        theme="dark"
        toastOptions={{
          style: {
            background: '#18181b',
            border: '1px solid #27272a',
            color: '#fafafa',
          },
        }}
        richColors
        closeButton
      />
    </QueryClientProvider>
  );
}
