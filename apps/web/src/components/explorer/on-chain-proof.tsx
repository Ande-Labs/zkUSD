'use client';

import { Badge, Tooltip } from '@/components/ui';
import { EXPLORER_BASE_URL, FIRST_MINT_TX, SECOND_MINT_TX } from '@/features/explorer';
import { getTxUrl } from '@/lib/sdk';
import { truncateTxId } from '@/lib/utils';
import { TESTNET4_CONFIG } from '@zkusd/config';
import { motion } from 'framer-motion';
import { useCallback, useState } from 'react';

const TOKEN_APP_ID = TESTNET4_CONFIG.contracts.zkusdToken.appId;
const TOKEN_VK = TESTNET4_CONFIG.contracts.zkusdToken.vk;
const TOKEN_STATE_UTXO = TESTNET4_CONFIG.contracts.zkusdToken.stateUtxo;
const VM_STATE_UTXO = TESTNET4_CONFIG.contracts.vaultManager.stateUtxo;
const TOKEN_SUPPLY = TESTNET4_CONFIG.protocolState
  ? (TESTNET4_CONFIG.protocolState.tokenTotalSupply / 1e8).toFixed(0)
  : '0';
const TOTAL_COLLATERAL = TESTNET4_CONFIG.protocolState
  ? (TESTNET4_CONFIG.protocolState.totalCollateral / 1e8).toFixed(4)
  : '0';
const ACTIVE_VAULTS = TESTNET4_CONFIG.protocolState?.activeVaultCount ?? 0;

/**
 * Spell TX output structure for mint transactions.
 * Charms spells produce outputs in a deterministic order:
 *   outs[0] = VaultManager state NFT (protocol counters)
 *   outs[1] = Vault NFT (collateral + debt metadata)
 *   outs[2] = Token state NFT (total supply tracker)
 *   outs[3] = Minted zkUSD tokens (fungible charm)
 *   outs[4] = BTC change
 */
const SPELL_OUTPUTS = [
  {
    index: 0,
    label: 'VaultManager State',
    type: 'NFT',
    description: 'Protocol state with total collateral, debt, and vault count',
  },
  {
    index: 1,
    label: 'Vault NFT',
    type: 'NFT',
    description: 'Your vault holding collateral and debt metadata',
  },
  {
    index: 2,
    label: 'Token State',
    type: 'NFT',
    description: 'Token supply tracker (total_supply incremented)',
  },
  {
    index: 3,
    label: 'zkUSD Tokens',
    type: 'Fungible',
    description: 'The minted zkUSD — this is the actual stablecoin output',
  },
  { index: 4, label: 'BTC Change', type: 'BTC', description: 'Remaining BTC returned to owner' },
];

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [text]);

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="text-zinc-500 hover:text-zinc-300 transition-colors p-0.5"
      aria-label="Copy to clipboard"
    >
      {copied ? (
        <svg
          aria-hidden="true"
          className="w-3.5 h-3.5 text-green-400"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
      ) : (
        <svg
          aria-hidden="true"
          className="w-3.5 h-3.5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
          />
        </svg>
      )}
    </button>
  );
}

