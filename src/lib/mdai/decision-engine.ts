import { assessEntry } from "./entry-qualification";
import { analyzeMarket } from "./market-analysis";
import { assessRisk } from "./risk-engine";
import type { AnalysisResult, DecisionRequest, DecisionReason } from "./types";

function makeId(now: number, requestId?: string): string {
  return requestId?.trim() || `mdai-${now.toString(36)}`;
}

export function evaluateDecision(request: DecisionRequest): AnalysisResult {
  const now = request.now ?? Date.now();
  const requestId = makeId(now, request.requestId);
  const market = analyzeMarket(request.snapshot);
  const entry = assessEntry(market);
  const reasons: DecisionReason[] = [];

  for (const message of market.warnings) {
    reasons.push({ code: "MARKET_DATA_WARNING", message, severity: "BLOCKER" });
  }
  for (const message of entry.reasons) {
    reasons.push({ code: "ENTRY_REASON", message, severity: "INFO" });
  }
  for (const message of entry.blockers) {
    reasons.push({ code: "ENTRY_BLOCKER", message, severity: "BLOCKER" });
  }

  let status = entry.status;
  let direction = entry.direction;
  let score = entry.score;
  let confidence = entry.confidence;

  if (request.proposedOrder) {
    const risk = assessRisk(request.riskPolicy, request.proposedOrder);
    const symbolMatches = request.proposedOrder.symbol.trim().toUpperCase()
      === request.snapshot.symbol.trim().toUpperCase();
    for (const message of risk.reasons) {
      reasons.push({ code: "RISK_GUARD", message, severity: "BLOCKER" });
    }
    if (!symbolMatches) {
      reasons.push({
        code: "ORDER_SYMBOL_MISMATCH",
        message: "Proposed order symbol does not match the analyzed market snapshot.",
        severity: "BLOCKER",
      });
    }
    if (!risk.allowed || !symbolMatches || direction === "WAIT" || request.proposedOrder.direction !== direction) {
      status = "INELIGIBLE";
      direction = "WAIT";
      confidence = Math.min(confidence, 49);
      reasons.push({
        code: "ORDER_NOT_QUALIFIED",
        message: "Proposed demo order did not pass both entry and risk validation.",
        severity: "BLOCKER",
      });
    } else {
      reasons.push({
        code: "ORDER_RISK_APPROVED",
        message: "Proposed order passed local demo risk validation.",
        severity: "INFO",
      });
    }
  }

  if (market.regime === "INSUFFICIENT_DATA") {
    status = "WAIT";
    direction = "WAIT";
    score = 0;
    confidence = 0;
  }

  return {
    requestId, createdAt: now, source: request.snapshot.source,
    mode: "SIMULATION_ONLY", symbol: request.snapshot.symbol,
    timeframe: request.snapshot.timeframe, direction, status, score, confidence,
    market, entry, reasons, executionAllowed: false,
  };
}
