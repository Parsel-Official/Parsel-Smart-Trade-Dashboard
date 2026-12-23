import { createSyntheticSnapshot, type SyntheticScenario } from "./demo-fixtures";
import { evaluateDecision } from "./decision-engine";
import type { AnalysisResult, RiskPolicy, Timeframe } from "./types";

export type ReplayProfileId = "conservative" | "balanced";

export interface ScenarioReplayRow {
  scenario: SyntheticScenario;
  timeframe: Timeframe;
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

export interface ScenarioReplayReport {
  source: "SYNTHETIC_SCENARIO_REPLAY";
  generatedAt: number;
  symbol: string;
  scenariosRun: number;
  conservative: ReplayProfileSummary;
  balanced: ReplayProfileSummary;
  rows: ScenarioReplayRow[];
  disclaimer: string;
}

const scenarios: SyntheticScenario[] = ["bull", "bear", "balanced"];
const timeframes: Timeframe[] = ["15m", "1h", "4h", "1d", "1w"];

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

/**
 * Runs a fixed synthetic scenario matrix against two explicitly named risk
 * configurations. It evaluates decisions and risk gates; it does not simulate
 * fills, returns, historical prices, or future profitability.
 */
export function runScenarioReplay(
  symbol = "BTC/USD",
  now = Date.now(),
): ScenarioReplayReport {
  if (!symbol.trim()) throw new Error("A symbol is required for scenario replay.");
  if (!Number.isFinite(now) || now <= 0) throw new Error("Replay timestamp must be positive.");

  const rows: ScenarioReplayRow[] = [];
  const conservativeResults: AnalysisResult[] = [];
  const balancedResults: AnalysisResult[] = [];

  for (const scenario of scenarios) {
    for (const timeframe of timeframes) {
      const snapshot = createSyntheticSnapshot(symbol, timeframe, scenario, now);
      const baseline = evaluateDecision({
        snapshot,
        riskPolicy: { capitalUsd: 10_000, maxRiskPct: 1, maxConcurrentOrders: 3, activeOrderCount: 0 },
        requestId: `replay-base-${scenario}-${timeframe}-${now}`,
        now,
      });
      const proposal = baseline.direction === "WAIT" ? undefined : {
        symbol,
        direction: baseline.direction,
        notionalUsd: 1_500,
        stopDistancePct: 1.2,
      };

      const conservativePolicy: RiskPolicy = {
        capitalUsd: 10_000, maxRiskPct: 0.5, maxConcurrentOrders: 2,
        activeOrderCount: 0, maxNotionalUsd: 1_200,
      };
      const balancedPolicy: RiskPolicy = {
        capitalUsd: 10_000, maxRiskPct: 1, maxConcurrentOrders: 3,
        activeOrderCount: 0, maxNotionalUsd: 2_000,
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
      rows.push({ scenario, timeframe, conservative, balanced });
    }
  }

  return {
    source: "SYNTHETIC_SCENARIO_REPLAY",
    generatedAt: now,
    symbol: symbol.trim().toUpperCase(),
    scenariosRun: rows.length,
    conservative: summarize(conservativeResults),
    balanced: summarize(balancedResults),
    rows,
    disclaimer: "Synthetic scenario replay only. This is not historical backtesting, live-market analysis, a return simulation, or an investment recommendation.",
  };
}