export function OnChainProof() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: 0.1 }}
      className="space-y-6"
    >
      {/* Live zkUSD - Hero Section */}
      <div className="bg-gradient-to-br from-amber-500/10 to-orange-500/5 border border-amber-500/20 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-3 h-3 rounded-full bg-green-500 animate-pulse" />
          <h3 className="text-lg font-bold text-white">zkUSD is Live on Bitcoin</h3>
        </div>

        <div className="grid grid-cols-3 gap-4 mb-5">
          <div className="text-center">
            <p className="text-2xl font-bold text-amber-400 font-mono">{TOKEN_SUPPLY}</p>
            <p className="text-xs text-zinc-400">zkUSD Minted</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-white font-mono">{TOTAL_COLLATERAL}</p>
            <p className="text-xs text-zinc-400">BTC Locked</p>
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-white font-mono">{ACTIVE_VAULTS}</p>
            <p className="text-xs text-zinc-400">Active Vaults</p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs text-zinc-400 font-medium uppercase tracking-wide">Verify on Bitcoin Testnet4:</p>
          <div className="flex flex-wrap gap-2">
            <a
              href={getTxUrl(FIRST_MINT_TX)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg text-sm text-white transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-green-500" />
              First Mint TX
              <svg className="w-4 h-4 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
            <a
              href={getTxUrl(SECOND_MINT_TX)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg text-sm text-white transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-green-500" />
              Second Mint TX
              <svg className="w-4 h-4 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
            <a
              href={`${EXPLORER_BASE_URL}/tx/${TOKEN_STATE_UTXO.split(':')[0]}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3 py-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-lg text-sm text-amber-400 transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Token State UTXO
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
          </div>
        </div>
      </div>

      {/* Token Identity */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-white mb-1">How to Identify zkUSD On-Chain</h3>
        <p className="text-xs text-zinc-500 mb-4">
          zkUSD tokens are Charms fungible tokens embedded in Bitcoin taproot outputs. Any UTXO
          carrying a charm with tag{' '}
          <code className="text-amber-400 bg-zinc-800 px-1 rounded">t/</code> and the token App ID
          below holds zkUSD.
        </p>

        <div className="space-y-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-zinc-500 block">Token App ID</span>
              <span className="text-zinc-600 block mt-0.5">
                Unique identifier of the zkUSD token contract
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Tooltip content={TOKEN_APP_ID}>
                <code className="font-mono text-amber-400">{truncateTxId(TOKEN_APP_ID, 8)}</code>
              </Tooltip>
              <CopyButton text={TOKEN_APP_ID} />
            </div>
          </div>

          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-zinc-500 block">Verification Key (VK)</span>
              <span className="text-zinc-600 block mt-0.5">
                ZK circuit hash proving token logic is valid
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Tooltip content={TOKEN_VK}>
                <code className="font-mono text-zinc-300">{truncateTxId(TOKEN_VK, 8)}</code>
              </Tooltip>
              <CopyButton text={TOKEN_VK} />
            </div>
          </div>

          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-zinc-500 block">Charm Reference</span>
              <span className="text-zinc-600 block mt-0.5">
                Full charm tag used in spell transactions (<code className="text-amber-400">t</code>{' '}
                = fungible token)
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <code className="font-mono text-zinc-300 text-[10px]">
                t/{truncateTxId(TOKEN_APP_ID, 4)}/...
              </code>
              <CopyButton text={`t/${TOKEN_APP_ID}/${TOKEN_VK}`} />
            </div>
          </div>
        </div>
      </div>

      {/* Spell TX Anatomy */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-sm font-semibold text-white">Mint Spell Transaction Anatomy</h3>
          <a
            href={getTxUrl(FIRST_MINT_TX)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-amber-400/80 hover:text-amber-400 transition-colors inline-flex items-center gap-1"
          >
            View full TX
            <svg
              aria-hidden="true"
              className="w-3 h-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
              />
            </svg>
          </a>
        </div>
        <p className="text-xs text-zinc-500 mb-4">
          Every zkUSD mint produces a Charms spell with 5 deterministic outputs. Output #3 always
          holds the newly minted tokens.
        </p>

        <div className="space-y-2">
          {SPELL_OUTPUTS.map((out) => {
            const isToken = out.index === 3;

            return (
              <div
                key={out.index}
                className={`flex items-center gap-3 p-2.5 rounded-lg border ${
                  isToken ? 'border-amber-500/30 bg-amber-500/5' : 'border-zinc-800 bg-zinc-800/30'
                }`}
              >
                {/* Index */}
                <div
                  className={`w-7 h-7 rounded-md flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                    isToken ? 'bg-amber-500/20 text-amber-400' : 'bg-zinc-800 text-zinc-500'
                  }`}
                >
                  #{out.index}
                </div>

                {/* Label + description */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-sm font-medium ${isToken ? 'text-amber-400' : 'text-white'}`}
                    >
                      {out.label}
                    </span>
                    <Badge
                      variant={isToken ? 'warning' : out.type === 'BTC' ? 'default' : 'info'}
                      size="sm"
                    >
                      {out.type}
                    </Badge>
                    {isToken && (
                      <Badge variant="success" size="sm">
                        {TOKEN_SUPPLY} zkUSD
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500 mt-0.5 truncate">{out.description}</p>
                </div>

                {/* Link */}
                <a
                  href={`${EXPLORER_BASE_URL}/tx/${FIRST_MINT_TX}#flow=&vout=${out.index}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-zinc-500 hover:text-amber-400 transition-colors shrink-0"
                >
                  <span className="sr-only">View output #{out.index} on mempool.space</span>
                  <svg
                    aria-hidden="true"
                    className="w-4 h-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                    />
                  </svg>
                </a>
              </div>
            );
          })}
        </div>

        {/* UTXO link for the token output */}
        <div className="mt-4 pt-4 border-t border-zinc-800">
          <p className="text-xs text-zinc-500 mb-2">
            Token UTXO (the {TOKEN_SUPPLY} zkUSD live here):
          </p>
          <div className="flex items-center gap-2">
            <a
              href={getTxUrl(FIRST_MINT_TX)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-xs text-amber-400 hover:text-amber-300 transition-colors"
            >
              {truncateTxId(FIRST_MINT_TX, 10)}:3
            </a>
            <CopyButton text={`${FIRST_MINT_TX}:3`} />
            <span className="text-xs text-zinc-600">
              547 sats (taproot dust carrying charm data)
            </span>
          </div>
        </div>
      </div>

      {/* How it works */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-white mb-3">How zkUSD Exists on Bitcoin</h3>
        <div className="space-y-3 text-xs text-zinc-400 leading-relaxed">
          <div className="flex gap-3">
            <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
              1
            </span>
            <p>
              <span className="text-white font-medium">Taproot Commitments</span> — zkUSD data is
              embedded in Bitcoin taproot script paths. Each 547-sat output carries a hidden
              commitment to charm data (token amount, state, etc.) that is invisible to standard
              Bitcoin software.
            </p>
          </div>
          <div className="flex gap-3">
            <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
              2
            </span>
            <p>
              <span className="text-white font-medium">ZK Proofs</span> — Every state transition
              (mint, transfer, burn) is verified by a zero-knowledge proof. The Charms prover
              validates the spell against WASM circuits before the transaction is broadcast.
            </p>
          </div>
          <div className="flex gap-3">
            <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
              3
            </span>
            <p>
              <span className="text-white font-medium">OP_RETURN Spell Hash</span> — Each spell TX
              includes an OP_RETURN output containing the spell commitment hash. This links the
              Bitcoin transaction to its Charms proof, making it auditable by anyone running a
              Charms node.
            </p>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
