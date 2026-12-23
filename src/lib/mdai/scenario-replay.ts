import { createSyntheticSnapshot, type SyntheticScenario } from "./demo-fixtures";
import { evaluateDecision } from "./decision-engine";
import type { AnalysisResult, Candle, MarketSnapshot, RiskPolicy, Timeframe } from "./types";

export type ReplayScenario =
  | SyntheticScenario
  | "volatility-spike"
  | "trend-reversal"
  | "extended-sideways"
  | "noisy-market"
  | "incomplete-data"
  | "invalid-ohlc";

export type ReplayDataQuality = "VALID" | "INSUFFICIENT" | "INVALID";
export type ReplayProfileId = "conservative" | "balanced";

export interface ScenarioReplayRow {
  scenario: ReplayScenario;
  timeframe: Timeframe;
  dataQuality: ReplayDataQuality;
  sampleSize: number;
  conservative: AnalysisResult;
  balanced: AnalysisResult;
}

export interface ReplayProfileSummary {
  eligible: number;
  buy: number;
  sell: number;
  wait: number;
  riskApproved: number;
  riskRejected: number;
}

export interface ReplayQualitySummary {
  valid: number;
  insufficient: number;
  invalid: number;
}

export interface ScenarioReplayReport {
  source: "SYNTHETIC_SCENARIO_REPLAY";
  generatedAt: number;
  symbol: string;
  scenariosRun: number;
  conservative: ReplayProfileSummary;
  balanced: ReplayProfileSummary;
  dataQuality: ReplayQualitySummary;
  rows: ScenarioReplayRow[];
  disclaimer: string;
}

const scenarios: ReplayScenario[] = [
  "bull", "bear", "balanced", "volatility-spike", "trend-reversal",
  "extended-sideways", "noisy-market", "incomplete-data", "invalid-ohlc",
];
const timeframes: Timeframe[] = ["15m", "1h", "4h", "1d", "1w"];
const intervalMs: Record<Timeframe, number> = {
  "5m": 5 * 60_000, "15m": 15 * 60_000, "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000, "1d": 24 * 60 * 60_000, "1w": 7 * 24 * 60 * 60_000,
};

function candle(timestamp: number, close: number, open = close - 0.08, spread = 0.2, volume = 1_000): Candle {
  return {
    timestamp, open, high: Math.max(open, close) + spread,
    low: Math.min(open, close) - spread, close, volume,
  };
}

function createReplaySnapshot(
  symbol: string,
  timeframe: Timeframe,
  scenario: ReplayScenario,
  now: number,
): MarketSnapshot {
  if (scenario === "bull" || scenario === "bear" || scenario === "balanced") {
    return createSyntheticSnapshot(symbol, timeframe, scenario, now);
  }

  const step = intervalMs[timeframe];
  const count = scenario === "extended-sideways" ? 160 : scenario === "incomplete-data" ? 18 : 80;
  const candles = Array.from({ length: count }, (_, index) => {
    const timestamp = now - (count - 1 - index) * step;
    if (scenario === "volatility-spike") {
      const close = 110;
      return candle(timestamp, close, close, index >= count - 20 ? 1.25 : 0.2, 900 + index * 3);
    }
    if (scenario === "trend-reversal") {
      const close = index < 55 ? 90 + index * 0.42 : 113.1 - (index - 55) * 0.72;
      return candle(timestamp, close, close - 0.12, 0.24, 1_100 + index * 2);
    }
    if (scenario === "extended-sideways") {
      const close = 100 + Math.sin(index * 0.37) * 0.035;
      return candle(timestamp, close, close - Math.sin(index * 0.37) * 0.01, 0.16, 800 + index);
    }
    if (scenario === "noisy-market") {
      const close = 100 + Math.sin(index * 2.31) * 1.25 + Math.cos(index * 0.73) * 0.55;
      return candle(timestamp, close, close - Math.sin(index * 1.7) * 0.35, 0.55, 1_500 + (index % 7) * 90);
    }
    if (scenario === "incomplete-data") {
      const close = 100 + index * 0.2;
      return candle(timestamp, close, close - 0.05, 0.15, 500 + index);
    }
    const close = 100 + index * 0.25;
    const row = candle(timestamp, close, close - 0.04, 0.12, 700 + index);
    if (index === count - 1) row.high = row.close - 0.5;
    return row;
  });

  return { symbol, timeframe, source: "SYNTHETIC", generatedAt: now, candles };
}

