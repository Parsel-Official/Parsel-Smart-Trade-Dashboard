export type Timeframe = "5m" | "15m" | "1h" | "4h" | "1d" | "1w";
export type MarketRegime = "TRENDING" | "RANGING" | "VOLATILE" | "INSUFFICIENT_DATA";
export type TrendState = "BULLISH" | "BEARISH" | "NEUTRAL";
export type VolatilityState = "LOW" | "NORMAL" | "HIGH" | "UNKNOWN";
export type TradeDirection = "BUY" | "SELL" | "WAIT";
export type DecisionStatus = "ELIGIBLE" | "INELIGIBLE" | "WAIT";
export type DataSource = "SYNTHETIC" | "HISTORICAL_FIXTURE";

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface MarketSnapshot {
  symbol: string;
  timeframe: Timeframe;
  source: DataSource;
  generatedAt: number;
  candles: Candle[];
}

export interface AnalysisRequest {
  snapshot: MarketSnapshot;
  requestId?: string;
}

export interface MarketAnalysis {
  symbol: string;
  timeframe: Timeframe;
  regime: MarketRegime;
  trend: TrendState;
  volatility: VolatilityState;
  lastClose: number | null;
  fastAverage: number | null;
  slowAverage: number | null;
  momentumPct: number | null;
  averageRangePct: number | null;
  sampleSize: number;
  warnings: string[];
}

export interface EntryAssessment {
  status: DecisionStatus;
  direction: TradeDirection;
  score: number;
  confidence: number;
  reasons: string[];
  blockers: string[];
}

export interface RiskPolicy {
  capitalUsd: number;
  maxRiskPct: number;
  maxConcurrentOrders: number;
  activeOrderCount: number;
  maxNotionalUsd?: number;
}

export interface DemoOrderRequest {
  symbol: string;
  direction: Exclude<TradeDirection, "WAIT">;
  notionalUsd: number;
  stopDistancePct: number;
}

export interface RiskAssessment {
  allowed: boolean;
  riskAmountUsd: number;
  riskBudgetUsd: number;
  notionalUsd: number;
  reasons: string[];
}

export interface DecisionReason {
  code: string;
  message: string;
  severity: "INFO" | "WARNING" | "BLOCKER";
}

export interface AnalysisResult {
  requestId: string;
  createdAt: number;
  source: DataSource;
  mode: "SIMULATION_ONLY";
  symbol: string;
  timeframe: Timeframe;
  direction: TradeDirection;
  status: DecisionStatus;
  score: number;
  confidence: number;
  market: MarketAnalysis;
  entry: EntryAssessment;
  reasons: DecisionReason[];
  executionAllowed: false;
}

export interface DecisionRequest extends AnalysisRequest {
  riskPolicy: RiskPolicy;
  proposedOrder?: DemoOrderRequest;
  now?: number;
}

export interface DemoOrder {
  id: string;
  symbol: string;
  direction: Exclude<TradeDirection, "WAIT">;
  notionalUsd: number;
  estimatedRiskUsd: number;
  status: "PENDING" | "CANCELLED" | "CLOSED";
  createdAt: number;
  sourceDecisionId: string;
}

export interface DecisionEvent {
  id: string;
  type: "ANALYSIS_COMPLETED" | "ORDER_ACCEPTED" | "ORDER_CREATED" | "ORDER_FILLED" | "ORDER_CANCELLED" | "ORDER_CLOSED" | "ORDER_REJECTED" | "SAFETY_BLOCK";
  timestamp: number;
  decisionId: string;
  message: string;
  metadata?: Record<string, string | number | boolean>;
}


export interface MDAIOpportunity {
  pair: string;
  timeframeLabel: string;
  rationale: string;
  createdAt: string;
  snapshot: MarketSnapshot;
  decision: AnalysisResult;
}
