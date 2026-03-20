# Integration Tests

This directory contains integration tests for the zkUSD SDK that run against testnet4.

## Overview

Integration tests verify real network interactions including:

- Bitcoin network connectivity
- Price oracle functionality
- Vault state queries
- Spell building and validation
- UTXO management

These tests use **mock signing** - they build valid spells but do not broadcast transactions. This allows testing the full flow without spending testnet funds.

## Running Tests

### Prerequisites

1. Node.js 18+ and pnpm installed
2. Network connectivity to mempool.space API
3. (Optional) Testnet4 wallet for balance queries

### Quick Start

```bash
# From the SDK package directory
cd packages/sdk

# Run integration tests
INTEGRATION_TEST=true pnpm test:integration

# Run with verbose output
INTEGRATION_TEST=true pnpm test:integration -- --reporter=verbose
```

### Run Specific Tests

```bash
# Run only price oracle tests
INTEGRATION_TEST=true pnpm test:integration -- -t "Price Oracle"

# Run only vault opening tests
INTEGRATION_TEST=true pnpm test:integration -- -t "Vault Opening"
```

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `INTEGRATION_TEST` | Enable integration tests | `false` |
| `TEST_NETWORK` | Network to test against | `testnet4` |
| `TEST_WALLET_ADDRESS` | Custom testnet4 address | Mock address |
| `TEST_WALLET_PUBKEY` | Corresponding public key | Mock pubkey |

### Example Configuration

```bash
# .env.test.local
INTEGRATION_TEST=true
TEST_NETWORK=testnet4
TEST_WALLET_ADDRESS=tb1qyouraddresshere
TEST_WALLET_PUBKEY=02yourpubkeyhere
```

## Test Categories

### Network Connection Tests
- Block height queries
- Fee estimation
- Deployment config loading

### Price Oracle Tests
- Real-time BTC/USD price fetching
- Multiple API fallbacks (CoinGecko, Coinbase, Kraken)
- Price caching behavior
- Stale price detection

### Vault State Tests
- Protocol state queries
- Vault enumeration by owner
- Fee calculations

### Vault Operation Tests
- Open vault simulation
- Spell building and validation
- Collateral ratio calculations
- Minimum/maximum parameters

### UTXO Tests
- Address balance queries
- UTXO enumeration
- Spend status checking

## Testnet Faucets

Get testnet4 BTC for testing:

1. **Mempool Testnet4 Faucet**: https://mempool.space/testnet4/faucet
2. **Alternative**: Search "Bitcoin testnet4 faucet"

**Important**: Testnet4 is the current Bitcoin test network. Do not use mainnet addresses.

## Safety Notes

### What These Tests DO:
- Query blockchain data via mempool.space API
- Build valid Charms spells
- Validate transaction structures
- Calculate fees and ratios

### What These Tests DO NOT:
- Broadcast transactions
- Spend any funds
- Modify blockchain state
- Require actual wallet signing

### Running Against Mainnet

**NOT RECOMMENDED** for integration tests. The tests are designed for testnet4.

If you must test mainnet connectivity:

```bash
TEST_NETWORK=mainnet INTEGRATION_TEST=true pnpm test:integration -- -t "Network Connection"
```

**WARNING**: Never provide mainnet private keys or signing capabilities to tests.

## Troubleshooting

### Tests Skip Automatically

Make sure `INTEGRATION_TEST=true` is set:

```bash
# Check environment
echo $INTEGRATION_TEST

# Set for current session
export INTEGRATION_TEST=true
pnpm test:integration
```

### Network Timeouts

The mempool.space API may rate limit requests. Tests include retry logic but may still fail under heavy load:

```bash
# Increase timeout
INTEGRATION_TEST=true pnpm test:integration -- --testTimeout=60000
```

### Price Oracle Failures

If all price APIs fail, tests will fail. This usually indicates:
- Network connectivity issues
- All APIs being rate limited
- Regional API blocks

Try again after a few minutes.

### Missing Deployment Config

If deployment config fails to load:

```
Error: No deployment config available for network: testnet4
```

Check that `packages/config/src/testnet4.ts` exists and is properly configured.

## Writing New Tests

### Test Template

```typescript
import { describe, it, expect } from 'vitest';
import { ZkUsdClient } from '../client';
import { shouldRunIntegration, getTestNetwork } from './test-utils';

const runTest = shouldRunIntegration();

describe.skipIf(!runTest)('My Integration Tests', () => {
  let client: ZkUsdClient;

  beforeAll(() => {
    client = new ZkUsdClient({ network: getTestNetwork() });
  });

  it('should do something', async () => {
    const result = await client.someMethod();
    expect(result).toBeDefined();
  });
});
```

### Using Test Utilities

```typescript
import {
  createMockWallet,
  generateMockUtxo,
  generateTestAmounts,
  retry,
  logTestInfo,
  formatBtc,
  formatZkusd,
  TestResourceTracker,
} from './test-utils';

// Create mock wallet
const wallet = createMockWallet('testnet4');

// Generate test data
const utxo = generateMockUtxo();
const { collateral, debt } = generateTestAmounts();

// Retry flaky operations
const result = await retry(() => client.getBlockHeight());

// Log formatted output
logTestInfo('Test Result', {
  collateral: formatBtc(collateral),
  debt: formatZkusd(debt),
});

// Track resources for cleanup
const tracker = new TestResourceTracker();
tracker.track('spell', 'my-spell');
await tracker.cleanup();
```

## CI/CD Integration

Integration tests run separately from unit tests to avoid flaky CI builds:

```yaml
# Example GitHub Actions workflow
jobs:
  unit-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pnpm test

  integration-tests:
    runs-on: ubuntu-latest
    # Run less frequently or manually
    if: github.event_name == 'workflow_dispatch'
    steps:
      - uses: actions/checkout@v4
      - run: INTEGRATION_TEST=true pnpm test:integration
```

## File Structure

```
src/integration/
  README.md                    # This file
  test-utils.ts                # Helper functions and utilities
  vault-operations.test.ts     # Vault integration tests
  # Add more test files as needed:
  # stability-pool.test.ts
  # token-operations.test.ts
  # liquidation.test.ts
```
