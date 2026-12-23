import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateDecision, analyzeMarket, assessRisk, createSyntheticSnapshot } from "../src/lib/mdai/index";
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


test("shared Market Intelligence fixture produces a BUY decision", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1_800_000_000_000);
  const result = evaluateDecision({ snapshot, riskPolicy: policy, now: 2000 });
  assert.equal(snapshot.source, "SYNTHETIC");
  assert.equal(snapshot.candles.length, 80);
  assert.equal(result.direction, "BUY");
  assert.equal(result.status, "ELIGIBLE");
  assert.equal(result.executionAllowed, false);
});

test("shared Market Intelligence fixture produces a SELL decision", () => {
  const snapshot = createSyntheticSnapshot("ETH/USD", "4h", "bear", 1_800_000_000_000);
  const result = evaluateDecision({ snapshot, riskPolicy: policy, now: 2001 });
  assert.equal(result.direction, "SELL");
  assert.equal(result.status, "ELIGIBLE");
});

test("neutral synthetic fixture remains WAIT", () => {
  const snapshot = createSyntheticSnapshot("EUR/USD", "15m", "balanced", 1_800_000_000_000);
  const result = evaluateDecision({ snapshot, riskPolicy: policy, now: 2002 });
  assert.equal(result.direction, "WAIT");
  assert.equal(result.status, "WAIT");
});

test("Smart Trading order is accepted only after engine and risk validation", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1_800_000_000_000);
  const result = evaluateDecision({
    snapshot,
    riskPolicy: policy,
    proposedOrder: { symbol: "BTC/USD", direction: "BUY", notionalUsd: 250, stopDistancePct: 1 },
    now: 2003,
  });
  assert.equal(result.direction, "BUY");
  assert.equal(result.status, "ELIGIBLE");
  assert.equal(result.executionAllowed, false);
});

test("Smart Trading order is rejected when its estimated risk exceeds policy", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1_800_000_000_000);
  const result = evaluateDecision({
    snapshot,
    riskPolicy: policy,
    proposedOrder: { symbol: "BTC/USD", direction: "BUY", notionalUsd: 5000, stopDistancePct: 5 },
    now: 2004,
  });
  assert.equal(result.direction, "WAIT");
  assert.equal(result.status, "INELIGIBLE");
  assert.ok(result.reasons.some(reason => reason.code === "RISK_GUARD"));
});


test("Smart Trading cannot reuse one asset snapshot for a different order symbol", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1_800_000_000_000);
  const result = evaluateDecision({
    snapshot,
    riskPolicy: policy,
    proposedOrder: { symbol: "ETH/USD", direction: "BUY", notionalUsd: 250, stopDistancePct: 1 },
    now: 2005,
  });
  assert.equal(result.status, "INELIGIBLE");
  assert.equal(result.direction, "WAIT");
  assert.ok(result.reasons.some(reason => reason.code === "ORDER_SYMBOL_MISMATCH"));
});
