import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateDecision, analyzeMarket, assessRisk } from "../src/lib/mdai/index";
import type { Candle, MarketSnapshot, RiskPolicy } from "../src/lib/mdai/types";

function makeSnapshot(trend: "up" | "down" | "flat" = "up", count = 80): MarketSnapshot {
  const candles: Candle[] = Array.from({ length: count }, (_, index) => {
    const base = trend === "up" ? 100 + index * 0.5
      : trend === "down" ? 140 - index * 0.5 : 110;
    return {
      timestamp: 1_700_000_000_000 + index * 60_000,
      open: base - 0.08, high: base + 0.2, low: base - 0.2,
      close: base, volume: 1000 + index,
    };
  });
  return {
    symbol: "SYNTH/USD", timeframe: "1h", source: "SYNTHETIC",
    generatedAt: 1_700_000_000_000 + count * 60_000, candles,
  };
}

const policy: RiskPolicy = {
  capitalUsd: 10_000, maxRiskPct: 1, maxConcurrentOrders: 3,
  activeOrderCount: 0, maxNotionalUsd: 5_000,
};

test("qualified synthetic trend produces a deterministic simulation decision", () => {
  const result = evaluateDecision({ snapshot: makeSnapshot("up"), riskPolicy: policy, now: 1234 });
  assert.equal(result.direction, "BUY");
  assert.equal(result.status, "ELIGIBLE");
  assert.equal(result.executionAllowed, false);
  assert.equal(result.mode, "SIMULATION_ONLY");
  assert.equal(result.createdAt, 1234);
});

test("insufficient history fails closed to WAIT", () => {
  const result = evaluateDecision({ snapshot: makeSnapshot("up", 8), riskPolicy: policy, now: 1235 });
  assert.equal(result.direction, "WAIT");
  assert.equal(result.status, "WAIT");
  assert.equal(result.score, 0);
});

test("risk engine blocks a notional that exceeds the risk budget", () => {
  const risk = assessRisk(policy, {
    symbol: "SYNTH/USD", direction: "BUY", notionalUsd: 5_000, stopDistancePct: 5,
  });
  assert.equal(risk.allowed, false);
  assert.ok(risk.reasons.some((reason) => reason.includes("risk budget")));
});

test("decision engine blocks an order whose direction conflicts with analysis", () => {
  const result = evaluateDecision({
    snapshot: makeSnapshot("up"), riskPolicy: policy,
    proposedOrder: { symbol: "SYNTH/USD", direction: "SELL", notionalUsd: 500, stopDistancePct: 1 },
    now: 1236,
  });
  assert.equal(result.direction, "WAIT");
  assert.equal(result.status, "INELIGIBLE");
});

test("invalid OHLC data is rejected before qualification", () => {
  const snapshot = makeSnapshot("up");
  snapshot.candles[5].low = snapshot.candles[5].high + 1;
  const market = analyzeMarket(snapshot);
  assert.equal(market.regime, "INSUFFICIENT_DATA");
  assert.ok(market.warnings.length > 0);
});

test("qualified synthetic downtrend produces SELL only inside the simulator", () => {
  const result = evaluateDecision({ snapshot: makeSnapshot("down"), riskPolicy: policy, now: 1237 });
  assert.equal(result.direction, "SELL");
  assert.equal(result.status, "ELIGIBLE");
  assert.equal(result.executionAllowed, false);
});

test("risk engine blocks when concurrent-order capacity is exhausted", () => {
  const risk = assessRisk({ ...policy, activeOrderCount: 3 }, {
    symbol: "SYNTH/USD", direction: "BUY", notionalUsd: 500, stopDistancePct: 1,
  });
  assert.equal(risk.allowed, false);
  assert.ok(risk.reasons.some((reason) => reason.includes("Concurrent order limit")));
});
