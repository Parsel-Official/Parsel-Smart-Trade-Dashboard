import assert from "node:assert/strict";
import { test } from "node:test";
import { createSyntheticSnapshot, evaluateDecision } from "../src/lib/mdai";
import {
  appendDecisionTrace, appendDecisionTraces, compareDecisionTraces, createDecisionTrace,
  DECISION_TRACE_LIMIT, DECISION_TRACE_STORAGE_KEY, readDecisionTraces, summarizeDecisionHealth,
  validateDecisionTrace, getLatestModelComparisonTraces,
} from "../src/lib/mdai/decision-observability";
import type { RiskPolicy } from "../src/lib/mdai/types";

const policy: RiskPolicy = { capitalUsd: 10000, maxRiskPct: 1, maxConcurrentOrders: 3, activeOrderCount: 0 };
const memory = () => {
  const values = new Map<string, string>();
  let writes = 0;
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { writes += 1; values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    values,
    get writes() { return writes; },
  };
};
function trace(scenario: "bull" | "bear" | "balanced" = "bull", now = 1000) {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", scenario, now);
  const decision = evaluateDecision({ snapshot, riskPolicy: policy, requestId: "request-" + now, now });
  return createDecisionTrace({ snapshot, decision, durationMs: 4.25, createdAt: now });
}

test("trace records deterministic 64-bit input fingerprint and decision stages", () => {
  const first = trace("bull", 1000);
  const second = trace("bull", 1000);
  assert.equal(first.snapshotFingerprint, second.snapshotFingerprint);
  assert.match(first.snapshotFingerprint, /^[a-f0-9]{16}$/);
  assert.deepEqual(first.stages.map(stage => stage.id), ["DATA_QUALITY", "MARKET_ANALYSIS", "ENTRY_QUALIFICATION", "FINAL_DECISION"]);
  assert.equal(first.finalDecision.executionAllowed, false);
  assert.equal(validateDecisionTrace(first), true);
});

test("trace creation rejects non-synthetic and executable decisions", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1000);
  const decision = evaluateDecision({ snapshot, riskPolicy: policy, now: 1000 });
  assert.throws(() => createDecisionTrace({ snapshot: { ...snapshot, source: "HISTORICAL_FIXTURE" }, decision, durationMs: 1 }), /SYNTHETIC/);
  assert.throws(() => createDecisionTrace({ snapshot, decision: { ...decision, executionAllowed: true as false }, durationMs: 1 }), /simulation-only/);
});

test("trace creation rejects snapshot identity mismatch and malformed decisions", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1000);
  const decision = evaluateDecision({ snapshot, riskPolicy: policy, now: 1000 });
  assert.throws(() => createDecisionTrace({ snapshot, decision: { ...decision, symbol: "ETH/USD" }, durationMs: 1 }), /identity/);
  assert.throws(() => createDecisionTrace({ snapshot, decision: { ...decision, confidence: 101 }, durationMs: 1 }), /integrity/);
});

test("append and read traces are append-only, unique, and bounded", () => {
  const storage = memory();
  const first = trace("bull", 1000);
  appendDecisionTrace(storage, first);
  appendDecisionTrace(storage, first);
  assert.equal(readDecisionTraces(storage).length, 1);
  for (let i = 0; i < DECISION_TRACE_LIMIT + 5; i += 1) appendDecisionTrace(storage, trace("balanced", 2000 + i));
  assert.equal(readDecisionTraces(storage).length, DECISION_TRACE_LIMIT);
  assert.ok(storage.values.has(DECISION_TRACE_STORAGE_KEY));
});

test("batch append validates every trace before one atomic storage write", () => {
  const storage = memory();
  const first = trace("bull", 1100);
  const second = trace("bear", 1101);
  const invalid = { ...trace("balanced", 1102), ml: { modelId: "bad", algorithm: "x", version: "1", label: "UNKNOWN", confidence: 4, gate: "AGREEMENT", threshold: 0.55 } } as unknown as typeof first;
  assert.throws(() => appendDecisionTraces(storage, [first, invalid]), /batch rejected/);
  assert.equal(storage.writes, 0);
  assert.equal(readDecisionTraces(storage).length, 0);
  const result = appendDecisionTraces(storage, [first, second]);
  assert.equal(storage.writes, 1);
  assert.equal(result.length, 2);
  assert.deepEqual(result.map(item => item.traceId), [first.traceId, second.traceId]);
});

test("health summary counts decisions and synthetic provenance", () => {
  const summary = summarizeDecisionHealth([trace("bull", 1000), trace("balanced", 1001), trace("bear", 1002)]);
  assert.equal(summary.total, 3);
  assert.equal(summary.eligible + summary.waiting + summary.rejected, 3);
  assert.equal(summary.syntheticOnly, true);
  assert.equal(summary.averageDurationMs, 4.25);
});

test("trace comparison detects output and reason-code changes", () => {
  const left = trace("bull", 1000);
  const right = trace("bear", 1001);
  const comparison = compareDecisionTraces(left, right);
  assert.equal(comparison.sameInput, false);
  assert.ok(comparison.directionChanged || comparison.statusChanged);
  assert.equal(comparison.scoreDelta, right.finalDecision.score - left.finalDecision.score);
});

