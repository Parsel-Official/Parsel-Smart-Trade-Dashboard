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

test("registry rejects malformed parameter shapes and non-finite model values", () => {
  const storage = new MemoryStorage();
  const model = runSyntheticMLBenchmark(now, 60).evaluations[0].model;
  assert.throws(() => registerSyntheticModel(storage, { ...model, means: [1, 2] } as never), /validated SYNTHETIC/i);
  assert.throws(() => registerSyntheticModel(storage, { ...model, scales: [1, 1, 1, 1, 1, 1, 1, 0] } as never), /validated SYNTHETIC/i);
  assert.throws(() => registerSyntheticModel(storage, {
    ...model, weights: model.algorithm === "SOFTMAX" ? [[Number.NaN]] : undefined,
  } as never), /validated SYNTHETIC/i);
  registerSyntheticModel(storage, model);
  const persisted = JSON.parse(storage.getItem("avenor:mdai-model-registry:v1")!);
  persisted.models[0].classes = ["BULLISH"];
  storage.setItem("avenor:mdai-model-registry:v1", JSON.stringify(persisted));
  assert.equal(readModelRegistry(storage).models.length, 0);
  assert.equal(getActiveSyntheticModel(storage), null);
});

test("registry export/import round-trips validated models and supports safe replacement", async () => {
  const { exportModelRegistry, importModelRegistry } = await import("../src/lib/mdai/model-registry");
  const source = new MemoryStorage();
  const first = runSyntheticMLBenchmark(now, 60).evaluations[0].model;
  registerSyntheticModel(source, first);
  const serialized = exportModelRegistry(source, now + 1);
  const target = new MemoryStorage();
  const imported = importModelRegistry(target, serialized);
  assert.equal(imported.models.length, 1);
  assert.equal(imported.activeModelId, first.id);
  assert.equal(getActiveSyntheticModel(target)?.id, first.id);

  const second = runSyntheticMLBenchmark(now + 10_000, 60).evaluations[1].model;
  registerSyntheticModel(target, second);
  const replaced = importModelRegistry(target, serialized, "replace");
  assert.equal(replaced.models.length, 1);
  assert.equal(replaced.models[0].id, first.id);
  assert.throws(() => importModelRegistry(target, "{broken"), /valid JSON/i);
  const tampered = JSON.parse(serialized);
  tampered.models[0].means[0] = Number.POSITIVE_INFINITY;
  assert.throws(() => importModelRegistry(target, JSON.stringify(tampered)), /integrity validation/i);
});

test("registry enforces the model cap and safely reassigns active model on removal", async () => {
  const { removeSyntheticModel } = await import("../src/lib/mdai/model-registry");
  const storage = new MemoryStorage();
  const base = runSyntheticMLBenchmark(now, 60).evaluations[0].model;
  for (let index = 0; index < 14; index += 1) {
    registerSyntheticModel(storage, { ...base, id: "softmax-model-" + index });
  }
  let registry = readModelRegistry(storage);
  assert.equal(registry.models.length, 12);
  const activeId = registry.activeModelId!;
  registry = removeSyntheticModel(storage, activeId);
  assert.equal(registry.models.length, 11);
  assert.notEqual(registry.activeModelId, activeId);
  assert.equal(getActiveSyntheticModel(storage)?.id, registry.activeModelId);
  assert.throws(() => removeSyntheticModel(storage, "missing-model"), /not registered/i);
});

test("registry batch registration validates all models before a single atomic write", async () => {
  const { registerSyntheticModels } = await import("../src/lib/mdai/model-registry");
  const storage = new MemoryStorage();
  const evaluations = runSyntheticMLBenchmark(now, 60).evaluations;
  let writes = 0;
  const counted = {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => { writes += 1; storage.setItem(key, value); },
  };
  const registered = registerSyntheticModels(counted, evaluations.map(item => item.model), evaluations[1].model.id);
  assert.equal(writes, 1);
  assert.equal(registered.models.length, 2);
  assert.equal(registered.activeModelId, evaluations[1].model.id);
  const before = storage.getItem("avenor:mdai-model-registry:v1");
  assert.throws(() => registerSyntheticModels(counted, [
    evaluations[0].model,
    { ...evaluations[1].model, means: [0] } as never,
  ]), /batch rejected/i);
  assert.equal(writes, 1);
  assert.equal(storage.getItem("avenor:mdai-model-registry:v1"), before);
});
