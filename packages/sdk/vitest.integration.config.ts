import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Only include integration tests
    include: ['src/integration/**/*.test.ts'],
    // Exclude unit tests
    exclude: ['src/**/*.test.ts', '!src/integration/**/*.test.ts'],
    // Longer timeout for network operations
    testTimeout: 60000, // 60s
    // Hook timeout for setup/teardown
    hookTimeout: 30000, // 30s
    // Slower retry for flaky network tests
    retry: 1,
    // Sequential execution for integration tests
    sequence: {
      shuffle: false,
    },
    // Reporter config
    reporters: ['default'],
    // Coverage not typically needed for integration tests
    coverage: {
      enabled: false,
    },
  },
});
