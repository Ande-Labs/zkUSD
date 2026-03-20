// Vault Service Tests
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { ZkUsdClient } from './client';

describe('VaultService Spell Builders', () => {
  let client: ZkUsdClient;

  beforeAll(() => {
    client = new ZkUsdClient({ network: 'testnet4' });
  });

  describe('buildOpenVaultSpell', () => {
    it('should generate a valid open vault spell', async () => {
      // Mock getBlockHeight
      vi.spyOn(client, 'getBlockHeight').mockResolvedValue(115000);

      const spell = await client.vault.buildOpenVaultSpell({
        collateral: 10000000n, // 0.1 BTC
        debt: 500000000000n, // 5000 zkUSD
        owner: 'tb1qtest123',
        collateralUtxo: 'abc123def456789abc123def456789abc123def456789abc123def456789abcd:0',
        ownerAddress: 'tb1qtest123',
        ownerPubkey: '02abc123def456789',
      });

      // Verify spell structure
      // 3 apps: $00=VaultManager, $01=Token(fungible), $02=TokenNFT
      // Oracle data is passed via public_inputs, not as a separate app
      expect(spell.version).toBe(9);
      expect(Object.keys(spell.apps)).toHaveLength(3);
      expect(spell.ins).toHaveLength(3); // VM state, collateral, token state
      expect(spell.outs).toHaveLength(5); // VM state, Vault NFT, zkUSD tokens, Token state NFT, Change

      // Verify app references use correct format
      expect(spell.apps['$00']).toMatch(/^n\//); // Vault Manager NFT
      expect(spell.apps['$01']).toMatch(/^t\//); // Token fungible
      expect(spell.apps['$02']).toMatch(/^n\//); // Token state NFT

      // Verify inputs: [0]=VM state, [1]=collateral, [2]=token state
      // Input 0 is VM state UTXO (from deployment config, not our test param)
      expect(spell.ins[0]!.charms!['$00']).toBeDefined(); // VM state
      // Input 1 is collateral UTXO (our test param)
      expect(spell.ins[1]!.utxo).toBe('abc123def456789abc123def456789abc123def456789abc123def456789abcd:0');
      expect(spell.ins[1]!.charms).toEqual({});

      // Verify outputs structure:
      // Output 0: VaultManager state, Output 1: Vault NFT
      // Output 2: Token state NFT, Output 3: zkUSD tokens, Output 4: Change

      // Output 0: Updated VaultManagerState
      expect(spell.outs[0]!.charms!['$00']).toBeDefined();
      expect((spell.outs[0]!.charms!['$00'] as { protocol?: unknown }).protocol).toBeDefined();

      // Output 1: Vault NFT (goes to owner)
      expect(spell.outs[1]!.address).toBeDefined();
      expect(spell.outs[1]!.charms!['$00']).toBeDefined();
      expect((spell.outs[1]!.charms!['$00'] as { collateral?: number }).collateral).toBe(10000000);
      expect((spell.outs[1]!.charms!['$00'] as { status?: string }).status).toBe('Active'); // Now string enum

      // Output 2: Token state NFT
      expect(spell.outs[2]!.charms!['$02']).toBeDefined();

      // Output 3: zkUSD tokens (fungible, goes to owner)
      expect(spell.outs[3]!.address).toBeDefined();
      expect(spell.outs[3]!.charms!['$01']).toBeDefined();
    });

    it('should include correct vault state fields', async () => {
      vi.spyOn(client, 'getBlockHeight').mockResolvedValue(115000);

      const spell = await client.vault.buildOpenVaultSpell({
        collateral: 50000000n, // 0.5 BTC
        debt: 1000000000000n, // 10000 zkUSD
        owner: 'tb1qowner',
        collateralUtxo: 'txid123:1',
        ownerAddress: 'tb1qowner',
        ownerPubkey: '03pubkey',
        interestRateBps: 150, // 1.5% APR
      });

      // Vault NFT is now at output index 1 (after VaultManagerState)
      const vaultState = spell.outs[1]!.charms!['$00'] as {
        id?: unknown;
        owner?: unknown;
        collateral?: number;
        created_at?: number;
        last_updated?: number;
        status?: string;
        interest_rate_bps?: number;
        accrued_interest?: number;
        redistributed_debt?: number;
        redistributed_collateral?: number;
        insurance_balance?: number;
      };

      // Verify all vault state fields
      expect(vaultState.id).toBeDefined();
      expect(Array.isArray(vaultState.owner)).toBe(true); // Now byte array
      expect(vaultState.collateral).toBe(50000000);
      expect(vaultState.created_at).toBe(115000);
      expect(vaultState.last_updated).toBe(115000);
      expect(vaultState.status).toBe('Active'); // Now string enum
      expect(vaultState.interest_rate_bps).toBe(150);
      expect(vaultState.accrued_interest).toBe(0);
      expect(vaultState.redistributed_debt).toBe(0);
      expect(vaultState.redistributed_collateral).toBe(0);
      expect(vaultState.insurance_balance).toBe(0);
    });
  });

  describe('getProtocolState', () => {
    it('should return default protocol state', async () => {
      const state = await client.vault.getProtocolState();

      expect(state.protocol.baseRate).toBe(50);
      expect(state.protocol.isPaused).toBe(false);
      expect(state.zkusdTokenId).toBeDefined();
      expect(state.stabilityPoolId).toBeDefined();
      expect(state.priceOracleId).toBeDefined();
    });
  });

  describe('getVaultsByOwner', () => {
    it('should return empty array (no indexer yet)', async () => {
      // Mock getAddressUtxos
      vi.spyOn(client, 'getAddressUtxos').mockResolvedValue([]);

      const vaults = await client.vault.getVaultsByOwner('tb1qtest');

      expect(vaults).toEqual([]);
    });
  });

  describe('calculateOpeningFee', () => {
    it('should calculate correct fee', () => {
      const debt = 1000_00000000n; // 1000 zkUSD
      const baseRate = 50; // 0.5%

      // Fee = debt * (baseRate + 50) / 10000
      // Fee = 1000 * (50 + 50) / 10000 = 1000 * 100 / 10000 = 10 zkUSD
      const fee = client.vault.calculateOpeningFee(debt, baseRate);

      expect(fee).toBe(10_00000000n);
    });
  });
});
