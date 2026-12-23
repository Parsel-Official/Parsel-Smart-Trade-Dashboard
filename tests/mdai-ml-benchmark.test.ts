import assert from "node:assert/strict";
import { test } from "node:test";
import { createSyntheticSnapshot } from "../src/lib/mdai/demo-fixtures";
import { runSyntheticMLBenchmark, classifySnapshotWithML } from "../src/lib/mdai/ml-benchmark";
import { activateSyntheticModel, getActiveSyntheticModel, readModelRegistry, registerSyntheticModel } from "../src/lib/mdai/model-registry";
import { evaluateDecisionWithMLGate } from "../src/lib/mdai/ml-decision-bridge";

const now = 1_800_000_000_000;
class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

test("benchmarks two synthetic classifiers with expanded features and isolated partitions", () => {
  const report = runSyntheticMLBenchmark(now, 60);
  assert.equal(report.datasetSize, 180);
  assert.deepEqual(report.splitCounts, { TRAIN: 108, VALIDATION: 36, TEST: 36 });
  assert.equal(report.featureNames.length, 8);
  assert.deepEqual(report.evaluations.map((item) => item.model.algorithm), ["SOFTMAX", "NEAREST_CENTROID"]);
  for (const evaluation of report.evaluations) {
    assert.equal(evaluation.test.total, 36);
    assert.equal(evaluation.test.errors.length + evaluation.test.correct, 36);
    const matrixTotal = Object.values(evaluation.test.confusion.actual)
      .flatMap((row) => Object.values(row)).reduce((sum, value) => sum + value, 0);
    assert.equal(matrixTotal, 36);
    assert.ok(evaluation.test.macroF1 >= 0 && evaluation.test.macroF1 <= 1);
  }
  assert.ok(report.evaluations.some((item) => item.model.id === report.selectedModelId));
});

test("predicts synthetic snapshots and rejects historical/non-synthetic sources", () => {
  const report = runSyntheticMLBenchmark(now, 60);
  const model = report.evaluations[0].model;
  const snapshot = createSyntheticSnapshot("DEMO", "1h", "bull", now);
  const prediction = classifySnapshotWithML(snapshot, model);
  assert.ok(["BULLISH", "BEARISH", "NEUTRAL"].includes(prediction.label));
  assert.equal(prediction.source, "SYNTHETIC");
  assert.equal(prediction.simulationOnly, true);
  assert.throws(() => classifySnapshotWithML({ ...snapshot, source: "HISTORICAL_FIXTURE" }, model), /SYNTHETIC snapshots only/i);
});

test("registry persists, activates and rejects untrusted models", () => {
  const storage = new MemoryStorage();
  const model = runSyntheticMLBenchmark(now, 60).evaluations[0].model;
  const saved = registerSyntheticModel(storage, model);
  assert.equal(saved.models.length, 1);
  assert.equal(getActiveSyntheticModel(storage)?.id, model.id);
  const other = { ...model, id: "other-model" };
  registerSyntheticModel(storage, other);
  activateSyntheticModel(storage, other.id);
  assert.equal(getActiveSyntheticModel(storage)?.id, other.id);
  assert.equal(readModelRegistry(storage).models.length, 2);
  assert.throws(() => registerSyntheticModel(storage, { ...model, source: "LIVE" } as never), /Only validated SYNTHETIC/i);
});

test("ML decision gate is simulation-only and never creates an order", () => {
  const report = runSyntheticMLBenchmark(now, 60);
  const model = report.evaluations[0].model;
  const snapshot = createSyntheticSnapshot("DEMO", "1h", "bull", now);
  const result = evaluateDecisionWithMLGate({
    snapshot,
    riskPolicy: { capitalUsd: 10000, maxRiskPct: 1, maxConcurrentOrders: 2, activeOrderCount: 0 },
  }, model);
  assert.equal(result.simulationOnly, true);
  assert.equal(result.decision.executionAllowed, false);
  assert.equal(result.decision.source, "SYNTHETIC");
  assert.ok(["AGREEMENT", "DISAGREEMENT_WAIT", "LOW_CONFIDENCE_WAIT", "BASE_ENGINE_WAIT"].includes(result.gate));
  assert.throws(() => evaluateDecisionWithMLGate({
    snapshot: { ...snapshot, source: "HISTORICAL_FIXTURE" },
    riskPolicy: { capitalUsd: 10000, maxRiskPct: 1, maxConcurrentOrders: 2, activeOrderCount: 0 },
  }, model), /SYNTHETIC snapshots only/i);
});
