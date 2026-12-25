# OpenLP Architecture (working design)

## Purpose

OpenLP extends Pool Shield into an independent Solana liquidity intelligence and strategy research system. It is an independent implementation based on public protocol documentation and public on-chain data; it does not copy private service code or rely on undocumented private endpoints.

## Deployment responsibilities

- `pool-shield-lautech`: public Pool Shield application (scanner, learning content, and later public pool intelligence).
- `pool-shield`: private administration application (strategy configuration, risk controls, paper-trading operations, and monitoring).
- Both Vercel projects currently deploy from the same GitHub repository. Their root/build/output configuration and access protection must be checked before splitting application entry points. Do not assume the admin app is private merely because it has a separate project name or URL.

## System boundaries

1. **Pool Shield security intelligence** — token and pool risk observations. Each finding must be classified as on-chain verified, third-party reported, estimated, or unknown.
2. **Protocol data** — Solana RPC and the official Meteora DLMM SDK/Data API. Read-only data ingestion comes before transaction construction.
3. **Pool analytics** — active bin, bin liquidity, price/range coverage, volume, fees, and pool/position state. Store source and observation time.
4. **Strategy research** — deterministic strategy rules, explicit assumptions, and versioned configurations.
5. **Risk engine** — exposure, concentration, drawdown, loss scenarios, transaction costs, and halt conditions. Unknown inputs remain TBD; no guessed production thresholds.
6. **Backtesting and paper trading** — replay historical data where available; model fees, slippage, rebalances, incentives, and the passive-hold benchmark. Record data limitations.
7. **Execution (later phase)** — transaction building and simulation first; wallet signing must be isolated from scanner and strategy services and require explicit user approval.

## DLMM strategy concepts

Meteora DLMM uses discrete price bins. A position's liquidity distribution is therefore not interchangeable with a constant-product LP position. The research model must represent bin-level liquidity and distinguish Spot, Curve, and Bid-Ask distribution shapes. No strategy should be promoted based only on headline fee APR.

## Performance accounting

Report gross fees, incentives, impermanent loss versus the hold benchmark, entry/exit costs, rebalance costs, slippage, and net result separately. Define the valuation convention and observation interval before calculating returns. Do not double-count fees or incentives.

## Security and operational rules

- Never put private keys, seed phrases, signing secrets, or privileged API tokens in source control, client bundles, logs, or this document.
- Keep read-only analysis separate from signing.
- Treat third-party lock/liquidity labels as reported data unless independently verified.
- A passing token scan is not a guarantee that a pool or token is safe.
- Preserve the current production application while changes are developed on a feature branch.
- Admin access requires real authentication and server-side authorization; obscurity or client-side route checks are insufficient.

## Initial implementation sequence

1. Document current deployment roots and access settings; keep both production deployments unchanged.
2. Add typed domain contracts for pool, bin, security finding, position, strategy, and performance observations.
3. Add Meteora read-only adapters and schema validation with tests.
4. Correct and test existing Pool Shield holder aggregation and liquidity/valuation methodology.
5. Add reproducible analytics, then backtesting and paper trading.
6. Only after review, design guarded transaction execution.

## Parameters intentionally not decided

Capital allocation, maximum exposure, drawdown halt, pool eligibility thresholds, rebalance triggers, fee/slippage assumptions, and strategy-specific bin ranges remain TBD until supported by user inputs, formulas, or documented empirical testing.


## Accounting contract

For a position valuation interval, net PnL versus the passive-hold benchmark is:

`gross fees + incentives - impermanent loss versus hold - entry costs - exit costs - rebalance costs - slippage - network fees`.

The analytics helper accepts IL as an input; it does not apply a constant-product IL formula to DLMM positions. A valid DLMM IL calculation requires valuing the actual position token composition and the hold benchmark at the same timestamps and prices. Missing valuation inputs must remain unknown, not be silently set to zero.

Historical fee-rate annualisation is `observed fees / average liquidity × (year seconds / observation seconds)`. It is a descriptive annualisation of the measured interval, not a forecast, guaranteed APY, or net LP return. It is sensitive to the representativeness of the chosen interval.