test("corrupt persisted trace data fails closed", () => {
  const storage = memory();
  storage.setItem(DECISION_TRACE_STORAGE_KEY, "{broken");
  assert.deepEqual(readDecisionTraces(storage), []);
});

test("malformed nested decision traces are ignored during storage recovery", () => {
  const storage = memory();
  const valid = trace("bull", 4000);
  const malformed = { ...valid, stages: [{ id: "DATA_QUALITY", summary: "bad", status: "PASS", details: null }] };
  storage.setItem(DECISION_TRACE_STORAGE_KEY, JSON.stringify([valid, malformed]));
  assert.deepEqual(readDecisionTraces(storage).map(item => item.traceId), [valid.traceId]);
});

test("malformed ML metadata is rejected during storage recovery", () => {
  const storage = memory();
  const valid = trace("bull", 4100);
  const malformed = { ...valid, ml: { modelId: "broken", algorithm: "SOFTMAX", version: "1.0.0", label: "BULLISH", confidence: 2, gate: "AGREEMENT", threshold: 0.55 } };
  storage.setItem(DECISION_TRACE_STORAGE_KEY, JSON.stringify([valid, malformed]));
  assert.deepEqual(readDecisionTraces(storage).map(item => item.traceId), [valid.traceId]);
});

test("ML-assisted traces preserve base and final decisions with model metadata", async () => {
  const { runSyntheticMLBenchmark, evaluateDecisionWithMLGate } = await import("../src/lib/mdai");
  const timestamp = 1_800_000_000_000;
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", timestamp);
  const request = { snapshot, riskPolicy: policy, requestId: "ml-trace-" + timestamp, now: timestamp };
  const baseDecision = evaluateDecision(request);
  const benchmark = runSyntheticMLBenchmark(timestamp, 100);
  const model = benchmark.evaluations.find(item => item.model.id === benchmark.selectedModelId)!.model;
  const gate = evaluateDecisionWithMLGate(request, model);
  const result = createDecisionTrace({
    snapshot, decision: gate.decision, baseDecision, mlGate: gate, model, durationMs: 5, createdAt: timestamp,
  });
  assert.equal(result.ml?.modelId, model.id);
  assert.equal(result.ml?.gate, gate.gate);
  assert.ok(result.stages.some(stage => stage.id === "ML_ADVISORY"));
  assert.equal(result.baseDecision.executionAllowed, false);
  assert.equal(validateDecisionTrace(result), true);
});

test("latest model comparison batch can be recovered after a dashboard reload", async () => {
  const { runSyntheticMLBenchmark, evaluateDecisionWithMLGate } = await import("../src/lib/mdai");
  const timestamp = 1_800_000_000_000;
  const snapshot = createSyntheticSnapshot("ETH/USD", "4h", "bear", timestamp);
  const benchmark = runSyntheticMLBenchmark(timestamp, 100);
  const models = benchmark.evaluations.map(item => item.model);
  const baseDecision = evaluateDecision({ snapshot, riskPolicy: policy, requestId: "comparison-base", now: timestamp });
  const batch = models.map((model, index) => {
    const request = { snapshot, riskPolicy: policy, requestId: "model-compare-reload-" + index, now: timestamp };
    const gate = evaluateDecisionWithMLGate(request, model);
    return createDecisionTrace({ snapshot, decision: gate.decision, baseDecision, mlGate: gate, model, durationMs: 1 + index, createdAt: timestamp + index });
  });
  const unrelated = trace("bull", timestamp + 10);
  assert.deepEqual(getLatestModelComparisonTraces([...batch, unrelated]).map(item => item.traceId), batch.map(item => item.traceId));
});
test("empty health report does not claim synthetic provenance is verified", () => {
  const summary = summarizeDecisionHealth([]);
  assert.equal(summary.total, 0);
  assert.equal(summary.syntheticOnly, false);
  assert.equal(summary.latestAt, null);
});

test("model versions can be compared on the exact same synthetic snapshot", async () => {
  const { runSyntheticMLBenchmark, evaluateDecisionWithMLGate } = await import("../src/lib/mdai");
  const timestamp = 1_800_000_000_000;
  const snapshot = createSyntheticSnapshot("ETH/USD", "4h", "bear", timestamp);
  const benchmark = runSyntheticMLBenchmark(timestamp, 100);
  const models = benchmark.evaluations.map(item => item.model);
  const baseDecision = evaluateDecision({ snapshot, riskPolicy: policy, requestId: "same-input-base", now: timestamp });
  const firstGate = evaluateDecisionWithMLGate({ snapshot, riskPolicy: policy, requestId: "same-input-model-a", now: timestamp }, models[0]);
  const secondGate = evaluateDecisionWithMLGate({ snapshot, riskPolicy: policy, requestId: "same-input-model-b", now: timestamp }, models[1]);
  const first = createDecisionTrace({ snapshot, decision: firstGate.decision, baseDecision, mlGate: firstGate, model: models[0], durationMs: 2, createdAt: timestamp });
  const second = createDecisionTrace({ snapshot, decision: secondGate.decision, baseDecision, mlGate: secondGate, model: models[1], durationMs: 3, createdAt: timestamp + 1 });
  const comparison = compareDecisionTraces(first, second);
  assert.equal(comparison.sameInput, true);
  assert.equal(comparison.modelChanged, true);
  assert.ok(comparison.leftModelLabel);
  assert.ok(comparison.rightModelLabel);
});
