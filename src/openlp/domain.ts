/**
 * OpenLP domain contracts.
 *
 * These are data shapes only. They do not execute trades or imply that a pool
 * is safe or profitable. Numeric strategy thresholds remain configuration
 * inputs and must not be silently defaulted in production.
 */

export type SolanaAddress = string;
export type UnixMillis = number;

export type EvidenceClass =
  | "onchain_verified"
  | "third_party_reported"
  | "estimated"
  | "unknown";

export type FindingStatus = "pass" | "warning" | "fail" | "unknown";

export interface SecurityFinding {
  id: string;
  subject: SolanaAddress;
  check: string;
  status: FindingStatus;
  evidence: EvidenceClass;
  observedAt: UnixMillis;
  source: string;
  summary: string;
}

export type DlmmDistribution = "spot" | "curve" | "bid_ask" | "custom";

export interface BinSnapshot {
  binId: number;
  price: number;
  reserveX: string;
  reserveY: string;
  liquidityUsd?: number;
  observedAt: UnixMillis;
}

export interface PoolSnapshot {
  address: SolanaAddress;
  programId: SolanaAddress;
  tokenX: SolanaAddress;
  tokenY: SolanaAddress;
  activeBinId: number;
  activePrice: number;
  tvlUsd?: number;
  volume24hUsd?: number;
  fees24hUsd?: number;
  bins: BinSnapshot[];
  observedAt: UnixMillis;
  source: "meteora_data_api" | "solana_rpc" | "other";
}

export interface PositionSnapshot {
  address: SolanaAddress;
  poolAddress: SolanaAddress;
  owner: SolanaAddress;
  lowerBinId: number;
  upperBinId: number;
  distribution: DlmmDistribution;
  depositedTokenX: string;
  depositedTokenY: string;
  claimedFeesTokenX?: string;
  claimedFeesTokenY?: string;
  observedAt: UnixMillis;
}

export interface StrategyParameters {
  distribution: DlmmDistribution;
  lowerBinOffset: number | null;
  upperBinOffset: number | null;
  rebalanceTrigger: number | null;
  maxExposureUsd: number | null;
  // Null means not configured; it must not be treated as zero or a safe default.
}

export interface StrategyDefinition {
  id: string;
  name: string;
  version: string;
  enabled: boolean;
  parameters: StrategyParameters;
  createdAt: UnixMillis;
}

export interface CostBreakdown {
  entryFeesUsd?: number;
  exitFeesUsd?: number;
  rebalanceFeesUsd?: number;
  estimatedSlippageUsd?: number;
  networkFeesUsd?: number;
}

export interface PerformanceSnapshot {
  positionAddress: SolanaAddress;
  asOf: UnixMillis;
  grossFeesUsd: number;
  incentivesUsd: number;
  impermanentLossVsHoldUsd: number;
  costs: CostBreakdown;
  netPnlVsHoldUsd: number;
  valuationCurrency: "USD";
  methodologyVersion: string;
}