function summarize(results: AnalysisResult[]): ReplayProfileSummary {
  return {
    eligible: results.filter((result) => result.status === "ELIGIBLE").length,
    buy: results.filter((result) => result.direction === "BUY").length,
    sell: results.filter((result) => result.direction === "SELL").length,
    wait: results.filter((result) => result.direction === "WAIT").length,
    riskApproved: results.filter((result) => result.status === "ELIGIBLE").length,
    riskRejected: results.filter((result) => result.status === "INELIGIBLE").length,
  };
}

function getDataQuality(result: AnalysisResult): ReplayDataQuality {
  if (result.market.warnings.some((warning) => /invalid|OHLCV|strictly increasing|unsupported/i.test(warning))) {
    return "INVALID";
  }
  if (result.market.sampleSize < 30 || result.market.regime === "INSUFFICIENT_DATA") return "INSUFFICIENT";
  return "VALID";
}

/**
 * Runs deterministic synthetic stress cases across five timeframes and two
 * risk profiles. This is a data-quality/decision regression harness only:
 * it does not model historical execution, returns, slippage, or forecasts.
 */
export function runScenarioReplay(symbol = "BTC/USD", now = Date.now()): ScenarioReplayReport {
  if (!symbol.trim()) throw new Error("A symbol is required for scenario replay.");
  if (!Number.isFinite(now) || now <= 0) throw new Error("Replay timestamp must be positive.");

  const rows: ScenarioReplayRow[] = [];
  const conservativeResults: AnalysisResult[] = [];
  const balancedResults: AnalysisResult[] = [];

  const conservativePolicy: RiskPolicy = {
    capitalUsd: 10_000, maxRiskPct: 0.5, maxConcurrentOrders: 2,
    activeOrderCount: 0, maxNotionalUsd: 1_200,
  };
  const balancedPolicy: RiskPolicy = {
    capitalUsd: 10_000, maxRiskPct: 1, maxConcurrentOrders: 3,
    activeOrderCount: 0, maxNotionalUsd: 2_000,
  };

  for (const scenario of scenarios) {
    for (const timeframe of timeframes) {
      const snapshot = createReplaySnapshot(symbol.trim().toUpperCase(), timeframe, scenario, now);
      const baseline = evaluateDecision({
        snapshot,
        riskPolicy: { capitalUsd: 10_000, maxRiskPct: 1, maxConcurrentOrders: 3, activeOrderCount: 0 },
        requestId: `replay-base-${scenario}-${timeframe}-${now}`,
        now,
      });
      const proposal = baseline.direction === "WAIT" ? undefined : {
        symbol: snapshot.symbol,
        direction: baseline.direction,
        notionalUsd: 1_500,
        stopDistancePct: 1.2,
      };
      const conservative = evaluateDecision({
        snapshot, riskPolicy: conservativePolicy, proposedOrder: proposal,
        requestId: `replay-conservative-${scenario}-${timeframe}-${now}`, now,
      });
      const balanced = evaluateDecision({
        snapshot, riskPolicy: balancedPolicy, proposedOrder: proposal,
        requestId: `replay-balanced-${scenario}-${timeframe}-${now}`, now,
      });
      conservativeResults.push(conservative);
      balancedResults.push(balanced);
      rows.push({
        scenario, timeframe, dataQuality: getDataQuality(baseline),
        sampleSize: snapshot.candles.length, conservative, balanced,
      });
    }
  }

  const quality = rows.map((row) => row.dataQuality);
  return {
    source: "SYNTHETIC_SCENARIO_REPLAY",
    generatedAt: now,
    symbol: symbol.trim().toUpperCase(),
    scenariosRun: rows.length,
    conservative: summarize(conservativeResults),
    balanced: summarize(balancedResults),
    dataQuality: {
      valid: quality.filter((value) => value === "VALID").length,
      insufficient: quality.filter((value) => value === "INSUFFICIENT").length,
      invalid: quality.filter((value) => value === "INVALID").length,
    },
    rows,
    disclaimer: "Synthetic stress replay only. Not historical backtesting, live-market analysis, a return simulation, a forecast, or an investment recommendation.",
  };
}
