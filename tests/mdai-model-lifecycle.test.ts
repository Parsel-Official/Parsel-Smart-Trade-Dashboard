import assert from "node:assert/strict";
import { test } from "node:test";
import { runSyntheticMLBenchmark } from "../src/lib/mdai/ml-benchmark";
import { runSyntheticModelValidation } from "../src/lib/mdai/ml-validation";
import { runSyntheticWalkForwardValidation } from "../src/lib/mdai/walk-forward-validation";
import {
  MODEL_LIFECYCLE_KEY,
  createSyntheticQualityEvidence,
  evaluateSyntheticQualityGate,
  readModelLifecycle,
  recordModelQualityGate,
  summarizeModelLifecycle,
  transitionModelLifecycle,
} from "../src/lib/mdai/model-lifecycle";

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}
const now = 1_800_000_000_000;
function fixture() {
  const benchmark = runSyntheticMLBenchmark(now, 100);
  const model = benchmark.evaluations.find((item) => item.model.id === benchmark.selectedModelId)!.model;
  const validation = runSyntheticModelValidation(model, now + 1, 100);
  const walkForward = runSyntheticWalkForwardValidation(now + 2, 150);
  const evidence = createSyntheticQualityEvidence(model, benchmark, validation, walkForward);
  return { model, evidence, benchmark, validation, walkForward };
}

test("builds a same-model synthetic evidence package and evaluates bounded quality criteria", () => {
  const { model, evidence } = fixture();
  assert.equal(evidence.modelId, model.id);
  assert.equal(evidence.source, "SYNTHETIC_ONLY");
  const result = evaluateSyntheticQualityGate(model, evidence, now + 3);
  assert.equal(result.modelId, model.id);
  assert.equal(result.passed, result.failures.length === 0);
  assert.ok(result.warnings.some((item) => item.includes("real-market")));
});

test("rejects mismatched model evidence and invalid lifecycle transitions", () => {
  const { model, evidence } = fixture();
  assert.throws(() => evaluateSyntheticQualityGate({ ...model, id: "other-model" }, evidence), /mismatched/i);
  const storage = new MemoryStorage();
  assert.throws(() => transitionModelLifecycle(storage, model, "PASS"), /Invalid lifecycle transition/i);
  assert.equal(readModelLifecycle(storage).entries.length, 0);
});

test("enforces benchmark, review, quality-gate pass, disable and reopen transitions", () => {
  const { model, evidence } = fixture();
  const storage = new MemoryStorage();
  let record = transitionModelLifecycle(storage, model, "BENCHMARK", undefined, now + 3);
  assert.equal(record.entries[0].status, "BENCHMARKED");
  record = transitionModelLifecycle(storage, model, "SUBMIT_REVIEW", undefined, now + 4);
  assert.equal(record.entries[0].status, "IN_REVIEW");
  const gate = evaluateSyntheticQualityGate(model, evidence, now + 5);
  if (gate.passed) {
    record = recordModelQualityGate(storage, model, gate, now + 6);
    record = transitionModelLifecycle(storage, model, "PASS", gate, now + 7);
    assert.equal(record.entries[0].status, "PASSED");
  } else {
    assert.throws(() => transitionModelLifecycle(storage, model, "PASS", gate, now + 7), /Invalid lifecycle transition/i);
  }
  record = transitionModelLifecycle(storage, model, "DISABLE", undefined, now + 8);
  assert.equal(record.entries[0].status, "DISABLED");
  record = transitionModelLifecycle(storage, model, "REOPEN", undefined, now + 9);
  assert.equal(record.entries[0].status, "DRAFT");
  assert.equal(record.events.length, gate.passed ? 5 : 4);
});

test("rejects forged passing quality-gate results", () => {
  const { model, evidence } = fixture();
  const storage = new MemoryStorage();
  const failingEvidence = { ...evidence, validation: { ...evidence.validation, combinedPsi: 1 } };
  const actual = evaluateSyntheticQualityGate(model, failingEvidence, now + 3);
  assert.equal(actual.passed, false);
  const forged = { ...actual, passed: true, failures: [] };
  assert.throws(() => recordModelQualityGate(storage, model, forged, now + 4), /independent verification/i);
  transitionModelLifecycle(storage, model, "BENCHMARK", undefined, now + 5);
  transitionModelLifecycle(storage, model, "SUBMIT_REVIEW", undefined, now + 6);
  assert.throws(() => transitionModelLifecycle(storage, model, "PASS", forged, now + 7), /Invalid lifecycle transition/i);
});

test("persists gate evidence, summarizes lifecycle states and recovers corrupt storage", () => {
  const { model, evidence } = fixture();
  const storage = new MemoryStorage();
  const gate = evaluateSyntheticQualityGate(model, evidence, now + 3);
  recordModelQualityGate(storage, model, gate, now + 4);
  const record = readModelLifecycle(storage);
  assert.equal(record.entries[0].latestQualityGate?.passed, gate.passed);
  assert.equal(summarizeModelLifecycle(record).failedQualityGates, gate.passed ? 0 : 1);
  storage.setItem(MODEL_LIFECYCLE_KEY, "{broken");
  assert.equal(readModelLifecycle(storage).entries.length, 0);
});
