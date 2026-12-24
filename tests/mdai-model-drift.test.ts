import assert from "node:assert/strict";
import { test } from "node:test";
import { runSyntheticMLBenchmark } from "../src/lib/mdai/ml-benchmark";
import { runSyntheticModelValidation } from "../src/lib/mdai/ml-validation";
import {
  MODEL_DRIFT_KEY,
  createSyntheticDriftObservation,
  evaluateSyntheticDrift,
  readModelDriftHistory,
  recordSyntheticDriftObservation,
  summarizeModelDrift,
} from "../src/lib/mdai/model-drift";

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}
const now = 1_800_000_000_000;
function report(at: number) {
  const benchmark = runSyntheticMLBenchmark(at, 100);
  const model = benchmark.evaluations[0].model;
  return runSyntheticModelValidation(model, at, 100);
}

test("creates and persists synthetic drift observations with a baseline-required state", () => {
  const storage = new MemoryStorage();
  const first = recordSyntheticDriftObservation(storage, report(now));
  assert.equal(first.assessment.previous, null);
  assert.ok(first.assessment.reasons.some((reason) => reason.includes("second synthetic validation run")));
  assert.ok(["BASELINE_REQUIRED", "WATCH", "ALERT"].includes(first.assessment.severity));
  assert.equal(first.history.observations.length, 1);
  assert.equal(readModelDriftHistory(storage).assessments.length, 1);
});

test("compares sequential observations and raises threshold-based alerts", () => {
  const previous = {
    id: "model-a-first", modelId: "model-a", evaluatedAt: now, source: "SYNTHETIC_ONLY" as const,
    accuracy: 0.9, ece: 0.05, brierScore: 0.2, combinedPsi: 0.05, combinedMacroF1: 0.85,
  };
  const current = {
    ...previous, id: "model-a-second", evaluatedAt: now + 1,
    accuracy: 0.75, ece: 0.24, brierScore: 0.35, combinedPsi: 0.3, combinedMacroF1: 0.7,
  };
  const result = evaluateSyntheticDrift(current, previous);
  assert.equal(result.severity, "ALERT");
  assert.ok(result.reasons.length >= 4);
});

test("rejects cross-model and out-of-order comparisons", () => {
  const previous = {
    id: "model-a-first", modelId: "model-a", evaluatedAt: now, source: "SYNTHETIC_ONLY" as const,
    accuracy: 0.8, ece: 0.1, brierScore: 0.3, combinedPsi: 0.1, combinedMacroF1: 0.7,
  };
  assert.throws(() => evaluateSyntheticDrift({ ...previous, modelId: "model-b", evaluatedAt: now + 1 }, previous), /chronologically ordered/i);
  assert.throws(() => evaluateSyntheticDrift({ ...previous, evaluatedAt: now }, previous), /chronologically ordered/i);
});

test("deduplicates repeated observation ids and recovers corrupt storage", () => {
  const storage = new MemoryStorage();
  const firstReport = report(now);
  const first = createSyntheticDriftObservation(firstReport);
  const duplicate = recordSyntheticDriftObservation(storage, firstReport);
  assert.equal(first.id, duplicate.history.observations[0].id);
  assert.equal(duplicate.history.observations.length, 1);
  storage.setItem(MODEL_DRIFT_KEY, "{broken");
  assert.equal(readModelDriftHistory(storage).observations.length, 0);
  const summary = summarizeModelDrift(duplicate.history);
  assert.equal(summary.observations, 1);
  assert.equal(summary.alerts + summary.watches, 1);
});
