# Devnet LP Execution — Release Gate

## Current status

The public Pool Shield scanner and pool-discovery services remain read-only. This branch introduces the first execution safety boundary; it does not yet create, sign, submit, or withdraw liquidity transactions.

## Non-negotiable network boundary

- LP execution must explicitly request the `devnet` cluster.
- The execution RPC is configured independently with `SOLANA_DEVNET_RPC_URL`; it must never fall back to `SOLANA_RPC_URL`, `HELIUS_RPC_URL`, or `ALCHEMY_RPC_URL`.
- If no dedicated endpoint is configured, the public Solana Devnet RPC is used.
- Before preparing any transaction, the connection must return the canonical Devnet genesis hash `EtWTRABZaYq6iMfeYKouRu166VU2xqa1`.
- Any missing, failed, or mismatched genesis check blocks execution.
- Mainnet transaction execution is not implemented in this branch. Changing a UI selector or environment variable must not enable it.

## Signing and custody boundary

- The browser wallet remains the only authority that can approve a user transaction.
- Pool Shield must never request or handle a seed phrase, private key, wallet export, or server-side signing secret.
- A transaction preview must show pool, token mints, token amounts, bin range, strategy, network fees/rent estimates, slippage constraints, and the exact wallet that will approve it.
- The user must make a fresh, explicit approval for each transaction.
- Scanner, analytics, and strategy services remain read-only and cannot invoke signing methods.

## Implementation sequence

1. Devnet-only network guard and genesis verification (this commit).
2. Pool and token-mint validation against the selected DLMM pool.
3. Position-creation transaction construction using the pinned Meteora SDK, with position keypair material generated and retained only in the browser.
4. Client-side transaction simulation and a complete preview.
5. Wallet signing and Devnet submission; confirm signature status on-chain before displaying success.
6. Position discovery, add-liquidity and withdrawal workflows, each with independent preview and approval.
7. Negative-path, mobile-wallet, and Devnet integration tests.
8. Independent audit review before any Mainnet release design.

## Explicitly deferred

- Mainnet deposits or withdrawals.
- Automatic trading, rebalancing, or unattended signing.
- Custodial key storage.
- WalletConnect until its supported SDK/project configuration is available and verified.
- Production UI claims that LP execution is live.
