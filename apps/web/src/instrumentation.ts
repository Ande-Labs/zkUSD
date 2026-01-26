/**
 * Next.js Instrumentation
 *
 * Initializes Sentry on the server side as early as possible.
 * This file is loaded by Next.js before any other server code runs.
 *
 * @see https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 */

import * as Sentry from '@sentry/nextjs';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('../sentry.server.config');
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('../sentry.client.config');
  }
}

export const onRequestError = Sentry.captureRequestError;
